import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ getUser: vi.fn(), workspace: vi.fn(), rpc: vi.fn(), from: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: m.getUser }, rpc: m.rpc, from: m.from }) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: m.workspace }))

import {
  BANK_ACCOUNT_FIELDS, LEGAL_PROFILE_BANK_FIELDS, LEGAL_PROFILE_FIELDS, bankAccountSchema, changedBankFields, formatBankCode,
  legalProfileDraft, legalProfileSchema,
} from "@/lib/contract-settings"
import {
  createArtistBankAccount, getArtistBankAccounts, getLegalProfile, saveLegalProfile, setArtistBankAccountArchived, updateArtistBankAccount,
} from "@/lib/actions/contract-settings"
import { readFileSync } from "node:fs"

const artist = "11111111-1111-4111-8111-111111111111"
const account = "22222222-2222-4222-8222-222222222222"
const profile = { ...legalProfileDraft(null), legal_name: " Agency TEST S.L. ", contract_prefix: "radar" }
const bank = { label: "", holder: " Tester ", bank_name: "", bank_address: "", iban: "it60 x054 2811 1010 0000 0123 456", account_number: "", routing_code: "", bic: " abcdit22 ", notes: "", currency: "EUR" }

/** Chainable PostgREST stand-in: every method returns the chain; awaiting it yields `result`. */
function chain(result: unknown) {
  const calls: [string, unknown[]][] = []
  const proxy: Record<string, unknown> = new Proxy({}, {
    get: (_target, name: string) => name === "then"
      ? (resolve: (value: unknown) => unknown) => resolve(result)
      : name === "calls" ? calls
      : (...args: unknown[]) => { calls.push([name, args]); return proxy },
  })
  return proxy as Record<string, (...args: unknown[]) => unknown> & { calls: [string, unknown[]][] }
}

beforeEach(() => {
  m.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null })
  m.workspace.mockResolvedValue("ws-1")
  m.rpc.mockResolvedValue({ data: true, error: null })
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); for (const mock of Object.values(m)) mock.mockReset() })

it("field limits mirror the CHECK constraints of migration 013", () => {
  const sql = readFileSync("migrations/013_booking_contracts.sql", "utf8")
  const limits = (table: string) => {
    const body = sql.slice(sql.indexOf(`CREATE TABLE public.${table}`))
    return body.slice(0, body.indexOf("\n);"))
  }
  const profileSql = limits("workspace_legal_profiles")
  for (const field of [...LEGAL_PROFILE_FIELDS, ...LEGAL_PROFILE_BANK_FIELDS]) {
    if (field.key === "contract_prefix") expect(profileSql).toContain("'^[A-Z0-9]{2,12}$'")
    else expect(profileSql, field.key).toMatch(new RegExp(`char_length\\(${field.key}\\)[^\\n]*\\b${field.max}\\b`))
  }
  const accountSql = limits("artist_bank_accounts")
  for (const field of BANK_ACCOUNT_FIELDS) expect(accountSql, field.key).toMatch(new RegExp(`char_length\\(${field.key}\\)[^\\n]*\\b${field.max}\\b`))
  expect(accountSql).toContain("currency IN ('EUR', 'USD', 'GBP')")
  expect(accountSql).toContain("iban IS NOT NULL OR account_number IS NOT NULL")
})

it("normalizes the legal profile: trimmed text, blank as null, codes compact and upper-case", () => {
  expect(legalProfileSchema.parse({ ...profile, contract_prefix: "RADAR", bank_iban: "es91 2100 0418 4502 0005 1332", contact_email: " legal@example.test " }))
    .toMatchObject({ legal_name: "Agency TEST S.L.", contract_prefix: "RADAR", trading_name: null, bank_iban: "ES9121000418450200051332", contact_email: "legal@example.test" })
  for (const bad of [
    { legal_name: "  " }, { legal_name: "x".repeat(201) }, { contract_prefix: "R" }, { contract_prefix: "RADAR-MGMT" }, { contract_prefix: "x".repeat(13) },
    { contact_email: "not-an-email" }, { vat_id: "x".repeat(51) }, { bank_bic: "x".repeat(12) }, { address: "x".repeat(501) }, { unknown: "x" },
  ]) expect(legalProfileSchema.safeParse({ ...profile, contract_prefix: "RADAR", ...bad }).success, JSON.stringify(bad)).toBe(false)
})

