// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { BookingDashboardItem } from "@/lib/actions/bookings"
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/actions/artists", () => ({ getArtists: vi.fn().mockResolvedValue([]) }))
vi.mock("@/lib/actions/bookings", () => ({ createBooking: vi.fn() }))
import { DashboardContent } from "@/app/dashboard/dashboard-content"
import { EventCard } from "@/components/dashboard/event-card"
import { BookingCard } from "@/components/dashboard/booking-card"
import { StatsCard } from "@/components/dashboard/stats-card"
import { QuickActions } from "@/components/dashboard/quick-actions"
afterEach(cleanup)
it("puts creation actions before the work lists in keyboard reading order", () => {
  render(<DashboardContent {...props} />)
  const actions = screen.getByRole("region", { name: "Quick actions" })
  const events = screen.getByRole("region", { name: "Events in progress" })
  expect(Boolean(actions.compareDocumentPosition(events) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
})
it("gives the dashboard one primary page heading", () => {
  render(<DashboardContent {...props} />)
  expect(screen.queryByRole("heading", { level: 1, name: "Welcome back" })).toBeTruthy()
})
it("explains the supported next step when bookings are empty", () => {
  render(<DashboardContent {...props} />)
  const section = screen.getByRole("region", { name: "Bookings in progress" })
  expect(within(section).getByText("Create a booking to choose an artist and add a date.")).toBeTruthy()
})
it("preserves the stored calendar day for bookings in every operator timezone", () => {
  render(<DashboardContent {...props} bookings={[booking()]} />)
  const section = screen.getByRole("region", { name: "Bookings in progress" })
  expect(within(section).getByText("2", { exact: true })).toBeTruthy()
})
it("does not invent midnight when an event supplies a calendar date only", () => {
  render(<DashboardContent {...props} eventsInProgress={[{ id: "synthetic-date", date: "2030-01-02", title: "Synthetic date-only event", location: "Synthetic location" }]} />)
  expect(screen.getByText(/Synthetic location/).textContent).toBe("Synthetic location")
})
it("uses bounded grid tracks for side-by-side quick actions", () => {
  render(<QuickActions onNewBooking={() => {}} />)
  const actions = screen.getByRole("button", { name: "New booking" }).parentElement!
  expect(actions.className).toContain("sm:grid-cols-2")
  expect(actions.className).toContain("xl:grid-cols-1")
})
it("does not offer non-existent footer destinations as working links", () => {
  render(<DashboardContent {...props} />)
  const footer = screen.getByRole("contentinfo")
  expect(within(footer).queryAllByRole("link")).toHaveLength(0)
  expect(footer.textContent).toContain("Backbeat")
  expect(footer.textContent).toContain("unavailable")
})
it("renders missing event fields without leading punctuation and wraps long names", () => {
  const name = "SyntheticEventArtist".repeat(15)
  render(<EventCard month="JAN" day="2" artistName={name} venue="Synthetic venue" location="" />)
  expect(screen.getByText(/Synthetic venue/).textContent).toBe("Synthetic venue")
  expect(screen.getByRole("heading", { name }).className).toContain("break-words")
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.queryByRole("link")).toBeNull()
})
it("keeps long shared row content readable and the booking action on its own narrow row", () => {
  const name = "SyntheticLongArtist".repeat(15)
  const { container } = render(<BookingCard id="synthetic-long" month="JAN" day="2" artistName={name} venue="Synthetic venue" location="Synthetic address" time="09:45" />)
  expect(screen.getByRole("heading", { name }).className).toContain("break-words")
  expect(container.firstElementChild?.className).toContain("flex-col")
  expect(container.firstElementChild?.className).toContain("sm:flex-row")
  expect(screen.getByRole("link", { name: "Continue setup" }).getAttribute("href")).toBe("/dashboard/bookings/synthetic-long")
})
it("groups work in labelled regions and lists that can reflow without fixed side widths", () => {
  render(<DashboardContent {...props} bookings={[booking()]} eventsInProgress={[{ id: "synthetic-event", date: "2030-01-02T15:30:00", title: "Synthetic event", location: null }]} />)
  const events = screen.getByRole("region", { name: "Events in progress" })
  const bookings = screen.getByRole("region", { name: "Bookings in progress" })
  expect(within(events).getAllByRole("listitem")).toHaveLength(1)
  expect(within(bookings).getAllByRole("listitem")).toHaveLength(1)
  expect(within(events).getByRole("link", { name: /View all/ }).getAttribute("href")).toBe("/dashboard/events")
  expect(within(bookings).getByRole("link", { name: /View all/ }).getAttribute("href")).toBe("/dashboard/bookings")
  expect(screen.getByRole("region", { name: "Quick actions" })).toBeTruthy()
  expect(screen.getByRole("heading", { name: "Welcome back" }).className).toContain("break-words")
  expect(events.parentElement?.parentElement?.className).toContain("grid-cols-1")
})
it("lets the dashboard own booking creation from Quick Actions", () => {
  const onNewBooking = vi.fn()
  render(<QuickActions onNewBooking={onNewBooking} />)
  fireEvent.click(screen.getByRole("button", { name: "New booking" }))
  expect(onNewBooking).toHaveBeenCalledOnce()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(screen.getByRole("link", { name: "Add artist" }).getAttribute("href")).toBe("/dashboard/artists/new")
})
it("renders only the provided event start time, not an invented duration", () => {
  const date = "2030-01-02T15:30:00"
  render(<DashboardContent {...props} eventsInProgress={[{ id: "synthetic-event", date, title: "Synthetic event", location: "Synthetic location" }]} />)
  const expected = new Date(date).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })
  expect(screen.getByText(/Synthetic location/).textContent).toBe(`Synthetic location • ${expected}`)
})
it("shows persisted booking venue and address without substituting an artist city", () => {
  render(<DashboardContent {...props} bookings={[booking({ venue_name: "Synthetic venue", venue_address: "Synthetic address 42" })]} />)
  expect(screen.getByText(/Synthetic venue/).textContent).toBe("Synthetic address 42, Synthetic venue • 09:45")
  expect(screen.getByRole("link", { name: "Continue setup" }).getAttribute("href")).toBe("/dashboard/bookings/synthetic-booking")
})
const booking = (overrides: Partial<BookingDashboardItem> = {}): BookingDashboardItem => ({
  id: "synthetic-booking", artist_id: "synthetic-artist", date: "2030-01-02", start_time: "09:45", duration_minutes: null,
  status: "in_progress", venue_name: null, venue_address: null, artist: null, ...overrides,
})
const props = { welcomeMessage: "Welcome back", stats: { eventsInProgress: 7, bookingsInProgress: 99, totalArtists: 12, totalPromoters: 5 }, eventsInProgress: [], bookings: [], calendarToday: "2026-11-14" }
it("exposes only the four supported metrics with the filtered booking count", () => {
  render(<DashboardContent {...props} bookings={[booking(), booking({ id: "other", status: "cancelled" })]} />)
  expect(screen.queryByText("Performance in progress")).toBeNull()
  const summary = screen.getByRole("region", { name: "Workspace overview" })
  expect(within(summary).getAllByRole("term")).toHaveLength(4)
  expect(within(summary).getAllByRole("definition").map(el => el.textContent)).toEqual(["7", "1", "12", "5"])
})
it("shows the workspace promoter count as a card linking to the promoters list", () => {
  render(<DashboardContent {...props} />)
  const summary = screen.getByRole("region", { name: "Workspace overview" })
  const link = within(summary).getByRole("link", { name: /Promoters/ })
  expect(link.getAttribute("href")).toBe("/dashboard/promoters")
  expect(within(link).getByRole("term").textContent).toBe("Promoters")
  expect(within(link).getByRole("definition").textContent).toBe("5")
  expect(within(summary).getAllByRole("link")).toHaveLength(1)
})
it("renders a zero promoter count rather than hiding the card", () => {
  render(<DashboardContent {...props} stats={{ ...props.stats, totalPromoters: 0 }} />)
  const link = within(screen.getByRole("region", { name: "Workspace overview" })).getByRole("link", { name: /Promoters/ })
  expect(within(link).getByRole("definition").textContent).toBe("0")
})

