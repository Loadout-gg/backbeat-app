// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const m = vi.hoisted(() => ({
  refresh: vi.fn(), createTravelLeg: vi.fn(), updateTravelLeg: vi.fn(), deleteTravelLeg: vi.fn(),
  createBookingStay: vi.fn(), updateBookingStay: vi.fn(), deleteBookingStay: vi.fn(), updateBooking: vi.fn(),
  updateTransport: vi.fn(),
}))
vi.mock("@/lib/actions/artist-travel-documents", () => ({ reserveTravelDocumentScan: vi.fn(), finalizeTravelDocumentScan: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/actions/booking-travel", () => ({
  createTravelLeg: m.createTravelLeg, updateTravelLeg: m.updateTravelLeg, deleteTravelLeg: m.deleteTravelLeg,
  createBookingStay: m.createBookingStay, updateBookingStay: m.updateBookingStay, deleteBookingStay: m.deleteBookingStay,
  updateBookingTransportToCity: m.updateTransport,
}))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking: m.updateBooking, deleteBooking: vi.fn(), updateBookingStatus: vi.fn() }))
import { BookingTravelPanel } from "@/components/dashboard/booking-travel/booking-travel-panel"
import { BookingStaysPanel } from "@/components/dashboard/booking-travel/booking-stays-panel"
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { TravelLeg, BookingStay } from "@/lib/actions/booking-travel"
import type { BookingWithArtist } from "@/lib/actions/bookings"
import type { ArtistTravelProfile } from "@/lib/actions/artist-travel-documents"
afterEach(cleanup)

const leg: TravelLeg = {
  id: "leg-1", booking_id: "booking-a", direction: "inbound", mode: "flight", carrier: "Moon Air", reference: "MA123",
  depart_place: "Rome FCO", depart_date: "2030-05-01", depart_time: "08:30:00", depart_zone: "CET",
  arrive_place: "London LHR", arrive_date: "2030-05-01", arrive_time: "10:15:00", arrive_zone: "GMT",
  travellers: "Artist, tour manager", driver_name: "Dan Driver", driver_phone: "+44 7000", notes: null,
}
const SCAN = "11111111-1111-4111-8111-111111111111"
const profile: ArtistTravelProfile = {
  artistId: "artist-a", dateOfBirth: "1990-02-03",
  documents: [
    { id: "doc-1", artist_id: "artist-a", doc_type: "passport", number: "YA0000001", issuing_country: "Italy", nationality: "Italian", issued_on: "2020-05-01",
      expires_on: "2030-04-30", holder_name: "Luna Moon", scan: { fileId: SCAN, state: "ready", mediaType: "application/pdf", byteSize: 4096 } },
    { id: "doc-2", artist_id: "artist-a", doc_type: "id_card", number: "CA00001", issuing_country: null, nationality: null, issued_on: null,
      expires_on: "2029-01-01", holder_name: null, scan: null },
  ],
  archived: [{ id: "old", doc_type: "other", holder_name: "ARCHIVED NAME", expires_on: null, archived_at: "2029-01-01T00:00:00+00:00",
    restore_until: "2030-01-01T00:00:00+00:00", cause: "deleted", restorable: true, hasScan: true }],
  relationshipEndedAt: null, activity: [], scansEnabled: true,
}
const travelPanel = (props: Partial<React.ComponentProps<typeof BookingTravelPanel>> = {}) => (
  <BookingTravelPanel bookingId="booking-a" bookingDate="2030-05-01" artistId="artist-a" artistName="DJ Moon"
    legs={[leg]} travelProfile={profile} transportToCity={null} today="2029-06-01" {...props} />
)
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

it("lists legs with local times, zone labels and driver, and the artist documents read-only", () => {
  render(travelPanel())
  const card = screen.getByRole("article", { name: "Travel leg: Inbound · flight · Moon Air" })
  expect(card.textContent).toContain("Rome FCO, 2030-05-01 08:30 CET")
  expect(card.textContent).toContain("London LHR, 2030-05-01 10:15 GMT")
  expect(card.textContent).toContain("Dan Driver, +44 7000")
  const documents = screen.getByRole("region", { name: "Travel documents: DJ Moon" })
  expect(documents.textContent).toContain("1990-02-03")
  expect(documents.textContent).toContain("YA0000001")
  expect(within(documents).getByText("Expires before this booking")).toBeTruthy()
  expect(within(documents).queryAllByRole("textbox")).toHaveLength(0)
  expect(within(documents).getByRole("link", { name: "Edit on the artist profile" }).getAttribute("href")).toBe("/dashboard/artists/artist-a")
})