it("a bank account needs a holder, a listed currency and an IBAN or account number", () => {
  expect(bankAccountSchema.parse(bank)).toEqual({
    label: null, holder: "Tester", bank_name: null, bank_address: null, iban: "IT60X0542811101000000123456", account_number: null,
    routing_code: null, bic: "ABCDIT22", notes: null, currency: "EUR",
  })
  expect(bankAccountSchema.safeParse({ ...bank, iban: "", account_number: "12345678" }).success).toBe(true)
  for (const bad of [{ iban: "  " }, { holder: "" }, { currency: "JPY" }, { iban: "x".repeat(35) }, { notes: "x".repeat(1001) }, { archived_at: "2026-01-01" }]) {
    expect(bankAccountSchema.safeParse({ ...bank, ...bad }).success, JSON.stringify(bad)).toBe(false)
  }
  expect(formatBankCode("IT60X0542811101000000123456")).toBe("IT60 X054 2811 1010 0000 0123 456")
  expect(changedBankFields({ iban: "A", holder: "T", bic: null, updated_at: "1" }, { iban: "B", holder: "T", bic: "X", updated_at: "2" })).toEqual(["IBAN", "BIC / SWIFT"])
})

it("reports the feature as unavailable while migration 013 is not applied, and failures as failures", async () => {
  m.from.mockReturnValue(chain({ data: null, error: { code: "PGRST205" } }))
  expect(await getLegalProfile()).toEqual({ available: false })
  expect(await getArtistBankAccounts(artist)).toEqual({ available: false })
  m.from.mockReturnValue(chain({ data: null, error: { code: "57014", message: "PRIVATE" } }))
  await expect(getLegalProfile()).rejects.toThrow("Unable to load. Please try again.")
  await expect(getArtistBankAccounts(artist)).rejects.toThrow("Unable to load. Please try again.")
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("PRIVATE")
  m.getUser.mockResolvedValue({ data: { user: null }, error: null })
  await expect(getLegalProfile()).rejects.toThrow("Not authenticated")
})

it("reads explicit columns and returns the change log as field names, never values", async () => {
  const accounts = chain({ data: [{ id: account, currency: "EUR", holder: "Tester", iban: "IT60X", archived_at: null, updated_at: "t1" }], error: null })
  const log = chain({ data: [
    { id: 7, account_id: account, action: "update", at: "2026-12-06T10:00:00Z", before: { iban: "SECRET-OLD", holder: "T" }, after: { iban: "SECRET-NEW", holder: "T" } },
    { id: 6, account_id: account, action: "insert", at: "2026-12-05T10:00:00Z", before: null, after: { iban: "SECRET-OLD" } },
  ], error: null })
  m.from.mockImplementation((table: string) => table === "artist_bank_accounts" ? accounts : log)
  m.rpc.mockResolvedValue({ data: false, error: null })
  const state = await getArtistBankAccounts(artist)
  expect(state).toMatchObject({ available: true, canEdit: false, changes: [
    { id: "7", account_id: account, action: "update", fields: ["IBAN"] }, { id: "6", action: "insert", fields: [] },
  ] })
  expect(JSON.stringify(state)).not.toContain("SECRET")
  expect(accounts.calls.find(call => call[0] === "select")?.[1]).toEqual(["id,currency,label,holder,bank_name,bank_address,iban,account_number,routing_code,bic,notes,archived_at,updated_at"])
  expect(accounts.calls).toContainEqual(["eq", ["workspace_id", "ws-1"]])
  expect(accounts.calls).toContainEqual(["eq", ["artist_id", artist]])
  expect(m.rpc).toHaveBeenCalledWith("backbeat_contract_admin", { target_workspace: "ws-1" })
})

