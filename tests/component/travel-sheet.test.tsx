// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ getTravelSheetSource: vi.fn(), notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND") }) }))
vi.mock("@/lib/actions/travel-sheet", () => ({ getTravelSheetSource: mocks.getTravelSheetSource }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  notFound: mocks.notFound,
}))
import TravelSheetPage from "@/app/dashboard/bookings/[id]/travel-sheet/page"
import { EMPTY_SHEET_BOOKING_DETAILS, type TravelSheetSource } from "@/lib/travel-sheet"

const id = "11111111-1111-4111-8111-111111111111"
const source: TravelSheetSource = {
  booking: {
    id, date: "2026-12-05", start_time: "23:30", duration_minutes: 120, status: "option",
    venue_name: "Club Nova", venue_address: null, contact_name_main: "Luca Main", contact_phone_main: "+39 1",
    ...EMPTY_SHEET_BOOKING_DETAILS,
  },
  artist: { stage_name: "DJ TEST Claude", name: "Claude", surname: null, phone: "+39 2", dj_equipment: null, sound_system: null, tour_manager_name: null, tour_manager_phone: null, manager_name: null, manager_phone: null },
  promoter: null, eventTitle: null, workspaceName: "Agency",
  legs: [{
    id: "l1", direction: "inbound", mode: "Flight", carrier: "ITA", reference: "AZ1",
    depart_place: "FCO", depart_date: "2026-12-05", depart_time: "10:00", depart_zone: null,
    arrive_place: "LIN", arrive_date: "2026-12-05", arrive_time: "11:00", arrive_zone: null,
    travellers: "Claude, Buddy", driver_name: "Marco", driver_phone: "+39 4",
  }],
  stays: [],
}

async function renderPage() {
  render(await TravelSheetPage({ params: Promise.resolve({ id }) }))
}

beforeEach(() => { mocks.getTravelSheetSource.mockResolvedValue(source) })
afterEach(cleanup)

it("renders the sheet sections in order with the not-confirmed notice and a browser print button", async () => {
  const print = vi.fn()
  vi.stubGlobal("print", print)
  await renderPage()
  expect(screen.getByRole("heading", { level: 1, name: "TRAVEL SHEET" })).toBeTruthy()
  expect(screen.getByText("DJ TEST Claude • DJ TEST Claude @ Club Nova • 05/12/2026")).toBeTruthy()
  expect(screen.getByText("Not confirmed (Option)")).toBeTruthy()
  expect(screen.getAllByRole("heading", { level: 2 }).map(h => h.textContent))
    .toEqual(["PROMOTER", "HOTEL", "CLUB", "PERFORMANCE", "TRAVEL", "EMERGENCY CONTACTS", "ARTIST CONTACT"])
  const travel = screen.getByRole("region", { name: "TRAVEL" })
  expect(within(travel).getByText("FCO · 05/12/2026 · 10:00")).toBeTruthy()
  expect(within(travel).getByText("Claude, Buddy")).toBeTruthy()
  expect(within(screen.getByRole("region", { name: "PERFORMANCE" })).getByText("01:30 (next day)")).toBeTruthy()
  expect(screen.getByRole("link", { name: /Back to booking/ }).getAttribute("href")).toBe(`/dashboard/bookings/${id}`)
  fireEvent.click(screen.getByRole("button", { name: "Print / Save as PDF" }))
  expect(print).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
})

it("shows an honest error and no print button when a read fails", async () => {
  mocks.getTravelSheetSource.mockRejectedValue(new Error("The travel sheet could not be loaded. Reload to try again."))
  await renderPage()
  expect(screen.getByRole("alert").textContent).toBe("The travel sheet could not be loaded. Reload to try again.")
  expect(screen.queryByRole("button", { name: "Print / Save as PDF" })).toBeNull()
  expect(screen.queryByText("TRAVEL SHEET")).toBeNull()
})

it("returns not found for a booking outside the workspace", async () => {
  mocks.getTravelSheetSource.mockResolvedValue(null)
  await expect(TravelSheetPage({ params: Promise.resolve({ id }) })).rejects.toThrow("NEXT_NOT_FOUND")
})