// Compatibility checks: these existing behaviors are intentionally unchanged.
it.each(["Bookings in progress", "Quick actions"])("opens the real booking dialog from %s and can close it", async (name) => {
  render(<DashboardContent {...props} />)
  fireEvent.click(within(screen.getByRole("region", { name })).getByRole("button", { name: "New booking" }))
  expect(screen.getAllByRole("dialog")).toHaveLength(1)
  expect(await screen.findByText("No artists available in your workspace")).toBeTruthy()
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }))
  expect(screen.queryByRole("dialog")).toBeNull()
})
it("retains the standalone QuickActions dialog for existing callers", async () => {
  render(<QuickActions />)
  fireEvent.click(screen.getByRole("button", { name: "New booking" }))
  expect(await screen.findByText("No artists available in your workspace")).toBeTruthy()
  expect(screen.getAllByRole("dialog")).toHaveLength(1)
})
it("preserves string and zero StatsCard values", () => {
  render(<><StatsCard label="Synthetic string" value="12" /><StatsCard label="Synthetic zero" value={0} /></>)
  expect(screen.getAllByRole("definition").map(el => el.textContent)).toEqual(["12", "0"])
})
it("preserves the six-event preview and all in-progress booking rows", () => {
  const events = Array.from({ length: 7 }, (_, index) => ({ id: `synthetic-event-${index}`, title: `Synthetic event ${index}`, date: "2030-01-02T15:30:00", location: null }))
  const bookings = Array.from({ length: 8 }, (_, index) => booking({ id: `synthetic-booking-${index}` }))
  render(<DashboardContent {...props} eventsInProgress={events} bookings={bookings} />)
  expect(within(screen.getByRole("region", { name: "Events in progress" })).getAllByRole("listitem")).toHaveLength(6)
  expect(within(screen.getByRole("region", { name: "Bookings in progress" })).getAllByRole("listitem")).toHaveLength(8)
})
it.each([
  { venue: "", location: "", time: "09:45", expected: "09:45" },
  { venue: "Synthetic venue", location: "", time: "", expected: "Synthetic venue" },
  { venue: "", location: "Synthetic address", time: "09:45", expected: "Synthetic address • 09:45" },
])("keeps sparse shared booking props compatible: $expected", ({ expected, ...details }) => {
  render(<BookingCard id="synthetic-sparse" month="JAN" day="2" artistName="Synthetic artist" {...details} />)
  expect(screen.getByText(expected, { exact: true })).toBeTruthy()
})
it("names an event in progress by the artist stage name, then name, then the event title", () => {
  const event = { date: "2030-01-02", location: null }
  render(<DashboardContent {...props} eventsInProgress={[
    { ...event, id: "e1", title: "First night", artists: { name: "Alice Rossi", stage_name: "DJ Alice" } },
    { ...event, id: "e2", title: "Second night", artists: { name: "Bruno Bianchi", stage_name: null } },
    { ...event, id: "e3", title: "Third night", artists: null },
  ]} />)
  const section = screen.getByRole("region", { name: "Events in progress" })
  expect(within(section).getAllByRole("heading").map(el => el.textContent)).toEqual(expect.arrayContaining(["DJ Alice", "Bruno Bianchi", "Third night"]))
  expect(within(section).queryByText("Alice Rossi")).toBeNull()
})
it("renders the footer year from the configured calendar day, not a hard-coded year", () => {
  const { unmount } = render(<DashboardContent {...props} calendarToday="2031-01-01" />)
  expect(screen.getByText("© 2031 Backbeat. All rights reserved.")).toBeTruthy()
  expect(screen.queryByText(/© 2025/)).toBeNull()
  unmount()
  render(<DashboardContent {...props} />)
  expect(screen.getByText("© 2026 Backbeat. All rights reserved.")).toBeTruthy()
})

