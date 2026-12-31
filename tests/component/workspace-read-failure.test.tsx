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

function query(table: string) {
  const q: Record<string, unknown> = {}
  for (const method of ["select", "order", "range", "update", "insert", "delete", "in"]) q[method] = () => q
  q.eq = (column: string, value: unknown) => {
    if (column === "id") m.state.recordIds.push(value)
    return q
  }
  const answer = async () => {
    if (table === "onboarding_status") return m.state.onboarding
    if (table === "workspace_members") return { data: { workspace_id: WORKSPACE }, error: null }
    if (table === "bookings") return { data: { id: ID, workspace_id: WORKSPACE, artist_id: "artist-a", date: "2030-01-01", status: "in_progress", artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna" } }, error: null }
    if (table === "artists") return { data: { id: ID, workspace_id: WORKSPACE, stage_name: "DJ Moon", name: "Luna", email: "a@example.test", genres: [], social_links: [], documents: [] }, error: null }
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
vi.mock("@/lib/actions/booking-artist-contacts", () => ({ getBookingArtistContacts: vi.fn(async () => null) }))
vi.mock("@/app/dashboard/bookings/[id]/event-booking-client", () => ({
  EventBookingClient: ({ booking }: { booking: { id: string } }) => <p>Booking editor {booking.id}</p>,
}))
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

const pages = [
  ["booking", () => EventBookingPage({ params: Promise.resolve({ id: ID }) }), "Booking unavailable", "Unable to load the booking. Please try again.", `Booking editor ${ID}`],
  ["artist", () => ArtistPage({ params: Promise.resolve({ id: ID }) }), "Artist unavailable", "Unable to load the artist. Please try again.", `Artist profile ${ID}`],
] as const

it.each(pages)("WORKSPACE-01 a failed workspace read on a %s page shows Retry there, and Retry opens the same record", async (_name, open, heading, message, loaded) => {
  m.state.onboarding = FAILED
  // Before: getCurrentWorkspaceId redirected to /onboarding, so the page never rendered.
  const view = render(await open())
  expect(screen.getByRole("heading", { level: 1, name: heading })).toBeTruthy()
  expect(screen.getByRole("alert").textContent).toBe(message)
  expect(screen.queryByText(/PRIVATE_PROVIDER_DETAIL/)).toBeNull()
  expect(m.state.tables).not.toContain("workspace_members")

  m.state.onboarding = READY
  m.refresh.mockImplementationOnce(async () => view.rerender(await open()))
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })) })
  await waitFor(() => expect(screen.getByText(loaded)).toBeTruthy())
  // Same record, same URL: no navigation to the dashboard or to onboarding.
  expect(m.state.recordIds).toEqual([ID])
  expect(m.push).not.toHaveBeenCalled()
})

it("WORKSPACE-01 a truly absent workspace still goes to onboarding", async () => {
  m.state.onboarding = { data: null, error: { code: "PGRST116", message: "no rows" } }
  const failure = await EventBookingPage({ params: Promise.resolve({ id: ID }) }).catch((error: unknown) => error)
  expect(isRedirectError(failure)).toBe(true)
  expect((failure as { digest: string }).digest).toContain("/onboarding")
})

it.each([
  ["updateArtist", () => updateArtist(ID, { phone: "+39 999" })],
  ["updateBooking", () => updateBooking(ID, { notes: "Draft note" }, "2026-12-11T09:15:02.123456+00:00")],
] as const)("WORKSPACE-01 %s during a failed workspace read returns fixed copy, without a redirect or a write", async (_name, save) => {
  m.state.onboarding = FAILED
  // F1 (#86 review, 2026-12-18): a result, not a rejection, so the editor knows nothing was written.
  await expect(save()).resolves.toEqual({ success: false, error: "Unable to load your workspace. Please try again." })
  expect(m.state.tables).toEqual(["onboarding_status"])
})

it("WORKSPACE-01 Edit artist: a save during a failed workspace read keeps the form and the draft, shows the error and can be retried", async () => {
  render(<EditArtistPage params={Promise.resolve({ id: ID })} />)
  await screen.findByRole("textbox", { name: "Stage name" })
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 999" } })
  for (let i = 1; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Continue" }))

  m.state.onboarding = FAILED
  m.state.tables = []
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Unable to load your workspace. Please try again.")
  expect(m.state.tables).toEqual(["onboarding_status"])
  expect(m.push).not.toHaveBeenCalled()
  // Still on the form with the draft; the save can be sent again.
  const save = screen.getByRole("button", { name: "Save and complete" }) as HTMLButtonElement
  expect(save.disabled).toBe(false)
  for (let i = 1; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  expect((screen.getByRole("textbox", { name: "Phone number" }) as HTMLInputElement).value).toBe("+39 999")
})