it("shows unavailable states instead of empty lists when reads failed", () => {
  render(travelPanel({ legs: null, travelProfile: null }))
  expect(screen.getByText("Travel legs could not be loaded. Reload the page to try again.")).toBeTruthy()
  expect(screen.getByText("Travel documents could not be loaded. Reload the page to try again.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Add travel leg" })).toBeNull()
  expect(screen.queryByText("No travel legs yet.")).toBeNull()
})

it("validates date order before any server call, keeps the draft", async () => {
  render(travelPanel({ legs: [] }))
  fireEvent.click(screen.getByRole("button", { name: "Add travel leg" }))
  const form = screen.getByRole("form", { name: "New travel leg" })
  fireEvent.change(within(form).getByLabelText("Departure date"), { target: { value: "2030-05-02" } })
  fireEvent.change(within(form).getByLabelText("Arrival date"), { target: { value: "2030-05-01" } })
  fireEvent.click(within(form).getByRole("button", { name: "Add travel leg" }))
  expect((await within(form).findByRole("alert")).textContent).toBe("Arrival cannot be before departure")
  expect(m.createTravelLeg).not.toHaveBeenCalled()
  expect((within(form).getByLabelText("Departure date") as HTMLInputElement).value).toBe("2030-05-02")
})

it("ignores a duplicate submit, keeps the draft after a failure and retries the same values", async () => {
  const first = deferred<{ success: boolean; error?: string }>()
  m.createTravelLeg.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ success: true })
  render(travelPanel({ legs: [] }))
  fireEvent.click(screen.getByRole("button", { name: "Add travel leg" }))
  const form = screen.getByRole("form", { name: "New travel leg" })
  fireEvent.change(within(form).getByLabelText("Direction"), { target: { value: "outbound" } })
  fireEvent.change(within(form).getByLabelText("Driver name"), { target: { value: "Dan" } })
  const submit = within(form).getByRole("button", { name: "Add travel leg" })
  fireEvent.click(submit)
  fireEvent.click(within(form).getByRole("button", { name: "Saving..." }))
  expect(m.createTravelLeg).toHaveBeenCalledTimes(1)
  await act(async () => first.resolve({ success: false, error: "Booking not found" }))
  expect(within(form).getByRole("alert").textContent).toBe("Booking not found")
  expect(m.refresh).not.toHaveBeenCalled()
  expect((within(form).getByLabelText("Driver name") as HTMLInputElement).value).toBe("Dan")
  fireEvent.click(within(form).getByRole("button", { name: "Add travel leg" }))
  await waitFor(() => expect(m.refresh).toHaveBeenCalledOnce())
  expect(m.createTravelLeg).toHaveBeenNthCalledWith(2, "booking-a", expect.objectContaining({ direction: "outbound", driver_name: "Dan" }))
  expect(screen.queryByRole("form", { name: "New travel leg" })).toBeNull()
})

it("edits a leg with its stored values and HH:MM times", async () => {
  m.updateTravelLeg.mockResolvedValueOnce({ success: true })
  render(travelPanel())
  fireEvent.click(screen.getByRole("button", { name: "Edit travel leg: Inbound · flight · Moon Air" }))
  const form = screen.getByRole("form", { name: "Edit travel leg" })
  expect((within(form).getByLabelText("Departure time (local)") as HTMLInputElement).value).toBe("08:30")
  fireEvent.change(within(form).getByLabelText("Notes"), { target: { value: "Window seat" } })
  fireEvent.click(within(form).getByRole("button", { name: "Save travel leg" }))
  await waitFor(() => expect(m.updateTravelLeg).toHaveBeenCalledWith("booking-a", "leg-1", expect.objectContaining({ notes: "Window seat", depart_time: "08:30", arrive_time: "10:15" })))
})

it("deletes a leg only after confirmation and reports a failed delete", async () => {
  m.deleteTravelLeg.mockResolvedValueOnce({ success: false, error: "Travel leg not found" })
  render(travelPanel())
  fireEvent.click(screen.getByRole("button", { name: "Delete travel leg: Inbound · flight · Moon Air" }))
  expect(m.deleteTravelLeg).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }))
  expect(await screen.findByText("Travel leg not found")).toBeTruthy()
  expect(m.refresh).not.toHaveBeenCalled()
})

const stay: BookingStay = { id: "stay-1", booking_id: "booking-a", name: "Hotel Moon", address: "1 Orbit Rd", check_in_on: "2030-05-01", check_out_on: "2030-05-02", confirmation_ref: "HM-1", notes: null, phone: null, web: null, booking_name: null, early_check_in: null, late_check_out: null, breakfast_by: null, dinner_by: null, room_credit: null }

