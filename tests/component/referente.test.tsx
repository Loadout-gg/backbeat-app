// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({
  assignArtist: vi.fn(), assignBooking: vi.fn(), context: vi.fn(), refresh: vi.fn(), getBookings: vi.fn(),
}))
vi.mock("@/lib/actions/referente", () => ({
  assignArtistReferente: mocks.assignArtist, assignBookingReferente: mocks.assignBooking, getReferenteContext: mocks.context,
}))
vi.mock("@/lib/actions/bookings", () => ({ getBookings: mocks.getBookings }))
vi.mock("@/lib/actions/artist-export", () => ({ exportArtistsCsv: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: mocks.refresh }),
}))
import { ReferenteControl } from "@/components/dashboard/referente-control"
import ArtistsListClient from "@/app/dashboard/artists/artists-list-client"
import BookingsPage from "@/app/dashboard/bookings/page"
import type { ReferenteContext } from "@/lib/referente"
import type { ArtistDirectoryEntry } from "@/lib/artist-list"

const ME = "11111111-1111-4111-8111-111111111111"
const BEA = "22222222-2222-4222-8222-222222222222"
const ARTIST = "33333333-3333-4333-8333-333333333333"
const BOOKING = "44444444-4444-4444-8444-444444444444"
const members = [{ userId: ME, displayName: "Mo Member" }, { userId: BEA, displayName: "Bea Admin" }]
const member: ReferenteContext = { currentUserId: ME, canAssignAnyone: false, members }
const admin: ReferenteContext = { currentUserId: ME, canAssignAnyone: true, members }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.assignArtist.mockResolvedValue({ success: true })
  mocks.assignBooking.mockResolvedValue({ success: true })
})
afterEach(cleanup)

it("member on an empty slot: one 'Assign to me' action with compare-and-set on null", async () => {
  render(<ReferenteControl subject={{ kind: "artist", id: ARTIST }} current={null} context={member} />)
  expect(screen.getByTestId("referente-current").textContent).toBe("To assign")
  expect(screen.queryByRole("combobox")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Assign to me" }))
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  expect(mocks.assignArtist).toHaveBeenCalledExactlyOnceWith(ARTIST, ME, null)
})

it("member on own slot: 'Remove me'; on another member's slot: no action", async () => {
  render(<ReferenteControl subject={{ kind: "booking", id: BOOKING, status: "confirmed" }} current={ME} context={member} />)
  expect(screen.getByTestId("referente-current").textContent).toBe("You")
  fireEvent.click(screen.getByRole("button", { name: "Remove me" }))
  await waitFor(() => expect(mocks.assignBooking).toHaveBeenCalledExactlyOnceWith(BOOKING, null, ME, "confirmed"))
  cleanup()
  render(<ReferenteControl subject={{ kind: "artist", id: ARTIST }} current={BEA} context={member} />)
  expect(screen.getByTestId("referente-current").textContent).toBe("Bea Admin")
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.getByText("Only an admin can change another member's assignment.")).toBeTruthy()
})

it("admin picks any active member or none; the saved value is compare-and-set on the current one", async () => {
  render(<ReferenteControl subject={{ kind: "booking", id: BOOKING, status: "in_progress" }} current={BEA} context={admin} />)
  const select = screen.getByLabelText("Change referente") as HTMLSelectElement
  expect([...select.options].map((option) => option.textContent)).toEqual(["Choose…", "No referente (to assign)", "You"])
  const save = screen.getByRole("button", { name: "Save referente" }) as HTMLButtonElement
  expect(save.disabled).toBe(true)
  fireEvent.change(select, { target: { value: "none" } })
  fireEvent.click(save)
  await waitFor(() => expect(mocks.assignBooking).toHaveBeenCalledExactlyOnceWith(BOOKING, null, BEA, "in_progress"))
})

