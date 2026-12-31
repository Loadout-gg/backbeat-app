// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/workspace-documents.sql and workspace-documents-trash.sql (manual,
// throwaway local cluster).
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const OPS = "ops/supabase/workspace-documents"
const migration = read("migrations/019_workspace_documents.sql")
const rollback = read(`${OPS}/rollback.sql`)
const storage = read(`${OPS}/storage-provision.sql`)
const preflight = read(`${OPS}/preflight.sql`)
const postflight = read(`${OPS}/postflight.sql`)
const code = (sql: string) => sql.replace(/--.*$/gm, "")
const keywords = (sql: string) => code(sql).replace(/'(?:[^']|'')*'/g, "''")
const functions = [...migration.matchAll(/CREATE FUNCTION public\.backbeat_document_(\w+)\(([\s\S]*?)\)\s*RETURNS ([\s\S]*?)AS \$function\$([\s\S]*?)\$function\$;/g)]
  .map((match) => ({ name: match[1], args: match[2], header: match[3], body: match[4] }))
const fn = (name: string) => functions.find((candidate) => candidate.name === name)!
const MEMBER = ["add_link", "can_restore", "delete", "restore"]
const PURGE = ["purge_claim", "purge_fail", "purge_finish", "purge_links", "purge_status"]
const SERVER = ["authorize_download", "finalize", "pending_path", ...PURGE, "reserve"]
const INTERNAL = ["actor_role", "check_parent"]
const md5 = (text: string) => createHash("md5").update(text).digest("hex")

it("STATIC: 019, its rollback and the bucket file need an explicit development or staging target, never production", () => {
  for (const [sql, setting] of [[migration, "workspace_documents_target"], [rollback, "workspace_documents_target"], [storage, "workspace_documents_storage_target"]]) {
    expect(sql).toContain(`current_setting('backbeat.${setting}', true)`)
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    expect(sql).toContain("synthetic_only IS TRUE")
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.match(/^COMMIT;$/gm)).toHaveLength(1)
    for (const forbidden of ["jttrznlbbjyufzyqmzzs", "ngwkmrfmivvgwtnpadmj", "xcastozqncxdauelquep"]) expect(sql).not.toContain(forbidden)
  }
})

it("STATIC: 019 is additive: it changes, grants or rewrites no existing table", () => {
  const sql = keywords(migration)
  expect(sql.match(/CREATE TABLE public\.\w+/g)).toEqual(["CREATE TABLE public.workspace_documents"])
  expect(sql.match(/ALTER TABLE [^;]*/g)).toEqual(["ALTER TABLE public.workspace_documents ENABLE ROW LEVEL SECURITY"])
  expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE FROM\b|\bCREATE TRIGGER\b|\bCREATE OR REPLACE\b/)
  expect([...new Set(sql.match(/(?:UPDATE|INSERT INTO) public\.\w+/g))].sort()).toEqual(["INSERT INTO public.workspace_documents", "UPDATE public.workspace_documents"])
  expect(sql).not.toMatch(/(?:GRANT|REVOKE|POLICY)[^;]*public\.(?:artists|bookings|workspaces|workspace_members)\b/)
})

it("STATIC: members read listed columns only; no API role writes the table", () => {
  const sql = code(migration)
  expect(sql).toContain("REVOKE ALL ON TABLE public.workspace_documents FROM PUBLIC, anon, authenticated, service_role;")
  const grants = [...sql.matchAll(/GRANT ([^;]*?) ON public\.workspace_documents TO (\w+);/g)]
  expect(grants).toHaveLength(1)
  expect(grants[0][2]).toBe("authenticated")
  expect(grants[0][1]).toMatch(/^SELECT \([^()]*\)$/)
  expect(grants[0][1]).not.toMatch(/object_path|sha256|purge_(?!after)/)
  expect(sql.match(/CREATE POLICY \w+/g)).toEqual(["CREATE POLICY workspace_document_read"])
  const policy = /CREATE POLICY [^;]+;/.exec(sql)![0]
  expect(policy).toContain("FOR SELECT TO authenticated")
  expect(policy).toContain("public.backbeat_is_active_member(workspace_id) AND (state = 'stored'")
  expect(policy).toContain("public.backbeat_document_can_restore(workspace_id, uploaded_by, deleted_by)")
})

