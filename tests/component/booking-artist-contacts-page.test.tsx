// @vitest-environment jsdom
// The booking page wiring of the Artist contacts tab: a failed or unscoped read is unavailable, never "none saved",
// and does not take the rest of the page down. Server page rendered directly, no Next runtime.
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
const m = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), back: vi.fn() }),
}))
vi.mock("@/lib/actions/booking-artist-contacts", () => ({ getBookingArtistContacts: m.read }))
vi.mock("@/lib/actions/bookings", () => ({
  getBooking: vi.fn(async () => ({ id: "booking-a", artist_id: "artist-a", date: "2030-05-01", status: "confirmed", artist: { stage_name: "DJ Moon", name: "Luna" } })),
  getBookings: vi.fn(async () => []),
}))
vi.mock("@/lib/actions/booking-events", () => ({ getBookingEventLink: vi.fn(async () => null) }))
vi.mock("@/lib/actions/events", () => ({ listPromoters: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payments", () => ({ getBookingPayments: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payment-receipts", () => ({ getBookingPaymentReceipts: vi.fn(async () => ({ enabled: false })) }))
vi.mock("@/lib/actions/booking-travel", () => ({ getBookingTravel: vi.fn(async () => ({ legs: [], stays: [], transportToCity: null })) }))
vi.mock("@/lib/actions/artist-travel-documents", () => ({ getArtistTravelProfile: vi.fn(async () => null) }))
vi.mock("@/lib/actions/referente", () => ({ getReferenteContext: vi.fn(async () => null) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) } }) }))
vi.mock("@/app/dashboard/bookings/[id]/event-booking-client", () => ({
  EventBookingClient: ({ booking, artistContactsPanel }: { booking: { id: string }; artistContactsPanel: React.ReactNode }) => <><p>Booking editor {booking.id}</p>{artistContactsPanel}</>,
}))
import EventBookingPage from "@/app/dashboard/bookings/[id]/page"
afterEach(cleanup)
const open = () => EventBookingPage({ params: Promise.resolve({ id: "booking-a" }) })

it("passes the contacts of the opened booking to the tab", async () => {
  m.read.mockResolvedValueOnce({ tourManager: { name: "Tina TM", phone: null, email: null }, manager: { name: null, phone: null, email: null } })
  render(await open())
  expect(screen.getByText("Tina TM")).toBeTruthy()
  expect(m.read).toHaveBeenCalledExactlyOnceWith("booking-a")
})

it.each([
  ["fails", () => m.read.mockRejectedValueOnce(new Error("Unable to load the artist contacts. Please try again."))],
  ["is not scoped to this workspace", () => m.read.mockResolvedValueOnce(null)],
])("shows the tab as unavailable when the read %s, and keeps the booking", async (_name, arrange) => {
  arrange()
  render(await open())
  expect(screen.getByText("Booking editor booking-a")).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toBe("Artist contacts could not be loaded.")
  expect(screen.getByRole("button", { name: "Retry artist contacts" })).toBeTruthy()
  expect(screen.queryByText(/No tour manager/)).toBeNull()
})
