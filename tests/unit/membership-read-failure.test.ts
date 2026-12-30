import { afterEach, beforeEach, expect, it, vi } from "vitest"

// F50 (b): a payment save and a receipt void over the real getCurrentWorkspaceId. Only the
// membership read fails; any other table, or the void function, would be recorded here.
const m = vi.hoisted(() => ({
  membership: null as unknown, tables: [] as string[], rpc: vi.fn(), revalidatePath: vi.fn(),
}))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: { id: "user-a" } }, error: null }) },
  rpc: m.rpc,
  from: (table: string) => {
    m.tables.push(table)
    const query = {
      select: () => query, eq: () => query,
      single: async () => table === "onboarding_status" ? { data: { workspace_id: "workspace-a" }, error: null }
        : table === "workspace_members" ? m.membership : Promise.reject(new Error(`Unexpected table: ${table}`)),
    }
    return query
  },
}) }))
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }))
import { createBookingPayment } from "@/lib/actions/booking-payments"
import { voidPaymentReceipt } from "@/lib/actions/booking-payment-receipts"

const BOOKING = "11111111-1111-4111-8111-111111111111"
const RECORD = "22222222-2222-4222-8222-222222222222"
const saves = [
  ["payment save", () => createBookingPayment(BOOKING, { kind: "deposit", amount_minor: 30000, currency: "EUR" }, RECORD)],
  ["receipt void", () => voidPaymentReceipt(BOOKING, RECORD, "wrong file")],
] as const
const nothingWritten = () => {
  expect(m.tables).toEqual(["onboarding_status", "workspace_members"])
  expect(m.rpc).not.toHaveBeenCalled()
  expect(m.revalidatePath).not.toHaveBeenCalled()
}

let logged: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  vi.stubEnv("PAYMENT_RECEIPTS_ENABLED", "true")
  m.tables = []
  m.rpc.mockReset(); m.revalidatePath.mockReset()
  logged = vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

it.each(saves)("F50 %s: a failed membership read returns the workspace error and nothing is written", async (_name, save) => {
  m.membership = { data: null, error: { code: "08006", message: "PRIVATE_PROVIDER_DETAIL" } }
  await expect(save()).resolves.toEqual({ success: false, error: "Unable to load your workspace. Please try again." })
  nothingWritten()
  expect(JSON.stringify(logged.mock.calls)).not.toContain("PRIVATE_PROVIDER_DETAIL")
})
it.each(saves)("F50 %s: no active membership still rejects as a refusal and nothing is written", async (_name, save) => {
  m.membership = { data: null, error: { code: "PGRST116", message: "no rows" } }
  await expect(save()).rejects.toThrow("No active workspace membership")
  nothingWritten()
})
