// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
const { createBooking } = vi.hoisted(() => ({ createBooking: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/actions/bookings", () => ({ createBooking }))
vi.mock("@/lib/actions/artists", () => ({ getArtists: vi.fn(async () => []) }))
import { NewBookingModal } from "@/components/dashboard/new-booking-modal"
import type { Artist } from "@/lib/actions/artists"
const artist = { id: "11111111-1111-4111-8111-111111111111", stage_name: "DJ Moon", name: "Luna", base_rate: null } as Artist
afterEach(cleanup)
it.each([
  ["£", 400, "£400"], ["GBP", 400, "£400"],
  ["€", 400, "€400"], ["EUR", 400, "€400"],
  ["$", 400, "$400"], ["USD", 400, "$400"],
  ["CHF", 400, "CHF 400"], ["credits", 400, "credits 400"],
  [null, 400, "400 (currency unavailable)"], ["", 400, "400 (currency unavailable)"],
  ["   ", 400, "400 (currency unavailable)"], ["GBP", 0, "£0"],
  [null, 0, "0 (currency unavailable)"], ["USD", 1234.5, "$1,234.5"],
  ["GBP", null, "Not provided"],
] as const)("presents artist currency %s and base rate %s as %s", (currency, base_rate, display) => {
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={{ ...artist, base_rate, currency }} />)
  expect(screen.getByText(display, { exact: true })).toBeTruthy()
})

it("displays a pound-denominated artist base rate without changing it to dollars", () => {
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={{ ...artist, base_rate: 400, currency: "£" }} />)
  expect(screen.getByText("£400", { exact: true })).toBeTruthy()
})
it("preserves a booking draft when revalidation returns the same artist", () => {
  const props = { open: true, onOpenChange: vi.fn(), preselectedArtist: artist }
  const view = render(<NewBookingModal {...props} />)
  fireEvent.change(screen.getByPlaceholderText("Pick a date"), { target: { value: "2030-01-02" } })
  fireEvent.change(screen.getByPlaceholderText("Type your message here."), { target: { value: "Persist this draft" } })
  view.rerender(<NewBookingModal {...props} preselectedArtist={{ ...artist }} />)
  expect((screen.getByPlaceholderText("Pick a date") as HTMLInputElement).value).toBe("2030-01-02")
  expect((screen.getByPlaceholderText("Type your message here.") as HTMLTextAreaElement).value).toBe("Persist this draft")
})
it.each(["returned", "thrown"])("shows %s creation failure and recovers saving state", async (failure) => {
  if (failure === "returned") createBooking.mockResolvedValueOnce({ success: false, error: "Cannot create booking" })
  else createBooking.mockRejectedValueOnce(new Error("offline"))
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  fireEvent.change(screen.getByPlaceholderText("Pick a date"), { target: { value: "2026-10-12" } })
  fireEvent.click(screen.getByRole("button", { name: "Save on calendar" }))
  expect((await screen.findByRole("alert")).textContent).toContain(failure === "returned" ? "Cannot create booking" : "Unable to save booking")
  expect((screen.getByRole("button", { name: "Save on calendar" }) as HTMLButtonElement).disabled).toBe(false)
})

it("labels booking creation date, time and duration for direct operation", () => {
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  expect(screen.getByLabelText("Select date").getAttribute("type")).toBe("date")
  expect(screen.getByLabelText("Start time").getAttribute("type")).toBe("time")
  expect(screen.getByLabelText("Duration").getAttribute("type")).toBe("time")
  // Starts empty: a prefilled 00:00 reads as a real zero-length set.
  expect((screen.getByLabelText("Duration") as HTMLInputElement).value).toBe("")
  expect(screen.getByRole("dialog").className).toContain("sm:max-w-5xl")
  expect(screen.getByRole("dialog").className).toContain("overflow-y-auto")
})

// BF08: the four free fields lock while the create request is pending.
const lockedIds = ["new-booking-date", "new-booking-start-time", "new-booking-duration", "new-booking-notes"] as const
const field = (id: string) => document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement
function fillDetails() {
  fireEvent.change(field("new-booking-date"), { target: { value: "2030-01-02" } })
  fireEvent.change(field("new-booking-start-time"), { target: { value: "20:30" } })
  fireEvent.change(field("new-booking-duration"), { target: { value: "01:30" } })
  fireEvent.change(field("new-booking-notes"), { target: { value: "Soundcheck at 18:00" } })
}
const visible = () => lockedIds.map((id) => field(id).value)

it("locks date, time, duration and note while the booking is saving", async () => {
  createBooking.mockReturnValueOnce(new Promise(() => {}))
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  fillDetails()
  fireEvent.click(screen.getByRole("button", { name: "Save on calendar" }))
  await screen.findByRole("button", { name: "Saving..." })
  for (const id of lockedIds) expect(field(id).disabled).toBe(true)
  // A disabled control takes no typing in a browser (user-event is not a dependency, so no synthetic typing here).
  expect(visible()).toEqual(["2030-01-02", "20:30", "01:30", "Soundcheck at 18:00"])
})

it("unlocks the fields with their values intact after a rejected save and retries with the visible values", async () => {
  createBooking.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ success: false, error: "stop here" })
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  fillDetails()
  fireEvent.click(screen.getByRole("button", { name: "Save on calendar" }))
  await screen.findByRole("alert")
  for (const id of lockedIds) expect(field(id).disabled).toBe(false)
  expect(visible()).toEqual(["2030-01-02", "20:30", "01:30", "Soundcheck at 18:00"])
  fireEvent.change(field("new-booking-notes"), { target: { value: "Soundcheck at 17:00" } })
  fireEvent.click(screen.getByRole("button", { name: "Save on calendar" }))
  await screen.findByText("stop here")
  expect(createBooking).toHaveBeenCalledTimes(2)
  expect(createBooking.mock.calls[1][0]).toMatchObject({ artistId: artist.id, date: "2030-01-02", startTime: "20:30", durationMinutes: 90, notes: "Soundcheck at 17:00" })
})