it("creates the legal profile once, then updates it only if unchanged since it was loaded", async () => {
  const write = chain({ data: [{ workspace_id: "ws-1" }], error: null })
  m.from.mockReturnValue(write)
  const input = legalProfileSchema.parse({ ...profile, contract_prefix: "RADAR" }) as never
  expect(await saveLegalProfile(input, null)).toEqual({ success: true })
  expect(write.calls[0]).toEqual(["insert", [expect.objectContaining({ workspace_id: "ws-1", legal_name: "Agency TEST S.L.", contract_prefix: "RADAR" })]])
  const update = chain({ data: [], error: null })
  m.from.mockReturnValue(update)
  expect(await saveLegalProfile(input, "2026-12-06T10:00:00+00:00")).toEqual({ success: false, error: "This was changed in the meantime. Reload the page and try again." })
  expect(update.calls).toContainEqual(["eq", ["updated_at", "2026-12-06T10:00:00+00:00"]])
  expect(update.calls[0][1][0]).not.toHaveProperty("workspace_id")
  // No row back and the database says the user is not a master or admin.
  m.rpc.mockResolvedValue({ data: false, error: null })
  expect(await saveLegalProfile(input, "t")).toEqual({ success: false, error: "Only a workspace master or admin can change this." })
  m.from.mockReturnValue(chain({ data: null, error: { code: "42501" } }))
  expect(await saveLegalProfile(input, null)).toEqual({ success: false, error: "Only a workspace master or admin can change this." })
  expect(await saveLegalProfile({ ...input as object, contract_prefix: "r" } as never, null)).toMatchObject({ success: false })
})

it("bank account writes are scoped to workspace, artist and account, and never delete", async () => {
  const insert = chain({ data: [{ id: account }], error: null })
  m.from.mockReturnValue(insert)
  expect(await createArtistBankAccount(artist, bank as never)).toEqual({ success: true })
  expect(insert.calls[0]).toEqual(["insert", [expect.objectContaining({ workspace_id: "ws-1", artist_id: artist, iban: "IT60X0542811101000000123456", holder: "Tester" })]])
  const update = chain({ data: [{ id: account }], error: null })
  m.from.mockReturnValue(update)
  expect(await updateArtistBankAccount(artist, account, bank as never, "t1")).toEqual({ success: true })
  for (const filter of [["workspace_id", "ws-1"], ["artist_id", artist], ["id", account], ["updated_at", "t1"]]) expect(update.calls).toContainEqual(["eq", filter])
  const archive = chain({ data: [{ id: account }], error: null })
  m.from.mockReturnValue(archive)
  expect(await setArtistBankAccountArchived(artist, account, true)).toEqual({ success: true })
  expect(archive.calls[0]).toEqual(["update", [{ archived_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) }]])
  expect(archive.calls).toContainEqual(["is", ["archived_at", null]])
  const restore = chain({ data: [{ id: account }], error: null })
  m.from.mockReturnValue(restore)
  expect(await setArtistBankAccountArchived(artist, account, false)).toEqual({ success: true })
  expect(restore.calls[0]).toEqual(["update", [{ archived_at: null }]])
  expect(await createArtistBankAccount("nope", bank as never)).toEqual({ success: false, error: "Artist not found" })
  expect(await createArtistBankAccount(artist, { ...bank, iban: "" } as never)).toEqual({ success: false, error: "Enter an IBAN or an account number" })
  const source = readFileSync("lib/actions/contract-settings.ts", "utf8")
  expect(source).not.toMatch(/\.delete\(|privileged|service_role/i)
  expect(source.match(/console\.error\(/g)?.every(Boolean)).toBe(true)
  expect(source).not.toMatch(/console\.error\([^)]*(input|values|data\b)/)
})
