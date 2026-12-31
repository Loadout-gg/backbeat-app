// ARCH-20261221-booking-sale-fields r02, slice 1: payment method and payee (migration 018).
import { beforeEach, expect, it, vi } from "vitest"
import { fakeDb } from "./handoff-batch6-fake-db"

const state = vi.hoisted(() => ({ client: null as unknown, revalidatePath: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => state.client) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: vi.fn(async () => "ws-a") }))
vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }))
import { createBookingPayment, fillBookingPaymentDetail } from "@/lib/actions/booking-payments"
import {
  bookingFinanceTotals, bookingPayeeTotals, createPaymentSchema, type BookingCommission, type PaymentDetail, type PaymentPayee,
} from "@/lib/booking-finance"

const PAYMENT = "22222222-2222-4222-8222-222222222222"
const BOOKING = "11111111-1111-4111-8111-111111111111"
let payment: Record<string, unknown>
let db: ReturnType<typeof fakeDb>
beforeEach(() => {
  vi.clearAllMocks()
  payment = { id: PAYMENT, booking_id: BOOKING, workspace_id: "ws-a", method: null, payee: null, void_kind: null }
  db = fakeDb({ booking_payments: [payment] })
  state.client = db.client
})

// --- totals (AC3, AC4) ---
const EUR = "EUR" as const
type Row = { id?: string; amount_minor: number; currency: typeof EUR | "USD"; paid_on: string | null; payee: PaymentPayee | null; void_kind?: "void" | "corrected" | null }
const row = (amount_minor: number, payee: PaymentPayee | null, paid = false, extra: Partial<Row> = {}): Row =>
  ({ amount_minor, currency: EUR, paid_on: paid ? "2030-01-02" : null, payee, ...extra })
const onTop: BookingCommission = { type: "fixed", value: 15000, mode: "on_top" }
const included: BookingCommission = { type: "fixed", value: 15000, mode: "included" }

it.each([
  ["on top, agency collects all", onTop, [row(115000, "agency", true)], 0, 115000, 115000],
  ["on top, each collects its share", onTop, [row(100000, "artist", true), row(15000, "agency", true)], 100000, 15000, 115000],
  ["included, agency collects all", included, [row(100000, "agency", true)], 0, 100000, 100000],
  ["included, each collects its share", included, [row(85000, "artist", true), row(15000, "agency", true)], 85000, 15000, 100000],
] as const)("deal %s: per-payee sums are the recorded payments, and the promoter totals ignore the payee", (_, commission, payments, artist, agency, promoterTotal) => {
  expect(bookingPayeeTotals({ currency: EUR, payments })).toEqual({
    artist: { recordedMinor: artist, paidMinor: artist }, agency: { recordedMinor: agency, paidMinor: agency },
    unassigned: { recordedMinor: 0, paidMinor: 0 },
  })
  const totals = bookingFinanceTotals({ feeMinor: 100000, currency: EUR, commission, payments })
  expect(totals).toMatchObject({ promoterTotalMinor: promoterTotal, paidTotalMinor: promoterTotal, outstandingMinor: 0 })
  expect(bookingFinanceTotals({ feeMinor: 100000, currency: EUR, commission, payments: payments.map(({ payee: _payee, ...rest }) => rest) })).toEqual(totals)
})

it("counts current payments paid or not, says how much is paid, and keeps payments without a payee apart", () => {
  const payments = [row(50000, "artist"), row(30000, "artist", true), row(15000, "agency"), row(700, null), row(300, null, true),
    row(999, "artist", true, { void_kind: "void" }), row(888, "agency", false, { void_kind: "corrected" }), row(777, "artist", true, { currency: "USD" })]
  const sums = bookingPayeeTotals({ currency: EUR, payments })
  expect(sums).toEqual({
    artist: { recordedMinor: 80000, paidMinor: 30000 }, agency: { recordedMinor: 15000, paidMinor: 0 }, unassigned: { recordedMinor: 1000, paidMinor: 300 },
  })
  const all = Object.values(sums)
  expect(all.reduce((sum, part) => sum + part.recordedMinor, 0)).toBe(96000)
  expect(all.reduce((sum, part) => sum + part.paidMinor, 0))
    .toBe(bookingFinanceTotals({ feeMinor: 100000, currency: EUR, commission: null, payments })!.paidTotalMinor)
})

it("counts as paid by the Paid total's rule when receipts are in force", () => {
  const payments = [row(30000, "artist", true, { id: "p1" }), row(20000, "artist", true, { id: "p2" })]
  expect(bookingPayeeTotals({ currency: EUR, payments, receiptedPaymentIds: new Set(["p1"]) }).artist).toEqual({ recordedMinor: 50000, paidMinor: 30000 })
})

// --- validation (AC1) ---
it("accepts only the listed values, or none", () => {
  const input = { kind: "deposit", amount_minor: 100, currency: "EUR" }
  for (const extra of [{}, { method: null, payee: null }, { method: "bank_transfer", payee: "artist" }, { method: "cash", payee: "agency" }, { method: "other" }]) {
    expect(createPaymentSchema.safeParse({ ...input, ...extra }).success).toBe(true)
  }
  for (const extra of [{ method: "card" }, { method: "" }, { payee: "promoter" }, { payee: "" }]) {
    expect(createPaymentSchema.safeParse({ ...input, ...extra }).success).toBe(false)
  }
})