it("sends exactly what the form showed at click time when the save resolves", async () => {
  let resolve!: (v: unknown) => void
  createBooking.mockReturnValueOnce(new Promise((r) => { resolve = r }))
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  fillDetails()
  fireEvent.click(screen.getByRole("button", { name: "Save on calendar" }))
  await screen.findByRole("button", { name: "Saving..." })
  expect(visible()).toEqual(["2030-01-02", "20:30", "01:30", "Soundcheck at 18:00"])
  resolve({ success: true, booking: { id: "b1", artist_id: artist.id, date: "2030-01-02" } })
  await screen.findByText(/Booking saved for/)
  expect(createBooking).toHaveBeenCalledOnce()
  expect(createBooking.mock.calls[0][0]).toMatchObject({ artistId: artist.id, date: "2030-01-02", startTime: "20:30", durationMinutes: 90, notes: "Soundcheck at 18:00" })
})

// Review BOOK-DATE-03: the browser reports a partly typed time as "" with validity.badInput.
function typePartially(input: HTMLElement) {
  Object.defineProperty(input, "validity", { configurable: true, value: { badInput: true } })
  fireEvent.input(input, { target: { value: "" } })
}
it("BOOK-DATE-03: a partly typed duration is named on the field and blocks the save; a deliberately empty one still saves", async () => {
  createBooking.mockReset()
  createBooking.mockResolvedValue({ success: true, booking: { id: "booking-new", artist_id: artist.id, date: "2030-01-02" } })
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  fireEvent.change(screen.getByLabelText("Select date"), { target: { value: "2030-01-02" } })
  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "21:00" } })
  const duration = screen.getByLabelText("Duration") as HTMLInputElement
  typePartially(duration)
  const save = screen.getByRole("button", { name: "Save on calendar" })
  fireEvent.click(save)
  expect(createBooking).not.toHaveBeenCalled()
  expect(screen.queryByText(/Booking saved for/)).toBeNull()
  expect(duration.getAttribute("aria-invalid")).toBe("true")
  const message = document.getElementById(duration.getAttribute("aria-describedby") ?? "")
  expect(message?.textContent).toBe("Complete or clear duration before saving.")
  expect(document.activeElement).toBe(duration)
  // Cleared on purpose: no badInput, the booking saves with no duration as before.
  Object.defineProperty(duration, "validity", { configurable: true, value: { badInput: false } })
  fireEvent.input(duration, { target: { value: "" } })
  expect(duration.getAttribute("aria-invalid")).toBeNull()
  fireEvent.click(save)
  await screen.findByText(/Booking saved for/)
  expect(createBooking).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ date: "2030-01-02", startTime: "21:00", durationMinutes: 0 }), expect.any(String))
})
