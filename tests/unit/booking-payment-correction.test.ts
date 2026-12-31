// BF01 (migration 015): a correction carries the original's updated_at as a version token and
// the database refuses it when the original changed. These tests drive the real Supabase client
// over a synthetic transport, so the token is checked on the wire: the exact string, never a Date.
// They do not execute PostgreSQL: the trigger itself is covered by tests/sql/payment-correction.sql.
import { createClient as supabaseClient } from "@supabase/supabase-js"
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ server: vi.fn(), workspace: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.server }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: mocks.workspace }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
import { createBookingPayment } from "@/lib/actions/booking-payments"
import { PAYMENT_CHANGED_ELSEWHERE_MESSAGE } from "@/lib/booking-finance"

const BOOKING = "11111111-1111-4111-8111-111111111111"
const WORKSPACE = "22222222-2222-4222-8222-222222222222"
const ORIGINAL = "33333333-3333-4333-8333-333333333333"
const KEY = "44444444-4444-4444-8444-444444444444"
const ORIGIN = "https://backbeat.invalid"
// As PostgREST returns a timestamptz: offset and six fractional digits. A JS Date keeps three.
const VERSION = "2026-12-11T12:39:41.123456+00:00"
const LATER = "2026-12-11T12:41:02.000001+00:00"
const input = { kind: "deposit", currency: "EUR", amount_minor: 15000, note: "bank ref 42" } as const
const CONFLICT = { success: false, error: PAYMENT_CHANGED_ELSEWHERE_MESSAGE, conflict: true }
const UNCONFIRMED = { success: false, error: "Unable to confirm this payment. Check the booking before starting another payment." }

/** A booking_payments table behind PostgREST, with the 015 trigger's outcomes for one original. */
function backend(originalVersion: string) {
  const state = {
    originalVersion, corrected: false, rows: new Map<string, Record<string, unknown>>(),
    posts: [] as Record<string, unknown>[], versionFilters: [] as string[], rawQueries: [] as string[], loseNextResponse: false,
  }
  const fetch: typeof globalThis.fetch = async (request, init) => {
    const url = new URL(String(request))
    const method = init?.method
    if (url.pathname === "/rest/v1/bookings" && method === "GET") return Response.json([{ id: BOOKING }])
    if (url.pathname === "/rest/v1/booking_payments" && method === "POST" && typeof init?.body === "string") {
      const row = JSON.parse(init.body) as Record<string, unknown>
      state.posts.push(row)
      // Trigger order of 015: a closed original first (BB007), then the version (BB060).
      if (state.corrected) return Response.json({ code: "BB007", message: "BOOKING_PAYMENT_CORRECTION_INVALID" }, { status: 400 })
      if (row.replaces_version !== state.originalVersion) return Response.json({ code: "BB060", message: "BOOKING_PAYMENT_CORRECTION_CONFLICT" }, { status: 400 })
      state.rows.set(row.id as string, row)
      state.corrected = true
      if (state.loseNextResponse) { state.loseNextResponse = false; throw new Error("Synthetic transport loss after commit") }
      return Response.json({ id: row.id }, { status: 201, headers: { "content-type": new Headers(init.headers).get("accept")! } })
    }
    if (url.pathname === "/rest/v1/booking_payments" && method === "GET") {
      state.rawQueries.push(url.search)
      const row = state.rows.get(url.searchParams.get("id")!.replace("eq.", ""))
      const version = url.searchParams.get("replaces_version")
      if (version !== null) {
        state.versionFilters.push(version)
        return Response.json(row && `eq.${row.replaces_version}` === version ? [{ id: row.id }] : [])
      }
      if (!row) return Response.json([])
      const { kind, amount_minor, currency, due_on, paid_on, note, method, payee, replaces_payment_id } = row
      return Response.json([{ kind, amount_minor, currency, due_on, paid_on, note, method, payee, replaces_payment_id }])
    }
    throw new Error(`Unexpected synthetic request: ${method} ${url}`)
  }
  const client = supabaseClient(ORIGIN, "synthetic-fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch },
  })
  mocks.server.mockResolvedValue({ from: client.from.bind(client), auth: { getUser: async () => ({ data: { user: { id: "fixture" } } }) } })
  return state
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.workspace.mockResolvedValue(WORKSPACE)
  vi.spyOn(console, "error").mockImplementation(() => {})
})

