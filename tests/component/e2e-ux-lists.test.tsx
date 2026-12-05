// @vitest-environment jsdom
// Owner E2E on staging 2026-12-05: list and header fixes (BACKLOG F25).
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"

const { getBookings, listEvents, refresh } = vi.hoisted(() => ({ getBookings: vi.fn(), listEvents: vi.fn(), refresh: vi.fn() }))
vi.mock("@/lib/actions/bookings", () => ({ getBookings }))
vi.mock("@/lib/actions/events", () => ({ listEvents }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh }),
}))
import BookingsPage from "@/app/dashboard/bookings/page"
import EventsPage from "@/app/dashboard/events/page"
import { bookingCardActionLabel } from "@/components/dashboard/booking-card"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-05T10:00:00Z"))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const artist = { stage_name: "DJ Luna", name: "Luna" }

it.each([
  ["in_progress", "Continue setup"], ["hold", "Continue setup"], ["option", "Continue setup"],
  ["confirmed", "Open"], ["cancelled", "View"], ["completed", "View"], [undefined, "Continue setup"],
] as const)("labels the booking action for status %s as %s", (status, label) => {
  expect(bookingCardActionLabel(status)).toBe(label)
})

it("flags past bookings that are still open and leaves closed or future ones alone", async () => {
  getBookings.mockResolvedValueOnce([
    { id: "past-open", date: "2026-11-30", start_time: "10:30:00", status: "option", artist },
    { id: "past-done", date: "2026-11-22", start_time: "10:30:00", status: "completed", artist },
    { id: "future-open", date: "2026-12-20", start_time: "10:30:00", status: "in_progress", artist },
  ])
  render(await BookingsPage())
  const flags = screen.getAllByText("Date passed: update status")
  expect(flags).toHaveLength(1)
  expect(flags[0].closest("li")?.querySelector("a")?.getAttribute("href")).toBe("/dashboard/bookings/past-open")
})

it("shows the year only for bookings outside the current year", async () => {
  getBookings.mockResolvedValueOnce([
    { id: "this-year", date: "2026-12-20", start_time: "10:30:00", status: "confirmed", artist },
    { id: "next-year", date: "2027-08-08", start_time: "00:30:00", status: "in_progress", artist },
  ])
  render(await BookingsPage())
  expect(screen.getByText("2027")).toBeTruthy()
  expect(screen.queryByText("2026")).toBeNull()
})

const event = (id: string, date: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, title: `Night ${id}`, date, location: "Club Nova", status, artists: null, promoters: null, ...extra,
})

it("groups events into upcoming (soonest first) and past (most recent first)", async () => {
  listEvents.mockResolvedValueOnce([
    event("p1", "2026-10-01", "confirmed"), event("u2", "2027-01-10", "confirmed"),
    event("u1", "2026-12-15", "in_progress"), event("p2", "2026-11-20", "cancelled"),
  ])
  render(await EventsPage())
  const titles = (name: string) => within(screen.getByRole("region", { name })).getAllByRole("link").map((l) => l.textContent)
  expect(titles("Upcoming")).toEqual(["Night u1", "Night u2"])
  expect(titles("Past")).toEqual(["Night p2", "Night p1"])
})

it("filters events by status from the URL and marks the active filter", async () => {
  listEvents.mockResolvedValueOnce([event("a", "2026-12-15", "confirmed"), event("b", "2026-12-16", "cancelled")])
  render(await EventsPage({ searchParams: Promise.resolve({ status: "cancelled" }) }))
  expect(screen.queryByText("Night a")).toBeNull()
  expect(screen.getByText("Night b")).toBeTruthy()
  expect(screen.getByRole("link", { name: "Cancelled" }).getAttribute("aria-current")).toBe("page")
})

it("ignores unknown event filters and says so honestly when a status has no events", async () => {
  listEvents.mockResolvedValueOnce([event("a", "2026-12-15", "confirmed")])
  render(await EventsPage({ searchParams: Promise.resolve({ status: "in_progress" }) }))
  expect(screen.getByText("No events with this status.")).toBeTruthy()
  cleanup()
  listEvents.mockResolvedValueOnce([event("a", "2026-12-15", "confirmed")])
  render(await EventsPage({ searchParams: Promise.resolve({ status: "bogus" }) }))
  expect(screen.getByText("Night a")).toBeTruthy()
})

it("does not repeat the artist when the event title already is the artist, and names a missing venue", async () => {
  listEvents.mockResolvedValueOnce([
    event("x", "2026-12-15", "cancelled", { title: "DJ Luna", location: null, artists: { stage_name: "DJ Luna", name: "Luna" } }),
  ])
  render(await EventsPage())
  expect(screen.getAllByText("DJ Luna")).toHaveLength(1)
  expect(screen.getByText("No venue")).toBeTruthy()
})
