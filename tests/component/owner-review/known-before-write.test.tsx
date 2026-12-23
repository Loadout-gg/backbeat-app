// @vitest-environment jsdom
// Alberto's review of PR #86 (Telegram, 2026-12-11), point 1: getCurrentWorkspaceId itself tells a
// failed onboarding-status read from a truly absent workspace. Real getCurrentWorkspaceId,
// getBooking, getArtist and updateArtist over a fake Supabase client; real next/navigation
// redirect, so a redirect escapes the pages exactly as in Next. router.refresh is mocked to
// re-render the server page: page-wiring evidence, not a Next runtime refresh.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { isRedirectError } from "next/dist/client/components/redirect-error"

const ID = "11111111-1111-4111-8111-111111111111"
const WORKSPACE = "22222222-2222-4222-8222-222222222222"
const FAILED = { data: null, error: { code: "08006", message: "PRIVATE_PROVIDER_DETAIL" } }
const READY = { data: { workspace_id: WORKSPACE }, error: null }

const m = vi.hoisted(() => ({
  refresh: vi.fn(), push: vi.fn(),
  state: { onboarding: null as unknown, tables: [] as string[], recordIds: [] as unknown[] },
}))

const memory={artist:{phone:"+39 1000"},booking:{venue_name:"Original venue"},writes:[] as any[]};
function query(table: string) {
 let payload:any;
  const q: Record<string, unknown> = {}
  for (const method of ["select", "order", "range", "update", "insert", "delete", "in"]) q[method] = () => q
  q.update=(input:any)=>{payload=input;return q};
  q.eq = (column: string, value: unknown) => {
    if (column === "id") m.state.recordIds.push(value)
    return q
  }
  const answer = async () => {
    if(payload){memory.writes.push({table,payload:{...payload}}); Object.assign(table==='artists'?memory.artist:memory.booking,payload); return {data:{id:ID},error:null}}
    if (table === "onboarding_status") return m.state.onboarding
    if (table === "workspace_members") return { data: { workspace_id: WORKSPACE }, error: null }
    if (table === "bookings") return { data: { id: ID, workspace_id: WORKSPACE, artist_id: "artist-a", date: "2030-01-01", status: "in_progress", artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna" } }, error: null }
    if (table === "artists") return { data: { id: ID, workspace_id: WORKSPACE, stage_name: "DJ Moon", name: "Luna", phone: memory.artist.phone, email: "a@example.test", genres: [], social_links: [], documents: [] }, error: null }
    return { data: null, error: null }
  }
  q.single = answer
  q.maybeSingle = answer
  return q
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-a" } }, error: null }) },
    from: (table: string) => { m.state.tables.push(table); return query(table) },
  }),
}))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: m.refresh, push: m.push, back: vi.fn() }),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/actions/bookings", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/actions/bookings")>(),
  getBookings: vi.fn(async () => []),
}))
vi.mock("@/lib/actions/booking-events", () => ({ getBookingEventLink: vi.fn(async () => null) }))
vi.mock("@/lib/actions/events", () => ({ listPromoters: vi.fn(async () => []), listEvents: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payments", () => ({ getBookingPayments: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payment-receipts", () => ({ getBookingPaymentReceipts: vi.fn(async () => ({ enabled: false })) }))
vi.mock("@/lib/actions/booking-travel", () => ({ getBookingTravel: vi.fn(async () => ({ legs: [], stays: [], transportToCity: null })) }))
vi.mock("@/lib/actions/artist-travel-documents", () => ({ getArtistTravelProfile: vi.fn(async () => null) }))
vi.mock("@/lib/actions/referente", () => ({ getReferenteContext: vi.fn(async () => null) }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
vi.mock("@/app/dashboard/artists/[id]/artist-profile-client", () => ({
  ArtistProfileClient: ({ artist }: { artist: { id: string } }) => <p>Artist profile {artist.id}</p>,
}))
import EventBookingPage from "@/app/dashboard/bookings/[id]/page"
import ArtistPage from "@/app/dashboard/artists/[id]/page"
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"
import { updateArtist } from "@/lib/actions/artists"
import { updateBooking } from "@/lib/actions/bookings"

beforeEach(() => {
  m.refresh.mockReset(); m.push.mockReset()
  m.state.onboarding = READY; m.state.tables = []; m.state.recordIds = []
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })


it('known pre-write failure must not resend a reverted artist phone',async()=>{
 memory.writes=[]; memory.artist.phone='+39 1000'; render(<EditArtistPage params={Promise.resolve({id:ID})}/>);
 await screen.findByRole('textbox',{name:'Stage name'}); const phone=()=>screen.getByRole('textbox',{name:'Phone number'});
 const steps=(n:string)=>{for(let i=0;i<3;i++) fireEvent.click(screen.getByRole('button',{name:n}))}; const save=()=>fireEvent.click(screen.getByRole('button',{name:'Save and complete'}));
 fireEvent.change(phone(),{target:{value:'+39 2222'}});steps('Continue');m.state.onboarding=FAILED;save();await screen.findByRole('alert');expect(memory.writes).toHaveLength(0);
 memory.artist.phone='+39 3333';m.state.onboarding=READY;steps('Previous');fireEvent.change(phone(),{target:{value:'+39 1000'}});fireEvent.change(screen.getByRole('textbox',{name:'Stage name'}),{target:{value:'Revised name'}});steps('Continue');save();await waitFor(()=>expect(memory.writes).toHaveLength(1));expect(memory.artist.phone).toBe('+39 3333');
});
it('known pre-write failure must not resend a reverted booking venue',async()=>{
 memory.writes=[];memory.booking.venue_name='Original venue';const booking={id:ID,workspace_id:WORKSPACE,artist_id:ID,date:'2026-10-12',status:'in_progress',start_time:'19:00:00',duration_minutes:60,fee_amount_minor:null,fee_currency:null,venue_name:'Original venue',notes:'Original note',updated_at:'2026-12-11T09:15:02.123456+00:00',artist:{stage_name:'DJ Moon',name:'Luna'}};
 render(<EventBookingClient booking={booking as any}/>);const venue=screen.getByLabelText('Venue name');const save=()=>fireEvent.click(screen.getByRole('button',{name:'Update booking'}));
 fireEvent.change(venue,{target:{value:'Draft venue'}});m.state.onboarding=FAILED;save();await screen.findByRole('alert');expect(memory.writes).toHaveLength(0);
 memory.booking.venue_name='Colleague venue';m.state.onboarding=READY;fireEvent.change(venue,{target:{value:'Original venue'}});fireEvent.change(screen.getByLabelText('Venue address'),{target:{value:'New address'}});save();await waitFor(()=>expect(memory.writes).toHaveLength(1));expect(memory.booking.venue_name).toBe('Colleague venue');
});