it("lists, validates and adds accommodation", async () => {
  m.createBookingStay.mockResolvedValueOnce({ success: true })
  render(<BookingStaysPanel bookingId="booking-a" stays={[stay]} />)
  expect(screen.getByRole("article", { name: "Accommodation: Hotel Moon" }).textContent).toContain("HM-1")
  fireEvent.click(screen.getByRole("button", { name: "Add accommodation" }))
  const form = screen.getByRole("form", { name: "New accommodation" })
  fireEvent.click(within(form).getByRole("button", { name: "Add accommodation" }))
  expect((await within(form).findByRole("alert")).textContent).toBe("Enter the accommodation name")
  fireEvent.change(within(form).getByLabelText("Accommodation name"), { target: { value: "Dayroom" } })
  fireEvent.change(within(form).getByLabelText("Check-in date"), { target: { value: "2030-05-02" } })
  fireEvent.change(within(form).getByLabelText("Check-out date"), { target: { value: "2030-05-01" } })
  fireEvent.click(within(form).getByRole("button", { name: "Add accommodation" }))
  expect((await within(form).findByRole("alert")).textContent).toBe("Check-out cannot be before check-in")
  fireEvent.change(within(form).getByLabelText("Check-out date"), { target: { value: "2030-05-02" } })
  fireEvent.click(within(form).getByRole("button", { name: "Add accommodation" }))
  await waitFor(() => expect(m.createBookingStay).toHaveBeenCalledWith("booking-a", expect.objectContaining({ name: "Dayroom", check_in_on: "2030-05-02", check_out_on: "2030-05-02" })))
  expect(m.refresh).toHaveBeenCalledOnce()
})

it("shows an unavailable accommodation state without an add control", () => {
  render(<BookingStaysPanel bookingId="booking-a" stays={null} />)
  expect(screen.getByText("Accommodation could not be loaded. Reload the page to try again.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Add accommodation" })).toBeNull()
})

const booking: BookingWithArtist = {
  fee_amount_minor: null, fee_currency: null, id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a",
  date: "2030-05-01", start_time: "19:00:00", venue_name: null, venue_address: null, contact_name_main: null,
  contact_phone_main: null, contact_email_main: null, duration_minutes: 60, notes: null, status: "in_progress",
  created_at: "", updated_at: "",
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: null, profile_image_url: null },
}

it("replaces the coming-soon Travel and Accommodation panels and keeps a travel draft across tab switches", async () => {
  render(<EventBookingClient booking={booking} travelPanel={travelPanel({ legs: [] })}
    accommodationPanel={<BookingStaysPanel bookingId="booking-a" stays={[]} />} />)
  const tabs = within(screen.getByRole("tablist", { name: "Booking sections" }))
  act(() => tabs.getByRole("tab", { name: "Travel" }).focus())
  const travel = await screen.findByRole("tabpanel", { name: "Travel" })
  expect(travel.textContent).not.toContain("coming soon")
  fireEvent.click(within(travel).getByRole("button", { name: "Add travel leg" }))
  fireEvent.change(within(travel).getByLabelText("Driver name"), { target: { value: "Unsaved driver" } })
  act(() => tabs.getByRole("tab", { name: "Accommodation" }).focus())
  const accommodation = await screen.findByRole("tabpanel", { name: "Accommodation" })
  expect(within(accommodation).getByText("No accommodation yet.")).toBeTruthy()
  act(() => tabs.getByRole("tab", { name: "Travel" }).focus())
  await waitFor(() => expect(tabs.getByRole("tab", { name: "Travel" }).getAttribute("aria-selected")).toBe("true"))
  expect((within(screen.getByRole("tabpanel", { name: "Travel" })).getByLabelText("Driver name") as HTMLInputElement).value).toBe("Unsaved driver")
  act(() => tabs.getByRole("tab", { name: "Documents" }).focus())
  expect((await screen.findByRole("tabpanel", { name: "Documents" })).textContent).toContain("This section is coming soon.")
  expect(m.updateBooking).not.toHaveBeenCalled()
})

