// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// EVENT-01 and PROMOTER-01: a conflict writes nothing, keeps the draft and offers to load the
// current record. router.refresh() re-reads the page like the server does, inside the transition.
const mocks = vi.hoisted(() => ({
  getEvent: vi.fn(), updateEvent: vi.fn(), listPromoters: vi.fn(), getArtists: vi.fn(),
  getPromoter: vi.fn(), updatePromoter: vi.fn(),
  router: { push: vi.fn(), refresh: vi.fn() },
}))
vi.mock("@/lib/actions/events", () => ({
  getEvent: mocks.getEvent, updateEvent: mocks.updateEvent, deleteEvent: vi.fn(), listPromoters: mocks.listPromoters, getEventBookingStatus: vi.fn(),
}))
vi.mock("@/lib/actions/promoters", () => ({
  getPromoter: mocks.getPromoter, updatePromoter: mocks.updatePromoter, createPromoter: vi.fn(), deletePromoter: vi.fn(),
}))
vi.mock("@/lib/actions/artists", () => ({ getArtists: mocks.getArtists }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => mocks.router,
}))
import EventPage from "@/app/dashboard/events/[id]/page"
import EditPromoterPage from "@/app/dashboard/promoters/[id]/edit/page"
import { EVENT_VERSION_COPY, PROMOTER_VERSION_COPY } from "@/lib/event-promoter-version"

const ID = "11111111-1111-4111-8111-111111111111"
const V1 = "2026-12-01T10:00:00.123456+00:00"
const V2 = "2026-12-01T10:05:00.654321+00:00"
const V3 = "2026-12-01T10:07:30.000001+00:00"
const storedEvent = { id: ID, title: "Synthetic Night", date: "2030-03-01", location: "Rome", status: "confirmed", artist_id: null, promoter_id: null,
  booking_id: null, start_time: "21:00:00", fee_amount_minor: 10000, fee_currency: "EUR", updated_at: V1 }
const storedPromoter = { id: ID, name: "Marta Rossi", company_name: "Nightwave Srl", email: null, phone: "+39 1", notes: null, updated_at: V1 }
const params = { params: Promise.resolve({ id: ID }) }
const editors = [
  { record: "event", page: () => EventPage(params), read: mocks.getEvent, update: mocks.updateEvent, stored: storedEvent, copy: EVENT_VERSION_COPY,
    edited: "Title *", other: "Location", otherKey: "location", elsewhere: "Milan", key: "title", unavailable: "Unable to load the event. Please try again." },
  { record: "promoter", page: () => EditPromoterPage(params), read: mocks.getPromoter, update: mocks.updatePromoter, stored: storedPromoter, copy: PROMOTER_VERSION_COPY,
    edited: "Name *", other: "Phone", otherKey: "phone", elsewhere: "+39 2", key: "name", unavailable: "Unable to load the promoter. Please try again." },
]
let show: (page: React.ReactNode) => void
function Route({ initial }: { initial: React.ReactNode }) {
  const [page, setPage] = React.useState(initial)
  React.useLayoutEffect(() => { show = setPage }, [])
  return page
}
/** The next refresh delivers this page render, as the server would. */
const nextRefresh = (page: React.ReactNode) => mocks.router.refresh.mockImplementationOnce(() => show(page))
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value
const type = (label: string, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } })
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })) })

beforeEach(() => {
  for (const mock of [mocks.getEvent, mocks.updateEvent, mocks.getPromoter, mocks.updatePromoter, mocks.router.push, mocks.router.refresh]) mock.mockReset()
  mocks.getArtists.mockResolvedValue([])
  mocks.listPromoters.mockResolvedValue([])
})
afterEach(cleanup)

