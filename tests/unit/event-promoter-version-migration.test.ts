// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/event-promoter-version.sql (manual, throwaway local cluster).
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const R04 = "docs/agents/requests/ARCH-20261217-event-promoter-version/r04"
const migration = read("migrations/016_event_promoter_version.sql")
const rollback = read("ops/supabase/event-promoter-version/rollback.sql")
const verify = read("ops/supabase/event-promoter-version/verify.sql")
const files = [
  ["migration", migration, `${R04}/candidate-migration.sql`],
  ["rollback", rollback, `${R04}/candidate-rollback.sql`],
  ["verify", verify, `${R04}/candidate-verify.sql`],
] as const
const code = (sql: string) => sql.replace(/--.*$/gm, "")
const lines = (sql: string) => code(sql).split("\n").map(line => line.trim()).filter(Boolean)

it.each(files)("STATIC: %s checks target and marker before the locks and everything else after them", (_name, sql) => {
  const text = code(sql)
  const firstLock = text.indexOf("LOCK TABLE public.promoters")
  const lastLock = text.indexOf("LOCK TABLE public.events")
  expect(firstLock).toBeGreaterThan(text.indexOf("$target$;"))
  expect(lastLock).toBeGreaterThan(firstLock)
  for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISMATCH"]) {
    expect(text.lastIndexOf(`EVENT_PROMOTER_VERSION_${refusal}`)).toBeLessThan(firstLock)
    expect(text).toContain(`EVENT_PROMOTER_VERSION_${refusal}`)
  }
  const before = text.slice(0, firstLock)
  expect(before).not.toMatch(/public\.(events|promoters)|pg_trigger|pg_attribute|pg_depend|pg_proc|information_schema/)
  for (const [refusal] of text.matchAll(/EVENT_PROMOTER_VERSION_(?:TOUCH|ALREADY|COLUMN|TRIGGER|VERIFY)\w*/g)) expect(before).not.toContain(refusal)
  expect(text.match(/^BEGIN;$/gm)).toHaveLength(1)
  expect(text.indexOf("SET LOCAL lock_timeout = '3s';")).toBeLessThan(text.indexOf("DO $target$"))
})

it.each(files)("STATIC: %s has exactly the statements of its approved r04 candidate, only reordered", (_name, sql, candidate) => {
  // Splitting the DO block adds its own delimiters, nothing else.
  const extra = lines(sql)
  for (const line of lines(read(candidate))) {
    const at = extra.indexOf(line)
    expect(at, line).toBeGreaterThanOrEqual(0)
    extra.splice(at, 1)
  }
  expect(extra.filter(line => !["DO $target$", "$target$;", "DECLARE", "BEGIN", "END"].includes(line))).toEqual([])
})

it("STATIC: development or staging target only, and the headers say not applied", () => {
  for (const [, sql] of files) {
    expect(sql.startsWith("-- NOT APPLIED - FOR OWNER CHECK\n")).toBe(true)
    expect(sql).toContain("current_setting('backbeat.event_promoter_version_target', true)")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const wrong of ["jttrznlbbjyufzyqmzzs", "ngwkmrfmivvgwtnpadmj", "xcastozqncxdauelquep", "candidate-"]) expect(sql).not.toContain(wrong)
  }
  expect(migration.trimEnd().endsWith("COMMIT;")).toBe(true)
  expect(rollback.trimEnd().endsWith("COMMIT;")).toBe(true)
  expect(verify.trimEnd().endsWith("ROLLBACK;")).toBe(true)
  expect(code(verify)).not.toMatch(/\bCOMMIT\b/)
})

it("STATIC: 016 adds two columns and two triggers on the 001 touch function; no grant, role, policy, RLS or row rewrite", () => {
  const sql = code(migration)
  expect(sql.match(/ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog\.now\(\);/g)).toHaveLength(2)
  expect(sql.match(/CREATE TRIGGER (promoters|events)_updated_at BEFORE INSERT OR UPDATE ON public\.\1\n/g)).toHaveLength(2)
  for (const text of [sql, code(rollback)]) {
    expect(text).not.toMatch(/\bGRANT\b|\bREVOKE\b|\bPOLICY\b|ROW LEVEL SECURITY|\bCREATE ROLE\b|\bFUNCTION public\.\w+\(\)\s*RETURNS|\bCASCADE\b/)
    expect(text).not.toMatch(/\bDELETE FROM\b|\bINSERT INTO\b|\bTRUNCATE\b|\bUPDATE public\./)
  }
  const touch = /FUNCTION public\.backbeat_touch_updated_at\(\)[\s\S]*?AS (\$\w*\$)([\s\S]*?)\1/.exec(read("migrations/001_development_schema.sql"))
  expect(sql).toContain(`'${createHash("md5").update(touch![2]).digest("hex")}'`)
})

it("STATIC: the rollback drops both triggers before both columns and nothing else", () => {
  const drops = [...code(rollback).matchAll(/^.*\bDROP\b.*$/gm)].map(([line]) => line.trim())
  expect(drops).toEqual([
    "DROP TRIGGER events_updated_at ON public.events;", "DROP TRIGGER promoters_updated_at ON public.promoters;",
    "ALTER TABLE public.events DROP COLUMN updated_at;", "ALTER TABLE public.promoters DROP COLUMN updated_at;",
  ])
})