it("shows the fixed refusal copy and does not refresh on failure", async () => {
  mocks.assignArtist.mockResolvedValueOnce({ success: false, error: "Someone else is already the referente. Reload to see who." })
  render(<ReferenteControl subject={{ kind: "artist", id: ARTIST }} current={null} context={member} />)
  fireEvent.click(screen.getByRole("button", { name: "Assign to me" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Someone else is already the referente. Reload to see who.")
  expect(mocks.refresh).not.toHaveBeenCalled()
})

it("completed and cancelled bookings are locked; a failed team read offers no change", () => {
  render(<ReferenteControl subject={{ kind: "booking", id: BOOKING, status: "completed" }} current={BEA} context={admin} />)
  expect(screen.getByText("Completed and cancelled bookings keep their referente.")).toBeTruthy()
  expect(screen.queryByRole("button")).toBeNull()
  cleanup()
  render(<ReferenteControl subject={{ kind: "artist", id: ARTIST }} current={BEA} context={null} />)
  expect(screen.getByTestId("referente-current").textContent).toBe("Assigned")
  expect(screen.queryByRole("button")).toBeNull()
})

const entry = (id: string, stage_name: string, referente_user_id: string | null): ArtistDirectoryEntry =>
  ({ id, stage_name, name: null, surname: null, genres: [], location: null, fee: null, currency: null, referente_user_id })

it("artists list: My artists and To assign filters, and a referente column with names", () => {
  render(<ArtistsListClient artists={[entry("a", "Aurora", ME), entry("b", "Borealis", BEA), entry("c", "Cirrus", null)]} referenteContext={member} />)
  const rows = () => within(screen.getByRole("region", { name: "Artists table" })).getAllByRole("link").map((link) => link.textContent)
  expect(rows()).toEqual(["Aurora", "View details", "Edit", "Borealis", "View details", "Edit", "Cirrus", "View details", "Edit"].filter((text) => !["View details", "Edit"].includes(text)))
  expect(screen.getByText("Bea Admin")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "My artists" }))
  expect(rows()).toEqual(["Aurora"])
  fireEvent.click(screen.getByRole("button", { name: "To assign" }))
  expect(rows()).toEqual(["Cirrus"])
  fireEvent.click(screen.getByRole("button", { name: "All artists" }))
  expect(rows()).toHaveLength(3)
})

it("artists list: without the team read, no referente filter is offered", () => {
  render(<ArtistsListClient artists={[entry("a", "Aurora", ME)]} referenteContext={null} />)
  expect(screen.queryByRole("navigation", { name: "Filter artists by referente" })).toBeNull()
  expect(screen.getByText("Assigned")).toBeTruthy()
})

it("ROSTER-03: an active filter whose team read fails on refresh shows every artist matching the search, then returns with the controls", () => {
  const artists = [entry("a", "Aurora", ME), entry("b", "Borealis", BEA), entry("c", "Cirrus", null), entry("d", "Aurelia", BEA)]
  const { rerender } = render(<ArtistsListClient artists={artists} referenteContext={member} />)
  const rows = () => within(screen.getByRole("region", { name: "Artists table" })).getAllByRole("link")
    .map((link) => link.textContent).filter((text) => !["View details", "Edit"].includes(text ?? ""))
  fireEvent.change(screen.getByRole("searchbox", { name: "Search artists" }), { target: { value: "Aur" } })
  fireEvent.click(screen.getByRole("button", { name: "To assign" }))
  // "To assign" + "Aur" matches nothing: the genuine empty state names both.
  expect(screen.getByText("No artists match this search and filter.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "My artists" }))
  expect(rows()).toEqual(["Aurora"])

  // Refresh: the team read fails, so the controls go and the filter no longer narrows the list.
  rerender(<ArtistsListClient artists={artists} referenteContext={null} />)
  expect(screen.queryByRole("navigation", { name: "Filter artists by referente" })).toBeNull()
  expect(rows()).toEqual(["Aurelia", "Aurora"])
  fireEvent.change(screen.getByRole("searchbox", { name: "Search artists" }), { target: { value: "Zzz" } })
  expect(screen.getByText("No artists match your search.")).toBeTruthy()
  fireEvent.change(screen.getByRole("searchbox", { name: "Search artists" }), { target: { value: "Aur" } })

  // Team data returns: the controls and the earlier choice come back together.
  rerender(<ArtistsListClient artists={artists} referenteContext={member} />)
  expect(screen.getByRole("button", { name: "My artists" }).getAttribute("aria-pressed")).toBe("true")
  expect(rows()).toEqual(["Aurora"])
})

const booking = (id: string, status: string, referente_user_id: string | null) => ({
  id, artist_id: ARTIST, date: "2030-05-01", start_time: "21:00:00", duration_minutes: null, status, hold_expires_on: null,
  created_at: "2026-11-01T00:00:00Z", referente_user_id, venue_name: `Venue ${id}`, venue_address: null, artist: { stage_name: "Aurora", name: null },
})

it("bookings page: My bookings and To assign (open bookings only), combined with the status filter", async () => {
  mocks.getBookings.mockResolvedValue([
    booking("mine", "confirmed", ME), booking("bea", "in_progress", BEA), booking("open", "hold", null), booking("done", "cancelled", null),
  ])
  mocks.context.mockResolvedValue(member)
  const venues = () => screen.queryAllByText(/^Venue /).map((node) => node.textContent?.split(" •")[0])
  render(await BookingsPage({ searchParams: Promise.resolve({ referente: "unassigned" }) }))
  expect(venues()).toEqual(["Venue open"])
  const nav = screen.getByRole("navigation", { name: "Filter bookings by status" })
  expect(within(nav).getByRole("link", { name: "Confirmed" }).getAttribute("href")).toBe("/dashboard/bookings?status=confirmed&referente=unassigned")
  cleanup()
  render(await BookingsPage({ searchParams: Promise.resolve({ referente: "mine", status: "confirmed" }) }))
  expect(venues()).toEqual(["Venue mine"])
  expect(screen.getByText("Referente: You")).toBeTruthy()
  const referenteNav = screen.getByRole("navigation", { name: "Filter bookings by referente" })
  expect(within(referenteNav).getByRole("link", { name: "Everyone's" }).getAttribute("href")).toBe("/dashboard/bookings?status=confirmed")
})

it("bookings page: a failed team read ignores the referente filter instead of showing a false empty list", async () => {
  mocks.getBookings.mockResolvedValue([booking("bea", "in_progress", BEA)])
  mocks.context.mockRejectedValue(new Error("private"))
  render(await BookingsPage({ searchParams: Promise.resolve({ referente: "mine" }) }))
  expect(screen.queryAllByText(/^Venue /)).toHaveLength(1)
  expect(screen.queryByRole("navigation", { name: "Filter bookings by referente" })).toBeNull()
  expect(screen.queryByText("private")).toBeNull()
})
