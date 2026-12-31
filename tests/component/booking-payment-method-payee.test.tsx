// @vitest-environment jsdom
// ARCH-20261221-booking-sale-fields r02, slice 1 (migration 018): payment method and payee in the
// form, the list, the per-payee sums, corrections, stored drafts and the once-only fill.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const mocks = vi.hoisted(() => ({
  updateBooking: vi.fn(), updateBookingStatus: vi.fn(), deleteBooking: vi.fn(),
  createBookingPayment: vi.fn(), updateBookingPayment: vi.fn(), markBookingPaymentPaidToday: vi.fn(), voidBookingPayment: vi.fn(), fillBookingPaymentDetail: vi.fn(),
  refresh: vi.fn(), push: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: mocks.push, back: vi.fn() }) }))
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: {
  onAuthStateChange: (listener: (event: string, session: { user: { id: string } }) => void) => {
    listener("INITIAL_SESSION", { user: { id: "member-a" } })
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  },
} }) }))
vi.mock("@/lib/actions/bookings", () => ({
  updateBooking: mocks.updateBooking, updateBookingStatus: mocks.updateBookingStatus, deleteBooking: mocks.deleteBooking,
}))
vi.mock("@/lib/actions/booking-payments", () => ({
  createBookingPayment: mocks.createBookingPayment, updateBookingPayment: mocks.updateBookingPayment,
  markBookingPaymentPaidToday: mocks.markBookingPaymentPaidToday, voidBookingPayment: mocks.voidBookingPayment,
  fillBookingPaymentDetail: mocks.fillBookingPaymentDetail,
}))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"
import { PAYMENT_CHANGED_ELSEWHERE_MESSAGE, type BookingPayment } from "@/lib/booking-finance"

const TODAY = "2026-12-11"
const booking: BookingWithArtist = {
  fee_amount_minor: 100000, fee_currency: "EUR", hold_expires_on: null,
  commission_type: null, commission_value: null, commission_mode: null, tax_note: null,
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2026-12-20", start_time: "19:00:00",
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: null, status: "confirmed", created_at: "2026-01-02", updated_at: "",
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
}
const DEPOSIT = "0a000000-0000-4000-8000-000000000001"
// As the API returns them: offset and microseconds. A Date round trip would change both strings.
const OPENED = "2026-12-10T09:15:00.123456+00:00"
const MARKED_PAID = "2026-12-11T12:39:41.000001+00:00"
const H = { method: null, payee: null, voided_at: null, void_kind: null, void_reason: null, replaces_payment_id: null } as const
/** Unpaid deposit of EUR 150, as tab 1 loaded it. */
const unpaid: BookingPayment = { ...H, id: DEPOSIT, booking_id: "booking-a", kind: "deposit", amount_minor: 15000, currency: "EUR", due_on: "2026-12-15", paid_on: null, note: null, updated_at: OPENED }
/** The same deposit after tab 2 used "Mark as paid today". */
const paid: BookingPayment = { ...unpaid, paid_on: TODAY, updated_at: MARKED_PAID }
const CONFLICT = { success: false, error: PAYMENT_CHANGED_ELSEWHERE_MESSAGE, conflict: true }
const STORAGE_KEY = "backbeat:payment-draft:booking-a"

const page = (payments: readonly BookingPayment[] | null) =>
  <EventBookingClient booking={booking} draftOwnerId="member-a" sameDayBookingCounts={{}} today={TODAY} payments={payments} />
