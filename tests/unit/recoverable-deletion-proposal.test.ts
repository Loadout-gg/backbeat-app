// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/recoverable-deletion.sql (manual, throwaway local cluster).
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const dir = "ops/supabase/recoverable-deletion"
const proposal = read(`${dir}/proposal.sql`)
const rollback = read(`${dir}/rollback.sql`)
const code = (sql: string) => sql.replace(/--.*$/gm, "")

it("STATIC: the trash proposal is not a numbered migration and no app code calls it yet", () => {
  expect(readdirSync("migrations").filter(name => /trash|recoverable/i.test(name))).toEqual([])
  for (const path of ["lib/actions/promoters.ts", "lib/actions/bookings.ts", "lib/actions/events.ts"]) {
    expect(read(path), path).not.toMatch(/backbeat_trash_|trashed_at/)
  }
  expect(existsSync("docs/recoverable-deletion.md")).toBe(true)
})

it("STATIC: proposal and rollback need an explicit development or staging target, never production", () => {
  for (const sql of [proposal, rollback]) {
    expect(sql).toContain("current_setting('backbeat.recoverable_deletion_target', true)")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`RECOVERABLE_DELETION_${refusal}`)
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
  }
})

it("STATIC: thirty periods of 24 hours, one place", () => {
  expect(proposal.match(/INTERVAL '[^']+'/g)).toEqual(["INTERVAL '720 hours'"])
  // The restore deadline is read from the clock after the row lock, not the transaction start.
  expect(proposal).toContain("IF NOT (pg_catalog.clock_timestamp() < cutoff) THEN")
  // And the window starts at the real move instant, read after the lock and the eligibility test.
  expect(proposal).toContain("moved := pg_catalog.clock_timestamp();\n  cutoff := public.backbeat_trash_cutoff(moved);")
  expect(proposal).not.toContain("moved timestamptz := pg_catalog.now()")
})

it("STATIC: members get move and restore only; purge and helpers stay closed; hard delete is revoked", () => {
  const sql = code(proposal)
  expect(sql).toContain("REVOKE DELETE ON public.promoters, public.bookings, public.events FROM authenticated;")
  expect(sql.match(/GRANT EXECUTE ON FUNCTION ([\s\S]*?) TO authenticated;/g)).toHaveLength(1)
  expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.backbeat_trash_move\(uuid, text, uuid\),\s+public\.backbeat_trash_restore\(uuid, text, uuid\) TO authenticated;/)
  expect(sql).not.toMatch(/GRANT[^;]*backbeat_trash_purge/)
  expect(sql.match(/GRANT [A-Z, ]+ ON public\.\w+ TO authenticated;/g)).toEqual(["GRANT SELECT ON public.recoverable_deletion_log TO authenticated;"])
  // The three tables keep their policies; the only new policy is the read policy of the log.
  expect(sql.match(/CREATE POLICY (\w+)/g)).toEqual(["CREATE POLICY recoverable_deletion_log_read"])
  expect(sql).not.toMatch(/(?:ALTER|DROP) POLICY/)
  // The actor is the session user, never a parameter.
  expect(sql).not.toMatch(/p_actor|p_user/)
  // No trashed value in the commercial status.
  expect(sql).not.toMatch(/status\s*=\s*'trashed'|'trashed'\s*\)\s*;\s*--\s*status/)
})

it("STATIC: nothing in the proposal deletes a row except the operator purge, and the rollback deletes nothing", () => {
  expect(code(proposal).match(/DELETE FROM/g)).toHaveLength(1)
  expect(code(proposal)).not.toMatch(/\bTRUNCATE\b|\bDROP (?:TABLE|COLUMN)\b|CASCADE;/)
  expect(code(rollback)).not.toMatch(/\bDELETE FROM\b|\bTRUNCATE\b|\bDROP\b/)
  expect(rollback).toContain("GRANT DELETE ON public.promoters, public.bookings, public.events TO authenticated;")
})