it("keeps stored seconds when another field of the leg is edited (Codex review, PR #36)", async () => {
  m.updateTravelLeg.mockResolvedValueOnce({ success: true })
  render(travelPanel({ legs: [{ ...leg, depart_time: "08:30:45" }] }))
  fireEvent.click(screen.getByRole("button", { name: "Edit travel leg: Inbound · flight · Moon Air" }))
  const form = screen.getByRole("form", { name: "Edit travel leg" })
  const departure = within(form).getByLabelText("Departure time (local)") as HTMLInputElement
  expect(departure.value).toBe("08:30:45")
  expect(departure.getAttribute("step")).toBe("1")
  fireEvent.change(within(form).getByLabelText("Notes"), { target: { value: "Aisle" } })
  fireEvent.click(within(form).getByRole("button", { name: "Save travel leg" }))
  await waitFor(() => expect(m.updateTravelLeg).toHaveBeenCalledWith("booking-a", "leg-1", expect.objectContaining({ depart_time: "08:30:45", arrive_time: "10:15" })))
})

it("BOOK-01 / DATA-01 the booking shows the active cards read-only, with explicit expiry states, and nothing archived", () => {
  render(travelPanel())
  const documents = screen.getByRole("region", { name: "Travel documents: DJ Moon" })
  expect(documents.textContent).toContain("Italian")
  expect(documents.textContent).toContain("Issued by Italy")
  expect(documents.textContent).toContain("Issued 2020-05-01")
  expect(within(documents).getByText("Expires before this booking")).toBeTruthy()
  expect(within(documents).getByText("Expired")).toBeTruthy()             // id card: 2029-01-01 < today
  expect(documents.textContent).not.toContain("ARCHIVED NAME")
  expect(within(documents).queryByRole("button", { name: /Delete|Restore|Upload|Replace|Edit/ })).toBeNull()
  expect(documents.textContent).toContain("Nothing here is sent with the booking")
})

it("URL-01 / CORE-06 one tap on the booking downloads the scan with the booking as context; no dialog, no reason", async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ url: "https://project.supabase.co/sign?token=T" }) })
  const assign = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  Object.defineProperty(window, "location", { configurable: true, value: { assign } })
  try {
    render(travelPanel())
    const documents = screen.getByRole("region", { name: "Travel documents: DJ Moon" })
    expect(within(documents).getAllByRole("button", { name: /Download scan/ })).toHaveLength(1)
    fireEvent.click(within(documents).getByRole("button", { name: "Download scan: Passport" }))
    await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith("https://project.supabase.co/sign?token=T"))
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`/api/travel-documents/files/${SCAN}/download`, expect.objectContaining({ method: "POST", body: JSON.stringify({ bookingId: "booking-a" }) }))
    expect(screen.queryByRole("dialog")).toBeNull()
  } finally { vi.unstubAllGlobals() }
})

