// @vitest-environment jsdom
// DATE-01: what the native Day-Month-Year segment in Chrome produced for the reported keystrokes,
// typed into New booking, then blur, then save. Out-of-range years are not written; the draft stays.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
const { createBooking } = vi.hoisted(() => ({ createBooking: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/actions/bookings", () => ({ createBooking }))
vi.mock("@/lib/actions/artists", () => ({ getArtists: vi.fn(async () => []) }))
import { NewBookingModal } from "@/components/dashboard/new-booking-modal"
import type { Artist } from "@/lib/actions/artists"
const artist = { id: "11111111-1111-4111-8111-111111111111", stage_name: "DJ Moon", name: "Luna", base_rate: null } as Artist
beforeEach(() => {
  createBooking.mockReset()
  createBooking.mockResolvedValue({ success: false, error: "Synthetic stop" })
})
afterEach(cleanup)

async function typeAndSave(value: string) {
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} calendarToday="2026-12-11" />)
  const date = screen.getByLabelText("Select date") as HTMLInputElement
  fireEvent.change(screen.getByPlaceholderText("Type your message here."), { target: { value: "Keep this draft" } })
  fireEvent.change(date, { target: { value } })
  fireEvent.blur(date)
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save on calendar" })) })
  return date
}

it("14122026 saves 2026-12-14", async () => {
  const date = await typeAndSave("2026-12-14")
  expect(createBooking).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ date: "2026-12-14" }), expect.any(String))
  expect(date.getAttribute("aria-invalid")).toBeNull()
})

it.each([
  ["1412202612", "2612-12-14"],
  ["141226", "0026-12-14"],
])("%s (%s) is not written: the field is named with the range and the draft is kept", async (_keys, value) => {
  const date = await typeAndSave(value)
  expect(createBooking).not.toHaveBeenCalled()
  expect(date.getAttribute("aria-invalid")).toBe("true")
  const note = document.getElementById("new-booking-date-range")!
  expect(note.textContent).toBe("Enter a booking date between 2000 and 2100")
  expect(date.getAttribute("aria-describedby")).toContain("new-booking-date-range")
  expect(date.value).toBe(value)
  expect((screen.getByPlaceholderText("Type your message here.") as HTMLTextAreaElement).value).toBe("Keep this draft")
})

it("keeps the past-date warning, and a past date inside the range still saves", async () => {
  const date = await typeAndSave("2000-01-01")
  expect(screen.getByText(/This date is in the past/)).toBeTruthy()
  expect(createBooking).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ date: "2000-01-01" }), expect.any(String))
  expect(date.getAttribute("aria-invalid")).toBeNull()
})

it.each([["1999-12-31", false], ["2000-01-01", true], ["2100-12-31", true], ["2101-01-01", false]])(
  "boundary %s is written=%s", async (value, written) => {
    await typeAndSave(value)
    expect(createBooking).toHaveBeenCalledTimes(written ? 1 : 0)
  },
)

it("correcting the year clears the message and saves", async () => {
  const date = await typeAndSave("0026-12-14")
  fireEvent.change(date, { target: { value: "2026-12-14" } })
  expect(document.getElementById("new-booking-date-range")).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save on calendar" })) })
  expect(createBooking).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ date: "2026-12-14", notes: "Keep this draft" }), expect.any(String))
})
