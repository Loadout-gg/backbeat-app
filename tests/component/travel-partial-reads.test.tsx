// @vitest-environment jsdom
// Review R09 (handoff batch 5): legs, accommodation and transport to the city load independently.
// router.refresh is mocked to re-render the server page: page-wiring evidence, not a Next runtime refresh.
// Alberto, 2026-12-11: a part's Retry re-reads only that part (getBookingTravel), never the page.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const m = vi.hoisted(() => ({ getBookingTravel: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: m.refresh, push: vi.fn(), back: vi.fn() }),
}))
vi.mock("@/lib/actions/bookings", () => ({
  getBooking: vi.fn(async () => ({ id: "11111111-1111-4111-8111-111111111111", artist_id: "artist-a", date: "2030-05-01", status: "confirmed", artist: { stage_name: "DJ Moon", name: "Luna" } })),
  getBookings: vi.fn(async () => []),
}))
vi.mock("@/lib/actions/booking-events", () => ({ getBookingEventLink: vi.fn(async () => null) }))
vi.mock("@/lib/actions/events", () => ({ listPromoters: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payments", () => ({ getBookingPayments: vi.fn(async () => []) }))
vi.mock("@/lib/actions/booking-payment-receipts", () => ({ getBookingPaymentReceipts: vi.fn(async () => ({ enabled: false })) }))
vi.mock("@/lib/actions/booking-travel", () => ({
  getBookingTravel: m.getBookingTravel, createTravelLeg: vi.fn(), updateTravelLeg: vi.fn(), deleteTravelLeg: vi.fn(),
  createBookingStay: vi.fn(), updateBookingStay: vi.fn(), deleteBookingStay: vi.fn(), updateBookingTransportToCity: vi.fn(),
}))
vi.mock("@/lib/actions/artist-travel-documents", () => ({ getArtistTravelProfile: vi.fn(async () => null) }))
vi.mock("@/lib/actions/referente", () => ({ getReferenteContext: vi.fn(async () => null) }))
vi.mock("@/components/dashboard/travel-document-scan-controls", () => ({ ScanDownloadButton: () => null }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) } }) }))
// Only the two travel panels matter here: the editor shell renders them as given.
vi.mock("@/app/dashboard/bookings/[id]/event-booking-client", () => ({
  EventBookingClient: ({ travelPanel, accommodationPanel }: { travelPanel: React.ReactNode; accommodationPanel: React.ReactNode }) =>
    <>{travelPanel}{accommodationPanel}</>,
}))
import EventBookingPage from "@/app/dashboard/bookings/[id]/page"

const ID = "11111111-1111-4111-8111-111111111111"
const leg = {
  id: "leg-1", booking_id: ID, direction: "inbound", mode: "flight", carrier: "Sky Air", reference: "SK100",
  depart_place: "Rome", depart_date: "2030-05-01", depart_time: null, depart_zone: null, arrive_place: "Milan",
  arrive_date: "2030-05-01", arrive_time: null, arrive_zone: null, travellers: null, driver_name: null, driver_phone: null, notes: null,
}
const stay = {
  id: "stay-1", booking_id: ID, name: "Hotel Moon", address: null, check_in_on: "2030-05-01", check_out_on: "2030-05-02",
  confirmation_ref: null, notes: null, phone: null, web: null, booking_name: null, early_check_in: null, late_check_out: null,
  breakfast_by: null, dinner_by: null, room_credit: null,
}
const loaded = { legs: [leg], stays: [stay], transportToCity: "promoter" }
const open = () => EventBookingPage({ params: Promise.resolve({ id: ID }) })
const section = (name: string) => within(screen.getByRole("region", { name }))
beforeEach(() => { m.getBookingTravel.mockReset(); m.refresh.mockReset() })
afterEach(cleanup)