it("BOOK-01 rendering or saving the booking never requests a scan", async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  m.updateTransport.mockResolvedValue({ success: true })
  try {
    render(travelPanel())
    fireEvent.change(screen.getByLabelText("Who organizes and pays travel to the venue city"), { target: { value: "artist" } })
    await waitFor(() => expect(m.updateTransport).toHaveBeenCalled())
    expect(fetchMock).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it("flag off on the booking: document data stays, no download control", () => {
  render(travelPanel({ travelProfile: { ...profile, scansEnabled: false } }))
  const documents = screen.getByRole("region", { name: "Travel documents: DJ Moon" })
  expect(documents.textContent).toContain("YA0000001")
  expect(within(documents).queryByRole("button", { name: /Download scan/ })).toBeNull()
})

it("BOOK-02 transport to the city: one booking choice, saved on change, independent of the legs", async () => {
  m.updateTransport.mockResolvedValueOnce({ success: true })
  render(travelPanel({ transportToCity: "promoter" }))
  const select = screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
  expect(select.value).toBe("promoter")
  expect(Array.from(select.options).map(option => option.textContent)).toEqual(["Not set", "Promoter organizes and pays", "Artist organizes and pays", "Not needed"])
  fireEvent.change(select, { target: { value: "not_needed" } })
  await waitFor(() => expect(m.updateTransport).toHaveBeenCalledExactlyOnceWith("booking-a", "not_needed"))
  expect(await screen.findByText("Saved.")).toBeTruthy()
  expect(m.updateTravelLeg).not.toHaveBeenCalled()
  expect(m.updateBooking).not.toHaveBeenCalled()
  // The leg keeps its own mode whatever the deal term says.
  expect(screen.getByRole("article", { name: "Travel leg: Inbound · flight · Moon Air" })).toBeTruthy()
})

it("BOOK-02 a failed save puts the previous choice back and says so; clearing sends null", async () => {
  m.updateTransport.mockResolvedValueOnce({ success: false, error: "Unable to save transport to the city. Please try again." }).mockResolvedValueOnce({ success: true })
  render(travelPanel({ transportToCity: "artist" }))
  const select = screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
  fireEvent.change(select, { target: { value: "promoter" } })
  expect(await screen.findByText("Unable to save transport to the city. Please try again.")).toBeTruthy()
  expect(select.value).toBe("artist")
  fireEvent.change(select, { target: { value: "" } })
  await waitFor(() => expect(m.updateTransport).toHaveBeenLastCalledWith("booking-a", null))
})

it("BOOK-02 when the travel read failed the deal term is not offered as if it were empty", () => {
  render(travelPanel({ legs: null, transportToCity: undefined }))
  expect(screen.queryByLabelText("Who organizes and pays travel to the venue city")).toBeNull()
})

it("locks the leg and stay fields while their submitted draft is in flight, so a later edit cannot be discarded", async () => {
  const leg = deferred<{ success: boolean }>()
  m.createTravelLeg.mockReturnValueOnce(leg.promise)
  render(travelPanel({ legs: [] }))
  fireEvent.click(screen.getByRole("button", { name: "Add travel leg" }))
  const legForm = screen.getByRole("form", { name: "New travel leg" })
  const reference = within(legForm).getByLabelText("Reference") as HTMLInputElement
  fireEvent.change(reference, { target: { value: "MA123" } })
  fireEvent.click(within(legForm).getByRole("button", { name: "Add travel leg" }))
  await waitFor(() => expect(m.createTravelLeg).toHaveBeenCalledOnce())
  expect(reference.matches(":disabled")).toBe(true)
  expect(within(legForm).getAllByRole("textbox").every(field => field.matches(":disabled"))).toBe(true)
  await act(async () => { leg.resolve({ success: true }) })
  await waitFor(() => expect(screen.queryByRole("form", { name: "New travel leg" })).toBeNull())
  expect(m.createTravelLeg).toHaveBeenCalledWith("booking-a", expect.objectContaining({ reference: "MA123" }))
  cleanup()

  const stay = deferred<{ success: boolean; error?: string }>()
  m.createBookingStay.mockReturnValueOnce(stay.promise)
  render(<BookingStaysPanel bookingId="booking-a" stays={[]} />)
  fireEvent.click(screen.getByRole("button", { name: "Add accommodation" }))
  const stayForm = screen.getByRole("form", { name: "New accommodation" })
  const name = within(stayForm).getByLabelText("Accommodation name") as HTMLInputElement
  fireEvent.change(name, { target: { value: "Hotel Moon" } })
  fireEvent.click(within(stayForm).getByRole("button", { name: "Add accommodation" }))
  await waitFor(() => expect(m.createBookingStay).toHaveBeenCalledOnce())
  expect(name.matches(":disabled")).toBe(true)
  await act(async () => { stay.resolve({ success: false, error: "Unable to save the accommodation. Please try again." }) })
  expect(await within(stayForm).findByText("Unable to save the accommodation. Please try again.")).toBeTruthy()
  expect(name.matches(":disabled")).toBe(false)
  expect(name.value).toBe("Hotel Moon")
})

it.each([
  ["an open accommodation form", true, "Booking details saved. Not saved yet: an open accommodation form (Accommodation tab: Add accommodation or Save accommodation)."],
  ["no open logistics form", false, "Booking saved."],
])("R07: Update booking with %s says what was saved", async (_name, openForm, expected) => {
  m.updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={booking} travelPanel={travelPanel({ legs: [] })}
    accommodationPanel={<BookingStaysPanel bookingId="booking-a" stays={[]} />} />)
  if (openForm) {
    const tabs = within(screen.getByRole("tablist", { name: "Booking sections" }))
    act(() => tabs.getByRole("tab", { name: "Accommodation" }).focus())
    const accommodation = await screen.findByRole("tabpanel", { name: "Accommodation" })
    fireEvent.click(within(accommodation).getByRole("button", { name: "Add accommodation" }))
    act(() => tabs.getByRole("tab", { name: "Performance" }).focus())
    await screen.findByLabelText("Booking date")
  }
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value: "2030-05-02" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
  await waitFor(() => expect(m.updateBooking).toHaveBeenCalledOnce())
  const status = await screen.findByText(expected)
  expect(status.getAttribute("role")).toBe("status")
  if (openForm) expect(screen.queryByText("Booking saved.")).toBeNull()
})

it("R10: transport to the city follows a choice saved by a colleague after a re-read", () => {
  const view = render(travelPanel({ transportToCity: "promoter" }))
  const select = screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
  expect(select.value).toBe("promoter")
  view.rerender(travelPanel({ transportToCity: "artist" }))
  expect(select.value).toBe("artist")
  view.rerender(travelPanel({ transportToCity: null }))
  expect(select.value).toBe("")
})

it("R08: opening another leg while the first has an unsaved or saving draft is refused, and the draft and a late error survive", async () => {
  const first = deferred<{ success: boolean; error?: string }>()
  m.updateTravelLeg.mockReturnValueOnce(first.promise)
  const other = { ...leg, id: "leg-2", carrier: "Sun Air" }
  render(travelPanel({ legs: [leg, other] }))
  fireEvent.click(screen.getByRole("button", { name: "Edit travel leg: Inbound · flight · Moon Air" }))
  const form = screen.getByRole("form", { name: "Edit travel leg" })
  fireEvent.change(within(form).getByLabelText("Notes"), { target: { value: "Unsaved A" } })
  fireEvent.click(screen.getByRole("button", { name: "Edit travel leg: Inbound · flight · Sun Air" }))
  expect(screen.getByRole("alert").textContent).toBe("Save or cancel the open form before editing another row.")
  expect((within(screen.getByRole("form", { name: "Edit travel leg" })).getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("Unsaved A")
  // Same while its save is pending; a late failure is still shown next to the draft.
  fireEvent.click(within(form).getByRole("button", { name: "Save travel leg" }))
  fireEvent.click(screen.getByRole("button", { name: "Edit travel leg: Inbound · flight · Sun Air" }))
  expect(screen.getAllByRole("form", { name: "Edit travel leg" })).toHaveLength(1)
  await act(async () => first.resolve({ success: false, error: "Late failure" }))
  expect(screen.getByText("Late failure")).toBeTruthy()
  expect((within(screen.getByRole("form", { name: "Edit travel leg" })).getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("Unsaved A")
})

const SWITCH_REFUSED = "Save or cancel the open form before editing another row."
const stayRow = (id: string, name: string): BookingStay => ({ id, booking_id: "booking-a", name } as BookingStay)
const legRows = [leg, { ...leg, id: "leg-2", carrier: "Sun Air" }]
const stayRows = [stayRow("s1", "Hotel One"), stayRow("s2", "Hotel Two")]
const rowEditors = [
  { kind: "travel leg", form: "Edit travel leg", save: "Save travel leg", update: m.updateTravelLeg, field: "Carrier", first: "Moon Air", second: "Sun Air",
    editFirst: "Edit travel leg: Inbound · flight · Moon Air", editSecond: "Edit travel leg: Inbound · flight · Sun Air", firstId: "leg-1",
    panel: (rows = 2) => travelPanel({ legs: rows === 2 ? legRows : legRows.slice(1) }) },
  { kind: "accommodation", form: "Edit accommodation", save: "Save accommodation", update: m.updateBookingStay, field: "Accommodation name", first: "Hotel One", second: "Hotel Two",
    editFirst: "Edit accommodation: Hotel One", editSecond: "Edit accommodation: Hotel Two", firstId: "s1",
    panel: (rows = 2) => <BookingStaysPanel bookingId="booking-a" stays={rows === 2 ? stayRows : stayRows.slice(1)} /> },
]

it.each(rowEditors)("F39: an untouched $kind editor is not replaced by another row's; Cancel frees the switch", (row) => {
  render(row.panel())
  const openValue = () => (within(screen.getByRole("form", { name: row.form })).getByLabelText(row.field) as HTMLInputElement).value
  fireEvent.click(screen.getByRole("button", { name: row.editFirst }))
  fireEvent.click(screen.getByRole("button", { name: row.editSecond }))
  expect(screen.getByRole("alert").textContent).toBe(SWITCH_REFUSED)
  expect(openValue()).toBe(row.first)
  fireEvent.click(within(screen.getByRole("form", { name: row.form })).getByRole("button", { name: "Cancel" }))
  expect(screen.queryByRole("alert")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: row.editSecond }))
  expect(screen.queryByRole("alert")).toBeNull()
  expect(openValue()).toBe(row.second)
})

it.each(rowEditors)("F39: an unchanged $kind save in progress keeps its row and shows its late error there", async (row) => {
  const pending = deferred<{ success: boolean; error?: string }>()
  row.update.mockReset()
  row.update.mockReturnValueOnce(pending.promise)
  render(row.panel())
  fireEvent.click(screen.getByRole("button", { name: row.editFirst }))
  fireEvent.click(screen.getByRole("button", { name: row.save }))
  fireEvent.click(screen.getByRole("button", { name: row.editSecond }))
  await act(async () => pending.resolve({ success: false, error: "Late failure" }))
  const form = within(screen.getByRole("form", { name: row.form }))
  expect(form.getByText("Late failure")).toBeTruthy()
  expect((form.getByLabelText(row.field) as HTMLInputElement).value).toBe(row.first)
  expect(row.update).toHaveBeenCalledExactlyOnceWith("booking-a", row.firstId, expect.anything())
})

it.each(rowEditors)("F39: a successful $kind save closes only its own editor, then another row opens", async (row) => {
  const pending = deferred<{ success: boolean }>()
  row.update.mockReset()
  row.update.mockReturnValueOnce(pending.promise)
  render(row.panel())
  fireEvent.click(screen.getByRole("button", { name: row.editFirst }))
  fireEvent.click(screen.getByRole("button", { name: row.save }))
  fireEvent.click(screen.getByRole("button", { name: row.editSecond }))
  expect((within(screen.getByRole("form", { name: row.form })).getByLabelText(row.field) as HTMLInputElement).value).toBe(row.first)
  await act(async () => pending.resolve({ success: true }))
  expect(screen.queryByRole("form", { name: row.form })).toBeNull()
  expect(screen.queryByRole("alert")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: row.editSecond }))
  expect((within(screen.getByRole("form", { name: row.form })).getByLabelText(row.field) as HTMLInputElement).value).toBe(row.second)
})

it.each(rowEditors)("F39: a $kind editor whose row is gone after a re-read does not block the other rows", (row) => {
  const view = render(row.panel())
  fireEvent.click(screen.getByRole("button", { name: row.editFirst }))
  view.rerender(row.panel(1))
  expect(screen.queryByRole("form", { name: row.form })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: row.editSecond }))
  expect(screen.queryByRole("alert")).toBeNull()
  expect((within(screen.getByRole("form", { name: row.form })).getByLabelText(row.field) as HTMLInputElement).value).toBe(row.second)
})

