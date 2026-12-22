// @vitest-environment jsdom
// UX recon U4 (2026-12-21): same-day order, events header on narrow screens, dark field border (BACKLOG F48, F41).
import fs from "node:fs"
import path from "node:path"
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"

const { listEvents } = vi.hoisted(() => ({ listEvents: vi.fn() }))
vi.mock("@/lib/actions/events", () => ({ listEvents }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: vi.fn() }),
}))
import EventsPage from "@/app/dashboard/events/page"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-05T10:00:00Z"))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const event = (id: string, date: string, start_time?: string | null) => ({
  id, title: id, date, start_time, location: null, status: "confirmed", artists: null, promoters: null,
})
const titles = (name: string) =>
  within(screen.getByRole("region", { name })).getAllByRole("link").map((link) => link.textContent)

it.each([
  ["Upcoming", "2026-12-20", "2026-12-21", ["early", "late", "untimed-a", "untimed-b", "other-day"]],
  ["Past", "2026-11-20", "2026-11-19", ["early", "late", "untimed-a", "untimed-b", "other-day"]],
])("%s: same-day events run by start time, untimed last in the order read", async (region, day, otherDay, expected) => {
  listEvents.mockResolvedValueOnce([
    event("other-day", otherDay, "08:00:00"),
    event("untimed-a", day, null),
    event("late", day, "22:30:00"),
    event("untimed-b", day),
    event("early", day, "09:00:00"),
  ])
  render(await EventsPage())
  expect(titles(region)).toEqual(expected)
})

it("keeps the order read for same-day events with the same start time", async () => {
  listEvents.mockResolvedValueOnce([event("z", "2026-12-20", "21:00:00"), event("a", "2026-12-20", "21:00:00")])
  render(await EventsPage())
  expect(titles("Upcoming")).toEqual(["z", "a"])
})

// jsdom has no layout: this pins the same wrapping utilities the Promoters header uses.
it("lets the page header wrap on narrow screens", async () => {
  listEvents.mockResolvedValueOnce([])
  render(await EventsPage())
  const header = screen.getByRole("heading", { level: 1, name: "Events" }).parentElement?.parentElement
  expect([...(header?.classList ?? [])]).toEqual(expect.arrayContaining(["flex-wrap", "gap-3"]))
})

it("gives dark-theme field borders at least 3:1 against the card", () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), "app/globals.css"), "utf8")
  const start = css.indexOf(".dark {")
  const dark = css.slice(start, css.indexOf("}", start))
  // Neutral OKLCH only (chroma 0): relative luminance is lightness cubed.
  const luminance = (name: string) => {
    const match = dark.match(new RegExp(`--${name}:\\s*oklch\\(([\\d.]+) 0 0\\);`))
    if (!match) throw new Error(`--${name} is not a neutral oklch() colour in .dark`)
    return Number(match[1]) ** 3
  }
  const utility = css.match(/--border-color-input:\s*var\(--([a-z-]+)\);/)?.[1] ?? "input"
  expect((luminance(utility) + 0.05) / (luminance("card") + 0.05)).toBeGreaterThanOrEqual(3)
})
