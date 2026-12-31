// @vitest-environment jsdom
// BF01: a correction opened before the payment changed elsewhere (e.g. "Mark as paid today" in
// another tab) is refused as a conflict; the draft is kept and can be put on the current payment.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const mocks = vi.hoisted(() => ({
  updateBooking: vi.fn(), updateBookingStatus: vi.fn(), deleteBooking: vi.fn(),
  createBookingPayment: vi.fn(), updateBookingPayment: vi.fn(), markBookingPaymentPaidToday: vi.fn(), voidBookingPayment: vi.fn(),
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
  for (const action of [mocks.updateBooking, mocks.createBookingPayment, mocks.markBookingPaymentPaidToday, mocks.voidBookingPayment]) action.mockResolvedValue({ success: true })
  window.sessionStorage.clear()
})
afterEach(cleanup)

it("sends the corrected payment's updated_at untouched, also after a page reload", async () => {
  await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  expect(JSON.parse(window.sessionStorage.getItem(STORAGE_KEY)!)).toMatchObject({ replaces: DEPOSIT, replacesVersion: OPENED })
  // Reloaded after the payment changed elsewhere: the draft still carries the version it was opened at.
  await reload([paid])
  await click("Save correction")
  expect(mocks.createBookingPayment).toHaveBeenCalledExactlyOnceWith("booking-a", expect.objectContaining({ note: "bank ref 42" }), expect.stringMatching(/^[0-9a-f-]{36}$/), DEPOSIT, OPENED)
  expect(sent(0)[4]).not.toBe(new Date(OPENED).toISOString())
})

it("BF01: shows the conflict, keeps the draft, loads the current payment, and the note-only correction keeps the paid date and Paid total", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(CONFLICT)
  const view = await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  // Tab 2 has marked the deposit as paid; this tab does not know yet.
  await click("Save correction")
  expect(sent(0)[1]).toMatchObject({ paid_on: null, note: "bank ref 42" })
  expect(sent(0)[4]).toBe(OPENED)

  // Conflict shown; nothing reported as saved; the draft is still open, typed note included.
  expect(payments().getByRole("alert").textContent).toBe(PAYMENT_CHANGED_ELSEWHERE_MESSAGE)
  expect(payments().queryByRole("status")).toBeNull()
  expect(mocks.refresh).not.toHaveBeenCalled()
  expect(field(NOTE).value).toBe("bank ref 42")
  expect(field(NOTE).disabled).toBe(false)
  expect(JSON.parse(window.sessionStorage.getItem(STORAGE_KEY)!)).toMatchObject({ note: "bank ref 42", replaces: DEPOSIT })
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy()

  // The user reloads the current payment.
  await click("Load current payment")
  expect(mocks.refresh).toHaveBeenCalledOnce()
  await view.refreshed([paid])
  expect(paidTotal()).toBe("EUR 150.00")
  expect(field(NOTE).value).toBe("bank ref 42") // what the user changed is kept
  expect(field(PAID_DATE).value).toBe(TODAY) // what the user did not touch follows the payment
  expect(payments().queryByRole("alert")).toBeNull()
  expect(payments().getByRole("status").textContent).toMatch(/^Current payment loaded\./)
  expect(screen.queryByRole("button", { name: "Load current payment" })).toBeNull()
  expect(JSON.parse(window.sessionStorage.getItem(STORAGE_KEY)!)).toMatchObject({ note: "bank ref 42", paidOn: TODAY, replacesVersion: MARKED_PAID })

  // Saved again: same key (nothing was written under it), current version, paid date kept.
  await click("Save correction")
  expect(mocks.createBookingPayment).toHaveBeenCalledTimes(2)
  expect(sent(1)).toEqual(["booking-a",
    { kind: "deposit", amount_minor: 15000, due_on: "2026-12-15", paid_on: TODAY, note: "bank ref 42", currency: "EUR", method: null, payee: null },
    sent(0)[2], DEPOSIT, MARKED_PAID])
  expect(payments().getByRole("status").textContent).toBe("Payment corrected.")
  expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull()
  // The refreshed booking: the replacement is paid, so Paid is still EUR 150.
  await view.refreshed([{ ...paid, void_kind: "corrected", voided_at: "2026-12-11T12:45:00+00:00" },
    { ...paid, id: sent(1)[2], note: "bank ref 42", replaces_payment_id: DEPOSIT, updated_at: "2026-12-11T12:45:00.5+00:00" }])
  expect(paidTotal()).toBe("EUR 150.00")
})

it("keeps a field the user changed on purpose when the current payment is loaded", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(CONFLICT)
  const view = await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(PAID_DATE), { target: { value: "2026-12-01" } })
  await click("Save correction")
  await click("Load current payment")
  await view.refreshed([paid])
  expect(field(PAID_DATE).value).toBe("2026-12-01")
  await click("Save correction")
  expect(sent(1)[1]).toMatchObject({ paid_on: "2026-12-01" })
  expect(sent(1)[4]).toBe(MARKED_PAID)
})

