// @vitest-environment jsdom
// DATE-01 on New event and the event editor: years outside 2000 to 2100 are not written.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const mocks = vi.hoisted(() => ({
  getEvent: vi.fn(), createEvent: vi.fn(), updateEvent: vi.fn(), deleteEvent: vi.fn(), listPromoters: vi.fn(), listEvents: vi.fn(), getArtists: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
}))
vi.mock("@/lib/actions/events", () => ({
  getEvent: mocks.getEvent, createEvent: mocks.createEvent, updateEvent: mocks.updateEvent, deleteEvent: mocks.deleteEvent,
  listPromoters: mocks.listPromoters, listEvents: mocks.listEvents,
}))
vi.mock("@/lib/actions/artists", () => ({ getArtists: mocks.getArtists }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => mocks.router,
}))
import EventPage from "@/app/dashboard/events/[id]/page"
import NewEventPage from "@/app/dashboard/events/new/page"

const ID = "11111111-1111-4111-8111-111111111111"
const stored = { id: ID, title: "Synthetic Night", date: "2010-03-01", location: "Rome", status: "confirmed", artist_id: null, promoter_id: null, updated_at: "2026-12-01T10:00:00.123456+00:00" }
beforeEach(() => {
  for (const mock of Object.values(mocks)) if ("mockReset" in mock) mock.mockReset()
  mocks.router.push.mockReset()
  mocks.getEvent.mockResolvedValue(stored)
  mocks.getArtists.mockResolvedValue([])
  mocks.listPromoters.mockResolvedValue([])
  mocks.createEvent.mockResolvedValue({ success: false, error: "Synthetic stop" })
  mocks.updateEvent.mockResolvedValue({ success: true })
})
afterEach(cleanup)

async function newEvent(date: string) {
  render(<NewEventPage />)
  await waitFor(() => expect((screen.getByRole("button", { name: "Create event" }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.change(screen.getByLabelText("Title *"), { target: { value: "Synthetic Night" } })
  fireEvent.change(screen.getByLabelText("Date *"), { target: { value: date } })
  await act(async () => { fireEvent.submit(screen.getByRole("button", { name: "Create event" }).closest("form")!) })
}

it.each([["1999-12-31", false], ["2000-01-01", true], ["2100-12-31", true], ["2101-01-01", false], ["0026-12-14", false], ["2612-12-14", false]])(
  "New event date %s is written=%s", async (value, written) => {
    await newEvent(value)
    expect(mocks.createEvent).toHaveBeenCalledTimes(written ? 1 : 0)
    if (!written) {
      expect(screen.getByRole("alert").textContent).toBe("Enter an event date between 2000 and 2100")
      expect((screen.getByLabelText("Title *") as HTMLInputElement).value).toBe("Synthetic Night")
    }
  },
)

it("event editor: an unrelated edit on an in-range (past) event saves; an out-of-range date does not", async () => {
  render(await EventPage({ params: Promise.resolve({ id: ID }) }))
  fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Milan" } })
  fireEvent.change(screen.getByLabelText("Date *"), { target: { value: "2101-01-01" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save changes" })) })
  expect(mocks.updateEvent).not.toHaveBeenCalled()
  expect(screen.getByRole("alert").textContent).toBe("Enter an event date between 2000 and 2100")
  expect((screen.getByLabelText("Location") as HTMLInputElement).value).toBe("Milan")
  fireEvent.change(screen.getByLabelText("Date *"), { target: { value: "2010-03-01" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save changes" })) })
  expect(mocks.updateEvent).toHaveBeenCalledExactlyOnceWith(ID, expect.objectContaining({ date: "2010-03-01", location: "Milan" }), stored.updated_at)
})
