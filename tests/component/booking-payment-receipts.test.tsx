// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
const mocks = vi.hoisted(() => ({
  createBookingPayment: vi.fn(), updateBookingPayment: vi.fn(), markBookingPaymentPaidToday: vi.fn(), voidBookingPayment: vi.fn(),
  reservePaymentReceipt: vi.fn(), finalizePaymentReceipt: vi.fn(), voidPaymentReceipt: vi.fn(), refresh: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: {
  onAuthStateChange: (listener: (event: string, session: { user: { id: string } }) => void) => {
    listener("INITIAL_SESSION", { user: { id: "member-a" } })
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  },
} }) }))
vi.mock("@/lib/supabase/environment", () => ({ getSupabaseEnvironment: () => ({ url: "https://project.example.test", key: "public-key" }) }))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking: vi.fn(), updateBookingStatus: vi.fn(), deleteBooking: vi.fn() }))
vi.mock("@/lib/actions/booking-payments", () => ({
  createBookingPayment: mocks.createBookingPayment, updateBookingPayment: mocks.updateBookingPayment, markBookingPaymentPaidToday: mocks.markBookingPaymentPaidToday, voidBookingPayment: mocks.voidBookingPayment,
}))
vi.mock("@/lib/actions/booking-payment-receipts", () => ({
  reservePaymentReceipt: mocks.reservePaymentReceipt, finalizePaymentReceipt: mocks.finalizePaymentReceipt, voidPaymentReceipt: mocks.voidPaymentReceipt,
}))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"
import type { BookingPaymentReceipts } from "@/lib/actions/booking-payment-receipts"
import type { BookingPayment } from "@/lib/booking-finance"
import type { PaymentReceipt } from "@/lib/payment-receipt-file"
import { resetReceiptUploads } from "@/components/dashboard/payment-receipt-controls"

const TODAY = "2026-11-23"
const booking: BookingWithArtist = {
  fee_amount_minor: 100000, fee_currency: "EUR", hold_expires_on: null,
  commission_type: null, commission_value: null, commission_mode: null, tax_note: null,
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2026-12-12", start_time: "19:00:00",
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: null, status: "confirmed", created_at: "2026-01-02", updated_at: "",
  artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
}
const H = { method: null, payee: null, voided_at: null, void_kind: null, void_reason: null, replaces_payment_id: null, updated_at: "2026-11-01T09:00:00.123456+00:00", booking_id: "booking-a", currency: "EUR", note: null } as const
const deposit: BookingPayment = { ...H, id: "pay-1", kind: "deposit", amount_minor: 30000, due_on: "2026-11-01", paid_on: "2026-11-02" }
const legacy: BookingPayment = { ...H, id: "pay-2", kind: "other", amount_minor: 20000, due_on: "2026-11-05", paid_on: "2026-11-06" }
const balance: BookingPayment = { ...H, id: "pay-3", kind: "balance", amount_minor: 50000, due_on: "2026-12-20", paid_on: null }
const stored = (id: string, payment_id: string, name: string): PaymentReceipt => ({
  id, payment_id, original_name: name, state: "stored", mime: "application/pdf", size_bytes: 340 * 1024,
  stored_at: "2026-11-02T10:00:00Z", voided_at: null, void_reason: null,
})
const payments = [deposit, legacy, balance]

async function open(receipts: BookingPaymentReceipts | null | undefined) {
  render(<EventBookingClient booking={booking} draftOwnerId="member-a" sameDayBookingCounts={{}} today={TODAY} payments={payments} receipts={receipts} />)
  screen.getByRole("tab", { name: "Financial" }).focus()
  fireEvent.keyDown(screen.getByRole("tab", { name: "Performance" }), { key: "ArrowRight" })
  await waitFor(() => expect(screen.getByRole("tab", { name: "Financial", selected: true })).toBeTruthy())
  return within(screen.getByRole("tabpanel", { name: "Financial" }))
}
const totals = () => Object.fromEntries([...screen.getByRole("region", { name: "Totals" }).querySelectorAll("dt")]
  .map(term => [term.textContent, term.nextElementSibling?.textContent]))
const rows = () => within(screen.getByRole("list", { name: "Recorded payments" })).getAllByRole("listitem")
  .filter(item => item.parentElement?.getAttribute("aria-label") === "Recorded payments")

beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); resetReceiptUploads() })

it("without receipts in force nothing changes: a paid date alone is paid and no receipt control exists", async () => {
  const panel = await open(undefined)
  expect(totals()).toMatchObject({ Paid: "EUR 500.00", Outstanding: "EUR 500.00" })
  expect(within(rows()[1]).getByText("Paid")).toBeTruthy()
  expect(panel.queryByText(/receipt/i)).toBeNull()
  expect(panel.getByRole("button", { name: /Mark Balance .* as paid today/ })).toBeTruthy()
})

it("with receipts in force a paid date without a stored receipt is outstanding and labelled", async () => {
  const panel = await open({ enabled: true, receipts: [
    stored("rec-1", "pay-1", "bonifico-acconto.pdf"),
    { ...stored("rec-2", "pay-2", "sbagliata.pdf"), state: "voided", voided_at: "2026-11-07T09:00:00Z", void_reason: "wrong transfer" },
  ] })
  expect(totals()).toMatchObject({ Paid: "EUR 300.00", Outstanding: "EUR 700.00", "Of which paid date recorded, receipt missing": "EUR 200.00" })
  const [first, second, third] = rows()
  expect(within(first).getByText("Paid")).toBeTruthy()
  expect(within(first).getByText("bonifico-acconto.pdf")).toBeTruthy()
  expect(within(first).getByText(/PDF · 340 KB · 2026-11-02/)).toBeTruthy()
  expect(within(first).getByRole("button", { name: "Download receipt bonifico-acconto.pdf" })).toBeTruthy()
  expect(within(second).getByText("Paid date recorded, receipt missing")).toBeTruthy()
  expect(within(second).queryByText("Paid")).toBeNull()
  expect(within(second).getByText(/Voided 2026-11-07: wrong transfer/)).toBeTruthy()
  expect(within(second).queryByRole("button", { name: /Download receipt/ })).toBeNull()
  // Not paid yet and no receipt: the receipt comes first.
  expect(within(third).getByText("Attach the receipt before marking this payment as paid.")).toBeTruthy()
  expect(within(third).queryByRole("button", { name: /as paid today/ })).toBeNull()
  expect(within(third).getByLabelText(/Attach a receipt to Balance/)).toBeTruthy()
  expect(panel.getByText(/paid when it has a paid date and a receipt/)).toBeTruthy()
})

it("offers mark as paid once the payment has a stored receipt, and no paid date on a new payment", async () => {
  mocks.markBookingPaymentPaidToday.mockResolvedValue({ success: true })
  const panel = await open({ enabled: true, receipts: [stored("rec-3", "pay-3", "saldo.pdf")] })
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: /Mark Balance .* as paid today/ })) })
  // BOOK-PAY-04: the client sends no date; the server computes today at the click.
  expect(mocks.markBookingPaymentPaidToday).toHaveBeenCalledExactlyOnceWith("pay-3")
  expect(mocks.updateBookingPayment).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: /add payment/i })) })
  expect(panel.queryByLabelText(/Paid date/)).toBeNull()
  expect(panel.getByText("Paid date: add the payment, attach its receipt, then mark it as paid.")).toBeTruthy()
})

it("shows no payment as paid and no totals when the receipts read failed", async () => {
  const panel = await open(null)
  expect(panel.getByText("Receipts could not be loaded, so totals are not shown. Reload the page to try again.")).toBeTruthy()
  expect(panel.queryByText("Paid")).toBeNull()
  expect(panel.getAllByText("Paid date recorded, receipts not loaded")).toHaveLength(2)
  expect(panel.queryByRole("button", { name: /as paid today/ })).toBeNull()
  expect(panel.queryByLabelText(/Attach a receipt/)).toBeNull()
})

