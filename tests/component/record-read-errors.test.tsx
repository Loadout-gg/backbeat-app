// @vitest-environment jsdom
// Review BOOK-READ-08 (handoff batch 5): a failed single-record read is not "not found".
// router.refresh is mocked to re-render the server page: page-wiring evidence, not a Next runtime refresh.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const m = vi.hoisted(() => ({
  getArtist: vi.fn(), updateArtist: vi.fn(), getBooking: vi.fn(), getBookings: vi.fn(async () => []),
  refresh: vi.fn(), push: vi.fn(),
}))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: m.refresh, push: m.push, back: vi.fn() }),
}))
vi.mock("@/lib/actions/artists", () => ({ getArtist: m.getArtist, updateArtist: m.updateArtist }))
vi.mock("@/lib/actions/bookings", () => ({ getBooking: m.getBooking, getBookings: m.getBookings }))
vi.mock("@/lib/actions/booking-events", () => ({ getBookingEventLink: vi.fn(async () => null) }))
vi.mock("@/lib/actions/events", () => ({ listPromoters: vi.fn(async () => []), listEvents: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payments", () => ({ getBookingPayments: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payment-receipts", () => ({ getBookingPaymentReceipts: vi.fn(async () => ({ enabled: false })) }))
vi.mock("@/lib/actions/booking-travel", () => ({ getBookingTravel: vi.fn(async () => ({ legs: [], stays: [], transportToCity: null })) }))
vi.mock("@/lib/actions/artist-travel-documents", () => ({ getArtistTravelProfile: vi.fn(async () => null) }))
vi.mock("@/lib/actions/referente", () => ({ getReferenteContext: vi.fn(async () => null) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) } }) }))
// The loaded editors are covered elsewhere; here they only show which record was opened.
vi.mock("@/app/dashboard/bookings/[id]/event-booking-client", () => ({
  EventBookingClient: ({ booking }: { booking: { id: string } }) => <p>Booking editor {booking.id}</p>,
}))
vi.mock("@/app/dashboard/artists/[id]/artist-profile-client", () => ({
  ArtistProfileClient: ({ artist }: { artist: { id: string } }) => <p>Artist profile {artist.id}</p>,
}))
import EventBookingPage from "@/app/dashboard/bookings/[id]/page"
import ArtistPage from "@/app/dashboard/artists/[id]/page"
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"

const ID = "11111111-1111-4111-8111-111111111111"
const booking = { id: ID, artist_id: "artist-a", date: "2030-01-01", status: "in_progress", artist: { stage_name: "DJ Moon", name: "Luna" } }
const artist = { id: ID, stage_name: "DJ Moon", name: "Luna" }
beforeEach(() => {
  for (const fn of [m.getArtist, m.updateArtist, m.getBooking, m.refresh, m.push]) fn.mockReset()
})
afterEach(cleanup)

const pages = [
  ["booking", () => EventBookingPage({ params: Promise.resolve({ id: ID }) }), m.getBooking, booking, "Booking unavailable", "Unable to load the booking. Please try again.", `Booking editor ${ID}`],
  ["artist", () => ArtistPage({ params: Promise.resolve({ id: ID }) }), m.getArtist, artist, "Artist unavailable", "Unable to load the artist. Please try again.", `Artist profile ${ID}`],
] as const

it.each(pages)("BOOK-READ-08 a failed %s read shows a retry, not 'not found', and shows the record once the read recovers", async (_name, open, read, record, heading, message, loaded) => {
  read.mockRejectedValueOnce(new Error("PRIVATE_PROVIDER_DETAIL")).mockResolvedValue(record)
  const view = render(await open())
  expect(screen.getByRole("heading", { level: 1, name: heading })).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toBe(message)
  expect(screen.queryByText(/PRIVATE_PROVIDER_DETAIL/)).toBeNull()
  m.refresh.mockImplementationOnce(async () => view.rerender(await open()))
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })) })
  await waitFor(() => expect(screen.getByText(loaded)).toBeTruthy())
  // The retry read the same ID again.
  expect(read.mock.calls).toEqual([[ID], [ID]])
})

it.each(pages)("BOOK-READ-08 an absent %s and an inaccessible one end in the same not-found page", async (_name, open, read) => {
  // The action answers null for both (see tests/unit/handoff-batch5-reads.test.ts); the page cannot tell them apart.
  const outcomes = []
  for (const _case of ["absent", "other workspace or hidden by RLS"]) {
    read.mockResolvedValueOnce(null)
    outcomes.push(await open().then(() => "rendered", (error: { digest?: string }) => error.digest))
  }
  expect(outcomes).toEqual(["NEXT_HTTP_ERROR_FALLBACK;404", "NEXT_HTTP_ERROR_FALLBACK;404"])
})

it("BOOK-READ-08 Edit artist: a rejected read offers Retry on the same ID, stays on the page and loads on recovery", async () => {
  m.getArtist.mockRejectedValueOnce(new Error("PRIVATE_PROVIDER_DETAIL")).mockResolvedValueOnce({ ...artist, email: "a@example.test" })
  render(<EditArtistPage params={Promise.resolve({ id: ID })} />)
  expect((await screen.findByRole("alert")).textContent).toBe("Unable to load the artist. Please try again.")
  expect(screen.getByRole("heading", { name: "Artist unavailable" })).toBeTruthy()
  expect(screen.queryByText("Loading artist...")).toBeNull()
  expect(m.push).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(((await screen.findByRole("textbox", { name: "Email" })) as HTMLInputElement).value).toBe("a@example.test")
  expect(m.getArtist.mock.calls).toEqual([[ID], [ID]])
  expect(m.updateArtist).not.toHaveBeenCalled()
})

it("BOOK-READ-08 Edit artist: an absent or inaccessible artist is reported as not found, without navigating away or writing", async () => {
  m.getArtist.mockResolvedValueOnce(null)
  render(<EditArtistPage params={Promise.resolve({ id: ID })} />)
  expect((await screen.findByRole("alert")).textContent).toBe("This artist does not exist or is not available in this workspace.")
  expect(screen.getByRole("heading", { name: "Artist not found" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull()
  expect(m.push).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Back to artists" }))
  expect(m.push).toHaveBeenCalledWith("/dashboard/artists")
  expect(m.updateArtist).not.toHaveBeenCalled()
})
