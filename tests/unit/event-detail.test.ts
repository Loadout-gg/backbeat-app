import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  const state = { result: { data: null as unknown, error: null as { message: string; code?: string } | null } }
  const query: Record<string, ReturnType<typeof vi.fn>> & { then?: unknown } = {}
  return { state, query, from: vi.fn(), createClient: vi.fn(), workspace: vi.fn(), revalidatePath: vi.fn() }
})
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: mocks.workspace }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
import { deleteEvent, getEvent, getEventBookingStatus, updateEvent } from "@/lib/actions/events"

const ID = "11111111-1111-4111-8111-111111111111"
const ARTIST = "22222222-2222-4222-8222-222222222222"
const PROMOTER = "33333333-3333-4333-8333-333333333333"
const V1 = "2026-12-01T10:00:00.123456+00:00"
const V2 = "2026-12-01T10:05:00.654321+00:00"
const valid = { title: "Synthetic Night", date: "2030-03-01", status: "confirmed" as const }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.state.result = { data: null, error: null }
  for (const method of ["select", "update", "delete", "eq", "is", "maybeSingle"]) mocks.query[method] = vi.fn(() => mocks.query)
  ;(mocks.query as { then: unknown }).then = (resolve: (value: unknown) => unknown) => Promise.resolve(mocks.state.result).then(resolve)
  mocks.from.mockReturnValue(mocks.query)
  mocks.createClient.mockResolvedValue({ from: mocks.from })
  mocks.workspace.mockResolvedValue("selected-workspace")
})

it("reads one event scoped to the selected workspace with explicit fields only", async () => {
  mocks.state.result = {
    data: { id: ID, title: "Synthetic Night", date: "2030-03-01", location: null, status: "confirmed", artist_id: ARTIST, promoter_id: null, workspace_id: "x", public_token: "secret", updated_at: V1 },
    error: null,
  }
  expect(await getEvent(ID)).toEqual({
    id: ID, title: "Synthetic Night", date: "2030-03-01", location: null, status: "confirmed", artist_id: ARTIST, promoter_id: null,
    booking_id: null, start_time: null, fee_amount_minor: null, fee_currency: null, updated_at: V1,
  })
  expect(mocks.from).toHaveBeenCalledWith("events")
  expect(mocks.query.select).toHaveBeenCalledWith("id,title,date,location,status,artist_id,promoter_id,booking_id,start_time,fee_amount_minor,fee_currency,updated_at")
  expect(mocks.query.eq.mock.calls).toEqual([["workspace_id", "selected-workspace"], ["id", ID]])
})

it("returns null for a malformed id without backend access, and for a missing row", async () => {
  expect(await getEvent("not-a-uuid")).toBeNull()
  expect(mocks.createClient).not.toHaveBeenCalled()
  expect(await getEvent(ID)).toBeNull()
})

it("throws a fixed message when the read fails", async () => {
  mocks.state.result = { data: null, error: { message: "private database detail" } }
  await expect(getEvent(ID)).rejects.toThrow("Unable to load the event.")
})

it("updates only the targeted event of the selected workspace with validated values", async () => {
  mocks.state.result = { data: [{ id: ID, updated_at: V2 }], error: null }
  const input = { ...valid, title: "  Synthetic Night ", location: " Rome ", artist_id: ARTIST, promoter_id: PROMOTER, workspace_id: "attacker", public_token: "x" }
  expect(await updateEvent(ID, input as never, V1)).toEqual({ success: true, version: V2 })
  expect(mocks.query.update).toHaveBeenCalledWith({
    title: "Synthetic Night", date: "2030-03-01", location: "Rome", status: "confirmed", artist_id: ARTIST, promoter_id: PROMOTER,
  })
  expect(mocks.query.eq.mock.calls).toEqual([["workspace_id", "selected-workspace"], ["id", ID], ["updated_at", V1]])
  expect(mocks.revalidatePath.mock.calls.map(call => call[0])).toEqual(["/dashboard/events", `/dashboard/events/${ID}`, "/dashboard", "/dashboard/artists"])
})

it("clears location, artist and promoter when they are blank, null or omitted", async () => {
  mocks.state.result = { data: [{ id: ID }], error: null }
  await updateEvent(ID, { ...valid, location: "  ", artist_id: null }, V1)
  expect(mocks.query.update).toHaveBeenCalledWith({
    title: "Synthetic Night", date: "2030-03-01", location: null, status: "confirmed", artist_id: null, promoter_id: null,
  })
})

it.each([
  [{ ...valid, title: "  " }, "Event title is required"],
  [{ ...valid, date: "2030-02-30" }, "Enter a valid event date"],
  [{ ...valid, date: "0000-01-01" }, "Enter a valid event date"],
  [{ ...valid, status: "completed" }, "Choose a valid status"],
  [{ title: "Synthetic Night", date: "2030-03-01" }, "Choose a valid status"],
  [{ ...valid, artist_id: "nope" }, "Choose a valid artist"],
  [{ ...valid, promoter_id: "nope" }, "Choose a valid promoter"],
])("rejects %j before any backend access", async (input, error) => {
  expect(await updateEvent(ID, input as never, V1)).toEqual({ success: false, error })
  expect(mocks.createClient).not.toHaveBeenCalled()
})