for (const { record, page, read, update, stored, copy, edited, other, otherKey, elsewhere, key, unavailable } of editors) {
  const open = async () => { read.mockResolvedValueOnce(stored); render(<Route initial={await page()} />) }
  const conflicted = async () => {
    update.mockResolvedValueOnce({ success: false, error: copy.conflict, conflict: true })
    await open()
    type(edited, "Renamed")
    await press("Save changes")
  }

  it(`${record}: a conflict keeps the draft and the page; loading the current ${record} replaces the draft and the next save uses its version`, async () => {
    await conflicted()
    expect(update).toHaveBeenCalledExactlyOnceWith(ID, expect.objectContaining({ [key]: "Renamed" }), V1)
    expect(screen.getByRole("alert").textContent).toBe(copy.conflict)
    expect(value(edited)).toBe("Renamed")
    expect(mocks.router.push).not.toHaveBeenCalled()

    read.mockResolvedValueOnce({ ...stored, [otherKey]: elsewhere, updated_at: V2 })
    nextRefresh(await page())
    await press(copy.load)
    expect(value(edited)).toBe(stored[key as keyof typeof stored])
    expect(value(other)).toBe(elsewhere)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByRole("button", { name: copy.load })).toBeNull()
    expect(screen.getByText(copy.loaded)).toBeTruthy()

    update.mockResolvedValueOnce({ success: true, promoter: storedPromoter, version: V3 })
    type(edited, "Renamed again")
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Renamed again", [otherKey]: elsewhere }), V2)
    expect(mocks.router.push).toHaveBeenCalledOnce()
  })

  it(`${record}: a load that brings nothing new keeps the draft, says so and can be tried again`, async () => {
    await conflicted()
    await press(copy.load)
    expect(screen.getByRole("alert").textContent).toBe(copy.loadFailed)
    expect(value(edited)).toBe("Renamed")
    read.mockResolvedValueOnce({ ...stored, [otherKey]: elsewhere, updated_at: V2 })
    nextRefresh(await page())
    await press(copy.load)
    expect(mocks.router.refresh).toHaveBeenCalledTimes(2)
    expect(value(other)).toBe(elsewhere)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it(`${record}: a failed read during the load is not "not found"; Retry opens the current ${record}`, async () => {
    await conflicted()
    read.mockRejectedValueOnce(new Error("private database detail"))
    nextRefresh(await page())
    await press(copy.load)
    expect(screen.getByRole("alert").textContent).toBe(unavailable)
    expect(screen.queryByText("private database detail")).toBeNull()
    read.mockResolvedValueOnce({ ...stored, [otherKey]: elsewhere, updated_at: V2 })
    nextRefresh(await page())
    await press("Retry")
    expect(value(other)).toBe(elsewhere)
    type(edited, "Renamed")
    update.mockResolvedValueOnce({ success: true, promoter: storedPromoter, version: V3 })
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Renamed" }), V2)
  })

  it(`${record}: an edited draft keeps its version when a refresh brings a newer copy; an untouched one follows it`, async () => {
    await open()
    read.mockResolvedValue({ ...stored, [otherKey]: elsewhere, updated_at: V2 })
    const newer = await page()
    type(edited, "Mine")
    await act(async () => show(newer))
    expect(value(edited)).toBe("Mine")
    update.mockResolvedValue({ success: false, error: copy.conflict, conflict: true })
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Mine" }), V1)
    cleanup()

    await open()
    await act(async () => show(newer))
    expect(value(other)).toBe(elsewhere)
    type(edited, "Mine")
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Mine", [otherKey]: elsewhere }), V2)
  })

  it(`${record}: an editor without a token still asks the server, which refuses it; the load recovers`, async () => {
    read.mockResolvedValueOnce({ ...stored, updated_at: undefined })
    update.mockResolvedValueOnce({ success: false, error: copy.conflict, conflict: true })
    render(<Route initial={await page()} />)
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.anything(), "")
    read.mockResolvedValueOnce(stored)
    nextRefresh(await page())
    await press(copy.load)
    expect(screen.getByText(copy.loaded)).toBeTruthy()
  })
}

it("promoter: a second save from the same form uses the version the first save returned", async () => {
  mocks.getPromoter.mockResolvedValueOnce(storedPromoter)
  mocks.updatePromoter.mockResolvedValue({ success: true, promoter: storedPromoter, version: V2 })
  render(<Route initial={await EditPromoterPage(params)} />)
  type("Name *", "First")
  await press("Save changes")
  type("Name *", "Second")
  await press("Save changes")
  expect(mocks.updatePromoter.mock.calls.map(call => call[2])).toEqual([V1, V2])
})
