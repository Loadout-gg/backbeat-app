// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const { updateBooking, refresh } = vi.hoisted(() => ({ updateBooking: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking, deleteBooking: vi.fn() }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"
import { BOOKING_DETAIL_FIELDS } from "@/lib/booking-show-details"
const booking: BookingWithArtist = {
  fee_amount_minor: null, fee_currency: null,
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2026-10-12", start_time: "19:00:00",
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: "Original note", status: "in_progress", created_at: "", updated_at: "",
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: null, profile_image_url: null },
}
const venueContact = {
  venue_name: "Moon Hall", venue_address: "12 Orbit Road", contact_name_main: "Alex Moon",
  contact_phone_main: "+39 123 456", contact_email_main: "alex@example.com",
}
const fieldLabels = {
  venue_name: "Venue name", venue_address: "Venue address", contact_name_main: "Contact name (main)",
  contact_phone_main: "Phone number", contact_email_main: "Email",
} as const
it.each([
  venueContact,
  Object.fromEntries(Object.keys(venueContact).map(key => [key, null])),
  Object.fromEntries(Object.keys(venueContact).map(key => [key, undefined])),
])(
  "initializes venue and main contact from booking values %j", (fields) => {
    render(<EventBookingClient booking={{ ...booking, ...fields }} />)
    for (const [key, label] of Object.entries(fieldLabels)) {
      const input = screen.getAllByPlaceholderText(label === "Contact name (main)" ? "Contact name" : label)[0] as HTMLInputElement
      expect(input.value).toBe(fields[key as keyof typeof fields] ?? "")
    }
  },
)
it("enables the date and five approved venue/contact fields with unique labels and an email input", () => {
  const { container } = render(<EventBookingClient booking={booking} />)
  const approved = Object.values(fieldLabels).map(label => screen.getByLabelText(label))
  for (const input of approved) {
    expect(input.matches(":disabled")).toBe(false)
    expect(input.id).not.toBe("")
    expect(container.querySelectorAll(`[id="${input.id}"]`)).toHaveLength(1)
    input.focus()
    expect(document.activeElement).toBe(input)
  }
  expect(screen.getByLabelText("Email").getAttribute("type")).toBe("email")
  const enabled = Array.from(container.querySelectorAll("input:not([type=time]):not([readonly])")).filter(input => !input.matches(":disabled"))
  const details = BOOKING_DETAIL_FIELDS.map(field => container.querySelector(`#booking-${field.key.replaceAll("_", "-")}`))
  expect(details).not.toContain(null)
  expect(new Set(enabled)).toEqual(new Set([screen.getByLabelText("Booking date"), ...approved, ...details.filter(input => input?.matches("input:not([type=time])"))]))
})
it.each(["edited", "blank"])("submits explicit %s venue and main contact strings", async (mode) => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, ...venueContact }} />)
  const draft = Object.fromEntries(Object.entries(venueContact).map(([key, value]) => [key, mode === "blank" ? "" : key === "contact_email_main" ? "edited@example.com" : ` ${value} edited `]))
  for (const [key, label] of Object.entries(fieldLabels)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: draft[key] } })
  }
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  // Only the changed venue/contact fields are sent; unchanged time, duration and note are not rewritten.
  await waitFor(() => expect(updateBooking).toHaveBeenCalledWith(booking.id, draft, expect.any(String)))
  expect(refresh).toHaveBeenCalledOnce()
})
it.each(["returned", "thrown"])("preserves the new-field draft across %s failure and retry", async (failure) => {
  if (failure === "returned") updateBooking.mockResolvedValueOnce({ success: false, error: "Save denied" })
  else updateBooking.mockRejectedValueOnce(new Error("Network unavailable"))
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, ...venueContact }} />)
  const draft = { venue_name: "New venue", venue_address: "", contact_name_main: "New contact", contact_phone_main: "", contact_email_main: "new@example.com" }
  for (const [key, label] of Object.entries(fieldLabels)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: draft[key as keyof typeof draft] } })
  }
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect((await screen.findByRole("alert")).textContent).toContain(failure === "returned" ? "Save denied" : "The result could not be confirmed")
  expect(refresh).not.toHaveBeenCalled()
  for (const [key, label] of Object.entries(fieldLabels)) {
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(draft[key as keyof typeof draft])
  }
  const payload = draft
  expect(updateBooking).toHaveBeenNthCalledWith(1, booking.id, payload, expect.any(String))
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(updateBooking).toHaveBeenCalledTimes(2)
  expect(updateBooking).toHaveBeenNthCalledWith(2, booking.id, payload, expect.any(String))
  expect(screen.queryByRole("alert")).toBeNull()
})
afterEach(() => {
  cleanup()
  updateBooking.mockReset()
  refresh.mockReset()
})
it.each([
  ["19:00:00", "09:00", "10:00"],
  ["09:00:00", "19:00", "20:00"],
  ["19:00:00", "00:00", "01:00"],
  ["09:00:00", "12:00", "13:00"],
  ["09:00:00", "23:30", "00:30 (next day)"],
])("saves a 24-hour edit from %s to %s with a matching 24-hour end time", async (initial, edited, end) => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, start_time: initial }} />)
  fireEvent.change(screen.getByDisplayValue(initial.slice(0, 5)), { target: { value: edited } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledWith(booking.id, { start_time: edited }, expect.any(String)))
  expect((screen.getByLabelText("End time") as HTMLInputElement).value).toBe(end)
  expect(screen.queryByText(/^(AM|PM)$/)).toBeNull()
  expect(screen.queryByRole("combobox")).toBeNull()
})
it("saves only the edited show details, converted to stored values; driver placeholders moved to travel legs", async () => {
  updateBooking.mockResolvedValue({ success: true })
  render(<EventBookingClient booking={{ ...booking, event_type: "Festival", capacity: 500, doors_open: "22:00:00" }} />)
  expect((screen.getByLabelText("Event type") as HTMLInputElement).value).toBe("Festival")
  expect((screen.getByLabelText("Capacity") as HTMLInputElement).value).toBe("500")
  expect((screen.getByLabelText("Doors open") as HTMLInputElement).value).toBe("22:00")
  for (const field of BOOKING_DETAIL_FIELDS) expect(screen.getByLabelText(field.label).matches(":disabled"), field.label).toBe(false)
  expect(screen.queryByText(/Not available yet/)).toBeNull()
  expect(screen.queryByRole("button", { name: "Add artist" })).toBeNull()
  fireEvent.change(screen.getByLabelText("Expected audience"), { target: { value: "12 hundred" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect(await screen.findByText("Expected audience must be a whole number")).toBeTruthy()
  expect(updateBooking).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText("Expected audience"), { target: { value: " 1200 " } })
  fireEvent.change(screen.getByLabelText("Capacity"), { target: { value: "" } })
  fireEvent.change(screen.getByLabelText("Doors close"), { target: { value: "05:00" } })
  fireEvent.change(screen.getByLabelText("Other acts"), { target: { value: "Act A\nAct B" } })
  fireEvent.change(screen.getByLabelText("Email (secondary)"), { target: { value: "second@example.test" } })
  fireEvent.change(screen.getByLabelText("Event type"), { target: { value: " Festival " } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledTimes(1))
  expect(updateBooking).toHaveBeenCalledWith("booking-a", {
    expected_audience: 1200, capacity: null, doors_close: "05:00", other_acts: "Act A\nAct B", contact_email_secondary: "second@example.test",
  }, expect.any(String))
  // The confirmed values are the new baseline: an unchanged second save sends none of them again.
  fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "Main room" } })
  // The button reads "Saving..." until the first save settles.
  fireEvent.click(await screen.findByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledTimes(2))
  expect(updateBooking).toHaveBeenLastCalledWith("booking-a", { stage: "Main room" }, expect.any(String))
  await screen.findByRole("button", { name: "Update booking" })
  for (const placeholder of ["Driver name", "Driver phone number", "Distance"]) expect(screen.queryByPlaceholderText(placeholder)).toBeNull()
  expect(screen.queryByRole("checkbox", { name: "Same driver Inbound/Outbound" })).toBeNull()
  expect(screen.getByText("Drivers are recorded per travel leg in the Travel tab.")).toBeTruthy()
  expect(screen.getByDisplayValue("19:00").matches(":disabled")).toBe(false)
  expect(screen.getByDisplayValue("Original note").matches(":disabled")).toBe(false)
  expect(screen.getByRole("button", { name: "Update booking" }).matches(":disabled")).toBe(false)
})
it("shows returned save errors without refreshing and allows retry", async () => {
  updateBooking.mockResolvedValueOnce({ success: false, error: "Save denied" }).mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={booking} />)
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect((await screen.findByRole("alert")).textContent).toContain("Save denied")
  expect(refresh).not.toHaveBeenCalled()
  expect((screen.getByRole("button", { name: "Update booking" }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(screen.queryByRole("alert")).toBeNull()
})
it("recovers from a thrown save promise and retains user input", async () => {
  updateBooking.mockRejectedValueOnce(new Error("Network unavailable"))
  render(<EventBookingClient booking={booking} />)
  fireEvent.change(screen.getByDisplayValue("Original note"), { target: { value: "Keep this edit" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  const alert = await screen.findByRole("alert")
  expect(alert.textContent).toContain("The result could not be confirmed")
  expect(alert.textContent).toContain("Your changes are still on this page")
  expect((screen.getByRole("button", { name: "Update booking" }) as HTMLButtonElement).disabled).toBe(false)
  expect(screen.getByDisplayValue("Keep this edit")).toBeTruthy()
  expect(refresh).not.toHaveBeenCalled()
})

it("edits a booking date without changing other supported values", async () => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={booking} />)
  const date = screen.getByLabelText("Booking date") as HTMLInputElement
  expect(date.type).toBe("date")
  expect(date.value).toBe(booking.date)
  fireEvent.change(date, { target: { value: "2026-10-26" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledWith(booking.id, { date: "2026-10-26" }, expect.any(String)))
  expect(refresh).toHaveBeenCalledOnce()
})
it("rejects an empty date before calling the action", async () => {
  render(<EventBookingClient booking={booking} />)
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value: "" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect((await screen.findByRole("alert")).textContent).toContain("valid booking date")
  expect(updateBooking).not.toHaveBeenCalled()
})
it.each(["returned", "thrown"])("keeps the date draft after %s save failure", async failure => {
  if (failure === "returned") updateBooking.mockResolvedValueOnce({ success: false, error: "Save failed" })
  else updateBooking.mockRejectedValueOnce(new Error("offline"))
  render(<EventBookingClient booking={booking} />)
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value: "2026-10-26" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await screen.findByRole("alert")
  expect((screen.getByLabelText("Booking date") as HTMLInputElement).value).toBe("2026-10-26")
  expect(refresh).not.toHaveBeenCalled()
  updateBooking.mockResolvedValueOnce({ success: true })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
})

async function financialPanel() {
  const performance = screen.getByRole("tab", { name: "Performance" })
  performance.focus()
  fireEvent.keyDown(performance, { key: "ArrowRight" })
  return screen.findByLabelText("Booking fee amount")
}
it("records a booking fee without changing the artist rate or the note", async () => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, artist: { ...booking.artist, fee: 1200, currency: "EUR" } }} />)
  fireEvent.change(await financialPanel(), { target: { value: "1050.00" } })
  fireEvent.change(screen.getByLabelText("Booking fee currency"), { target: { value: "EUR" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  const payload = updateBooking.mock.calls[0][1]
  expect(payload).toEqual({ fee_amount_minor: 105000, fee_currency: "EUR" })
  expect(payload).not.toHaveProperty("artist")
  expect(payload).not.toHaveProperty("fee")
  expect(payload).not.toHaveProperty("status")
})
it("initializes the stored fee and supports an explicit clear", async () => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, fee_amount_minor: 105000, fee_currency: "EUR" }} />)
  const amount = await financialPanel() as HTMLInputElement
  expect(amount.value).toBe("1050.00")
  expect((screen.getByLabelText("Booking fee currency") as HTMLSelectElement).value).toBe("EUR")
  fireEvent.change(amount, { target: { value: "" } })
  fireEvent.change(screen.getByLabelText("Booking fee currency"), { target: { value: "" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledWith(booking.id, expect.objectContaining({ fee_amount_minor: null, fee_currency: null }), expect.any(String)))
})
it("preserves a financial draft across tabs and a failed save, then retries", async () => {
  updateBooking.mockResolvedValueOnce({ success: false, error: "Save failed" })
  render(<EventBookingClient booking={booking} />)
  fireEvent.change(await financialPanel(), { target: { value: "0" } })
  fireEvent.change(screen.getByLabelText("Booking fee currency"), { target: { value: "GBP" } })
  fireEvent.keyDown(screen.getByRole("tab", { name: "Financial" }), { key: "ArrowRight" })
  await screen.findByRole("tabpanel", { name: "Travel" })
  fireEvent.keyDown(screen.getByRole("tab", { name: "Travel" }), { key: "ArrowLeft" })
  expect((await screen.findByLabelText("Booking fee amount") as HTMLInputElement).value).toBe("0")
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await screen.findByRole("alert")
  expect((screen.getByLabelText("Booking fee amount") as HTMLInputElement).value).toBe("0")
  expect(refresh).not.toHaveBeenCalled()
  updateBooking.mockResolvedValueOnce({ success: true })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(updateBooking).toHaveBeenLastCalledWith(booking.id, expect.objectContaining({ fee_amount_minor: 0, fee_currency: "GBP" }), expect.any(String))
})
it("requires the currency and does not submit an invalid fee", async () => {
  render(<EventBookingClient booking={booking} />)
  fireEvent.change(await financialPanel(), { target: { value: "1050" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect((await screen.findByRole("alert")).textContent).toContain("amount and currency")
  expect(updateBooking).not.toHaveBeenCalled()
})

it("TIME-01: a stored 25-hour duration is shown as a duration and an unrelated save does not resend it", async () => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, duration_minutes: 1500 }} />)
  const duration = screen.getByLabelText("Duration") as HTMLInputElement
  expect(duration.getAttribute("type")).toBe("text")
  expect(duration.value).toBe("25:00")
  fireEvent.change(screen.getAllByPlaceholderText("Venue name")[0], { target: { value: "Moon Hall" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { venue_name: "Moon Hall" }, expect.any(String)))
})

it("TIME-01: a long duration can be edited, and text that is not hours:minutes is refused", async () => {
  updateBooking.mockResolvedValue({ success: true })
  render(<EventBookingClient booking={{ ...booking, duration_minutes: 1500 }} />)
  const duration = screen.getByLabelText("Duration") as HTMLInputElement
  fireEvent.change(duration, { target: { value: "26:30" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { duration_minutes: 1590 }, expect.any(String)))
  updateBooking.mockClear()
  fireEvent.change(duration, { target: { value: "abc" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Duration: enter hours and minutes (hh:mm), like 25:00.")
  expect(updateBooking).not.toHaveBeenCalled()
})

it("TIME-01 known limit: a 24h+ duration states its hh:mm format, names the field when refused, and survives an unrelated save and a reload", async () => {
  updateBooking.mockResolvedValue({ success: true })
  const view = render(<EventBookingClient booking={{ ...booking, duration_minutes: 1530 }} />)
  const duration = screen.getByLabelText("Duration") as HTMLInputElement
  expect(duration.value).toBe("25:30")
  const hint = document.getElementById(duration.getAttribute("aria-describedby") ?? "")
  expect(hint?.textContent).toBe("Hours and minutes (hh:mm), like 25:00 for 25 hours.")
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Unrelated" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { notes: "Unrelated" }, expect.any(String)))
  expect(duration.value).toBe("25:30")
  view.unmount()
  render(<EventBookingClient booking={{ ...booking, duration_minutes: 1530, notes: "Unrelated" }} />)
  const reloaded = screen.getByLabelText("Duration") as HTMLInputElement
  expect(reloaded.value).toBe("25:30")
  expect(document.getElementById(reloaded.getAttribute("aria-describedby") ?? "")?.textContent).toContain("hh:mm")
  updateBooking.mockClear()
  fireEvent.change(reloaded, { target: { value: "25h" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  expect((await screen.findByRole("alert")).textContent).toMatch(/^Duration: /)
  expect(updateBooking).not.toHaveBeenCalled()
})

it("BOOK-DATE-03: a partly typed Doors open survives a tab switch and is not saved as cleared", async () => {
  updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={{ ...booking, doors_open: "22:00:00" }} />)
  const doors = screen.getByLabelText("Doors open") as HTMLInputElement
  expect(doors.value).toBe("22:00")
  // Hour segment deleted: the browser reports "" with badInput.
  Object.defineProperty(doors, "validity", { configurable: true, value: { badInput: true } })
  fireEvent.change(doors, { target: { value: "" } })
  await financialPanel()
  const financial = screen.getByRole("tab", { name: "Financial" })
  financial.focus()
  fireEvent.keyDown(financial, { key: "ArrowLeft" })
  expect(((await screen.findByLabelText("Doors open")) as HTMLInputElement).value).toBe("22:00")
  fireEvent.change(screen.getAllByPlaceholderText("Venue name")[0], { target: { value: "Moon Hall" } })
  fireEvent.click(screen.getByRole("button", { name: "Update booking" }))
  await waitFor(() => expect(updateBooking).toHaveBeenCalledExactlyOnceWith("booking-a", { venue_name: "Moon Hall" }, expect.any(String)))
})