async function open(payments: readonly BookingPayment[] | null) {
  const view = render(page(payments))
  act(() => screen.getByRole("tab", { name: "Financial" }).focus())
  await waitFor(() => expect(screen.getByRole("tab", { name: "Financial", selected: true })).toBeTruthy())
  /** The router refresh delivers the booking's payments as they are now. */
  return { refreshed: async (next: readonly BookingPayment[]) => { await act(async () => { view.rerender(page(next)) }) } }
}
/** A full page reload: only sessionStorage survives. */
async function reload(payments: readonly BookingPayment[]) {
  cleanup()
  await act(async () => { render(page(payments)) })
  await waitFor(() => expect(screen.getByRole("tab", { name: "Financial", selected: true })).toBeTruthy())
}
const click = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })) }) }
const form = () => within(screen.getByRole("group", { name: "Correct payment" }))
const field = (label: string) => form().getByLabelText(label) as HTMLInputElement
const NOTE = "Payment note (optional)"
const PAID_DATE = "Paid date (leave empty if not paid)"
const payments = () => within(screen.getByRole("region", { name: "Payments" }))
const paidTotal = () => {
  const section = screen.getByRole("region", { name: "Totals" })
  return [...section.querySelectorAll("dt")].find(term => term.textContent === "Paid")?.nextElementSibling?.textContent
}
const sent = (call: number) => mocks.createBookingPayment.mock.calls[call] as [string, Record<string, unknown>, string, string, string]

beforeEach(() => {
  vi.clearAllMocks()
  for (const action of [mocks.updateBooking, mocks.createBookingPayment, mocks.markBookingPaymentPaidToday, mocks.voidBookingPayment, mocks.fillBookingPaymentDetail]) action.mockResolvedValue({ success: true })
  window.sessionStorage.clear()
})
afterEach(cleanup)

const METHOD = "Payment method (optional)"
const PAYEE = "Payee: who receives it (optional)"
const added = () => within(screen.getByRole("group", { name: "New payment" }))
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })
const stored = () => JSON.parse(window.sessionStorage.getItem(STORAGE_KEY)!)
/** Label -> [recorded, already paid] as the by-payee section shows them. */
const byPayee = () => Object.fromEntries([...screen.getByRole("region", { name: "Recorded payments by payee" }).querySelectorAll("dl > div")]
  .map(group => [group.querySelector("dt")!.textContent, [...group.querySelectorAll("dd")].map(value => value.textContent)]))

it("records a new payment with method and payee; the draft keeps both across a reload", async () => {
  await open([])
  await click("Add payment")
  expect([...(added().getByLabelText(METHOD) as HTMLSelectElement).options].map(option => option.text)).toEqual(["Not recorded", "Bank transfer", "Cash", "Other"])
  expect([...(added().getByLabelText(PAYEE) as HTMLSelectElement).options].map(option => option.text)).toEqual(["Not recorded", "Artist", "Agency"])
  change(added().getByLabelText("Payment amount (EUR)"), "20.00")
  change(added().getByLabelText(METHOD), "cash")
  change(added().getByLabelText(PAYEE), "artist")
  await reload([])
  await click("Save new payment")
  expect(sent(0)[1]).toMatchObject({ amount_minor: 2000, method: "cash", payee: "artist" })
})

it("lists method and payee, and shows recorded sums per payee without calling them received, due or outstanding", async () => {
  const totalsText = () => screen.getByRole("region", { name: "Totals" }).textContent
  const plain = [{ ...paid }, { ...unpaid, id: "p2", amount_minor: 60000 }, { ...unpaid, id: "p3", amount_minor: 500 },
    { ...unpaid, id: "p4", amount_minor: 900, void_kind: "void" as const, void_reason: "x", payee: "artist" as const }]
  await open(plain)
  const before = totalsText()
  cleanup()
  await open([{ ...plain[0], method: "cash", payee: "artist" }, { ...plain[1], method: "bank_transfer", payee: "agency" }, plain[2], plain[3]])
  expect(payments().getByText("Method: Cash · Payee: Artist")).toBeTruthy()
  expect(payments().getByText("Method: Bank transfer · Payee: Agency")).toBeTruthy()
  expect(byPayee()).toEqual({
    "Payments recorded for the artist": ["EUR 150.00", "Already paid: EUR 150.00"],
    "Payments recorded for the agency": ["EUR 600.00", "Already paid: EUR 0.00"],
    "Payments recorded without a payee": ["EUR 5.00", "Already paid: EUR 0.00"],
  })
  const section = screen.getByRole("region", { name: "Recorded payments by payee" }).textContent!
  expect(section).toContain("paid or not; it is not money already received")
  expect(section).not.toMatch(/outstanding|overpaid|\bdue\b|owed/i)
  // Promoter total, Paid and Outstanding are the same with and without payees.
  expect(totalsText()).toBe(before)
})

