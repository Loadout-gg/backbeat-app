// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/payment-correction.sql (manual, throwaway local cluster).
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const m010 = read("migrations/010_booking_payment_history.sql")
const migration = read("migrations/015_booking_payment_correction_version.sql")
const rollback = read("ops/supabase/booking-finance/015-rollback.sql")
const code = (sql: string) => sql.replace(/--.*$/gm, "")
const keywords = (sql: string) => code(sql).replace(/'(?:[^']|'')*'/g, "''")
/** Function body exactly as PostgreSQL stores it in prosrc: the text between the dollar quotes. */
const body = (sql: string, name: string) => {
  const match = new RegExp(`FUNCTION public\\.${name}\\(\\)[\\s\\S]*?AS \\$function\\$([\\s\\S]*?)\\$function\\$;`).exec(sql)
  if (!match) throw new Error(`function ${name} not found`)
  return match[1]
}
const md5 = (text: string) => createHash("md5").update(text).digest("hex")
const INSERT = "backbeat_booking_payment_history_insert"
const GUARD = "backbeat_guard_booking_payment_record"

it("STATIC: 015 and its rollback need an explicit development or staging target, never production", () => {
  for (const sql of [migration, rollback]) {
    expect(sql).toContain("current_setting('backbeat.booking_payment_correction_target', true)")
    expect(sql).toContain("IF target = 'development' THEN\n    expected_id := 'backbeat-dev'; expected_environment := 'development';")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`PAYMENT_CORRECTION_015_${refusal}`)
    expect(sql).toContain("WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE")
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
    for (const forbidden of ["jttrznlbbjyufzyqmzzs", "ngwkmrfmivvgwtnpadmj", "xcastozqncxdauelquep"]) expect(sql).not.toContain(forbidden)
  }
})