const parts = [
  ["legs", "Travel legs", "Travel legs could not be loaded. Reload the page to try again.", "Retry travel legs"],
  ["stays", "Accommodation", "Accommodation could not be loaded. Reload the page to try again.", "Retry accommodation"],
  ["transportToCity", "Transport to the city", "Transport to the city could not be loaded. Reload the page to try again.", "Retry transport to the city"],
] as const

function expectLoaded(part: string) {
  if (part === "legs") expect(section("Travel legs").getByText(/Sky Air/)).toBeTruthy()
  if (part === "stays") expect(section("Accommodation").getByText("Hotel Moon")).toBeTruthy()
  if (part === "transportToCity") expect((screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement).value).toBe("promoter")
}

it.each(parts)("R09 a failed %s read shows only that part as unavailable, with its own retry; the other parts stay visible", async (part, heading, message, retry) => {
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, [part]: "unavailable" }).mockResolvedValue(loaded)
  const view = render(await open())
  expect(section(heading).getByRole("alert").textContent).toBe(message)
  // Never an empty state for the failed part.
  expect(screen.queryByText(/^No (travel legs|accommodation) yet\.$/)).toBeNull()
  for (const [other] of parts) if (other !== part) expectLoaded(other)
  expect(screen.getAllByRole("button", { name: /^Retry / }).map(button => button.textContent)).toEqual([retry])

  m.refresh.mockImplementation(async () => view.rerender(await open()))
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: retry })) })
  await waitFor(() => expectLoaded(part))
  expect(screen.queryByRole("button", { name: /^Retry / })).toBeNull()
  for (const [other] of parts) expectLoaded(other)
})

it("R09 a request that cannot be scoped at all shows each part as unavailable, never as empty", async () => {
  m.getBookingTravel.mockRejectedValueOnce(new Error("Not authenticated"))
  render(await open())
  for (const [, heading, message] of parts) expect(section(heading).getByRole("alert").textContent).toBe(message)
  expect(screen.queryByText(/^No (travel legs|accommodation) yet\.$/)).toBeNull()
})

// Codex P2 on #86: a page refresh (router.refresh after a save) re-reads every part. A part that
// loaded before and fails on that request keeps its last data and any open editor; only a
// never-loaded part shows unavailable. A part's own Retry then re-reads only that part.
async function refreshWith(view: ReturnType<typeof render>, next: unknown) {
  m.getBookingTravel.mockResolvedValueOnce(next)
  await act(async () => { view.rerender(await open()) })
  await waitFor(() => expect(m.getBookingTravel).toHaveBeenCalledTimes(2))
}

it("R09 an open travel leg draft and the loaded legs survive a page refresh whose legs read fails", async () => {
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, stays: "unavailable" })
  const view = render(await open())
  fireEvent.click(section("Travel legs").getByRole("button", { name: /^Edit travel leg:/ }))
  fireEvent.change(screen.getByLabelText("Carrier"), { target: { value: "Unsaved Draft Air" } })

  await refreshWith(view, { ...loaded, legs: "unavailable" })
  await waitFor(() => expect(section("Accommodation").getByText("Hotel Moon")).toBeTruthy())
  expect((screen.getByLabelText("Carrier") as HTMLInputElement).value).toBe("Unsaved Draft Air")
  expect(section("Travel legs").getByRole("alert").textContent).toBe("Travel legs could not be refreshed. Showing the last loaded legs; unsaved changes are kept.")
  expect(section("Travel legs").getByRole("button", { name: "Retry travel legs" })).toBeTruthy()
  expect(screen.queryByText("Travel legs could not be loaded. Reload the page to try again.")).toBeNull()
  expect(screen.queryByText(/^No travel legs yet\.$/)).toBeNull()
})

