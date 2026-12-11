import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { fakeDb } from "./handoff-batch6-fake-db"

// BOOK-STATE-07: the edit path and the completion guard use the same day (configured calendar,
// UTC when unset). A completed booking never moves to a future date and never leaves completed.
const state = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => state.client) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: vi.fn(async () => "ws-a") }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import { updateBooking as updateBookingAt, updateBookingStatus } from "@/lib/actions/bookings"
// BF02: the version of the copy the draft was loaded from, sent back untouched.
const SEEN_VERSION = "2026-12-01T10:00:00.123456+00:00"
// Like the editor: each confirmed save moves the draft to the version it returned.
let seenVersion = SEEN_VERSION
const updateBooking = async (bookingId: string, patch: Parameters<typeof updateBookingAt>[1]) => {
  const { version, ...result } = await updateBookingAt(bookingId, patch, seenVersion)
  if (version) seenVersion = version
  return result
}

const ID = "11111111-1111-4111-8111-111111111111"
const FUTURE = "A completed booking cannot be moved to a future date."
let booking: Record<string, unknown>
const reset = (status: string, date = "2026-12-01") => {
  booking = { id: ID, workspace_id: "ws-a", status, date, notes: null, updated_at: SEEN_VERSION }
  seenVersion = SEEN_VERSION
  state.client = fakeDb({ bookings: [booking] }).client
}
beforeEach(() => {
  reset("completed")
  vi.useFakeTimers()
  // 23:30 UTC on 8 December = 00:30 on 9 December in Rome.
  vi.setSystemTime(new Date("2026-12-08T23:30:00Z"))
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

it.each([["UTC"], [undefined]])("zone %s: a completed booking cannot be moved to tomorrow (the database backstop allows it)", async (zone) => {
  vi.stubEnv("BACKBEAT_CALENDAR_TIME_ZONE", zone)
  expect(await updateBooking(ID, { date: "2026-12-09" })).toEqual({ success: false, error: FUTURE })
  expect(booking).toMatchObject({ status: "completed", date: "2026-12-01" })
  // The completion guard refuses the same day for a confirmed booking.
  reset("confirmed", "2026-12-09")
  expect((await updateBookingStatus(ID, "completed", "confirmed")).success).toBe(false)
  expect(booking.status).toBe("confirmed")
})

it("configured zone ahead of UTC: today in that calendar is allowed by both paths, the next day by neither", async () => {
  vi.stubEnv("BACKBEAT_CALENDAR_TIME_ZONE", "Europe/Rome")
  expect(await updateBooking(ID, { date: "2026-12-09" })).toEqual({ success: true })
  expect(await updateBooking(ID, { date: "2026-12-10" })).toEqual({ success: false, error: FUTURE })
  expect(booking).toMatchObject({ status: "completed", date: "2026-12-09" })
  reset("confirmed", "2026-12-09")
  expect(await updateBookingStatus(ID, "completed", "confirmed")).toEqual({ success: true })
  reset("confirmed", "2026-12-10")
  expect((await updateBookingStatus(ID, "completed", "confirmed")).success).toBe(false)
})

it("keeps past dates and note-only edits valid for a completed booking, and never changes its status", async () => {
  vi.stubEnv("BACKBEAT_CALENDAR_TIME_ZONE", "UTC")
  expect(await updateBooking(ID, { date: "2026-11-20" })).toEqual({ success: true })
  expect(await updateBooking(ID, { date: "2026-12-08" })).toEqual({ success: true })
  expect(await updateBooking(ID, { notes: "Paid in cash" })).toEqual({ success: true })
  expect(booking).toMatchObject({ status: "completed", date: "2026-12-08", notes: "Paid in cash" })
})

it.each(["confirmed", "in_progress", "hold", "option", "cancelled"])("keeps a future date valid for a %s booking", async (status) => {
  vi.stubEnv("BACKBEAT_CALENDAR_TIME_ZONE", "UTC")
  reset(status)
  expect(await updateBooking(ID, { date: "2027-03-01" })).toEqual({ success: true })
  expect(booking).toMatchObject({ status, date: "2027-03-01" })
})

it("still reports a missing or out-of-workspace booking on a future date", async () => {
  booking.workspace_id = "ws-b"
  expect(await updateBooking(ID, { date: "2027-03-01" })).toEqual({ success: false, error: "Booking not found" })
})