// ---- DASH-01: Overdue and Upcoming blocks inside "Events in progress" ----
const dashEvent = (id: string, date: string, extra: Record<string, unknown> = {}) => ({ id, date, title: `Synthetic ${id}`, location: "Synthetic place", status: "in_progress", ...extra })
const dashFixture = () => [
  ...Array.from({ length: 6 }, (_, i) => dashEvent(`past-${i + 1}`, `2026-11-0${i + 1}`)),
  dashEvent("past-7", "2026-11-13T21:00:00"),
  dashEvent("today", "2026-11-14"),
  dashEvent("tomorrow", "2026-11-15"),
  dashEvent("confirmed", "2026-11-16", { status: "confirmed" }),
]
const blockHeadings = (el: HTMLElement) => within(el).queryAllByRole("heading", { level: 3 }).filter((h) => h.id.startsWith("dashboard-events-")).map((h) => h.textContent)
it("DASH-01: splits in-progress events into Overdue (oldest first, capped at 6, with total) and Upcoming", () => {
  render(<DashboardContent {...props} eventsInProgress={dashFixture()} />)
  const section = screen.getByRole("region", { name: "Events in progress" })
  expect(blockHeadings(section)).toEqual(["Overdue", "Upcoming"])
  const overdue = within(section).getByRole("list", { description: "Showing 6 of 7 overdue events (dated before today, oldest first)." })
  expect(within(overdue).getAllByRole("listitem")).toHaveLength(6)
  const upcoming = within(section).getByRole("list", { description: "Showing 2 of 2 upcoming events (dated today or later, soonest first)." })
  expect(within(upcoming).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Synthetic today", "Synthetic tomorrow"])
  expect(within(overdue).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Synthetic past-1", "Synthetic past-2", "Synthetic past-3", "Synthetic past-4", "Synthetic past-5", "Synthetic past-6"])
  expect(within(section).queryByText(/Synthetic confirmed/)).toBeNull()
  expect(within(section).queryByText(/next 6/)).toBeNull()
  expect(within(section).getByRole("link", { name: "View all events" })).toBeTruthy()
})
it("DASH-01: overdue events are listed oldest first, upcoming soonest first", () => {
  const events = [dashEvent("c", "2026-11-20"), dashEvent("b", "2026-11-12"), dashEvent("d", "2026-11-14"), dashEvent("a", "2026-11-02")]
  render(<DashboardContent {...props} eventsInProgress={events} />)
  const section = screen.getByRole("region", { name: "Events in progress" })
  const [overdue, upcoming] = within(section).getAllByRole("list")
  const names = (list: HTMLElement) => within(list).getAllByRole("heading").map((h) => h.textContent)
  expect(names(overdue)).toEqual(["Synthetic a", "Synthetic b"])
  expect(names(upcoming)).toEqual(["Synthetic d", "Synthetic c"])
})
it("DASH-01: a block without events is not rendered", () => {
  render(<DashboardContent {...props} eventsInProgress={[dashEvent("future", "2026-12-01")]} />)
  const section = screen.getByRole("region", { name: "Events in progress" })
  expect(blockHeadings(section)).toEqual(["Upcoming"])
  expect(within(section).queryByText("Overdue")).toBeNull()
})
it("DASH-01: with no in-progress events the empty state stays and the KPI is untouched", () => {
  render(<DashboardContent {...props} eventsInProgress={[dashEvent("confirmed", "2026-11-16", { status: "confirmed" })]} />)
  expect(within(screen.getByRole("region", { name: "Events in progress" })).getByText("No events in progress at the moment")).toBeTruthy()
  expect(within(screen.getByRole("region", { name: "Workspace overview" })).getAllByRole("definition")[0].textContent).toBe("7")
})
it("DASH-01: the Events in progress KPI shows stats.eventsInProgress, not the list length", () => {
  render(<DashboardContent {...props} stats={{ ...props.stats, eventsInProgress: 42 }} eventsInProgress={dashFixture()} />)
  expect(within(screen.getByRole("region", { name: "Workspace overview" })).getAllByRole("definition")[0].textContent).toBe("42")
})
it.each(["", "not-a-day"])("DASH-01: unknown today (%j) shows one list without overdue or upcoming claims", (today) => {
  render(<DashboardContent {...props} calendarToday={today} eventsInProgress={dashFixture()} />)
  const section = screen.getByRole("region", { name: "Events in progress" })
  expect(blockHeadings(section)).toEqual([])
  expect(section.textContent).not.toMatch(/overdue|upcoming/i)
  const list = within(section).getByRole("list", { description: "Showing 6 of 9 in-progress events (in date order)." })
  expect(within(list).getAllByRole("listitem")).toHaveLength(6)
})