// --- filling an empty value once (AC2, r02 record "Rule for slice 1") ---
it.each([{ field: "method", value: "cash" }, { field: "payee", value: "agency" }] as PaymentDetail[])("fills an empty $field, that field only", async (detail) => {
  expect(await fillBookingPaymentDetail(PAYMENT, detail)).toEqual({ success: true })
  expect(db.writes).toEqual([{ table: "booking_payments", patch: { [detail.field]: detail.value } }])
  expect(payment).toMatchObject({ method: null, payee: null, [detail.field]: detail.value })
  expect(state.revalidatePath).toHaveBeenCalledWith(`/dashboard/bookings/${BOOKING}`)
})

it("two people fill the same field: the first value stays, and the second is told which one it is", async () => {
  const [first, second] = await Promise.all([
    fillBookingPaymentDetail(PAYMENT, { field: "method", value: "cash" }), fillBookingPaymentDetail(PAYMENT, { field: "method", value: "bank_transfer" }),
  ])
  expect(first).toEqual({ success: true })
  expect(second).toEqual({ success: false, conflict: true,
    error: "This payment already has another method, saved in the meantime: Cash. Your choice was not saved. To change it, use Correct." })
  expect(payment.method).toBe("cash")
})

it("a retry, or the same choice made twice, is a success; the payee message names the saved payee", async () => {
  payment.payee = "artist"
  expect(await fillBookingPaymentDetail(PAYMENT, { field: "payee", value: "artist" })).toEqual({ success: true })
  expect(await fillBookingPaymentDetail(PAYMENT, { field: "payee", value: "agency" })).toMatchObject({ success: false, conflict: true, error: expect.stringContaining("another payee, saved in the meantime: Artist.") })
  expect(payment.payee).toBe("artist")
})

it("reports a payment of another workspace as missing, and invalid input without a write", async () => {
  payment.workspace_id = "ws-b"
  expect(await fillBookingPaymentDetail(PAYMENT, { field: "method", value: "cash" })).toEqual({ success: false, error: "Payment not found" })
  payment.workspace_id = "ws-a"
  db.writes.length = 0
  for (const bad of [{ field: "method", value: "card" }, { field: "method", value: null }, { field: "payee", value: "cash" }, { field: "note", value: "x" }, { field: "method", value: "cash", paid_on: "2030-01-01" }, null]) {
    expect(await fillBookingPaymentDetail(PAYMENT, bad as never)).toMatchObject({ success: false })
  }
  expect(await fillBookingPaymentDetail("nope", { field: "method", value: "cash" })).toEqual({ success: false, error: "Invalid payment ID" })
  expect(db.writes).toEqual([])
})

/** A client whose payment queries answer with the queued results, in order. */
function answers(...results: { data?: unknown; error?: { code: string; message?: string } | null }[]) {
  const chain: Record<string, unknown> = {}
  for (const method of ["select", "update", "insert", "eq", "is"]) chain[method] = () => chain
  chain.maybeSingle = async () => ({ data: null, error: null, ...results.shift() })
  state.client = { from: (table: string) => table === "bookings"
    ? { select: () => bookings } : chain, auth: { getUser: async () => ({ data: { user: { id: "user-a" } } }) } }
  const bookings: Record<string, unknown> = { eq: () => bookings, maybeSingle: async () => ({ data: { id: BOOKING }, error: null }) }
}

it.each([
  ["BB006", "This payment was already voided or corrected. Reload the booking to see its history."],
  ["XX000", "Unable to save the payment. Please try again."],
])("maps a fill refused with %s to fixed copy", async (code, error) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  answers({ error: { code, message: "secret provider detail" } })
  expect(await fillBookingPaymentDetail(PAYMENT, { field: "method", value: "cash" })).toEqual({ success: false, error })
  answers({}, { error: { code: "XX000" } })
  expect(await fillBookingPaymentDetail(PAYMENT, { field: "method", value: "cash" })).toEqual({ success: false, error: "Unable to save the payment. Please try again." })
  expect(state.revalidatePath).not.toHaveBeenCalled()
  log.mockRestore()
})

// --- retry of a new payment (r02 §0.3, E35) ---
it("a repeated submit is adopted only when the stored method and payee are the submitted ones", async () => {
  const input = { kind: "deposit", amount_minor: 100, currency: "EUR", method: "cash", payee: "artist" } as const
  const stored = { ...input, due_on: null, paid_on: null, note: null }
  const duplicate = { error: { code: "23505" } }
  answers(duplicate, { data: stored })
  expect(await createBookingPayment(BOOKING, input, PAYMENT)).toEqual({ success: true })
  for (const other of [{ payee: "agency" }, { payee: null }, { method: "other" }, { method: null }]) {
    answers(duplicate, { data: { ...stored, ...other } })
    expect(await createBookingPayment(BOOKING, input, PAYMENT)).toEqual({ success: false,
      error: "Unable to confirm this payment. Check the booking before starting another payment." })
  }
})