it.each([[[]], [null], [[{ id: ARTIST }]], [[{ id: ID }, { id: ID }]]])("does not report success when the update returns %j", async (data) => {
  mocks.state.result = { data, error: null }
  expect(await updateEvent(ID, valid, V1)).toEqual({ success: false, error: "Event not found." })
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("answers a reactivation of the event of a cancelled booking (BB010) with fixed copy", async () => {
  mocks.state.result = { data: null, error: { code: "BB010", message: "private database detail" } }
  const result = await updateEvent(ID, { ...valid, status: "confirmed" }, V1)
  expect(result).toEqual({
    success: false, error: "This event was cancelled with its booking and cannot be reopened. Create a new booking to rebook.",
  })
  expect(JSON.stringify(result)).not.toContain("private database detail")
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("hides the provider message on a failed update and rejects a malformed id early", async () => {
  mocks.state.result = { data: null, error: { message: "private database detail" } }
  expect(await updateEvent(ID, valid, V1)).toEqual({ success: false, error: "Unable to save the event. Please try again." })
  mocks.createClient.mockClear()
  expect(await updateEvent("not-a-uuid", valid, V1)).toEqual({ success: false, error: "Event not found." })
  expect(mocks.createClient).not.toHaveBeenCalled()
})

it("deletes only the targeted event of the selected workspace and requires it back", async () => {
  mocks.state.result = { data: [{ id: ID }], error: null }
  expect(await deleteEvent(ID)).toEqual({ success: true })
  expect(mocks.from).toHaveBeenCalledWith("events")
  expect(mocks.query.delete).toHaveBeenCalledTimes(1)
  expect(mocks.query.eq.mock.calls).toEqual([["workspace_id", "selected-workspace"], ["id", ID]])
  expect(mocks.revalidatePath.mock.calls.map(call => call[0])).toEqual(["/dashboard/events", "/dashboard", "/dashboard/artists"])
})

it.each([[[]], [null], [[{ id: ARTIST }]], [[{ id: ID }, { id: ID }]]])("does not report a delete when the database returns %j", async (data) => {
  mocks.state.result = { data, error: null }
  expect(await deleteEvent(ID)).toEqual({ success: false, error: "Event not found." })
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("hides the provider message on a failed delete and rejects a malformed id before backend access", async () => {
  mocks.state.result = { data: null, error: { message: "private database detail" } }
  expect(await deleteEvent(ID)).toEqual({ success: false, error: "Unable to delete the event. Please try again." })
  mocks.createClient.mockClear()
  expect(await deleteEvent("not-a-uuid")).toEqual({ success: false, error: "Event not found." })
  expect(mocks.createClient).not.toHaveBeenCalled()
})

const BOOKING = "44444444-4444-4444-8444-444444444444"
it("reads the booking link, start time and fee snapshot of a converted event, still without public_token", async () => {
  mocks.state.result = {
    data: { id: ID, title: "DJ Alice @ Club", date: "2030-03-01", location: "Club", status: "confirmed", artist_id: ARTIST, promoter_id: PROMOTER,
      booking_id: BOOKING, start_time: "21:30:00", fee_amount_minor: 150000, fee_currency: "EUR", public_token: "secret", workspace_id: "x" },
    error: null,
  }
  const event = await getEvent(ID)
  expect(event).toMatchObject({ booking_id: BOOKING, start_time: "21:30:00", fee_amount_minor: 150000, fee_currency: "EUR" })
  expect(event).not.toHaveProperty("public_token")
  expect(event).not.toHaveProperty("workspace_id")
  expect(mocks.query.select.mock.calls[0][0]).not.toMatch(/public_token|\*/)
})

it("writes start time and fee only when stated, and never the booking link", async () => {
  mocks.state.result = { data: [{ id: ID }], error: null }
  expect(await updateEvent(ID, { ...valid, start_time: "21:30", fee_amount_minor: 150000, fee_currency: "EUR", booking_id: BOOKING } as never, V1)).toEqual({ success: true })
  expect(mocks.query.update).toHaveBeenLastCalledWith({
    title: "Synthetic Night", date: "2030-03-01", location: null, status: "confirmed", artist_id: null, promoter_id: null,
    start_time: "21:30", fee_amount_minor: 150000, fee_currency: "EUR",
  })
  await updateEvent(ID, valid, V1)
  const untouched = mocks.query.update.mock.calls.at(-1)?.[0] as Record<string, unknown>
  for (const field of ["start_time", "fee_amount_minor", "fee_currency", "booking_id"]) expect(field in untouched).toBe(false)
})

it("clears start time and the fee pair with nulls", async () => {
  mocks.state.result = { data: [{ id: ID }], error: null }
  await updateEvent(ID, { ...valid, start_time: null, fee_amount_minor: null, fee_currency: null }, V1)
  expect(mocks.query.update).toHaveBeenLastCalledWith(expect.objectContaining({ start_time: null, fee_amount_minor: null, fee_currency: null }))
})

it.each([
  [{ ...valid, start_time: "25:00" }, "Enter a valid start time"],
  [{ ...valid, start_time: "9pm" }, "Enter a valid start time"],
  [{ ...valid, fee_amount_minor: 1000 }, "Enter both fee amount and currency, or clear both"],
  [{ ...valid, fee_currency: "EUR" }, "Enter both fee amount and currency, or clear both"],
  [{ ...valid, fee_amount_minor: null, fee_currency: "EUR" }, "Enter both fee amount and currency, or clear both"],
])("rejects the event time or fee %j before any backend access", async (input, error) => {
  expect(await updateEvent(ID, input as never, V1)).toEqual({ success: false, error })
  expect(mocks.createClient).not.toHaveBeenCalled()
})

it.each([
  { ...valid, fee_amount_minor: 10.5, fee_currency: "EUR" },
  { ...valid, fee_amount_minor: -1, fee_currency: "EUR" },
  { ...valid, fee_amount_minor: 1000000000000, fee_currency: "EUR" },
  { ...valid, fee_amount_minor: 100, fee_currency: "CHF" },
])("rejects an event fee outside the booking fee rules %j", async (input) => {
  expect((await updateEvent(ID, input as never, V1)).success).toBe(false)
  expect(mocks.createClient).not.toHaveBeenCalled()
})

// --- Owner E2E 2026-11-27: booking-linked events and 008 refusals ----------------------

/** Resolves each awaited query with the next result, in order. */
function queueResults(...results: Array<{ data: unknown; error: { message: string; code?: string } | null }>) {
  ;(mocks.query as { then: unknown }).then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve(results.shift() ?? { data: null, error: null }).then(resolve)
}

it.each([
  ["BB008", "An event can be created only from a confirmed or completed booking."],
  ["BB009", "This booking has an event and was cancelled, so it cannot be reopened. Create a new booking to rebook."],
  ["BB010", "This event was cancelled with its booking and cannot be reopened. Create a new booking to rebook."],
  ["BB011", "This booking has an event, so it cannot be deleted. Cancel the booking instead; its event is cancelled with it."],
])("updateEvent answers %s with fixed copy, never the provider message", async (code, copy) => {
  mocks.state.result = { data: null, error: { code, message: "private database detail" } }
  const result = await updateEvent(ID, valid, V1)
  expect(result).toEqual({ success: false, error: copy })
  expect(JSON.stringify(result)).not.toContain("private database detail")
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("deleteEvent deletes only an event without a booking link (filtered in the same statement)", async () => {
  mocks.state.result = { data: [{ id: ID }], error: null }
  expect(await deleteEvent(ID)).toEqual({ success: true })
  expect(mocks.query.is).toHaveBeenCalledExactlyOnceWith("booking_id", null)
})

it("deleteEvent refuses an event created from a booking with fixed copy and revalidates nothing", async () => {
  queueResults({ data: [], error: null }, { data: { id: ID, booking_id: BOOKING }, error: null })
  expect(await deleteEvent(ID)).toEqual({
    success: false,
    error: "This event was created from a booking, so it cannot be deleted. Cancel the booking instead; the event is cancelled with it and kept as history.",
  })
  expect(mocks.query.select.mock.calls).toEqual([["id"], ["id,booking_id"]])
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it.each([
  ["a missing event", { data: null, error: null }, "Event not found."],
  ["an unlinked event that vanished", { data: { id: ID, booking_id: null }, error: null }, "Event not found."],
  ["a failed follow-up read", { data: null, error: { message: "private database detail" } }, "Unable to delete the event. Please try again."],
] as const)("deleteEvent with nothing deleted and %s answers honestly", async (_label, read, copy) => {
  queueResults({ data: [], error: null }, read)
  expect(await deleteEvent(ID)).toEqual({ success: false, error: copy })
})

it("getEventBookingStatus reads one booking of the selected workspace, status only", async () => {
  mocks.state.result = { data: { id: BOOKING, status: "cancelled", notes: "private" }, error: null }
  expect(await getEventBookingStatus(BOOKING)).toBe("cancelled")
  expect(mocks.from).toHaveBeenCalledWith("bookings")
  expect(mocks.query.select).toHaveBeenCalledWith("id,status")
  expect(mocks.query.eq.mock.calls).toEqual([["workspace_id", "selected-workspace"], ["id", BOOKING]])
})

it("getEventBookingStatus: null for a malformed id (no backend) or a missing/foreign row; throws a fixed message on error", async () => {
  expect(await getEventBookingStatus("nope")).toBeNull()
  expect(mocks.createClient).not.toHaveBeenCalled()
  mocks.state.result = { data: null, error: null }
  expect(await getEventBookingStatus(BOOKING)).toBeNull()
  mocks.state.result = { data: { id: ID, status: "cancelled" }, error: null }
  expect(await getEventBookingStatus(BOOKING)).toBeNull()
  mocks.state.result = { data: null, error: { message: "private database detail" } }
  await expect(getEventBookingStatus(BOOKING)).rejects.toThrow("Unable to load the booking of this event.")
})
