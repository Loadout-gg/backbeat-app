// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/payment-receipts.sql (manual, throwaway local cluster).
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const migration = read("migrations/014_payment_receipts.sql")
const rollback = read("ops/supabase/payment-receipts/rollback.sql")
const storage = read("ops/supabase/payment-receipts/storage-provision.sql")
const code = (sql: string) => sql.replace(/--.*$/gm, "")

it("STATIC: 014, its rollback and the bucket file need an explicit development or staging target", () => {
  for (const [sql, setting] of [[migration, "payment_receipts_target"], [rollback, "payment_receipts_target"], [storage, "payment_receipts_storage_target"]]) {
    expect(sql).toContain(`current_setting('backbeat.${setting}', true)`)
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    expect(sql).toContain("synthetic_only IS TRUE")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
  }
})

it("STATIC: no API role writes the receipts table; upload is the server path, void is the member path", () => {
  const sql = code(migration)
  expect(sql).toContain("REVOKE ALL ON TABLE public.booking_payment_receipts FROM PUBLIC, anon, authenticated, service_role;")
  expect(sql.match(/GRANT [A-Z, ]+ ON public\.booking_payment_receipts TO \w+;/g)).toEqual(["GRANT SELECT ON public.booking_payment_receipts TO authenticated;"])
  expect(sql.match(/CREATE POLICY (\w+)/g)).toEqual(["CREATE POLICY booking_payment_receipt_read"])
  expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.backbeat_receipt_reserve\(uuid, uuid, uuid, text\),\s+public\.backbeat_receipt_pending_path\(uuid, uuid, uuid\),\s+public\.backbeat_receipt_finalize\(uuid, uuid, uuid, text, bigint, text\) TO service_role;/)
  expect(sql.match(/GRANT EXECUTE[^;]*TO authenticated;/g)).toEqual(["GRANT EXECUTE ON FUNCTION public.backbeat_receipt_void(uuid, uuid, text) TO authenticated;"])
  // Void: the session user, master or admin only.
  expect(sql).toContain("backbeat_receipt_actor_role(auth.uid(), p_workspace_id), '') NOT IN ('master', 'admin')")
})

it("STATIC: no existing payment is rewritten and nothing is deleted", () => {
  const sql = code(migration)
  expect(sql).not.toMatch(/UPDATE public\.booking_payments\b/)
  expect(sql).not.toMatch(/^\s*(?:DROP|TRUNCATE|DELETE FROM)\b/m)
  expect(sql).not.toMatch(/paid_on\s*=\s*NULL/)
  // The rollback removes the two triggers only: no table, no row.
  expect(code(rollback).match(/^\s*DROP \w+/gm)?.map(line => line.trim())).toEqual(["DROP TRIGGER", "DROP TRIGGER"])
  expect(code(rollback)).not.toMatch(/\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE/)
})

it("STATIC: types and size match between the table and the bucket; the bucket is private and deny-all", () => {
  const types = "'application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'"
  expect(migration).toContain(`mime IN (${types})`)
  expect(migration).toContain("size_bytes BETWEEN 1 AND 10485760")
  // A stored receipt always has its three observed facts (a NULL would slip through a CHECK).
  expect(migration).toContain("AND mime IS NOT NULL AND size_bytes IS NOT NULL AND sha256 IS NOT NULL")
  expect(storage.match(new RegExp(`ARRAY\\[${types.replace(/[/]/g, "\\/")}\\]`, "g"))).toHaveLength(2)
  expect(storage).toContain("VALUES ('payment-receipts', 'payment-receipts', false, 10485760,")
  expect(storage).toContain("AS RESTRICTIVE FOR ALL TO anon, authenticated")
  expect(code(storage).match(/CREATE POLICY/g)).toHaveLength(1)
  // 014 itself never creates the bucket.
  expect(code(migration)).not.toMatch(/storage\./)
})
