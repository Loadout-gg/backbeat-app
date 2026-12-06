// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Executed coverage: tests/sql/booking-contracts.sql (manual, throwaway local cluster).
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const migration = read("migrations/013_booking_contracts.sql")
const rollback = read("ops/supabase/booking-contracts/rollback.sql")
const code = (sql: string) => sql.replace(/--.*$/gm, "")

it("STATIC: 013 and its rollback need an explicit development or staging target, never production", () => {
  for (const sql of [migration, rollback]) {
    expect(sql).toContain("current_setting('backbeat.booking_contracts_target', true)")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`BOOKING_CONTRACTS_013_${refusal}`)
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
  }
})

it("STATIC: settings are written by master or admin only; contracts by active members; nobody deletes", () => {
  const sql = code(migration)
  const policies = [...sql.matchAll(/CREATE POLICY (\w+) ON public\.(\w+) FOR (\w+) TO authenticated\s+(?:USING \(public\.(\w+)\(workspace_id\)\))?\s*(?:WITH CHECK \(public\.(\w+)\(workspace_id\)\))?/g)]
    .map(match => `${match[2]}:${match[3]}:${match[4] ?? match[5]}`)
  expect(policies).toEqual([
    "workspace_legal_profiles:SELECT:backbeat_is_active_member",
    "workspace_legal_profiles:INSERT:backbeat_contract_admin",
    "workspace_legal_profiles:UPDATE:backbeat_contract_admin",
    "artist_bank_accounts:SELECT:backbeat_is_active_member",
    "artist_bank_accounts:INSERT:backbeat_contract_admin",
    "artist_bank_accounts:UPDATE:backbeat_contract_admin",
    "artist_bank_account_changes:SELECT:backbeat_is_active_member",
    "contract_templates:SELECT:backbeat_is_active_member",
    "contract_templates:INSERT:backbeat_contract_admin",
    "contract_templates:UPDATE:backbeat_contract_admin",
    "contracts:SELECT:backbeat_is_active_member",
    "contracts:INSERT:backbeat_is_active_member",
    "contracts:UPDATE:backbeat_is_active_member",
  ])
  expect(sql).not.toMatch(/FOR (?:DELETE|ALL) TO authenticated/)
  expect(sql).not.toMatch(/GRANT[^;]*\bDELETE\b/)
  expect(sql).toContain("AND m.status = 'active' AND m.role IN ('master', 'admin'));")
  // The counter and the change log take no member write.
  expect(sql).not.toMatch(/GRANT (?:INSERT|UPDATE)[^;]*(?:contract_counters|artist_bank_account_changes)/)
})

it("STATIC: a client can set neither the number nor a snapshot nor an instant on a contract", () => {
  const grants = [...code(migration).matchAll(/GRANT (INSERT|UPDATE) \(([^)]*)\)\s+ON public\.contracts TO authenticated;/g)]
    .map(match => `${match[1]}:${match[2].replace(/\s+/g, " ")}`)
  expect(grants).toEqual([
    "INSERT:id, workspace_id, booking_id, template_version, terms, parameter_overrides, bank_account_id",
    "UPDATE:status, template_version, terms, parameter_overrides, bank_account_id",
  ])
})

it("STATIC: the rollback revokes every column grant that 013 gave", () => {
  const columnGrants = (sql: string, verb: string) => [...code(sql).matchAll(new RegExp(`${verb} (INSERT|UPDATE) \\(([^)]*)\\)\\s+ON public\\.(\\w+)`, "g"))]
    .map(match => `${match[3]}:${match[1]}:${match[2].replace(/\s+/g, " ")}`).sort()
  expect(columnGrants(migration, "GRANT")).toHaveLength(8)
  expect(columnGrants(rollback, "REVOKE")).toEqual(columnGrants(migration, "GRANT"))
})

it("STATIC: deal conditions use the 009 vocabulary and bank currencies are EUR, USD, GBP", () => {
  expect(migration.match(/IN \('promoter', 'artist', 'not_needed'\)/g)).toHaveLength(2)
  expect(migration).toContain("CHECK (currency IN ('EUR', 'USD', 'GBP'))")
  expect(migration).toContain("CHECK (status IN ('draft', 'sent', 'signed', 'cancelled'))")
})

it("STATIC: neither 013 nor its rollback removes a financial record", () => {
  // No statement drops, truncates or deletes (the append-only triggers only name those events).
  expect(code(migration)).not.toMatch(/^\s*(?:DROP|TRUNCATE|DELETE FROM)\b/m)
  expect(code(rollback)).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE FROM\b|\bALTER TABLE\b/)
  // No health, birth or travel-document data is read by the contract functions.
  expect(migration).not.toMatch(/allergies|special_diet|special_needs|date_of_birth|travel_document/)
})
