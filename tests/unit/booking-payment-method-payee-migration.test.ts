// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/payment-method-payee.sql (manual, throwaway local cluster).
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { expect, it } from "vitest"
import { PAYMENT_METHODS, PAYMENT_PAYEES } from "@/lib/booking-finance"

const read = (path: string) => readFileSync(path, "utf8")
const OPS = "ops/supabase/booking-finance"
const m015 = read("migrations/015_booking_payment_correction_version.sql")
const migration = read("migrations/018_booking_payment_method_payee.sql")
const preflight = read(`${OPS}/018-preflight.sql`)
const postflight = read(`${OPS}/018-postflight.sql`)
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

it("STATIC: 018 needs an explicit development or staging target, never production", () => {
  expect(migration).toContain("current_setting('backbeat.booking_payment_method_payee_target', true)")
  expect(migration).toContain("IF target = 'development' THEN\n    expected_id := 'backbeat-dev'; expected_environment := 'development';")
  expect(migration).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
  expect(migration).toContain("WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE")
  for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH", "REQUIRES_015", "ALREADY_PRESENT", "FUNCTIONS_NOT_015"]) {
    expect(code(migration)).toContain(`PAYMENT_METHOD_PAYEE_018_${refusal}`)
  }
  expect(migration).toContain("SET LOCAL lock_timeout")
  expect(migration.match(/^BEGIN;$/gm)).toHaveLength(1)
  expect(migration.trimEnd().endsWith("COMMIT;")).toBe(true)
  for (const forbidden of ["jttrznlbbjyufzyqmzzs", "ngwkmrfmivvgwtnpadmj", "xcastozqncxdauelquep"]) expect(migration).not.toContain(forbidden)
})

it("STATIC: 018 adds two nullable columns with the app's vocabularies and rewrites nothing else", () => {
  const sql = keywords(migration)
  expect(sql).not.toMatch(/\bGRANT\b|\bREVOKE\b|\bPOLICY\b|ROW LEVEL SECURITY|\bCREATE ROLE\b|\bSECURITY DEFINER\b|\bDROP\b|\bDEFAULT\b/)
  expect(sql).not.toMatch(/\bDELETE FROM\b|\bINSERT INTO\b|\bTRUNCATE\b|\bUPDATE public\.|\bCREATE TRIGGER\b|\bCREATE FUNCTION\b/)
  expect(sql.match(/ADD COLUMN/g)).toHaveLength(2)
  expect(sql.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(1)
  const list = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ")
  expect(code(migration)).toContain(`ADD COLUMN method text,\n  ADD COLUMN payee text,`)
  expect(code(migration)).toContain(`CHECK (method IN (${list(PAYMENT_METHODS)}))`)
  expect(code(migration)).toContain(`CHECK (payee IN (${list(PAYMENT_PAYEES)}))`)
})

it("STATIC: 018 depends only on booking_payments, its triggers and the two 015 functions", () => {
  const sql = code(migration)
  expect(sql).not.toMatch(/referente|receipt|contract|invitation|\bevents\b|promoters|show_details/i)
  for (const name of [INSERT, GUARD]) {
    expect(sql).toContain(`to_regprocedure('public.${name}()'))\n        IS DISTINCT FROM '${md5(body(m015, name))}'`)
  }
  // Installed functions are compared under the table lock, before the first change.
  const lock = sql.indexOf("LOCK TABLE public.booking_payments")
  expect(lock).toBeGreaterThan(sql.indexOf("$guard$;"))
  expect(sql.indexOf("FUNCTIONS_NOT_015")).toBeGreaterThan(lock)
  expect(sql.indexOf("ALTER TABLE")).toBeGreaterThan(sql.indexOf("FUNCTIONS_NOT_015"))
})

it("STATIC: the guard is the 015 body plus the write rule, nothing else", () => {
  const added = `  -- A written method or payee never changes and is never cleared: a mistake is corrected (018).
  IF (OLD.method IS NOT NULL AND NEW.method IS DISTINCT FROM OLD.method)
     OR (OLD.payee IS NOT NULL AND NEW.payee IS DISTINCT FROM OLD.payee) THEN
    RAISE EXCEPTION 'BOOKING_PAYMENT_HISTORY_RESERVED' USING ERRCODE = 'BB006';
  END IF;
`
  const replaced: [string, string][] = [
    [added, ""],
    ["NEW.voided_at, NEW.method, NEW.payee)", "NEW.voided_at)"],
    ["OLD.voided_at, OLD.method, OLD.payee)", "OLD.voided_at)"],
    ["    -- Nothing is filled in the statement that voids or corrects.\n    IF ROW(NEW.paid_on, NEW.method, NEW.payee) IS DISTINCT FROM ROW(OLD.paid_on, OLD.method, OLD.payee) THEN",
      "    IF NEW.paid_on IS DISTINCT FROM OLD.paid_on THEN"],
    ["  -- The only ordinary changes: a first paid date, a first method and a first payee. A paid date\n  -- is never changed or cleared.",
      "  -- The only ordinary change: a first paid date. A paid date is never changed or cleared."],
  ]
  let guard = body(migration, GUARD)
  for (const [from, to] of replaced) {
    expect(guard.split(from)).toHaveLength(2)
    guard = guard.replace(from, to)
  }
  expect(guard).toBe(body(m015, GUARD))
})

it("STATIC: preflight and postflight are read-only and know the exact function bodies", () => {
  for (const sql of [preflight, postflight]) {
    expect(keywords(sql)).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE|SET|LOCK|DO|CALL|BEGIN|COMMIT)\b/)
    expect(keywords(sql).match(/;/g)).toHaveLength(1)
    expect(sql).toContain(md5(body(m015, INSERT)))
  }
  expect(preflight).toContain(md5(body(m015, GUARD)))
  expect(postflight).toContain(md5(body(migration, GUARD)))
  // Both print the same access fingerprint, so the two outputs can be compared.
  const fingerprint = (sql: string) => /md5\(concat_ws\('\|',[\s\S]*?'backbeat_guard_booking_payment_record'\)\)\)\)/.exec(sql)?.[0]
  expect(fingerprint(preflight)).toBeTruthy()
  expect(fingerprint(preflight)).toBe(fingerprint(postflight))
})

it("STATIC: the rollback is the app only: no SQL rollback of 018 exists", () => {
  expect(readdirSync(OPS).filter((name) => name.startsWith("018-"))).toEqual(["018-postflight.sql", "018-preflight.sql", "018-rollback.md"])
  expect(read(`${OPS}/015-rollback.sql`)).toContain(`IS DISTINCT FROM '${md5(body(m015, GUARD))}'`)
  expect(md5(body(migration, GUARD))).not.toBe(md5(body(m015, GUARD)))
})