it("uploads straight to storage with the one-time link, then lets the server check the bytes", async () => {
  mocks.reservePaymentReceipt.mockResolvedValue({ success: true, receiptId: "rec-9", uploadUrl: "https://storage.example.test/upload?token=one-time" })
  mocks.finalizePaymentReceipt.mockResolvedValue({ success: true })
  const fetchMock = vi.fn(async () => ({ ok: true }))
  vi.stubGlobal("fetch", fetchMock)
  const panel = await open({ enabled: true, receipts: [] })
  const input = panel.getByLabelText(/Attach a receipt to Balance/) as HTMLInputElement
  const pdf = new File([new TextEncoder().encode("%PDF-1.7 synthetic")], "ricevuta saldo.pdf", { type: "text/plain" })
  await act(async () => { fireEvent.change(input, { target: { files: [pdf] } }) })
  await waitFor(() => expect(mocks.finalizePaymentReceipt).toHaveBeenCalledExactlyOnceWith("booking-a", "rec-9"))
  expect(mocks.reservePaymentReceipt).toHaveBeenCalledExactlyOnceWith("booking-a", "pay-3", "ricevuta saldo.pdf")
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe("https://storage.example.test/upload?token=one-time")
  expect(init).toMatchObject({ method: "PUT", credentials: "omit", headers: { "x-upsert": "false", apikey: "public-key" } })
  expect(await panel.findByText("Receipt attached.")).toBeTruthy()
  expect(mocks.refresh).toHaveBeenCalled()

  // A file that is not an accepted type never leaves the browser.
  vi.clearAllMocks()
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["<html>"], "page.pdf", { type: "application/pdf" })] } }) })
  expect(await panel.findByText("Use a PDF, JPEG, PNG, HEIC or WebP file.")).toBeTruthy()
  expect(mocks.reservePaymentReceipt).not.toHaveBeenCalled()
  expect(fetchMock).not.toHaveBeenCalled()
})

it("keeps one upload per payment across a tab change and shows how it ended", async () => {
  let settle: (value: { success: false; error: string }) => void = () => {}
  mocks.reservePaymentReceipt.mockReturnValueOnce(new Promise(resolve => { settle = resolve }))
  const panel = await open({ enabled: true, receipts: [] })
  const pdf = () => new File([new TextEncoder().encode("%PDF-1.7 synthetic")], "saldo.pdf")
  await act(async () => { fireEvent.change(panel.getByLabelText(/Attach a receipt to Balance/), { target: { files: [pdf()] } }) })
  await waitFor(() => expect(mocks.reservePaymentReceipt).toHaveBeenCalledOnce())
  // Leave the Financial tab (the panel unmounts) and come back while the upload is running.
  fireEvent.keyDown(screen.getByRole("tab", { name: "Financial" }), { key: "ArrowLeft" })
  await waitFor(() => expect(screen.getByRole("tab", { name: "Performance", selected: true })).toBeTruthy())
  fireEvent.keyDown(screen.getByRole("tab", { name: "Performance" }), { key: "ArrowRight" })
  await waitFor(() => expect(screen.getByRole("tab", { name: "Financial", selected: true })).toBeTruthy())
  const back = within(screen.getByRole("tabpanel", { name: "Financial" }))
  const input = back.getByLabelText(/Attach a receipt to Balance/) as HTMLInputElement
  expect(input.disabled).toBe(true)
  expect(within(rows()[2]).getByRole("button", { name: "Uploading..." }).matches(":disabled")).toBe(true)
  await act(async () => { fireEvent.change(input, { target: { files: [pdf()] } }) })
  expect(mocks.reservePaymentReceipt).toHaveBeenCalledOnce()
  await act(async () => { settle({ success: false, error: "Receipt storage is unavailable. Please try again." }) })
  expect(await back.findByText("Receipt storage is unavailable. Please try again.")).toBeTruthy()
  expect(within(rows()[2]).getByRole("button", { name: "Attach receipt" }).matches(":disabled")).toBe(false)
})

it("voids a receipt with a reason and shows the server's answer", async () => {
  mocks.voidPaymentReceipt.mockResolvedValueOnce({ success: false, error: "Only a workspace master or admin can void a receipt." })
    .mockResolvedValueOnce({ success: true })
  const panel = await open({ enabled: true, receipts: [stored("rec-1", "pay-1", "acconto.pdf")] })
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: "Void receipt acconto.pdf" })) })
  const group = within(panel.getByRole("group", { name: "Void receipt acconto.pdf" }))
  await act(async () => { fireEvent.click(group.getByRole("button", { name: "Void receipt" })) })
  expect(group.getByText("Enter why the receipt is voided")).toBeTruthy()
  expect(mocks.voidPaymentReceipt).not.toHaveBeenCalled()
  fireEvent.change(group.getByLabelText("Why is the receipt voided?"), { target: { value: "wrong transfer" } })
  await act(async () => { fireEvent.click(group.getByRole("button", { name: "Void receipt" })) })
  expect(await group.findByText("Only a workspace master or admin can void a receipt.")).toBeTruthy()
  await act(async () => { fireEvent.click(group.getByRole("button", { name: "Void receipt" })) })
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
  expect(mocks.voidPaymentReceipt).toHaveBeenLastCalledWith("booking-a", "rec-1", "wrong transfer")
})