it("STATIC: every function pins search_path and has exactly one caller class", () => {
  expect(functions.map((f) => f.name).sort()).toEqual([...MEMBER, ...SERVER, ...INTERNAL].sort())
  for (const f of functions) expect(f.header, f.name).toContain("SECURITY DEFINER SET search_path = ''")
  const sql = code(migration)
  const listed = (statement: RegExp) => [...statement.exec(sql)![1].matchAll(/public\.backbeat_document_(\w+)\(/g)].map((match) => match[1]).sort()
  expect(listed(/REVOKE ALL ON FUNCTION([^;]*)FROM PUBLIC, anon, authenticated, service_role;/)).toEqual(functions.map((f) => f.name).sort())
  expect(listed(/GRANT EXECUTE ON FUNCTION([^;]*)TO authenticated;/)).toEqual([...MEMBER].sort())
  expect(listed(/GRANT EXECUTE ON FUNCTION([^;]*)TO service_role;/)).toEqual([...SERVER].sort())
  // A member never names the actor; the server's named actor is checked again in the database.
  for (const name of MEMBER) expect(fn(name).args, name).not.toContain("p_actor")
  for (const name of ["reserve", "pending_path", "finalize", "authorize_download"]) {
    expect(fn(name).body, name).toMatch(/backbeat_document_(?:actor_role|check_parent)\(p_actor, p_workspace_id/)
  }
  // One restore rule, shared by the function and the policy.
  expect(fn("restore").body).toContain("public.backbeat_document_can_restore(p_workspace_id, doc.uploaded_by, doc.deleted_by)")
})

it("STATIC: links work without the file path: no storage, bucket or server step in the member functions", () => {
  for (const name of [...MEMBER, ...INTERNAL, "purge_links"]) expect(fn(name).body, name).not.toMatch(/storage|service_role|object_path/)
  expect(migration).toContain("'^https://(drive\\.google\\.com|docs\\.google\\.com|(www\\.)?dropbox\\.com)/")
  expect(migration).toContain("source <> 'link' OR kind IN ('technical_rider', 'hospitality_rider', 'press_kit')")
  expect(migration).toContain("kind <> 'signed_contract' OR (booking_id IS NOT NULL AND source = 'file')")
})

it("STATIC: files are never removed by SQL and nothing starts the automatic deletion", () => {
  for (const sql of [migration, rollback, storage]) {
    expect(keywords(sql)).not.toMatch(/(?:DELETE FROM|UPDATE|TRUNCATE|INSERT INTO)\s+storage\.objects/i)
    expect(code(sql)).not.toMatch(/\bcron\.|\bnet\.|pg_net|CREATE EXTENSION|vault\./i)
  }
  // The only dynamic statement is the read of the Storage catalog that precedes a confirmation.
  expect(functions.filter((f) => /\bEXECUTE\b/.test(f.body)).map((f) => f.name)).toEqual(["purge_finish"])
  expect(fn("purge_finish").body).toContain("still_there boolean := true;")
  expect(fn("purge_finish").body).toContain("NOT pg_catalog.row_security_active(catalog)")
  expect(fn("restore").body).toContain("doc.purge_started_at IS NOT NULL OR NOT (pg_catalog.clock_timestamp() < doc.purge_after)")
  for (const name of ["purge_links", "purge_claim"]) expect(fn(name).body, name).toContain("FOR UPDATE SKIP LOCKED")
  // The application does not use 019 yet.
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`])
  for (const path of ["app", "lib", "components"].flatMap(files).filter((name) => /\.tsx?$/.test(name))) {
    expect(read(path), path).not.toMatch(/workspace_documents|backbeat_document_|workspace-documents/)
  }
})

it("STATIC: types and size match between the table and the bucket; the bucket is private and closed", () => {
  const types = "'application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'"
  expect(migration).toContain(`mime IN (${types})`)
  expect(migration).toContain("size_bytes BETWEEN 1 AND 26214400")
  expect(storage.split(`ARRAY[${types}]`)).toHaveLength(3)
  expect(storage).toContain("VALUES ('workspace-documents', 'workspace-documents', false, 26214400,")
  expect(storage).toContain("AS RESTRICTIVE FOR ALL TO anon, authenticated")
  expect(code(storage).match(/CREATE POLICY/g)).toHaveLength(1)
  expect(migration).toContain("USING 'workspace-documents', doc.object_path")
  for (const sql of [migration, storage]) expect(code(sql)).not.toMatch(/zip|msword|officedocument/i)
})

it("STATIC: the rollback withdraws access and keeps the table, rows, files and foreign keys", () => {
  expect(keywords(rollback).match(/\bDROP \w+/g)).toEqual(["DROP POLICY"])
  expect(keywords(rollback)).not.toMatch(/\bDELETE\b|\bTRUNCATE\b|\bUPDATE\b|\bALTER\b|\bGRANT\b/)
  const revoke = /REVOKE ALL ON FUNCTION[^;]*;/
  expect(revoke.exec(code(rollback))![0]).toBe(revoke.exec(code(migration))![0])
})

it("STATIC: preflight and postflight are read-only, share the fingerprint and know the exact function bodies", () => {
  for (const sql of [preflight, postflight]) {
    expect(keywords(sql)).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|SET|LOCK|DO|CALL|BEGIN|COMMIT)\b/)
    expect(keywords(sql).match(/;/g)).toHaveLength(1)
  }
  const fingerprint = (sql: string) => /md5\(concat_ws\('\|',[\s\S]*?'workspaces'\)\)\)\)/.exec(sql)?.[0]
  expect(fingerprint(preflight)).toBeTruthy()
  expect(fingerprint(preflight)).toBe(fingerprint(postflight))
  const names = functions.map((f) => f.name).sort((a, b) => (a < b ? -1 : 1))
  expect(postflight).toContain(md5(names.map((name) => `backbeat_document_${name}:${md5(fn(name).body)}`).join(",")))
})

it("STATIC: 019 uses its own SQLSTATEs", () => {
  expect([...new Set(migration.match(/ERRCODE = '(\w+)'/g))].sort()).toEqual(["BB080", "BB081", "BB082", "BB083", "BB084", "BB085"].map((state) => `ERRCODE = '${state}'`))
  for (const other of readdirSync("migrations").filter((name) => !name.startsWith("019"))) expect(read(`migrations/${other}`), other).not.toMatch(/BB08[0-9]/)
  expect(read("ops/supabase/recoverable-deletion/proposal.sql")).not.toMatch(/BB08[0-9]/)
})