it("keeps the conflict and the draft until the reloaded payments actually differ", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(CONFLICT)
  const view = await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  await click("Save correction")
  await click("Load current payment")
  // The refresh has not delivered anything new yet.
  expect(payments().getByRole("alert").textContent).toBe(PAYMENT_CHANGED_ELSEWHERE_MESSAGE)
  expect(field(PAID_DATE).value).toBe("")
  expect(field(NOTE).value).toBe("bank ref 42")
  await view.refreshed([paid])
  expect(field(PAID_DATE).value).toBe(TODAY)
})

it("says so when the payment was voided or corrected elsewhere, and keeps the draft", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(CONFLICT)
  const view = await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  await click("Save correction")
  await click("Load current payment")
  await view.refreshed([{ ...unpaid, void_kind: "void", void_reason: "Event cancelled", voided_at: MARKED_PAID, updated_at: MARKED_PAID }])
  expect(payments().getByRole("alert").textContent).toBe("This payment was already voided or corrected. Reload the booking to see its history.")
  expect(field(NOTE).value).toBe("bank ref 42")
  expect(screen.queryByRole("button", { name: "Load current payment" })).toBeNull()
})

it("does not send a correction draft stored before versions existed; loading the payment makes it savable", async () => {
  const legacy = { kind: "deposit", amount: "150.00", currency: "EUR", dueOn: "2026-12-15", paidOn: "", note: "bank ref 42",
    operationId: "0b000000-0000-4000-8000-000000000009", replaces: DEPOSIT, scope: JSON.stringify(["member-a", "workspace-a", "booking-a"]) }
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(legacy))
  const view = render(page([paid]))
  await waitFor(() => expect(screen.getByRole("tab", { name: "Financial", selected: true })).toBeTruthy())
  expect(field(NOTE).value).toBe("bank ref 42")
  await click("Save correction")
  expect(mocks.createBookingPayment).not.toHaveBeenCalled()
  expect(payments().getByRole("alert").textContent).toMatch(/^This correction was opened before an update .* Nothing was saved and your draft is kept\./)
  await click("Load current payment")
  await act(async () => { view.rerender(page([paid])) })
  // No baseline to compare with: the paid date follows the payment, the typed fields stay.
  expect(field(PAID_DATE).value).toBe(TODAY)
  expect(field(NOTE).value).toBe("bank ref 42")
  await click("Save correction")
  expect(sent(0)).toEqual(["booking-a", expect.objectContaining({ paid_on: TODAY, note: "bank ref 42" }), legacy.operationId, DEPOSIT, MARKED_PAID])
})

it("lost response: Retry sends the same key and version, and a saved correction is reported as saved, not as a conflict", async () => {
  mocks.createBookingPayment.mockRejectedValueOnce(new Error("lost response"))
  await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  await click("Save correction")
  expect(payments().getByRole("alert").textContent).toMatch(/^Unable to confirm the change\. Retry this draft/)
  expect(screen.queryByRole("button", { name: "Load current payment" })).toBeNull()
  expect(field(NOTE).value).toBe("bank ref 42")
  // Retry: the server recognises the row it already saved under this key (unit-tested) and answers success.
  await click("Save correction")
  expect(mocks.createBookingPayment).toHaveBeenCalledTimes(2)
  expect(sent(1)).toEqual(sent(0))
  expect(sent(1)[4]).toBe(OPENED)
  expect(payments().getByRole("status").textContent).toBe("Payment corrected.")
  expect(payments().queryByRole("alert")).toBeNull()
  expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull()
})

it("lost response, then a page reload that already shows the correction: closed as saved, no second send, no conflict", async () => {
  mocks.createBookingPayment.mockRejectedValueOnce(new Error("lost response"))
  await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  await click("Save correction")
  const key = sent(0)[2]
  await reload([{ ...unpaid, void_kind: "corrected", voided_at: MARKED_PAID, updated_at: MARKED_PAID },
    { ...unpaid, id: key, note: "bank ref 42", replaces_payment_id: DEPOSIT, updated_at: MARKED_PAID }])
  await waitFor(() => expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull())
  expect(payments().getByRole("status").textContent).toBe("Payment corrected.")
  expect(payments().queryByRole("alert")).toBeNull()
  expect(mocks.createBookingPayment).toHaveBeenCalledOnce()
  expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull()
})