it("R09 an open accommodation draft and the loaded stays survive a page refresh whose stays read fails", async () => {
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, legs: "unavailable" })
  const view = render(await open())
  fireEvent.click(section("Accommodation").getByRole("button", { name: "Edit accommodation: Hotel Moon" }))
  fireEvent.change(screen.getByLabelText("Accommodation name"), { target: { value: "Unsaved Draft Hotel" } })

  await refreshWith(view, { ...loaded, stays: "unavailable" })
  await waitFor(() => expect(section("Travel legs").getByText(/Sky Air/)).toBeTruthy())
  expect((screen.getByLabelText("Accommodation name") as HTMLInputElement).value).toBe("Unsaved Draft Hotel")
  expect(section("Accommodation").getByRole("alert").textContent).toBe("Accommodation could not be refreshed. Showing the last loaded accommodation; unsaved changes are kept.")
  expect(screen.queryByText("Accommodation could not be loaded. Reload the page to try again.")).toBeNull()
  expect(screen.queryByText(/^No accommodation yet\.$/)).toBeNull()
})

it("R09 a loaded transport choice survives a page refresh whose transport read fails", async () => {
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, legs: "unavailable" })
  const view = render(await open())
  await refreshWith(view, { ...loaded, transportToCity: "unavailable" })
  await waitFor(() => expect(section("Travel legs").getByText(/Sky Air/)).toBeTruthy())
  expect((screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement).value).toBe("promoter")
  expect(screen.getByText("Transport to the city could not be refreshed. Showing the last loaded choice.")).toBeTruthy()
  expect(screen.queryByText("Transport to the city could not be loaded. Reload the page to try again.")).toBeNull()
})

it("R09 a section that never loaded still shows unavailable with Retry after a failed Retry", async () => {
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, legs: "unavailable" }).mockResolvedValueOnce({ ...loaded, legs: "unavailable" })
  render(await open())
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry travel legs" })) })
  await waitFor(() => expect(section("Travel legs").getByRole("status").textContent).toBe("Still unavailable. Please try again."))
  expect(section("Travel legs").getByRole("alert").textContent).toBe("Travel legs could not be loaded. Reload the page to try again.")
  expect(section("Travel legs").getByRole("button", { name: "Retry travel legs" })).toBeTruthy()
  expect(screen.queryByText(/^No travel legs yet\.$/)).toBeNull()
  expect(section("Travel legs").queryByRole("button", { name: /^Edit travel leg:/ })).toBeNull()
})

// Alberto, 2026-12-11, point 3: Retry on a travel section while the booking read itself fails.
it("R09 a travel Retry while the booking read also fails keeps the open drafts, and they are still there after recovery", async () => {
  const { getBooking } = await import("@/lib/actions/bookings")
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, stays: "unavailable" })
  const view = render(await open())
  m.refresh.mockImplementation(async () => view.rerender(await open()))
  fireEvent.click(section("Travel legs").getByRole("button", { name: /^Edit travel leg:/ }))
  fireEvent.change(screen.getByLabelText("Carrier"), { target: { value: "Unsaved Draft Air" } })

  // The booking read fails from now on; the accommodation read is still failing too.
  vi.mocked(getBooking).mockRejectedValue(new Error("Unable to load the booking."))
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, stays: "unavailable" })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry accommodation" })) })
  await waitFor(() => expect(section("Accommodation").getByRole("status").textContent).toBe("Still unavailable. Please try again."))
  expect(screen.queryByRole("heading", { name: "Booking unavailable" })).toBeNull()
  expect((screen.getByLabelText("Carrier") as HTMLInputElement).value).toBe("Unsaved Draft Air")

  // Recovery: the accommodation read works again. The draft is still there.
  m.getBookingTravel.mockResolvedValueOnce(loaded)
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry accommodation" })) })
  await waitFor(() => expect(section("Accommodation").getByText("Hotel Moon")).toBeTruthy())
  expect((screen.getByLabelText("Carrier") as HTMLInputElement).value).toBe("Unsaved Draft Air")
  expect(vi.mocked(getBooking)).toHaveBeenCalledTimes(1)
  expect(m.refresh).not.toHaveBeenCalled()
  vi.mocked(getBooking).mockReset()
})

