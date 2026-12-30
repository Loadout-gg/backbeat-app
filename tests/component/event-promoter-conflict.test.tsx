// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// EVENT-01 and PROMOTER-01: a conflict writes nothing, keeps the draft and offers to load the
// current record. router.refresh() renders the real page again, with its reads, inside the
// transition: a page that answers "unavailable" or "not found" replaces whatever was mounted.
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
type Page = React.ReactNode | Promise<React.ReactNode>
let show: (page: Page) => void
function Route({ initial }: { initial: Page }) {
  const [page, setPage] = React.useState(initial)
  React.useLayoutEffect(() => { show = setPage }, [])
  return page instanceof Promise ? React.use(page) : page
}
/** What a refresh delivers: the page rendered from its own reads, or the not-found screen. */
const rendered = (page: () => Promise<React.ReactNode>) => page().catch((error: { digest?: string }) => {
  if (error.digest?.includes("404")) return <p>Not found screen</p>
  throw error
})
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
  const open = async (first: object = stored) => {
    read.mockResolvedValueOnce(first)
    render(<Route initial={await page()} />)
    mocks.router.refresh.mockImplementation(() => show(rendered(page)))
  }
  const newer = { ...stored, [otherKey]: elsewhere, updated_at: V2 }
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

    read.mockResolvedValue(newer)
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

  it(`${record}: a failed read during the load keeps the editor and its draft, says so, and can be tried again`, async () => {
    await conflicted()
    const field = screen.getByLabelText(edited)
    read.mockRejectedValue(new Error("private database detail"))
    for (let attempt = 0; attempt < 2; attempt++) {
      await press(copy.load)
      expect(screen.getByRole("alert").textContent).toBe(copy.loadFailed)
      // The same mounted field, not a new editor.
      expect(screen.getByLabelText(edited)).toBe(field)
      expect(value(edited)).toBe("Renamed")
      expect((field as HTMLInputElement).disabled).toBe(false)
      expect(screen.queryByText(/private database detail/)).toBeNull()
    }
    // Still the old version: a save made now is refused again, never written over the newer record.
    update.mockResolvedValueOnce({ success: false, error: copy.conflict, conflict: true })
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Renamed" }), V1)

    read.mockReset()
    read.mockResolvedValue(newer)
    await press(copy.load)
    expect(value(edited)).toBe(stored[key as keyof typeof stored])
    expect(value(other)).toBe(elsewhere)
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText(copy.loaded)).toBeTruthy()
  })

  it(`${record}: deleted meanwhile, the load says it is gone, not that the read failed, and keeps the draft`, async () => {
    await conflicted()
    read.mockResolvedValue(null)
    await press(copy.load)
    expect(screen.queryByText("Not found screen")).toBeNull()
    expect(screen.getByRole("alert").textContent).toBe(copy.gone)
    expect(copy.gone).not.toBe(copy.loadFailed)
    expect(value(edited)).toBe("Renamed")
    expect(mocks.router.refresh).not.toHaveBeenCalled()
  })

  it(`${record}: the draft is replaced only when the read has answered, and cannot be edited while waiting`, async () => {
    await conflicted()
    let answer: (current: unknown) => void = () => {}
    read.mockImplementationOnce(() => new Promise(resolve => { answer = resolve }))
    read.mockResolvedValue(newer)
    await press(copy.load)
    expect(value(edited)).toBe("Renamed")
    expect((screen.getByLabelText(edited) as HTMLInputElement).disabled).toBe(true)
    await press("Loading...")
    expect(read).toHaveBeenCalledTimes(2)
    await act(async () => answer(newer))
    expect(value(edited)).toBe(stored[key as keyof typeof stored])
    expect((screen.getByLabelText(edited) as HTMLInputElement).disabled).toBe(false)
  })

  it(`${record}: a failed first read keeps the Retry screen, and Retry opens the ${record}`, async () => {
    read.mockRejectedValueOnce(new Error("private database detail"))
    render(<Route initial={await page()} />)
    mocks.router.refresh.mockImplementation(() => show(rendered(page)))
    expect(screen.getByRole("alert").textContent).toBe(unavailable)
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull()
    read.mockResolvedValue(stored)
    await press("Retry")
    expect(value(edited)).toBe(stored[key as keyof typeof stored])
  })

  it(`${record}: an edited draft keeps its version when a refresh brings a newer copy; an untouched one follows it`, async () => {
    await open()
    read.mockResolvedValue(newer)
    const refreshed = await page()
    type(edited, "Mine")
    await act(async () => show(refreshed))
    expect(value(edited)).toBe("Mine")
    update.mockResolvedValue({ success: false, error: copy.conflict, conflict: true })
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Mine" }), V1)
    cleanup()

    await open()
    await act(async () => show(refreshed))
    expect(value(other)).toBe(elsewhere)
    type(edited, "Mine")
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.objectContaining({ [key]: "Mine", [otherKey]: elsewhere }), V2)
  })

  it(`${record}: an editor without a token still asks the server, which refuses it; the load recovers`, async () => {
    await open({ ...stored, updated_at: undefined })
    update.mockResolvedValueOnce({ success: false, error: copy.conflict, conflict: true })
    await press("Save changes")
    expect(update).toHaveBeenLastCalledWith(ID, expect.anything(), "")
    read.mockResolvedValue(stored)
    await press(copy.load)
    expect(screen.getByText(copy.loaded)).toBeTruthy()
  })
}

it("event: after a load the rest of the page is refreshed too, and a failed option read cannot cost a draft", async () => {
  mocks.getEvent.mockResolvedValueOnce(storedEvent)
  render(<Route initial={await EventPage(params)} />)
  mocks.router.refresh.mockImplementation(() => show(rendered(() => EventPage(params))))
  mocks.updateEvent.mockResolvedValueOnce({ success: false, error: EVENT_VERSION_COPY.conflict, conflict: true })
  type("Location", "Mine")
  await press("Save changes")
  mocks.listPromoters.mockRejectedValue(new Error("private database detail"))
  mocks.getEvent.mockRejectedValueOnce(new Error("private database detail"))
  await press(EVENT_VERSION_COPY.load)
  expect(value("Location")).toBe("Mine")
  mocks.listPromoters.mockResolvedValue([])
  mocks.getEvent.mockResolvedValue({ ...storedEvent, title: "Renamed elsewhere", updated_at: V2 })
  await press(EVENT_VERSION_COPY.load)
  expect(screen.getByRole("heading", { level: 1, name: "Renamed elsewhere" })).toBeTruthy()
  expect(value("Title *")).toBe("Renamed elsewhere")
  expect(screen.getByText(EVENT_VERSION_COPY.loaded)).toBeTruthy()
})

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