// BF01 owner retest (#92): after a lost response the recorded payment may have changed elsewhere.
// Only fields edited after the send are local edits; the paid date is never carried over.
const lostCorrection = async (note: string) => {
  mocks.createBookingPayment.mockRejectedValueOnce(new Error("lost response"))
  await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: note } })
  await click("Save correction")
  const key = sent(0)[2]
  expect(JSON.parse(window.sessionStorage.getItem(STORAGE_KEY)!).sent).toEqual([expect.objectContaining({ note, paidOn: "" })])
  const history = { ...unpaid, void_kind: "corrected" as const, voided_at: MARKED_PAID, updated_at: MARKED_PAID }
  /** The recorded correction after a colleague marked it paid. */
  const replacement: BookingPayment = { ...paid, id: key, replaces_payment_id: DEPOSIT, note }
  return { key, recordedThenPaid: [history, replacement] }
}

it("lost response, note and paid date edited afterwards: the note is kept on the current replacement, its paid date is not overridden", async () => {
  const { key, recordedThenPaid } = await lostCorrection("bank ref 42")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 43" } })
  fireEvent.change(field(PAID_DATE), { target: { value: "2026-12-09" } })
  await reload(recordedThenPaid)
  expect(field(NOTE).value).toBe("bank ref 43")
  expect(field(PAID_DATE).value).toBe(TODAY)
  expect(payments().getByRole("alert").textContent).toMatch(/a paid date changed after the lost save is not carried over/)
  await click("Save correction")
  expect(sent(1)).toEqual(["booking-a", expect.objectContaining({ note: "bank ref 43", paid_on: TODAY }), expect.not.stringMatching(key), key, MARKED_PAID])
})

it("lost response, only the paid date edited afterwards: acknowledged without a second write, and the paid date is reported as not saved", async () => {
  const { recordedThenPaid } = await lostCorrection("bank ref 42")
  fireEvent.change(field(PAID_DATE), { target: { value: "2026-12-09" } })
  await reload(recordedThenPaid)
  await waitFor(() => expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull())
  expect(mocks.createBookingPayment).toHaveBeenCalledOnce()
  expect(payments().getByRole("status").textContent).toBe("Payment corrected. A paid date changed after that save was not saved. To change it, correct the payment.")
  expect(paidTotal()).toBe("EUR 150.00")
})

it("after a lost response is reconciled, the paid date can still be corrected on purpose", async () => {
  const { key, recordedThenPaid } = await lostCorrection("bank ref 42")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 43" } })
  await reload(recordedThenPaid)
  fireEvent.change(field(PAID_DATE), { target: { value: "2026-12-09" } })
  await click("Save correction")
  expect(sent(1)).toEqual(["booking-a", expect.objectContaining({ note: "bank ref 43", paid_on: "2026-12-09" }), expect.any(String), key, MARKED_PAID])
})

it("Codex P2: edits retried after a lost response and refused as unconfirmed are kept, not reported as saved", async () => {
  const { key, recordedThenPaid } = await lostCorrection("bank ref 42")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 43" } })
  // The retry carries the same key with other fields: the server finds the first request's row and refuses it.
  mocks.createBookingPayment.mockResolvedValueOnce({ success: false, error: "Unable to confirm this payment. Check the booking before starting another payment." })
  await click("Save correction")
  expect(sent(1)).toEqual(["booking-a", expect.objectContaining({ note: "bank ref 43" }), key, DEPOSIT, OPENED])
  await reload(recordedThenPaid)
  expect(screen.queryByText("Payment corrected.")).toBeNull()
  expect(field(NOTE).value).toBe("bank ref 43")
  expect(field(PAID_DATE).value).toBe(TODAY)
  await click("Save correction")
  expect(sent(2)).toEqual(["booking-a", expect.objectContaining({ note: "bank ref 43", paid_on: TODAY }), expect.not.stringMatching(key), key, MARKED_PAID])
})

it("lost response, retried with the same fields: still acknowledged without another write", async () => {
  const { recordedThenPaid } = await lostCorrection("bank ref 42")
  mocks.createBookingPayment.mockRejectedValueOnce(new Error("lost again"))
  await click("Save correction")
  expect(sent(1)).toEqual(sent(0))
  await reload(recordedThenPaid)
  await waitFor(() => expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull())
  expect(mocks.createBookingPayment).toHaveBeenCalledTimes(2)
  expect(paidTotal()).toBe("EUR 150.00")
})

it("a lost-response draft stored before `sent` existed is acknowledged when only the paid date differs (paid elsewhere)", async () => {
  const key = "0b000000-0000-4000-8000-00000000000a"
  const stored = { kind: "deposit", amount: "150.00", currency: "EUR", dueOn: "2026-12-15", paidOn: "", note: "bank ref 42",
    operationId: key, replaces: DEPOSIT, replacesVersion: OPENED, base: { kind: "deposit", amount: "150.00", dueOn: "2026-12-15", paidOn: "", note: "" },
    scope: JSON.stringify(["member-a", "workspace-a", "booking-a"]) }
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
  render(page([{ ...unpaid, void_kind: "corrected", voided_at: MARKED_PAID, updated_at: MARKED_PAID },
    { ...paid, id: key, replaces_payment_id: DEPOSIT, note: "bank ref 42" }]))
  await waitFor(() => expect(screen.queryByText("Payment corrected.")).toBeTruthy())
  expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull()
  expect(mocks.createBookingPayment).not.toHaveBeenCalled()
})