// Alberto, 2026-12-11, point 4b: an empty list read before is not "none" after a failed re-read.
it.each([
  ["stays", "Accommodation", /^No accommodation yet\.$/, "Accommodation could not be refreshed. Showing the last loaded accommodation; unsaved changes are kept."],
  ["legs", "Travel legs", /^No travel legs yet\.$/, "Travel legs could not be refreshed. Showing the last loaded legs; unsaved changes are kept."],
] as const)("R09 an empty %s list is not shown as 'none yet' after a failed re-read", async (part, heading, empty, stale) => {
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, [part]: [] })
  const view = render(await open())
  expect(section(heading).getByText(empty)).toBeTruthy()
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, [part]: "unavailable" })
  await act(async () => { view.rerender(await open()) })
  expect(section(heading).getByRole("alert").textContent).toBe(stale)
  expect(section(heading).queryByText(empty)).toBeNull()
})

// Codex P2 on #86 (discussion_r4888301984): a part's Retry result belongs to the page read it was
// started from. Any newer page read of that part, success or failure, discards it.
const sections = [
  ["legs", "Travel legs", [], "Retry travel legs", "Travel legs could not be refreshed. Showing the last loaded legs; unsaved changes are kept."],
  ["stays", "Accommodation", [], "Retry accommodation", "Accommodation could not be refreshed. Showing the last loaded accommodation; unsaved changes are kept."],
  ["transportToCity", "Transport to the city", null, "Retry transport to the city", "Transport to the city could not be refreshed. Showing the last loaded choice."],
] as const

function openDraft(part: string) {
  if (part === "legs") {
    fireEvent.click(section("Travel legs").getByRole("button", { name: /^Edit travel leg:/ }))
    fireEvent.change(screen.getByLabelText("Carrier"), { target: { value: "Unsaved Draft Air" } })
  }
  if (part === "stays") {
    fireEvent.click(section("Accommodation").getByRole("button", { name: "Edit accommodation: Hotel Moon" }))
    fireEvent.change(screen.getByLabelText("Accommodation name"), { target: { value: "Unsaved Draft Hotel" } })
  }
}

function expectDraft(part: string) {
  if (part === "legs") expect((screen.getByLabelText("Carrier") as HTMLInputElement).value).toBe("Unsaved Draft Air")
  if (part === "stays") expect((screen.getByLabelText("Accommodation name") as HTMLInputElement).value).toBe("Unsaved Draft Hotel")
}

it.each(sections)("R09 a %s Retry result is discarded by a newer page read: a later failed read shows unavailable with Retry, the newer data and the open draft", async (part, _heading, empty, retry, stale) => {
  m.getBookingTravel
    .mockResolvedValueOnce({ ...loaded, [part]: "unavailable" })
    .mockResolvedValueOnce({ ...loaded, [part]: empty })
  const view = render(await open())
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: retry })) })
  await waitFor(() => expect(screen.queryByRole("button", { name: retry })).toBeNull())

  // A newer page read brings newer data; the user opens an editor on it.
  m.getBookingTravel.mockResolvedValueOnce(loaded)
  await act(async () => { view.rerender(await open()) })
  expectLoaded(part)
  openDraft(part)

  // The page read after that fails for this part.
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, [part]: "unavailable" })
  await act(async () => { view.rerender(await open()) })
  expect(m.getBookingTravel).toHaveBeenCalledTimes(4)
  expect(screen.getByText(stale)).toBeTruthy()
  expect(screen.getByRole("button", { name: retry })).toBeTruthy()
  // The open editor on the newer row is still there with its draft (the row itself is the editor now).
  if (part === "transportToCity") expectLoaded(part)
  expectDraft(part)
  expect(screen.queryByText(/^No (travel legs|accommodation) yet\.$/)).toBeNull()
})

