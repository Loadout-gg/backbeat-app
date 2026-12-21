// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ArtistOption } from "@/lib/actions/artists"

// BOOK-CRE-01 (Alberto, 2026-12-11): one client-generated id per creation intent, sent again on
// every retry of that intent; a new intent gets a new id, so identical creations stay possible.
const { createBooking, createEvent, getArtists, listPromoters, router } = vi.hoisted(() => ({
  createBooking: vi.fn(),
  createEvent: vi.fn(),
  getArtists: vi.fn(),
  listPromoters: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
}))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/lib/actions/bookings", () => ({ createBooking }))
vi.mock("@/lib/actions/artists", () => ({ getArtists }))
vi.mock("@/lib/actions/events", () => ({ createEvent, listPromoters }))

import { NewBookingModal } from "@/components/dashboard/new-booking-modal"
import NewEventPage from "@/app/dashboard/events/new/page"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const artist = {
  id: "11111111-1111-4111-8111-111111111111", stage_name: "Artist A", name: "A", real_name: "A", surname: null,
  location: null, genre: null, genres: [], fee: null, base_rate: null, currency: null, profile_image_url: null,
} as unknown as ArtistOption
const saved = (id: string) => ({ success: true, booking: { id, artist_id: artist.id, date: "2030-01-02" } })
const keyOf = (mock: typeof createBooking, call: number) => mock.mock.calls[call][1] as string

beforeEach(() => {
  createBooking.mockReset()
  createEvent.mockReset()
  getArtists.mockReset().mockResolvedValue([])
  listPromoters.mockReset().mockResolvedValue([])
  router.push.mockReset()
  router.refresh.mockReset()
})
afterEach(cleanup)

async function saveBooking() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save on calendar" })) })
}

it("BOOK-CRE-01: a booking save whose answer was lost is retried with the same id", async () => {
  createBooking.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(saved("b-1"))
  render(<NewBookingModal open onOpenChange={vi.fn()} preselectedArtist={artist} />)
  fireEvent.change(screen.getByLabelText("Select date"), { target: { value: "2030-01-02" } })
  await saveBooking()
  expect(await screen.findByRole("alert")).toBeTruthy()
  await saveBooking()
  expect(createBooking).toHaveBeenCalledTimes(2)
  expect(keyOf(createBooking, 0)).toMatch(UUID)
  expect(keyOf(createBooking, 1)).toBe(keyOf(createBooking, 0))
})

it("BOOK-CRE-01: a new opening of the dialog is a new intent, so identical bookings get different ids", async () => {
  createBooking.mockResolvedValueOnce(saved("b-1")).mockResolvedValueOnce(saved("b-2"))
  const props = { onOpenChange: vi.fn(), preselectedArtist: artist }
  const view = render(<NewBookingModal open {...props} />)
  fireEvent.change(screen.getByLabelText("Select date"), { target: { value: "2030-01-02" } })
  await saveBooking()
  await screen.findByText(/Booking saved for Artist A/)
  view.rerender(<NewBookingModal open={false} {...props} />)
  view.rerender(<NewBookingModal open {...props} />)
  fireEvent.change(screen.getByLabelText("Select date"), { target: { value: "2030-01-02" } })
  await saveBooking()
  expect(createBooking).toHaveBeenCalledTimes(2)
  expect(createBooking.mock.calls[1][0]).toEqual(createBooking.mock.calls[0][0])
  expect(keyOf(createBooking, 1)).toMatch(UUID)
  expect(keyOf(createBooking, 1)).not.toBe(keyOf(createBooking, 0))
})

async function fillEvent() {
  await waitFor(() => expect((screen.getByRole("button", { name: "Create event" }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.change(screen.getByLabelText("Title *"), { target: { value: "Moon Night" } })
  fireEvent.change(screen.getByLabelText("Date *"), { target: { value: "2030-01-02" } })
}

it("BOOK-CRE-01: an event creation whose answer was lost is retried with the same id", async () => {
  createEvent.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ success: true, eventId: "e-1" })
  render(<NewEventPage />)
  await fillEvent()
  fireEvent.click(screen.getByRole("button", { name: "Create event" }))
  await screen.findByRole("alert")
  fireEvent.click(screen.getByRole("button", { name: "Create event" }))
  await waitFor(() => expect(router.push).toHaveBeenCalledOnce())
  expect(createEvent).toHaveBeenCalledTimes(2)
  expect(keyOf(createEvent, 0)).toMatch(UUID)
  expect(keyOf(createEvent, 1)).toBe(keyOf(createEvent, 0))
})

it("BOOK-CRE-01: after a success, a slow navigation never sends another creation; a new visit is a new intent", async () => {
  createEvent.mockResolvedValue({ success: true, eventId: "e-1" })
  const view = render(<NewEventPage />)
  await fillEvent()
  fireEvent.click(screen.getByRole("button", { name: "Create event" }))
  await waitFor(() => expect(router.push).toHaveBeenCalledOnce())
  // The route has not changed yet: submitting again (button or Enter) sends nothing new.
  fireEvent.click(screen.getByRole("button", { name: /Create event|Creating/ }))
  fireEvent.submit(screen.getByLabelText("Title *").closest("form")!)
  await act(async () => {})
  expect(createEvent).toHaveBeenCalledOnce()
  const first = keyOf(createEvent, 0)
  view.unmount()
  render(<NewEventPage />)
  await fillEvent()
  fireEvent.click(screen.getByRole("button", { name: "Create event" }))
  await waitFor(() => expect(createEvent).toHaveBeenCalledTimes(2))
  expect(keyOf(createEvent, 1)).toMatch(UUID)
  expect(keyOf(createEvent, 1)).not.toBe(first)
})