// --- F50: only a failure before any write says that nothing was saved ---
const WORKSPACE_FAILED = { success: false, error: "Unable to load your workspace. Please try again." }
const NOTHING_SAVED = "Unable to load your workspace. Nothing was saved in this attempt. Please try again."
const UPLOAD_UNCONFIRMED = "Unable to confirm the upload. Reload the page before retrying."
const attach = async (panel: Awaited<ReturnType<typeof open>>) => {
  const file = new File([new TextEncoder().encode("%PDF-1.7 synthetic")], "saldo.pdf")
  await act(async () => { fireEvent.change(panel.getByLabelText(/Attach a receipt to Balance/), { target: { files: [file] } }) })
}

it("F50 attach: a workspace read that failed before the reservation says nothing was saved in this attempt", async () => {
  mocks.reservePaymentReceipt.mockResolvedValueOnce(WORKSPACE_FAILED)
  const fetchMock = vi.fn()
  vi.stubGlobal("fetch", fetchMock)
  const panel = await open({ enabled: true, receipts: [] })
  await attach(panel)
  expect((await panel.findByRole("alert")).textContent).toBe(NOTHING_SAVED)
  expect(fetchMock).not.toHaveBeenCalled()
  expect(mocks.finalizePaymentReceipt).not.toHaveBeenCalled()
})

it("F50 void: a workspace read that failed before the write says nothing was saved in this attempt and keeps the reason", async () => {
  mocks.voidPaymentReceipt.mockResolvedValueOnce(WORKSPACE_FAILED).mockRejectedValueOnce(new Error("connection lost"))
  const panel = await open({ enabled: true, receipts: [stored("rec-1", "pay-1", "acconto.pdf")] })
  await act(async () => { fireEvent.click(panel.getByRole("button", { name: "Void receipt acconto.pdf" })) })
  const group = within(panel.getByRole("group", { name: "Void receipt acconto.pdf" }))
  const reason = group.getByLabelText("Why is the receipt voided?") as HTMLInputElement
  fireEvent.change(reason, { target: { value: "wrong transfer" } })
  await act(async () => { fireEvent.click(group.getByRole("button", { name: "Void receipt" })) })
  expect((await group.findByRole("alert")).textContent).toBe(NOTHING_SAVED)
  expect(reason.value).toBe("wrong transfer")
  expect(mocks.refresh).not.toHaveBeenCalled()
  // A lost response may follow a committed void: unconfirmed, as before.
  await act(async () => { fireEvent.click(group.getByRole("button", { name: "Void receipt" })) })
  expect((await group.findByRole("alert")).textContent).toBe("Unable to confirm the change. Reload the page before retrying.")
})

it("F50 attach: once the upload has started a failure is unconfirmed, never 'nothing was saved'", async () => {
  mocks.reservePaymentReceipt.mockResolvedValue({ success: true, receiptId: "rec-9", uploadUrl: "https://storage.example.test/upload?token=one-time" })
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error("connection lost")).mockResolvedValue({ ok: true })
  vi.stubGlobal("fetch", fetchMock)
  const panel = await open({ enabled: true, receipts: [] })
  // The file transfer itself is lost.
  await attach(panel)
  expect((await panel.findByRole("alert")).textContent).toBe(UPLOAD_UNCONFIRMED)
  expect(mocks.finalizePaymentReceipt).not.toHaveBeenCalled()
  // The file is stored; the check then fails, as an answer or as a lost response.
  mocks.finalizePaymentReceipt.mockResolvedValueOnce({ success: false, error: UPLOAD_UNCONFIRMED }).mockRejectedValueOnce(new Error("connection lost"))
  for (const call of [1, 2]) {
    await attach(panel)
    await waitFor(() => expect(mocks.finalizePaymentReceipt).toHaveBeenCalledTimes(call))
    expect((await panel.findByRole("alert")).textContent).toBe(UPLOAD_UNCONFIRMED)
  }
})
