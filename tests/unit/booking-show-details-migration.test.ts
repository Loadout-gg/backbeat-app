// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/booking-show-details.sql (manual, throwaway local cluster).
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const migration = read("migrations/012_booking_show_details.sql")
const rollback = read("ops/supabase/booking-show-details/rollback.sql")
const preflight = read("ops/supabase/booking-show-details/preflight.sql")
const postflight = read("ops/supabase/booking-show-details/postflight.sql")
const code = (sql: string) => sql.replace(/--.*$/gm, "").replace(/'(?:[^']|'')*'/g, "''")

it("STATIC: 012 and its rollback need an explicit development or staging target, never production", () => {
  for (const sql of [migration, rollback]) {
    expect(sql).toContain("current_setting('backbeat.booking_show_details_target', true)")
    expect(sql).toContain("IF target = 'development' THEN\n    expected_id := 'backbeat-dev'; expected_environment := 'development';")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`SHOW_DETAILS_012_${refusal}`)
    expect(sql).toContain("WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE")
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
  }
})

it("STATIC: 012 is additive and changes no policy, trigger, function or existing object", () => {
  const sql = code(migration)
  expect(sql).not.toMatch(/\b(?:CREATE|ALTER|DROP) POLICY\b|\bCREATE (?:OR REPLACE )?(?:FUNCTION|TRIGGER)\b|ROW LEVEL SECURITY|\bCREATE ROLE\b/)
  expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE FROM\b|\bUPDATE public\.|\bINSERT INTO\b|\bREVOKE\b/)
  expect(sql).not.toMatch(/ADD COLUMN \w+ \w+ (?:NOT NULL|DEFAULT)/)
  expect(sql.match(/\bALTER TABLE public\.(\w+)/g)).toEqual([
    "ALTER TABLE public.bookings", "ALTER TABLE public.booking_stays", "ALTER TABLE public.artists",
  ])
  expect(sql.match(/\bADD COLUMN\b/g)).toHaveLength(33)
})

it("STATIC: the only grant is the column-scoped UPDATE on the new stay columns", () => {
  const sql = code(migration)
  expect(sql.match(/\bGRANT\b/g)).toHaveLength(1)
  expect(migration).toContain(
    "GRANT UPDATE (phone, web, booking_name, early_check_in, late_check_out, breakfast_by, dinner_by,\n  room_credit) ON public.booking_stays TO authenticated;")
  expect(rollback).toContain(
    "REVOKE UPDATE (phone, web, booking_name, early_check_in, late_check_out, breakfast_by, dinner_by,\n  room_credit) ON public.booking_stays FROM authenticated;")
  // The rollback keeps every column and value.
  expect(code(rollback)).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE FROM\b|\bALTER TABLE\b/)
})

it("STATIC: capacity and expected audience are separate, and meals reuse the 009 vocabulary", () => {
  expect(migration).toContain("ADD COLUMN expected_audience integer,")
  expect(migration).toContain("ADD COLUMN capacity integer,")
  expect(migration.match(/IN \('promoter', 'artist', 'not_needed'\)/g)).toHaveLength(2)
  // One line-up, not a second "other acts" field.
  expect(migration.match(/ADD COLUMN other_acts text,/g)).toHaveLength(1)
})

it("STATIC: preflight and postflight only read", () => {
  for (const sql of [preflight, postflight]) {
    expect(code(sql)).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|TRUNCATE|SET)\b/)
  }
})