it("R08: the same guard protects accommodation rows", () => {
  const stay = (id: string, name: string): BookingStay => ({ id, booking_id: "booking-a", name } as BookingStay)
  render(<BookingStaysPanel bookingId="booking-a" stays={[stay("s1", "Hotel One"), stay("s2", "Hotel Two")]} />)
  fireEvent.click(screen.getByRole("button", { name: "Edit accommodation: Hotel One" }))
  fireEvent.change(within(screen.getByRole("form", { name: "Edit accommodation" })).getByLabelText("Notes"), { target: { value: "Unsaved stay" } })
  fireEvent.click(screen.getByRole("button", { name: "Edit accommodation: Hotel Two" }))
  expect(screen.getByRole("alert").textContent).toBe("Save or cancel the open form before editing another row.")
  expect((within(screen.getByRole("form", { name: "Edit accommodation" })).getByLabelText("Notes") as HTMLTextAreaElement).value).toBe("Unsaved stay")
})

it("TRAVEL-01: a notes-only stay edit keeps stored seconds; a changed or cleared time is sent as edited", async () => {
  m.updateBookingStay.mockResolvedValue({ success: true })
  const seconds = { ...stay, early_check_in: "06:45:30", late_check_out: "12:00:00" }
  const view = render(<BookingStaysPanel bookingId="booking-a" stays={[seconds]} />)
  fireEvent.click(screen.getByRole("button", { name: "Edit accommodation: Hotel Moon" }))
  let form = screen.getByRole("form", { name: "Edit accommodation" })
  const early = within(form).getByLabelText("Early check-in") as HTMLInputElement
  expect(early.value).toBe("06:45:30")
  expect(early.getAttribute("step")).toBe("1")
  expect((within(form).getByLabelText("Late check-out") as HTMLInputElement).value).toBe("12:00")
  fireEvent.change(within(form).getByLabelText("Notes"), { target: { value: "Quiet room" } })
  fireEvent.click(within(form).getByRole("button", { name: "Save accommodation" }))
  await waitFor(() => expect(m.updateBookingStay).toHaveBeenLastCalledWith("booking-a", "stay-1",
    expect.objectContaining({ notes: "Quiet room", early_check_in: "06:45:30", late_check_out: "12:00" })))
  view.unmount()
  render(<BookingStaysPanel bookingId="booking-a" stays={[seconds]} />)
  fireEvent.click(screen.getByRole("button", { name: "Edit accommodation: Hotel Moon" }))
  form = screen.getByRole("form", { name: "Edit accommodation" })
  fireEvent.change(within(form).getByLabelText("Early check-in"), { target: { value: "07:10" } })
  fireEvent.change(within(form).getByLabelText("Late check-out"), { target: { value: "" } })
  fireEvent.click(within(form).getByRole("button", { name: "Save accommodation" }))
  await waitFor(() => expect(m.updateBookingStay).toHaveBeenLastCalledWith("booking-a", "stay-1",
    expect.objectContaining({ early_check_in: "07:10", late_check_out: "" })))
})