it("shows no per-payee sums when payments could not be loaded or none is current", async () => {
  await open(null)
  expect(screen.queryByRole("region", { name: "Recorded payments by payee" })).toBeNull()
  cleanup()
  await open([{ ...unpaid, void_kind: "void", void_reason: "x" }])
  expect(screen.queryByRole("region", { name: "Recorded payments by payee" })).toBeNull()
})

it("a correction starts from the original's method and payee and sends them unchanged", async () => {
  await open([{ ...unpaid, method: "cash", payee: "agency" }])
  await click("Correct Deposit EUR 150.00")
  expect(field(METHOD).value).toBe("cash")
  expect(field(PAYEE).value).toBe("agency")
  change(field(NOTE), "bank ref 42")
  await click("Save correction")
  expect(sent(0)[1]).toMatchObject({ note: "bank ref 42", method: "cash", payee: "agency" })
})

it("fills an empty method after an explicit Save; a written value has no control", async () => {
  await open([{ ...unpaid, payee: "artist" }])
  expect(screen.queryByRole("button", { name: "Add payee to Deposit EUR 150.00" })).toBeNull()
  await click("Add method to Deposit EUR 150.00")
  await click("Save method")
  expect(payments().getByRole("alert").textContent).toBe("Choose the payment method")
  change(screen.getByLabelText("Payment method"), "cash")
  expect(mocks.fillBookingPaymentDetail).not.toHaveBeenCalled()
  await click("Save method")
  expect(mocks.fillBookingPaymentDetail).toHaveBeenCalledExactlyOnceWith(DEPOSIT, { field: "method", value: "cash" })
  expect(mocks.refresh).toHaveBeenCalledOnce()
  expect(screen.queryByRole("group", { name: "Add method to Deposit EUR 150.00" })).toBeNull()
})

it("a different value saved by a colleague is reported and shown, never as a success", async () => {
  const TAKEN = "This payment already has another payee, saved in the meantime: Agency. Your choice was not saved. To change it, use Correct."
  mocks.fillBookingPaymentDetail.mockResolvedValueOnce({ success: false, conflict: true, error: TAKEN })
  const view = await open([unpaid])
  await click("Add payee to Deposit EUR 150.00")
  change(screen.getByLabelText("Who receives it"), "artist")
  await click("Save payee")
  expect(payments().getByRole("alert").textContent).toBe(TAKEN)
  expect(payments().queryByRole("status")).toBeNull()
  expect(mocks.refresh).toHaveBeenCalledOnce()
  await view.refreshed([{ ...unpaid, payee: "agency", updated_at: MARKED_PAID }])
  expect(payments().getByText("Method: not recorded · Payee: Agency")).toBeTruthy()
  expect(payments().getByRole("alert").textContent).toBe(TAKEN)
})

it("closed payments, and the one being corrected, offer no fill", async () => {
  await open([unpaid, { ...unpaid, id: "p2", void_kind: "void", void_reason: "x" }])
  expect(screen.getAllByRole("button", { name: /^Add (method|payee) to/ })).toHaveLength(2)
  await click("Correct Deposit EUR 150.00")
  expect(screen.queryByRole("button", { name: /^Add (method|payee) to/ })).toBeNull()
})

