// @vitest-environment jsdom
// Review R09 (handoff batch 5): legs, accommodation and transport to the city load independently.
// router.refresh is mocked to re-render the server page: page-wiring evidence, not a Next runtime refresh.
// Alberto, 2026-12-11: a part's Retry re-reads only that part (getBookingTravel), never the page.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const m = vi.hoisted(() => ({ getBookingTravel: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: m.refresh, push: vi.fn(), back: vi.fn() }),
}))
vi.mock("@/lib/actions/bookings", () => ({
  getBooking: vi.fn(async () => ({ id: "11111111-1111-4111-8111-111111111111", artist_id: "artist-a", date: "2030-05-01", status: "confirmed", artist: { stage_name: "DJ Moon", name: "Luna" } })),
  getBookings: vi.fn(async () => []),
}))
vi.mock("@/lib/actions/booking-events", () => ({ getBookingEventLink: vi.fn(async () => null) }))
vi.mock("@/lib/actions/events", () => ({ listPromoters: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payments", () => ({ getBookingPayments: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payment-receipts", () => ({ getBookingPaymentReceipts: vi.fn(async () => ({ enabled: false })) }))
vi.mock("@/lib/actions/booking-travel", () => ({
  getBookingTravel: m.getBookingTravel, createTravelLeg: vi.fn(), updateTravelLeg: vi.fn(), deleteTravelLeg: vi.fn(),
  createBookingStay: vi.fn(), updateBookingStay: vi.fn(), deleteBookingStay: vi.fn(), updateBookingTransportToCity: vi.fn(),
}))
vi.mock("@/lib/actions/artist-travel-documents", () => ({ getArtistTravelProfile: vi.fn(async () => null) }))
vi.mock("@/lib/actions/referente", () => ({ getReferenteContext: vi.fn(async () => null) }))
vi.mock("@/components/dashboard/travel-document-scan-controls", () => ({ ScanDownloadButton: () => null }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) } }) }))
// Only the two travel panels matter here: the editor shell renders them as given.
vi.mock("@/app/dashboard/bookings/[id]/event-booking-client", () => ({
  EventBookingClient: ({ travelPanel, accommodationPanel }: { travelPanel: React.ReactNode; accommodationPanel: React.ReactNode }) =>
    <>{travelPanel}{accommodationPanel}</>,
}))
import EventBookingPage from "@/app/dashboard/bookings/[id]/page"

const ID = "11111111-1111-4111-8111-111111111111"
const leg = {
  id: "leg-1", booking_id: ID, direction: "inbound", mode: "flight", carrier: "Sky Air", reference: "SK100",
  depart_place: "Rome", depart_date: "2030-05-01", depart_time: null, depart_zone: null, arrive_place: "Milan",
  arrive_date: "2030-05-01", arrive_time: null, arrive_zone: null, travellers: null, driver_name: null, driver_phone: null, notes: null,
}
const stay = {
  id: "stay-1", booking_id: ID, name: "Hotel Moon", address: null, check_in_on: "2030-05-01", check_out_on: "2030-05-02",
  confirmation_ref: null, notes: null, phone: null, web: null, booking_name: null, early_check_in: null, late_check_out: null,
  breakfast_by: null, dinner_by: null, room_credit: null,
}
const loaded = { legs: [leg], stays: [stay], transportToCity: "promoter" }
const open = () => EventBookingPage({ params: Promise.resolve({ id: ID }) })
const section = (name: string) => within(screen.getByRole("region", { name }))
beforeEach(() => { m.getBookingTravel.mockReset(); m.refresh.mockReset() })
afterEach(cleanup)


it('a fresh successful transport Retry shows the returned value after an acknowledged save',async()=>{
 const {updateBookingTransportToCity}=await import('@/lib/actions/booking-travel');vi.mocked(updateBookingTransportToCity).mockResolvedValueOnce({success:true});
 m.getBookingTravel.mockResolvedValueOnce(loaded).mockResolvedValueOnce({...loaded,transportToCity:'unavailable'}).mockResolvedValueOnce({...loaded,transportToCity:'not_needed'});
 const view=render(await open());m.refresh.mockImplementation(async()=>view.rerender(await open()));const select=()=>screen.getByLabelText('Who organizes and pays travel to the venue city') as HTMLSelectElement;
 expect(select().value).toBe('promoter');await act(async()=>fireEvent.change(select(),{target:{value:'artist'}}));await screen.findByText('Saved.');await screen.findByText(/Transport to the city could not be refreshed/);
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Retry transport to the city'})));await waitFor(()=>expect(screen.queryByRole('button',{name:'Retry transport to the city'})).toBeNull());expect(m.getBookingTravel).toHaveBeenCalledTimes(3);expect(vi.mocked(updateBookingTransportToCity)).toHaveBeenCalledTimes(1);expect(select().value).toBe('not_needed');
});