const openAccommodationDraft = async () => {
  const tabs = within(screen.getByRole("tablist", { name: "Booking sections" }))
  act(() => tabs.getByRole("tab", { name: "Accommodation" }).focus())
  const accommodation = await screen.findByRole("tabpanel", { name: "Accommodation" })
  fireEvent.click(within(accommodation).getByRole("button", { name: "Add accommodation" }))
  return { tabs, form: within(accommodation).getByRole("form", { name: "New accommodation" }) }
}

it("TRAVEL-02: typing in an accommodation draft while Update booking is pending does not hide the booking outcome", async () => {
  const pending = deferred<{ success: boolean }>()
  m.updateBooking.mockReturnValueOnce(pending.promise)
  render(<EventBookingClient booking={booking} travelPanel={travelPanel({ legs: [] })}
    accommodationPanel={<BookingStaysPanel bookingId="booking-a" stays={[]} />} />)
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value: "2030-05-02" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
  const { form } = await openAccommodationDraft()
  fireEvent.change(within(form).getByLabelText("Accommodation name"), { target: { value: "Hotel Draft" } })
  await act(async () => { pending.resolve({ success: true }) })
  expect(await screen.findByText(/^Booking details saved\. Not saved yet: an open accommodation form/)).toBeTruthy()
})