it("a payee filled elsewhere: the open correction conflicts, then keeps it when the current payment is loaded", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(CONFLICT)
  const view = await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  change(field(METHOD), "other")
  await click("Save correction")
  await click("Load current payment")
  await view.refreshed([{ ...unpaid, payee: "agency", method: "cash", updated_at: MARKED_PAID }])
  expect(field(PAYEE).value).toBe("agency")
  expect(field(METHOD).value).toBe("other")
  await click("Save correction")
  expect(sent(1)[1]).toMatchObject({ method: "other", payee: "agency" })
  expect(sent(1)[4]).toBe(MARKED_PAID)
})

/** Sends a new cash payment whose response is lost; returns its key. */
async function lostPayment(method: string) {
  mocks.createBookingPayment.mockRejectedValueOnce(new Error("response lost"))
  await open([])
  await click("Add payment")
  change(added().getByLabelText("Payment amount (EUR)"), "150.00")
  change(added().getByLabelText(METHOD), method)
  await click("Save new payment")
  return sent(0)[2]
}
const recorded = (id: string, rest: Partial<BookingPayment>): BookingPayment => ({ ...unpaid, id, due_on: null, ...rest })

it("lost response: the draft closes as saved when only an empty payee was filled elsewhere since", async () => {
  const key = await lostPayment("cash")
  expect(stored().sent).toEqual([expect.objectContaining({ method: "cash", payee: "" })])
  await reload([recorded(key, { method: "cash", payee: "artist" })])
  await waitFor(() => expect(screen.queryByText("Payment added.")).toBeTruthy())
  expect(screen.queryByRole("group", { name: "New payment" })).toBeNull()
  expect(mocks.createBookingPayment).toHaveBeenCalledOnce()
})

it("lost response, then another method chosen: the change is kept as a correction, not reported as saved", async () => {
  const key = await lostPayment("cash")
  change(added().getByLabelText(METHOD), "bank_transfer")
  await reload([recorded(key, { method: "cash", payee: "artist" })])
  expect(screen.queryByText("Payment added.")).toBeNull()
  expect(field(METHOD).value).toBe("bank_transfer")
  expect(field(PAYEE).value).toBe("artist")
  await click("Save correction")
  expect(sent(1)).toEqual(["booking-a", expect.objectContaining({ method: "bank_transfer", payee: "artist" }), expect.not.stringMatching(key), key, OPENED])
})

const scope = JSON.stringify(["member-a", "workspace-a", "booking-a"])
const old = { kind: "deposit", amount: "150.00", currency: "EUR", dueOn: "2026-12-15", paidOn: "", note: "bank ref 42", operationId: "0b000000-0000-4000-8000-00000000000a", scope }

it("a new-payment draft stored before 018 is kept, with both fields empty", async () => {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...old, replaces: null }))
  await open([])
  expect((added().getByLabelText(METHOD) as HTMLSelectElement).value).toBe("")
  await click("Save new payment")
  expect(sent(0)[1]).toMatchObject({ note: "bank ref 42", method: null, payee: null })
})

it("a correction draft stored before 018 cannot drop the original's method and payee: it loads the current payment first", async () => {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...old, replaces: DEPOSIT, replacesVersion: OPENED,
    base: { kind: "deposit", amount: "150.00", dueOn: "2026-12-15", paidOn: "", note: "" } }))
  const current: BookingPayment = { ...unpaid, method: "cash", payee: "agency" }
  const view = await open([current])
  await click("Save correction")
  expect(mocks.createBookingPayment).not.toHaveBeenCalled()
  await click("Load current payment")
  await view.refreshed([{ ...current }])
  expect([field(NOTE).value, field(METHOD).value, field(PAYEE).value]).toEqual(["bank ref 42", "cash", "agency"])
  await click("Save correction")
  expect(sent(0)[1]).toMatchObject({ note: "bank ref 42", method: "cash", payee: "agency" })
})

it("a stored draft with an unknown method or payee is not adopted", async () => {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...old, replaces: null, method: "card", payee: "" }))
  await open([])
  expect(screen.queryByRole("group", { name: "New payment" })).toBeNull()
})
