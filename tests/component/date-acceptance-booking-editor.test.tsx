// @vitest-environment jsdom
// DATE-01 in the booking editor: booking date, hold expiry and payment dates use the shared range;
// an unrelated edit (a note) on an in-range booking is not blocked.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const mocks = vi.hoisted(() => ({
  updateBooking: vi.fn(), updateBookingStatus: vi.fn(), deleteBooking: vi.fn(),
  createBookingPayment: vi.fn(), updateBookingPayment: vi.fn(), markBookingPaymentPaidToday: vi.fn(), voidBookingPayment: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: {
  onAuthStateChange: (listener: (event: string, session: { user: { id: string } }) => void) => {
    listener("INITIAL_SESSION", { user: { id: "member-a" } })
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  },
} }) }))
vi.mock("@/lib/actions/bookings", () => ({
  updateBooking: mocks.updateBooking, updateBookingStatus: mocks.updateBookingStatus, deleteBooking: mocks.deleteBooking,
}))
vi.mock("@/lib/actions/booking-payments", () => ({
  createBookingPayment: mocks.createBookingPayment, updateBookingPayment: mocks.updateBookingPayment,
  markBookingPaymentPaidToday: mocks.markBookingPaymentPaidToday, voidBookingPayment: mocks.voidBookingPayment,
}))
vi.mock("@/lib/actions/artists", () => ({ updateArtistDefaultCommission: vi.fn() }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"

const base: BookingWithArtist = {
  fee_amount_minor: 100000, fee_currency: "EUR", hold_expires_on: null,
  commission_type: null, commission_value: null, commission_mode: null, tax_note: null,
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2010-06-15", start_time: "19:00:00",
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: "Original note", status: "confirmed", created_at: "2026-01-02", updated_at: "",
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
}
const renderEditor = (overrides: Partial<BookingWithArtist> = {}) =>
  render(<EventBookingClient booking={{ ...base, ...overrides }} draftOwnerId="member-a" sameDayBookingCounts={{}} today="2026-12-11" payments={[]} />)
const save = async () => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) }) }
const alertText = () => screen.getAllByRole("alert").map(node => node.textContent).join(" | ")

beforeEach(() => {
  vi.clearAllMocks()
  for (const action of Object.values(mocks)) action.mockResolvedValue({ success: true })
  window.sessionStorage.clear()
})
afterEach(cleanup)

it("an unrelated note edit on an in-range (past) booking saves only the note", async () => {
  renderEditor()
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "New note" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { notes: "New note" }, expect.any(String))
})

it.each([["0026-12-14"], ["2612-12-14"], ["1999-12-31"], ["2101-01-01"]])("booking date %s is not written; the draft stays", async (value) => {
  renderEditor()
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Draft note" } })
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value } })
  await save()
  expect(mocks.updateBooking).not.toHaveBeenCalled()
  expect(alertText()).toContain("Enter a booking date between 2000 and 2100")
  expect((screen.getByLabelText("Booking date") as HTMLInputElement).value).toBe(value)
  expect((screen.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("Draft note")
})

it.each([["2000-01-01"], ["2100-12-31"]])("booking date boundary %s is written", async (value) => {
  renderEditor()
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { date: value }, expect.any(String))
})

it("hold expiry outside the range is not written and is named", async () => {
  renderEditor({ status: "hold" })
  fireEvent.change(screen.getByLabelText("Hold expires on (optional)"), { target: { value: "0027-01-02" } })
  await save()
  expect(mocks.updateBooking).not.toHaveBeenCalled()
  expect(alertText()).toContain("Enter a hold expiry date between 2000 and 2100")
  fireEvent.change(screen.getByLabelText("Hold expires on (optional)"), { target: { value: "2027-01-02" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { hold_expires_on: "2027-01-02" }, expect.any(String))
})

it("a payment due date outside the range is not written and is named", async () => {
  renderEditor()
  const tab = screen.getByRole("tab", { name: "Financial" })
  tab.focus()
  fireEvent.keyDown(screen.getByRole("tab", { name: "Performance" }), { key: "ArrowRight" })
  await waitFor(() => expect(screen.getByRole("tab", { name: "Financial", selected: true })).toBeTruthy())
  const panel = within(screen.getByRole("tabpanel", { name: "Financial" }))
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: "Add payment" })) })
  const form = within(panel.getByRole("group", { name: "New payment" }))
  fireEvent.change(form.getByLabelText("Payment amount (EUR)"), { target: { value: "100" } })
  fireEvent.change(form.getByLabelText("Due date (optional)"), { target: { value: "2101-01-01" } })
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: "Save new payment" })) })
  expect(mocks.createBookingPayment).not.toHaveBeenCalled()
  expect(document.getElementById("payment-form-error")!.textContent).toBe("Enter a due date between 2000 and 2100")
  fireEvent.change(form.getByLabelText("Due date (optional)"), { target: { value: "2100-12-31" } })
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: "Save new payment" })) })
  expect(mocks.createBookingPayment).toHaveBeenCalledOnce()
  expect(mocks.createBookingPayment.mock.calls[0][1]).toMatchObject({ due_on: "2100-12-31" })
})
