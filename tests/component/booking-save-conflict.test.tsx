// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
const mocks = vi.hoisted(() => ({ updateBooking: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking: mocks.updateBooking, updateBookingStatus: vi.fn(), deleteBooking: vi.fn() }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"
import { BOOKING_CURRENT_LOADED_NOTICE, BOOKING_SAVE_CONFLICT_MESSAGE } from "@/lib/booking-version"

// BF02 (Alberto, 2026-12-08, rule A): the editor sends the version of the copy its draft started
// from, untouched; a conflict writes nothing, keeps the draft and offers to load the current booking.
const V1 = "2026-12-01T10:00:00.123456+00:00"
const V2 = "2026-12-01T10:05:00.654321+00:00"
const V3 = "2026-12-01T10:07:30.000001+00:00"
const base: BookingWithArtist = {
  fee_amount_minor: 10000, fee_currency: "EUR", hold_expires_on: null, tax_note: null,
  commission_type: null, commission_value: null, commission_mode: null,
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2026-12-12", start_time: "19:00:00",
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: "Original note", status: "in_progress", created_at: "2026-01-02", updated_at: V1,
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
}
// What tab 2 saved: the booking moved to USD with a fixed commission of USD 25.
const tab2Saved = { fee_currency: "USD" as const, commission_type: "fixed" as const, commission_value: 2500, commission_mode: "on_top" as const, updated_at: V2 }
const editor = (overrides: Partial<BookingWithArtist> = {}) =>
  <EventBookingClient booking={{ ...base, ...overrides }} today="2026-11-21" />
const save = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
async function openFinancial() {
  screen.getByRole("tab", { name: "Financial" }).focus()
  fireEvent.keyDown(screen.getByRole("tab", { name: "Performance" }), { key: "ArrowRight" })
  await screen.findByLabelText("Tax note")
}
const feeAmount = () => (screen.getByLabelText("Booking fee amount") as HTMLInputElement).value
const feeCurrency = () => (screen.getByLabelText("Booking fee currency") as HTMLSelectElement).value

beforeEach(() => mocks.updateBooking.mockResolvedValue({ success: true }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it("BF02: a save carries the version of the loaded booking exactly as the server returned it", async () => {
  render(editor())
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "New note" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { notes: "New note" }, V1)
})

it("BF02: a fee-only edit refused as a conflict keeps the draft and loads the current booking on request", async () => {
  mocks.updateBooking.mockResolvedValueOnce({ success: false, error: BOOKING_SAVE_CONFLICT_MESSAGE, conflict: true })
  const view = render(editor())
  await openFinancial()
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { fee_amount_minor: 12000, fee_currency: "EUR" }, V1)
  expect(screen.getByRole("alert").textContent).toBe(BOOKING_SAVE_CONFLICT_MESSAGE)
  expect(feeAmount()).toBe("120")
  expect(feeCurrency()).toBe("EUR")
  expect(screen.queryByText("Booking saved.")).toBeNull()

  fireEvent.click(screen.getByRole("button", { name: "Load current booking" }))
  expect(mocks.refresh).toHaveBeenCalledOnce()
  // The refreshed copy arrives: the form shows what is saved now, in its own currency.
  await act(async () => { view.rerender(editor(tab2Saved)) })
  expect(feeAmount()).toBe("100.00")
  expect(feeCurrency()).toBe("USD")
  expect((screen.getByLabelText("Commission amount (USD)") as HTMLInputElement).value).toBe("25.00")
  expect(screen.getByText(BOOKING_CURRENT_LOADED_NOTICE)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Load current booking" })).toBeNull()

  // The member enters the fee again; it is saved in the saved currency against the new version.
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenLastCalledWith("booking-a", { fee_amount_minor: 12000, fee_currency: "USD" }, V2)
})

it("BF02: an edited draft keeps the version it started from when a refresh brings a newer one", async () => {
  const view = render(editor())
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "My note" } })
  await act(async () => { view.rerender(editor({ notes: "Colleague note", updated_at: V2 })) })
  expect((screen.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("My note")
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { notes: "My note" }, V1)
})

it("BF02: an untouched form follows a newer saved copy, so a later edit starts from it", async () => {
  const view = render(editor())
  await act(async () => { view.rerender(editor({ ...tab2Saved, notes: "Colleague note" })) })
  expect((screen.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("Colleague note")
  await openFinancial()
  expect(feeCurrency()).toBe("USD")
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { fee_amount_minor: 12000, fee_currency: "USD" }, V2)
})

it("BF02: after a confirmed save the next save is checked against the version that save returned", async () => {
  mocks.updateBooking.mockResolvedValueOnce({ success: true, version: V3 })
  const view = render(editor())
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "First" } })
  await save()
  // The refresh after the save brings the same version: nothing is reloaded or lost.
  await act(async () => { view.rerender(editor({ notes: "First", updated_at: V3 })) })
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Second" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenLastCalledWith("booking-a", { notes: "Second" }, V3)
})

// Codex P2 (PR #93): a refresh that also changes a server-synced field (here the hold expiry,
// cleared by Hold → Confirmed) must not make an untouched editor look edited and skip the rebase.
const onHold = { status: "hold" as const, hold_expires_on: "2026-12-10" }
const confirmedElsewhere = { status: "confirmed" as const, hold_expires_on: null, updated_at: V2 }

it("BF02: an untouched editor follows a refresh that cleared the hold expiry, so the next fee edit saves at the new version", async () => {
  const view = render(editor(onHold))
  await act(async () => { view.rerender(editor(confirmedElsewhere)) })
  await openFinancial()
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { fee_amount_minor: 12000, fee_currency: "EUR" }, V2)
  expect(screen.queryByText(BOOKING_SAVE_CONFLICT_MESSAGE)).toBeNull()
})

it("BF02: an untouched editor follows a refresh that changed the hold expiry, the fee and the commission together", async () => {
  const view = render(editor(onHold))
  await act(async () => { view.rerender(editor({ ...onHold, ...tab2Saved, fee_amount_minor: 20000, hold_expires_on: "2026-12-11" })) })
  await openFinancial()
  expect(feeAmount()).toBe("200.00")
  expect(feeCurrency()).toBe("USD")
  fireEvent.change(screen.getByLabelText("Booking fee amount"), { target: { value: "120" } })
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { fee_amount_minor: 12000, fee_currency: "USD" }, V2)
})

it("BF02: an edited editor that receives the same hold-expiry refresh is still refused as a conflict", async () => {
  mocks.updateBooking.mockResolvedValueOnce({ success: false, error: BOOKING_SAVE_CONFLICT_MESSAGE, conflict: true })
  const view = render(editor(onHold))
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "My note" } })
  await act(async () => { view.rerender(editor(confirmedElsewhere)) })
  expect((screen.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("My note")
  await save()
  expect(mocks.updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { notes: "My note" }, V1)
  expect(screen.getByRole("alert").textContent).toBe(BOOKING_SAVE_CONFLICT_MESSAGE)
  expect(screen.getByRole("button", { name: "Load current booking" })).toBeTruthy()
})