it("STATIC: 015 adds one nullable column and a CHECK; no grant, role, policy, RLS or row rewrite", () => {
  for (const sql of [keywords(migration), keywords(rollback)]) {
    expect(sql).not.toMatch(/\bGRANT\b|\bREVOKE\b|\bCREATE POLICY\b|\bALTER POLICY\b|\bDROP POLICY\b|ROW LEVEL SECURITY|\bCREATE ROLE\b|\bSECURITY DEFINER\b/)
    expect(sql).not.toMatch(/\bDELETE FROM\b|\bINSERT INTO\b|\bTRUNCATE\b|\bUPDATE public\.|\bDROP (?:TABLE|TRIGGER|FUNCTION)\b|\bCREATE TRIGGER\b/)
    expect(sql.match(/SECURITY INVOKER SET search_path = ''/g)).toHaveLength(2)
    expect(sql.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(2)
    expect(sql).not.toMatch(/CREATE FUNCTION/)
  }
  const sql = keywords(migration)
  expect(sql.match(/ADD COLUMN/g)).toHaveLength(1)
  expect(sql).toContain("ADD COLUMN replaces_version timestamptz,")
  expect(sql).toContain("CHECK (replaces_version IS NULL OR replaces_payment_id IS NOT NULL)")
  expect(sql).not.toMatch(/\bDROP\b|\bDEFAULT\b|NOT NULL,/)
  for (const requirement of ["REQUIRES_010", "VERSION_SOURCE_MISSING", "ALREADY_PRESENT", "FUNCTIONS_NOT_010"]) {
    expect(migration).toContain(`PAYMENT_CORRECTION_015_${requirement}`)
  }
  // 015 does not depend on, read or touch 013/014 objects.
  expect(code(migration)).not.toMatch(/receipt|contract/i)
})

it("STATIC: 015 replaces exactly the 010 functions held in the repository", () => {
  expect(code(migration)).toContain(`IS DISTINCT FROM '${md5(body(m010, INSERT))}'`)
  expect(code(migration)).toContain(`IS DISTINCT FROM '${md5(body(m010, GUARD))}'`)
})

it("STATIC: the insert trigger checks the version under the original's lock, after the closed-original check", () => {
  const fn = body(migration, INSERT)
  expect(fn).toContain("SELECT p.booking_id, p.void_kind, p.updated_at")
  expect(fn).toMatch(/WHERE p\.workspace_id = NEW\.workspace_id AND p\.id = NEW\.replaces_payment_id FOR UPDATE;/)
  // 3a: a missing token is refused; 2a: the token is compared with updated_at as a timestamp.
  expect(fn).toContain("IF NEW.replaces_version IS NULL OR NEW.replaces_version <> original_version THEN\n      RAISE EXCEPTION 'BOOKING_PAYMENT_CORRECTION_CONFLICT' USING ERRCODE = 'BB060';")
  // A replayed correction must still surface as BB007 (the retry signal), not as a conflict.
  expect(fn.indexOf("ERRCODE = 'BB007';\n    END IF;\n    --")).toBeGreaterThan(0)
  expect(fn.lastIndexOf("BB007")).toBeLessThan(fn.indexOf("BB060"))
  expect(fn.indexOf("FOR UPDATE")).toBeLessThan(fn.indexOf("BB060"))
  // Apart from the version, the function is 010's.
  expect(fn.replace(/\n {4}-- Same statement[\s\S]*?BB060';\n {4}END IF;/, "")
    .replace("  original_version timestamptz;\n", "")
    .replace(/ {4}-- FOR UPDATE serializes[\s\S]*?FOR UPDATE;/, "FOR_UPDATE"))
    .toBe(body(m010, INSERT).replace(/ {4}-- FOR UPDATE serializes[\s\S]*?FOR UPDATE;/, "FOR_UPDATE"))
})

it("STATIC: the recorded token is history; nothing else changes in the update guard", () => {
  const fn = body(migration, GUARD)
  expect(fn).toContain("NEW.replaces_payment_id, NEW.replaces_version)")
  expect(fn).toContain("OLD.replaces_payment_id, OLD.replaces_version) THEN")
  const comment = /  -- Identity, parent, amounts[\s\S]*?history\.\n/
  expect(fn.replace(", NEW.replaces_version", "").replace(", OLD.replaces_version", "").replace(comment, ""))
    .toBe(body(m010, GUARD).replace(comment, ""))
})

it("STATIC: the rollback refuses, under the lock and before any change, unless both functions are exactly 015's", () => {
  const sql = code(rollback)
  const lock = sql.indexOf("LOCK TABLE public.booking_payments")
  const refusal = sql.indexOf("RAISE EXCEPTION 'PAYMENT_CORRECTION_015_FUNCTIONS_NOT_015'")
  // Target and marker, then the lock, then the installed bodies, then the first change.
  expect(sql.indexOf("$guard$;")).toBeGreaterThan(0)
  expect(lock).toBeGreaterThan(sql.indexOf("$guard$;"))
  expect(refusal).toBeGreaterThan(lock)
  expect(sql.indexOf("CREATE OR REPLACE FUNCTION")).toBeGreaterThan(refusal)
  for (const name of [INSERT, GUARD]) {
    expect(sql).toContain(`to_regprocedure('public.${name}()'))\n        IS DISTINCT FROM '${md5(body(migration, name))}'`)
  }
})

it("STATIC: the rollback restores both 010 functions byte for byte BEFORE it drops the column", () => {
  expect(body(rollback, INSERT)).toBe(body(m010, INSERT))
  expect(body(rollback, GUARD)).toBe(body(m010, GUARD))
  const sql = code(rollback)
  const lastFunction = sql.lastIndexOf("$function$;")
  expect(sql.indexOf(`CREATE OR REPLACE FUNCTION public.${INSERT}()`)).toBeGreaterThan(sql.indexOf("$guard$;"))
  expect(sql.indexOf("DROP COLUMN replaces_version")).toBeGreaterThan(lastFunction)
  expect(sql.indexOf("DROP CONSTRAINT booking_payments_replaces_version_check")).toBeGreaterThan(lastFunction)
  expect(sql.match(/\bDROP\b/g)).toHaveLength(2)
  // After it, no function names the dropped column.
  expect(body(rollback, INSERT) + body(rollback, GUARD)).not.toContain("replaces_version")
})
