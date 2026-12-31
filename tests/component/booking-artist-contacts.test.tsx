// @vitest-environment jsdom
// Artist contacts tab (BACKLOG F6, Simone 2026-12-31): read-only team contacts of the booking's artist.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const m = vi.hoisted(() => ({ read: vi.fn(), refresh: vi.fn(), updateBooking: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/actions/booking-artist-contacts", () => ({ getBookingArtistContacts: m.read }))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking: m.updateBooking, deleteBooking: vi.fn(), updateBookingStatus: vi.fn() }))
import { BookingArtistContactsPanel } from "@/components/dashboard/booking-artist-contacts-panel"
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingArtistContacts } from "@/lib/actions/booking-artist-contacts"
import type { BookingWithArtist } from "@/lib/actions/bookings"

const empty = { name: null, phone: null, email: null }
const contacts: BookingArtistContacts = {
  tourManager: { name: "Tina TM", phone: "+39 (333) 001-122", email: "tina@example.test" },
  manager: { name: "Mario Manager", phone: null, email: null },
}
const panel = (props: Partial<React.ComponentProps<typeof BookingArtistContactsPanel>> = {}) =>
  <BookingArtistContactsPanel bookingId="booking-a" artistId="artist-a" artistName="DJ Moon" contacts={contacts} readId="r1" {...props} />
const card = (name: string) => within(screen.getByRole("article", { name }))
beforeEach(() => { m.read.mockReset(); m.refresh.mockReset(); m.updateBooking.mockReset() })
afterEach(cleanup)

it("shows saved contacts with phone and email links, and says which fields are missing", () => {
  render(panel())
  expect(card("Tour manager").getByText("Tina TM")).toBeTruthy()
  expect(card("Tour manager").getByRole("link", { name: "+39 (333) 001-122" }).getAttribute("href")).toBe("tel:+39333001122")
  expect(card("Tour manager").getByRole("link", { name: "tina@example.test" }).getAttribute("href")).toBe("mailto:tina@example.test")
  expect(card("Manager").getByText("Mario Manager")).toBeTruthy()
  expect(card("Manager").getAllByText("Not saved")).toHaveLength(2)
  expect(card("Manager").queryByRole("link")).toBeNull()
  expect(screen.queryByRole("textbox")).toBeNull()
})

it("shows free text that is not one number or address as text, never as a link", () => {
  render(panel({ contacts: { tourManager: { name: null, phone: "+39 333 / ask Tina", email: "a@example.test?bcc=b@example.test" }, manager: empty } }))
  expect(card("Tour manager").getByText("+39 333 / ask Tina")).toBeTruthy()
  expect(card("Tour manager").queryByRole("link")).toBeNull()
})

it("says that none are saved and links to Edit artist in a new tab", () => {
  render(panel({ contacts: { tourManager: empty, manager: { ...empty, name: "  " } } }))
  expect(screen.getByText("No tour manager or manager saved. Add them in Edit artist, under Team contacts.")).toBeTruthy()
  expect(screen.queryByRole("article")).toBeNull()
  const edit = screen.getByRole("link", { name: "Edit artist (opens in a new tab)" })
  expect(edit.getAttribute("href")).toBe("/dashboard/artists/artist-a/edit")
  expect(edit.getAttribute("target")).toBe("_blank")
})

it("a failed read is unavailable, never empty; Retry re-reads only the contacts", async () => {
  m.read.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(null).mockResolvedValueOnce(contacts)
  render(panel({ contacts: null }))
  expect(screen.getByRole("alert").textContent).toBe("Artist contacts could not be loaded.")
  expect(screen.queryByText(/No tour manager/)).toBeNull()
  for (let attempt = 0; attempt < 2; attempt++) {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry artist contacts" })) })
    expect(screen.getByText("Still unavailable. Please try again.")).toBeTruthy()
    expect(screen.queryByText(/No tour manager/)).toBeNull()
  }
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry artist contacts" })) })
  expect(card("Tour manager").getByText("Tina TM")).toBeTruthy()
  expect(screen.queryByRole("alert")).toBeNull()
  expect(m.read).toHaveBeenLastCalledWith("booking-a")
  expect(m.refresh).not.toHaveBeenCalled()
})

it("a failed page re-read or Refresh keeps the last contacts and says so", async () => {
  m.read.mockRejectedValueOnce(new Error("down"))
  const view = render(panel())
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh contacts" })) })
  expect(screen.getByRole("status").textContent).toBe("Artist contacts could not be refreshed. Showing the last loaded contacts.")
  expect(card("Tour manager").getByText("Tina TM")).toBeTruthy()
  view.rerender(panel({ contacts: null, readId: "r2" }))
  expect(screen.getByRole("alert").textContent).toBe("Artist contacts could not be refreshed. Showing the last loaded contacts.")
  expect(card("Tour manager").getByText("Tina TM")).toBeTruthy()
})

it("in the booking editor: reachable by keyboard, keeps the booking draft and the refreshed contacts across tabs", async () => {
  const booking = {
    fee_amount_minor: null, fee_currency: null, id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a",
    date: "2030-05-01", start_time: "19:00:00", venue_name: null, venue_address: null, contact_name_main: null,
    contact_phone_main: null, contact_email_main: null, duration_minutes: 60, notes: null, status: "in_progress", created_at: "", updated_at: "",
    artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: null, profile_image_url: null },
  } as BookingWithArtist
  m.read.mockResolvedValueOnce({ ...contacts, tourManager: { ...contacts.tourManager, name: "New TM" } })
  render(<EventBookingClient booking={booking} artistContactsPanel={panel()} />)
  fireEvent.change(screen.getByLabelText("Venue name"), { target: { value: "Unsaved venue" } })
  const tabs = within(screen.getByRole("tablist", { name: "Booking sections" }))
  const performance = tabs.getByRole("tab", { name: "Performance" })
  performance.focus()
  fireEvent.keyDown(performance, { key: "End" })
  await waitFor(() => expect(tabs.getByRole("tab", { name: "Artist contacts", selected: true })).toBe(document.activeElement))
  const body = screen.getByRole("tabpanel", { name: "Artist contacts" })
  expect(body.textContent).not.toContain("coming soon")
  await act(async () => { fireEvent.click(within(body).getByRole("button", { name: "Refresh contacts" })) })
  expect(within(body).getByText("New TM")).toBeTruthy()
  fireEvent.keyDown(tabs.getByRole("tab", { name: "Artist contacts" }), { key: "Home" })
  await waitFor(() => expect(performance.getAttribute("aria-selected")).toBe("true"))
  expect((screen.getByLabelText("Venue name") as HTMLInputElement).value).toBe("Unsaved venue")
  act(() => tabs.getByRole("tab", { name: "Artist contacts" }).focus())
  await waitFor(() => expect(within(screen.getByRole("tabpanel", { name: "Artist contacts" })).getByText("New TM")).toBeTruthy())
  act(() => tabs.getByRole("tab", { name: "Documents" }).focus())
  await waitFor(() => expect(screen.getByRole("tabpanel", { name: "Documents" }).textContent).toContain("This section is coming soon."))
  expect(m.updateBooking).not.toHaveBeenCalled()
})
