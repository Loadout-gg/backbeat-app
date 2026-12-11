// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
const mocks = vi.hoisted(() => ({ updateBooking: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking: mocks.updateBooking, updateBookingStatus: vi.fn(), deleteBooking: vi.fn() }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"

const TODAY = "2026-11-21"
const base: BookingWithArtist = {
  fee_amount_minor: null, fee_currency: null, hold_expires_on: null, tax_note: null,
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2026-12-12", start_time: "19:00:00",
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: null, status: "hold", created_at: "2026-01-02", updated_at: "",
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
}
const editor = (overrides: Partial<BookingWithArtist> = {}) =>
  <EventBookingClient booking={{ ...base, ...overrides }} today={TODAY} />
const save = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
async function openFinancial() {
  screen.getByRole("tab", { name: "Financial" }).focus()
  fireEvent.keyDown(screen.getByRole("tab", { name: "Performance" }), { key: "ArrowRight" })
  await screen.findByLabelText("Tax note")
}

beforeEach(() => mocks.updateBooking.mockResolvedValue({ success: true }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it("BF05: a note saved after a refresh brought a colleague's hold expiry leaves that expiry alone", async () => {
  const view = render(editor())
  expect((screen.getByLabelText("Hold expires on (optional)") as HTMLInputElement).value).toBe("")
  // A colleague sets the expiry; this tab refreshes without the operator touching the field.
  view.rerender(editor({ hold_expires_on: "2027-01-10" }))
  expect((screen.getByLabelText("Hold expires on (optional)") as HTMLInputElement).value).toBe("2027-01-10")
  await openFinancial()
  fireEvent.change(screen.getByLabelText("Tax note"), { target: { value: "Reverse charge" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { tax_note: "Reverse charge" }, expect.any(String))
})

it("BF05: clearing the refreshed expiry on purpose still sends an explicit null", async () => {
  const view = render(editor())
  view.rerender(editor({ hold_expires_on: "2027-01-10" }))
  fireEvent.change(screen.getByLabelText("Hold expires on (optional)"), { target: { value: "" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { hold_expires_on: null }, expect.any(String))
})

it("BF05: an expiry the operator typed is kept when a refresh brings another one, and is sent", async () => {
  const view = render(editor())
  fireEvent.change(screen.getByLabelText("Hold expires on (optional)"), { target: { value: "2027-02-01" } })
  view.rerender(editor({ hold_expires_on: "2027-01-10" }))
  expect((screen.getByLabelText("Hold expires on (optional)") as HTMLInputElement).value).toBe("2027-02-01")
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { hold_expires_on: "2027-02-01" }, expect.any(String))
})

it("BF05: after a confirmed save a second save does not resend the expiry", async () => {
  const view = render(editor({ hold_expires_on: "2027-01-10" }))
  fireEvent.change(screen.getByLabelText("Hold expires on (optional)"), { target: { value: "2027-01-20" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenLastCalledWith("booking-a", { hold_expires_on: "2027-01-20" }, expect.any(String))
  view.rerender(editor({ hold_expires_on: "2027-01-20" }))
  await openFinancial()
  fireEvent.change(screen.getByLabelText("Tax note"), { target: { value: "Note" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenLastCalledWith("booking-a", { tax_note: "Note" }, expect.any(String))
})

it("BF04: a fee changed elsewhere in the same currency realigns the untouched fee field, so an included commission up to it is accepted", async () => {
  const view = render(editor({ fee_amount_minor: 10000, fee_currency: "EUR" }))
  view.rerender(editor({ fee_amount_minor: 15000, fee_currency: "EUR" }))
  await openFinancial()
  expect((screen.getByLabelText("Booking fee amount") as HTMLInputElement).value).toBe("150.00")
  fireEvent.change(screen.getByLabelText("Commission type"), { target: { value: "fixed" } })
  fireEvent.change(screen.getByLabelText("Commission mode"), { target: { value: "included" } })
  fireEvent.change(screen.getByLabelText("Commission amount (EUR)"), { target: { value: "125" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", {
    commission_type: "fixed", commission_value: 12500, commission_mode: "included", expected_fee_currency: "EUR",
  }, expect.any(String))
})

it("BF04: a fee the operator edited is kept when a refresh brings another saved fee, and is sent", async () => {
  const view = render(editor({ fee_amount_minor: 10000, fee_currency: "EUR" }))
  await openFinancial()
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  view.rerender(editor({ fee_amount_minor: 15000, fee_currency: "EUR" }))
  expect((screen.getByLabelText("Booking fee amount") as HTMLInputElement).value).toBe("120")
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { fee_amount_minor: 12000, fee_currency: "EUR" }, expect.any(String))
})

it("BF04: an edited fee kept over a refreshed saved fee is identified with the saved value", async () => {
  const view = render(editor({ fee_amount_minor: 10000, fee_currency: "EUR" }))
  await openFinancial()
  expect(screen.queryByText(/The saved fee was changed elsewhere/)).toBeNull()
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  expect(screen.queryByText(/The saved fee was changed elsewhere/)).toBeNull()
  view.rerender(editor({ fee_amount_minor: 15000, fee_currency: "EUR" }))
  expect(screen.getByText(/The saved fee was changed elsewhere and is now EUR 150\.00/)).toBeTruthy()
})