it("sends the original's updated_at with the correction, as the untouched string", async () => {
  const db = backend(VERSION)
  expect(await createBookingPayment(BOOKING, input, KEY, ORIGINAL, VERSION)).toEqual({ success: true })
  expect(db.posts).toEqual([{
    ...input, due_on: null, paid_on: null, method: null, payee: null, replaces_payment_id: ORIGINAL, replaces_version: VERSION,
    id: KEY, workspace_id: WORKSPACE, booking_id: BOOKING,
  }])
  // Not what a Date round trip would produce.
  expect(db.posts[0].replaces_version).not.toBe(new Date(VERSION).toISOString())
  expect(mocks.revalidatePath).toHaveBeenCalled()
})

it("returns a distinct conflict and writes nothing when the original changed after the correction was opened", async () => {
  const db = backend(LATER) // e.g. marked as paid in another tab
  expect(await createBookingPayment(BOOKING, input, KEY, ORIGINAL, VERSION)).toEqual(CONFLICT)
  expect(db.rows.size).toBe(0)
  expect(db.rawQueries).toEqual([]) // a conflict is not treated as a replay
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("refuses a correction without a usable version before any backend access (fail closed)", async () => {
  const db = backend(VERSION)
  expect(await createBookingPayment(BOOKING, input, KEY, ORIGINAL)).toEqual(CONFLICT)
  for (const bad of ["", "yesterday", "2026-12-11 12:39:41", "2026-12-11T12:39:41.123456", "2026-12-11T12:39:41.1234567+00:00", 1765456781123 as unknown as string]) {
    expect(await createBookingPayment(BOOKING, input, KEY, ORIGINAL, bad)).toEqual(CONFLICT)
  }
  // A plain payment has no version.
  expect(await createBookingPayment(BOOKING, input, KEY, undefined, VERSION)).toEqual({ success: false, error: "Invalid payment ID" })
  expect(db.posts).toEqual([])
  expect(mocks.server).not.toHaveBeenCalled()
})

it("lost response: Retry recognises the saved correction, adds no duplicate and never says nothing was saved", async () => {
  const db = backend(VERSION)
  db.loseNextResponse = true
  // First send commits; its response is lost. The outcome is unknown: reported as not saved
  // yet (the draft stays for a retry), and not as a conflict.
  const first = await createBookingPayment(BOOKING, input, KEY, ORIGINAL, VERSION)
  expect(first).toEqual({ success: false, error: "Unable to save the payment. Please try again." })
  expect(db.rows.size).toBe(1)
  // Second send: same key, same token string. The original is now corrected, so its version moved.
  db.originalVersion = LATER
  const retry = await createBookingPayment(BOOKING, input, KEY, ORIGINAL, VERSION)
  expect(retry).toEqual({ success: true })
  expect(retry).not.toHaveProperty("conflict")
  expect(db.rows.size).toBe(1)
  expect(db.posts).toHaveLength(2)
  expect(db.posts[1]).toEqual(db.posts[0])
  // The database compared the token: the filter value is the exact string, "+" percent-encoded.
  expect(db.versionFilters).toEqual([`eq.${VERSION}`])
  expect(db.rawQueries.at(-1)).toContain("replaces_version=eq.2026-12-11T12%3A39%3A41.123456%2B00%3A00")
  expect(mocks.revalidatePath).toHaveBeenCalled()
})

it("does not adopt a saved correction for a retry opened at another version or with other details", async () => {
  const db = backend(VERSION)
  expect(await createBookingPayment(BOOKING, input, KEY, ORIGINAL, VERSION)).toEqual({ success: true })
  vi.clearAllMocks()
  mocks.workspace.mockResolvedValue(WORKSPACE)
  backendKeep(db)
  expect(await createBookingPayment(BOOKING, input, KEY, ORIGINAL, LATER)).toEqual(UNCONFIRMED)
  expect(await createBookingPayment(BOOKING, { ...input, note: "edited" }, KEY, ORIGINAL, VERSION)).toEqual(UNCONFIRMED)
  expect(db.rows.size).toBe(1)
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

/** Re-attaches the same synthetic backend after vi.clearAllMocks(). */
function backendKeep(db: ReturnType<typeof backend>) {
  const fresh = backend(db.originalVersion)
  fresh.corrected = db.corrected
  for (const [id, row] of db.rows) fresh.rows.set(id, row)
  db.rows = fresh.rows
}