it("a conflict on one draft does not follow a new draft", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(CONFLICT)
  await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  await click("Save correction")
  expect(screen.getByRole("button", { name: "Load current payment" })).toBeTruthy()
  await click("Cancel")
  await click("Correct Deposit EUR 150.00")
  expect(screen.queryByRole("button", { name: "Load current payment" })).toBeNull()
  expect(payments().queryByRole("alert")).toBeNull()
})

const WORKSPACE_FAILED = { success: false, error: "Unable to load your workspace. Please try again." }
const NOTHING_SAVED = "Unable to load your workspace. Nothing was saved in this attempt. Please try again."

it("F47: add and correct say nothing was saved in this attempt when the workspace read failed, and keep the draft and its key", async () => {
  mocks.createBookingPayment.mockResolvedValueOnce(WORKSPACE_FAILED)
  await open([unpaid])
  await click("Correct Deposit EUR 150.00")
  fireEvent.change(field(NOTE), { target: { value: "bank ref 42" } })
  await click("Save correction")
  expect(payments().getByRole("alert").textContent).toBe(NOTHING_SAVED)
  expect(field(NOTE).value).toBe("bank ref 42")
  expect(mocks.refresh).not.toHaveBeenCalled()
  await click("Save correction")
  expect(sent(1)).toEqual(sent(0))
  expect(payments().getByRole("status").textContent).toMatch(/^(Payment corrected\.|Updating payments and totals\.\.\.)$/)

  mocks.createBookingPayment.mockResolvedValueOnce(WORKSPACE_FAILED)
  await click("Add payment")
  const added = within(screen.getByRole("group", { name: "New payment" }))
  fireEvent.change(added.getByLabelText("Payment amount (EUR)"), { target: { value: "20.00" } })
  await click("Save new payment")
  expect(payments().getByRole("alert").textContent).toBe(NOTHING_SAVED)
  expect((added.getByLabelText("Payment amount (EUR)") as HTMLInputElement).value).toBe("20.00")
})

it("F47: mark as paid and void say nothing was saved in this attempt when the workspace read failed", async () => {
  mocks.markBookingPaymentPaidToday.mockResolvedValueOnce(WORKSPACE_FAILED)
  mocks.voidBookingPayment.mockResolvedValueOnce(WORKSPACE_FAILED)
  await open([unpaid])
  await click("Mark Deposit EUR 150.00 as paid today")
  expect(payments().getByRole("alert").textContent).toBe(NOTHING_SAVED)
  await click("Void Deposit EUR 150.00")
  const reason = screen.getByLabelText(/^Why is it voided/) as HTMLInputElement
  fireEvent.change(reason, { target: { value: "Event cancelled" } })
  await click("Void payment")
  expect(payments().getByRole("alert").textContent).toBe(NOTHING_SAVED)
  expect(reason.value).toBe("Event cancelled")
})

it("F47: an unversioned draft with the payments list unavailable speaks of this attempt only; an earlier lost save is then found", async () => {
  const operationId = "0b000000-0000-4000-8000-000000000009"
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ kind: "deposit", amount: "150.00", currency: "EUR", dueOn: "2026-12-15", paidOn: "", note: "bank ref 42",
    operationId, replaces: DEPOSIT, scope: JSON.stringify(["member-a", "workspace-a", "booking-a"]) }))
  const view = await open(null)
  await click("Save correction")
  expect(mocks.createBookingPayment).not.toHaveBeenCalled()
  const alert = document.getElementById("payment-form-error")!.textContent
  expect(alert).toContain("Nothing was saved in this attempt and your draft is kept; an earlier attempt may already have been saved.")
  expect(alert).not.toContain("Nothing was saved and")
  expect(field(NOTE).value).toBe("bank ref 42")
  // The earlier attempt had been saved: the list, once loaded, closes the draft without a second write.
  await click("Load current payment")
  await view.refreshed([{ ...unpaid, voided_at: MARKED_PAID, void_kind: "corrected" }, { ...unpaid, id: operationId, note: "bank ref 42", replaces_payment_id: DEPOSIT, updated_at: MARKED_PAID }])
  expect(screen.queryByRole("group", { name: "Correct payment" })).toBeNull()
  expect(mocks.createBookingPayment).not.toHaveBeenCalled()
})
