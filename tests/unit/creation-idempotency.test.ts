import { beforeEach, expect, it, vi } from "vitest"

// BOOK-CRE-01 (Alberto, 2026-12-11): one client id per creation intent, reused on retry. The fake
// holds rows of every workspace and, like Postgres, refuses a second row with the same id (23505)
// whoever owns the first; reads are scoped by the filters the action sends.
type Row = Record<string, unknown>
const state = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }))
function from(table: string) {
  const filters: [string, string, unknown][] = []
  let inserted: Row | null = null
  const run = async () => {
    const rows = (state.tables[table] ??= [])
    if (inserted) {
      if (rows.some((row) => row.id === inserted!.id)) {
        return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${table}_pkey"` } }
      }
      const row = { ...inserted }
      rows.push(row)
      return { data: { ...row }, error: null }
    }
    const matched = rows.filter((row) => filters.every(([op, column, value]) =>
      op === "is" ? (row[column] ?? null) === value : row[column] === value))
    return { data: matched[0] ? { ...matched[0] } : null, error: null }
  }
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: (value: Row) => { inserted = value; return chain },
    eq: (column: string, value: unknown) => { filters.push(["eq", column, value]); return chain },
    is: (column: string, value: unknown) => { filters.push(["is", column, value]); return chain },
    maybeSingle: run,
    single: run,
  }
  return chain
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from, auth: { getUser: async () => ({ data: { user: { id: "user-a" } } }) } }) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: async () => "ws-a" }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import { createBooking } from "@/lib/actions/bookings"
import { createEvent } from "@/lib/actions/events"

const ARTIST = "22222222-2222-4222-8222-222222222222"
const KEY = "33333333-3333-4333-8333-333333333333"
const OTHER_KEY = "44444444-4444-4444-8444-444444444444"
const input = { artistId: ARTIST, date: "2027-03-01", startTime: "21:00", durationMinutes: 90, notes: "Main room" }
const eventInput = { title: "Moon Night", date: "2027-03-02", location: "Hall" }
beforeEach(() => {
  state.tables = { artists: [{ id: ARTIST, workspace_id: "ws-a" }], bookings: [], events: [] }
  vi.spyOn(console, "error").mockImplementation(() => {})
})

it("BOOK-CRE-01: a booking is created with the intent's id; the retry of a landed attempt returns that same booking", async () => {
  const first = await createBooking(input, KEY)
  expect(first).toMatchObject({ success: true, booking: { id: KEY, artist_id: ARTIST, date: "2027-03-01" } })
  // The answer was lost; the dialog repeats the same intent with the same key.
  const retry = await createBooking(input, KEY)
  expect(retry).toEqual({ success: true, booking: { id: KEY, artist_id: ARTIST, date: "2027-03-01" } })
  expect(state.tables.bookings).toHaveLength(1)
})

it("BOOK-CRE-01: a new intent with identical details is a second booking", async () => {
  await createBooking(input, KEY)
  expect((await createBooking(input, OTHER_KEY)).booking?.id).toBe(OTHER_KEY)
  expect(state.tables.bookings.map((row) => row.id)).toEqual([KEY, OTHER_KEY])
})

it("BOOK-CRE-01: an id held by a booking this user cannot read gets the generic error, revealing nothing", async () => {
  state.tables.bookings.push({ id: KEY, workspace_id: "ws-b", artist_id: "x", date: "2027-03-01" })
  const result = await createBooking(input, KEY)
  expect(result).toEqual({ success: false, error: "Unable to create booking. Please try again." })
  expect(JSON.stringify(result)).not.toMatch(/exist|duplicate|already|23505/i)
  expect(state.tables.bookings).toHaveLength(1)
})

it("BOOK-CRE-01: the same key with other details is not adopted as this booking", async () => {
  await createBooking(input, KEY)
  expect(await createBooking({ ...input, date: "2027-03-05" }, KEY)).toEqual({
    success: false, error: "A booking from this form was already saved with different details. Check Bookings before saving again.",
  })
  expect(state.tables.bookings).toHaveLength(1)
})

it.each([undefined, "", "not-a-uuid"])("BOOK-CRE-01: a booking without a valid intent id %j is not created", async (key) => {
  expect((await createBooking(input, key as unknown as string)).success).toBe(false)
  expect(state.tables.bookings).toHaveLength(0)
})

it("BOOK-CRE-01: a standalone event is created with the intent's id; a repeated submit returns the same event", async () => {
  expect(await createEvent(eventInput, KEY)).toEqual({ success: true, eventId: KEY })
  expect(await createEvent(eventInput, KEY)).toEqual({ success: true, eventId: KEY })
  expect(state.tables.events).toHaveLength(1)
  expect((await createEvent(eventInput, OTHER_KEY)).eventId).toBe(OTHER_KEY)
  expect(state.tables.events).toHaveLength(2)
})

it.each([
  ["another workspace", { workspace_id: "ws-b", booking_id: null }],
  ["a booking's event", { workspace_id: "ws-a", booking_id: "55555555-5555-4555-8555-555555555555" }],
  ["other details", { workspace_id: "ws-a", booking_id: null, title: "Other" }],
])("BOOK-CRE-01: an event id held by %s gets the generic error, revealing nothing", async (_label, held) => {
  state.tables.events.push({ id: KEY, title: "Moon Night", date: "2027-03-02", location: "Hall", status: "in_progress", artist_id: null, promoter_id: null, ...held })
  const result = await createEvent(eventInput, KEY)
  expect(result).toEqual({ success: false, error: "Unable to create event. Please try again." })
  expect(JSON.stringify(result)).not.toMatch(/exist|duplicate|already|23505|pkey/i)
  expect(state.tables.events).toHaveLength(1)
})
