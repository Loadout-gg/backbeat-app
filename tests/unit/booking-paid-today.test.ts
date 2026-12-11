import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { fakeDb } from "./handoff-batch6-fake-db"

// BOOK-PAY-04: "Mark as paid today" uses the server day at the click, never the day the page rendered.
const state = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => state.client) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: vi.fn(async () => "ws-a") }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import { markBookingPaymentPaidToday, updateBookingPayment } from "@/lib/actions/booking-payments"
import { configuredCalendarDay } from "@/lib/calendar-day"

const PAYMENT = "22222222-2222-4222-8222-222222222222"
const BOOKING = "11111111-1111-4111-8111-111111111111"
let payment: Record<string, unknown>
let db: ReturnType<typeof fakeDb>
beforeEach(() => {
  payment = { id: PAYMENT, booking_id: BOOKING, workspace_id: "ws-a", paid_on: null }
  db = fakeDb({ booking_payments: [payment] })
  state.client = db.client
  vi.useFakeTimers()
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

it.each([
  // [zone, page rendered at (23:59 local), click at (00:01 local next day), expected day]
  ["Europe/Rome", "2026-12-08T22:59:00Z", "2026-12-08T23:01:00Z", "2026-12-08", "2026-12-09"],
  ["UTC", "2026-12-08T23:59:00Z", "2026-12-09T00:01:00Z", "2026-12-08", "2026-12-09"],
  [undefined, "2026-12-08T23:59:00Z", "2026-12-09T00:01:00Z", "2026-12-08", "2026-12-09"],
])("in zone %s a tab rendered at 23:59 and clicked at 00:01 records the click day", async (zone, renderedAt, clickedAt, renderDay, clickDay) => {
  vi.stubEnv("BACKBEAT_CALENDAR_TIME_ZONE", zone)
  vi.setSystemTime(new Date(renderedAt))
  expect(configuredCalendarDay()).toBe(renderDay) // what the page showed as "today"
  vi.setSystemTime(new Date(clickedAt))
  expect(await markBookingPaymentPaidToday(PAYMENT)).toEqual({ success: true })
  expect(payment.paid_on).toBe(clickDay)
})

it("does not rewrite an already recorded paid date when the command is repeated", async () => {
  vi.stubEnv("BACKBEAT_CALENDAR_TIME_ZONE", "Europe/Rome")
  vi.setSystemTime(new Date("2026-12-08T10:00:00Z"))
  expect(await markBookingPaymentPaidToday(PAYMENT)).toEqual({ success: true })
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"))
  expect(await markBookingPaymentPaidToday(PAYMENT)).toEqual({ success: true })
  expect(payment.paid_on).toBe("2026-12-08")
})

it("reports a missing or out-of-workspace payment", async () => {
  payment.workspace_id = "ws-b"
  expect(await markBookingPaymentPaidToday(PAYMENT)).toEqual({ success: false, error: "Payment not found" })
  expect(payment.paid_on).toBeNull()
})

it("keeps an explicitly chosen past paid date working through the existing update path", async () => {
  vi.setSystemTime(new Date("2026-12-09T10:00:00Z"))
  expect(await updateBookingPayment(PAYMENT, { paid_on: "2026-11-30" })).toEqual({ success: true })
  expect(payment.paid_on).toBe("2026-11-30")
})