it.each(sections)("R09 a %s Retry result is discarded by a newer failed page read too: the part shows unavailable with Retry", async (part, _heading, _empty, retry, stale) => {
  m.getBookingTravel
    .mockResolvedValueOnce({ ...loaded, [part]: "unavailable" })
    .mockResolvedValueOnce(loaded)
  const view = render(await open())
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: retry })) })
  await waitFor(() => expectLoaded(part))
  openDraft(part)

  // Two failed page reads in a row are still two reads: the Retry result is not shown as current.
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, [part]: "unavailable" })
  await act(async () => { view.rerender(await open()) })
  expect(m.getBookingTravel).toHaveBeenCalledTimes(3)
  expect(screen.getByText(stale)).toBeTruthy()
  expect(screen.getByRole("button", { name: retry })).toBeTruthy()
  // The open editor on the newer row is still there with its draft (the row itself is the editor now).
  if (part === "transportToCity") expectLoaded(part)
  expectDraft(part)
})

// Alberto's review of #86 head 9af3fb6 (2026-12-18), F2: after a confirmed save, the control's saved
// value is the one it just saved, not the read from before the save. A successful Retry that brings
// a newer value (here a colleague's "Not needed") then replaces it on screen instead of being
// treated as an unsaved local choice.
it("F2 transport to the city: after a confirmed save whose refresh read failed, a successful Retry shows the saved value", async () => {
  const { updateBookingTransportToCity } = await import("@/lib/actions/booking-travel")
  vi.mocked(updateBookingTransportToCity).mockResolvedValueOnce({ success: true })
  m.getBookingTravel.mockResolvedValueOnce(loaded)
  const view = render(await open())
  const select = () => screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
  m.refresh.mockImplementationOnce(async () => {
    m.getBookingTravel.mockResolvedValueOnce({ ...loaded, transportToCity: "unavailable" })
    view.rerender(await open())
  })
  await act(async () => { fireEvent.change(select(), { target: { value: "artist" } }) })
  await waitFor(() => expect(screen.getByText("Transport to the city could not be refreshed. Showing the last loaded choice.")).toBeTruthy())
  expect(select().value).toBe("artist")
  expect(screen.getByText("Saved.")).toBeTruthy()

  // A colleague then sets "Not needed"; Retry reads it.
  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, transportToCity: "not_needed" })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry transport to the city" })) })
  await waitFor(() => expect(screen.queryByRole("button", { name: "Retry transport to the city" })).toBeNull())
  expect(select().value).toBe("not_needed")
  expect(screen.queryByText("Saved.")).toBeNull()
})

// Codex P2 on #86 (5ddc046, discussion_r4989063202): a failed save returns to the last confirmed
// value, not to an older read that a failed refresh left in place; a successful Retry then shows
// the stored value.
it("F2 transport to the city: a failed save after a confirmed save whose refresh read failed goes back to the confirmed value, and Retry shows the stored value", async () => {
  const { updateBookingTransportToCity } = await import("@/lib/actions/booking-travel")
  vi.mocked(updateBookingTransportToCity)
    .mockResolvedValueOnce({ success: true })
    .mockResolvedValueOnce({ success: false, error: "Unable to save transport to the city. Please try again." })
  m.getBookingTravel.mockResolvedValueOnce(loaded)
  const view = render(await open())
  const select = () => screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
  m.refresh.mockImplementationOnce(async () => {
    m.getBookingTravel.mockResolvedValueOnce({ ...loaded, transportToCity: "unavailable" })
    view.rerender(await open())
  })
  await act(async () => { fireEvent.change(select(), { target: { value: "artist" } }) })
  await waitFor(() => expect(screen.getByText("Transport to the city could not be refreshed. Showing the last loaded choice.")).toBeTruthy())
  expect(select().value).toBe("artist")

  await act(async () => { fireEvent.change(select(), { target: { value: "not_needed" } }) })
  expect(screen.getByText("Unable to save transport to the city. Please try again.")).toBeTruthy()
  expect(select().value).toBe("artist")

  m.getBookingTravel.mockResolvedValueOnce({ ...loaded, transportToCity: "artist" })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry transport to the city" })) })
  await waitFor(() => expect(screen.queryByRole("button", { name: "Retry transport to the city" })).toBeNull())
  expect(select().value).toBe("artist")
})
