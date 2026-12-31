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

const page = (payments: readonly BookingPayment[]) =>
  <EventBookingClient booking={booking} draftOwnerId="member-a" sameDayBookingCounts={{}} today={TODAY} payments={payments} />
async function open(payments: readonly BookingPayment[]) {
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


it.each([false,true])('lost acknowledgement with a later paid date must never prepare an unpaid correction on reload (later local note=%s)', async (laterNote) => {
 mocks.createBookingPayment.mockRejectedValueOnce(new Error('response lost after commit'));
 await open([unpaid]); await click('Correct Deposit EUR 150.00');
 fireEvent.change(field(NOTE),{target:{value:'reference 42'}}); await click('Save correction');
 expect(sent(0)[1]).toMatchObject({note:'reference 42',paid_on:null}); const key=sent(0)[2];
 if(laterNote) fireEvent.change(field(NOTE),{target:{value:'reference 43'}});
 const originalHistory = {...unpaid,void_kind:'corrected' as const,voided_at:MARKED_PAID,updated_at:MARKED_PAID};
 const replacement = {...paid,id:key,replaces_payment_id:DEPOSIT,note:'reference 42'};
 cleanup(); const view=render(page([originalHistory,replacement])); await waitFor(()=>expect(screen.getByRole('tab',{name:'Financial',selected:true})).toBeTruthy());
 expect(paidTotal()).toBe('EUR 150.00');
 if (!screen.queryByRole('group',{name:'Correct payment'})) { expect(laterNote).toBe(false);expect(mocks.createBookingPayment).toHaveBeenCalledOnce();return; }
 const recoveredPaid=field(PAID_DATE).value;const recoveredNote=field(NOTE).value;
 await click('Save correction'); const follow=sent(1);
 expect(follow[3]).toBe(key);expect(follow[4]).toBe(MARKED_PAID);
 // Apply the submitted shape only to local React props to inspect the displayed ledger total.
 const projected={...unpaid,id:follow[2],note:follow[1].note as string,paid_on:follow[1].paid_on as string|null,replaces_payment_id:key,updated_at:'2026-12-11T13:02:01.100001+00:00'};
 await act(async()=>view.rerender(page([originalHistory,{...replacement,void_kind:'corrected',voided_at:MARKED_PAID},projected])));
 const observed={recoveredPaid,recoveredNote,submittedPaid:follow[1].paid_on,projectedTotal:paidTotal()}; expect(observed,JSON.stringify(observed)).toEqual({recoveredPaid:TODAY,recoveredNote:laterNote?'reference 43':'reference 42',submittedPaid:TODAY,projectedTotal:'EUR 150.00'});
});
