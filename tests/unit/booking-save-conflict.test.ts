import { beforeEach, expect, it, vi } from "vitest"

// BF02 (Alberto, 2026-12-08, rule A: conflict without write). The fake evaluates every filter of
// a statement against the stored row, so only a version check inside the UPDATE itself protects
// the row from a write committed between the action's reads and its write.
type Row = Record<string, unknown>
const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  calls: [] as { table: string; op: string; filters: [string, string, unknown][] }[],
  // Runs once, just before the next UPDATE is evaluated: a concurrent commit.
  beforeUpdate: null as null | (() => void),
}))
function from(table: string) {
  const filters: [string, string, unknown][] = []
  let patch: Row | null = null
  const run = async () => {
    state.calls.push({ table, op: patch ? "update" : "select", filters: [...filters] })
    if (patch && state.beforeUpdate) { const hook = state.beforeUpdate; state.beforeUpdate = null; hook() }
    const rows = table === "bookings" ? state.rows : []
    const matched = rows.filter((row) => filters.every(([op, column, value]) =>
      op === "eq" ? row[column] === value : op === "neq" ? row[column] !== value : op === "is" ? row[column] === value : String(row[column]) <= String(value)))
    if (patch) for (const row of matched) Object.assign(row, patch, { updated_at: `2026-12-01T11:00:${String(state.calls.length).padStart(2, "0")}.000001+00:00` })
    return { data: matched[0] ? { ...matched[0] } : null, error: null, count: 0 }
  }
  const chain: Record<string, unknown> = {
    select: () => chain,
    update: (value: Row) => { patch = value; return chain },
    eq: (column: string, value: unknown) => { filters.push(["eq", column, value]); return chain },
    neq: (column: string, value: unknown) => { filters.push(["neq", column, value]); return chain },
    is: (column: string, value: unknown) => { filters.push(["is", column, value]); return chain },
    lte: (column: string, value: unknown) => { filters.push(["lte", column, value]); return chain },
    maybeSingle: run,
    single: run,
    // A head count (booking_payments) is awaited without a terminal call.
    then: (resolve: (value: unknown) => void) => run().then(resolve),
  }
  return chain
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from, auth: { getUser: async () => ({ data: { user: { id: "user-a" } } }) } }) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: async () => "ws-a" }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import { updateBooking } from "@/lib/actions/bookings"
import { BOOKING_SAVE_CONFLICT_MESSAGE } from "@/lib/booking-version"

const ID = "11111111-1111-4111-8111-111111111111"
// Microseconds, as PostgREST returns timestamptz: a JS Date would drop the last three digits.
const V1 = "2026-12-01T10:00:00.123456+00:00"
const CONFLICT = { success: false, error: BOOKING_SAVE_CONFLICT_MESSAGE, conflict: true }
let booking: Row
beforeEach(() => {
  booking = {
    id: ID, workspace_id: "ws-a", status: "in_progress", date: "2026-12-12", notes: null,
    fee_amount_minor: 10000, fee_currency: "EUR", commission_type: null, commission_value: null, commission_mode: null,
    updated_at: V1,
  }
  state.rows = [booking]
  state.calls = []
  state.beforeUpdate = null
})

it("BF02: the scenario: tab 2 re-denominates the booking, tab 1's fee-only save writes nothing", async () => {
  // Tab 2 (loaded at V1) moves the booking to USD with a fixed commission of USD 25.
  const tab2 = await updateBooking(ID, { fee_amount_minor: 10000, fee_currency: "USD", commission_type: "fixed", commission_value: 2500, commission_mode: "on_top" }, V1)
  expect(tab2.success).toBe(true)
  const afterTab2 = { ...booking }
  // Tab 1 (also loaded at V1) changes only the fee to 120, still showing EUR.
  expect(await updateBooking(ID, { fee_amount_minor: 12000, fee_currency: "EUR" }, V1)).toEqual(CONFLICT)
  expect(booking).toEqual(afterTab2)
  expect(booking).toMatchObject({ fee_amount_minor: 10000, fee_currency: "USD", commission_type: "fixed", commission_value: 2500 })
})

it("BF02: the version is checked in the same statement that writes, not by an earlier read", async () => {
  // A colleague commits between the action's currency pre-read and its UPDATE.
  state.beforeUpdate = () => Object.assign(booking, { fee_currency: "USD", commission_type: "fixed", commission_value: 2500, commission_mode: "on_top", updated_at: "colleague" })
  expect(await updateBooking(ID, { fee_amount_minor: 12000, fee_currency: "EUR" }, V1)).toEqual(CONFLICT)
  expect(booking).toMatchObject({ fee_amount_minor: 10000, fee_currency: "USD", commission_value: 2500, updated_at: "colleague" })
  const write = state.calls.find((call) => call.op === "update")
  expect(write?.filters).toContainEqual(["eq", "updated_at", V1])
})

it("BF02: the version string is compared untouched (never through a JS Date) and the new one is returned", async () => {
  const saved = await updateBooking(ID, { notes: "x" }, V1)
  expect(saved).toEqual({ success: true, version: booking.updated_at })
  expect(state.calls.find((call) => call.op === "update")?.filters).toContainEqual(["eq", "updated_at", V1])
  // The same instant at millisecond precision is a different version.
  booking.updated_at = V1
  expect(await updateBooking(ID, { notes: "y" }, new Date(V1).toISOString())).toEqual(CONFLICT)
  expect(booking.notes).toBe("x")
})

it.each([undefined, "", "yesterday", "2026-12-01"])("BF02: a missing or malformed version %j is a conflict, before any read or write", async (version) => {
  expect(await updateBooking(ID, { notes: "x" }, version as unknown as string)).toEqual(CONFLICT)
  expect(state.calls).toEqual([])
})

it("BF02: a booking that is gone stays not found; a completed booking keeps its own message at the current version", async () => {
  booking.workspace_id = "ws-b"
  expect(await updateBooking(ID, { notes: "x" }, V1)).toEqual({ success: false, error: "Booking not found" })
  booking.workspace_id = "ws-a"
  booking.status = "completed"
  booking.date = "2026-01-01"
  expect(await updateBooking(ID, { date: "2099-01-01" }, V1)).toEqual({ success: false, error: "A completed booking cannot be moved to a future date." })
})
