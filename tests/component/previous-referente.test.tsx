// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({ context: vi.fn(), former: vi.fn(), getBookings: vi.fn() }))
vi.mock("@/lib/actions/referente", () => ({
  assignArtistReferente: vi.fn(), assignBookingReferente: vi.fn(), getReferenteContext: mocks.context,
}))
vi.mock("@/lib/actions/former-referente", () => ({ getFormerReferenteNames: mocks.former }))
vi.mock("@/lib/actions/bookings", () => ({ getBookings: mocks.getBookings }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: vi.fn() }),
}))
import { ReferenteControl } from "@/components/dashboard/referente-control"
import BookingsPage from "@/app/dashboard/bookings/page"
import type { ReferenteContext } from "@/lib/referente"

const ME = "11111111-1111-4111-8111-111111111111"
const BOOKING = "44444444-4444-4444-8444-444444444444"
const ARTIST = "33333333-3333-4333-8333-333333333333"
const admin: ReferenteContext = { currentUserId: ME, canAssignAnyone: true, members: [{ userId: ME, displayName: "Mo Member" }] }
const booking = (id: string, status: string, referente_user_id: string | null) => ({
  id, date: "2030-01-02", start_time: "09:45:00", status, referente_user_id, artist: { stage_name: id, name: id },
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.context.mockResolvedValue(admin)
})
afterEach(cleanup)

it("booking page: an open unassigned booking shows 'Previously: <name>' under 'To assign'", () => {
  render(<ReferenteControl subject={{ kind: "booking", id: BOOKING, status: "in_progress" }} current={null} context={admin} previousName="Anna Rossi" />)
  expect(screen.getByTestId("referente-current").textContent).toBe("To assign")
  expect(screen.getByTestId("referente-previous").textContent).toBe("Previously: Anna Rossi")
})

it("booking page: no label once assigned, on a locked booking, on an artist, or without a name", () => {
  const cases = [
    <ReferenteControl key="a" subject={{ kind: "booking", id: BOOKING, status: "in_progress" }} current={ME} context={admin} previousName="Anna Rossi" />,
    <ReferenteControl key="b" subject={{ kind: "booking", id: BOOKING, status: "completed" }} current={null} context={admin} previousName="Anna Rossi" />,
    <ReferenteControl key="c" subject={{ kind: "booking", id: BOOKING, status: "cancelled" }} current={null} context={admin} previousName="Anna Rossi" />,
    <ReferenteControl key="d" subject={{ kind: "artist", id: ARTIST }} current={null} context={admin} previousName="Anna Rossi" />,
    <ReferenteControl key="e" subject={{ kind: "booking", id: BOOKING, status: "in_progress" }} current={null} context={admin} />,
    <ReferenteControl key="f" subject={{ kind: "booking", id: BOOKING, status: "in_progress" }} current={null} context={admin} previousName="" />,
  ]
  for (const element of cases) {
    render(element)
    expect(screen.queryByTestId("referente-previous")).toBeNull()
    expect(screen.queryByText(/Previously/)).toBeNull()
    cleanup()
  }
})

it("booking list: the label is on the open unassigned booking only, and only those are asked for", async () => {
  mocks.getBookings.mockResolvedValueOnce([
    booking("open-lost", "in_progress", null), booking("open-never", "hold", null),
    booking("open-assigned", "confirmed", ME), booking("done", "completed", null), booking("off", "cancelled", null),
  ])
  // A stray entry for a booking that is assigned or locked must not be rendered.
  mocks.former.mockResolvedValueOnce({ "open-lost": "Anna Rossi", "open-assigned": "Anna Rossi", done: "Anna Rossi" })
  render(await BookingsPage())
  expect(mocks.former).toHaveBeenCalledExactlyOnceWith(["open-lost", "open-never"])
  const rows = screen.getAllByRole("listitem")
  const rowOf = (name: string) => rows.find((item) => within(item).queryByRole("heading", { name }))!
  expect(within(rowOf("open-lost")).getByText("Referente: To assign")).toBeTruthy()
  expect(within(rowOf("open-lost")).getByText("Previously: Anna Rossi")).toBeTruthy()
  expect(screen.getAllByText(/Previously/)).toHaveLength(1)
})

it("booking list: a failed read shows the list without the label", async () => {
  mocks.getBookings.mockResolvedValueOnce([booking("open-lost", "in_progress", null)])
  mocks.former.mockRejectedValueOnce(new Error("private database detail"))
  render(await BookingsPage())
  expect(screen.getByText("Referente: To assign")).toBeTruthy()
  expect(screen.queryByText(/Previously/)).toBeNull()
  expect(screen.queryByText("private database detail")).toBeNull()
})