it("TRAVEL-02: after Booking saved, a travel draft keeps the confirmation; a later booking change clears it", async () => {
  m.updateBooking.mockResolvedValueOnce({ success: true })
  render(<EventBookingClient booking={booking} travelPanel={travelPanel({ legs: [] })}
    accommodationPanel={<BookingStaysPanel bookingId="booking-a" stays={[]} />} />)
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value: "2030-05-02" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
  await screen.findByText("Booking saved.")
  const tabs = within(screen.getByRole("tablist", { name: "Booking sections" }))
  act(() => tabs.getByRole("tab", { name: "Travel" }).focus())
  const travel = await screen.findByRole("tabpanel", { name: "Travel" })
  fireEvent.click(within(travel).getByRole("button", { name: "Add travel leg" }))
  fireEvent.change(within(travel).getByLabelText("Driver name"), { target: { value: "Dan" } })
  expect(screen.getByText("Booking saved.")).toBeTruthy()
  act(() => tabs.getByRole("tab", { name: "Performance" }).focus())
  fireEvent.change(await screen.findByLabelText("Booking date"), { target: { value: "2030-05-03" } })
  expect(screen.queryByText("Booking saved.")).toBeNull()
  expect(screen.queryByText(/Booking details saved/)).toBeNull()
})

it("TRAVEL-02: a booking change typed while Update booking is pending is not marked saved", async () => {
  const pending = deferred<{ success: boolean }>()
  m.updateBooking.mockReturnValueOnce(pending.promise)
  render(<EventBookingClient booking={booking} travelPanel={travelPanel({ legs: [] })}
    accommodationPanel={<BookingStaysPanel bookingId="booking-a" stays={[]} />} />)
  fireEvent.change(screen.getByLabelText("Booking date"), { target: { value: "2030-05-02" } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Typed during save" } })
  await act(async () => { pending.resolve({ success: true }) })
  await waitFor(() => expect(m.updateBooking).toHaveBeenCalledOnce())
  expect(screen.queryByText("Booking saved.")).toBeNull()
  expect(screen.queryByText(/Booking details saved/)).toBeNull()
})

it("TRAVEL-03: a transport save that fails after a re-read shows the re-read choice, not the one from before the save", async () => {
  const pending = deferred<{ success: boolean; error?: string }>()
  m.updateTransport.mockReturnValueOnce(pending.promise)
  const view = render(travelPanel({ transportToCity: "promoter" }))
  const select = screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
  fireEvent.change(select, { target: { value: "not_needed" } })
  view.rerender(travelPanel({ transportToCity: "artist" }))
  expect(select.value).toBe("not_needed")
  await act(async () => { pending.resolve({ success: false, error: "Unable to save transport to the city. Please try again." }) })
  expect(await screen.findByText("Unable to save transport to the city. Please try again.")).toBeTruthy()
  expect(select.value).toBe("artist")
  expect(screen.queryByText("Saved.")).toBeNull()
})
