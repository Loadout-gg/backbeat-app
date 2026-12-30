// DATE-01 / DOC-01: accepted years and document date order (ARCH-20261207-date-acceptance,
// option B + D2, decided 2026-12-09). Operational dates 2000 to 2100, document dates 1900 to 2100,
// expiry never before issue; date of birth unchanged. Same rule on the client and the server.
import { beforeEach, describe, expect, it, vi } from "vitest"
const { db, createClient } = vi.hoisted(() => {
  const db = { from: vi.fn(() => { throw new Error("write attempted") }), rpc: vi.fn(), auth: { getUser: vi.fn(async () => ({ data: { user: null } })) } }
  return { db, createClient: vi.fn(async () => db) }
})
vi.mock("@/lib/supabase/server", () => ({ createClient }))
vi.mock("@/lib/supabase/privileged", () => ({ travelDocumentScansEnabled: () => false }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: vi.fn(async () => "workspace") }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import {
  DOCUMENT_DATE_RANGE, OPERATIONAL_DATE_RANGE, dateRangeIssue, dateRangeMessage, isDateInRange, isExpiryBeforeIssue,
} from "@/lib/calendar-date"
import { createBookingSchema, updateBookingSchema } from "@/lib/booking-validation"
import { bookingStaySchema, dateOfBirthSchema, firstIssue, travelDocumentSchema, travelLegSchema } from "@/lib/booking-travel-validation"
import { createPaymentSchema, updatePaymentSchema } from "@/lib/booking-finance"
import { createBooking as createBookingWithKey, updateBooking as updateBookingAt } from "@/lib/actions/bookings"
import { createEvent as createEventWithKey, updateEvent } from "@/lib/actions/events"
// BOOK-CRE-01: every call is one creation intent with its own key.
const createBooking = (input: Parameters<typeof createBookingWithKey>[0]) => createBookingWithKey(input, crypto.randomUUID())
// BF02: the version of the copy the draft was loaded from, sent back untouched.
const SEEN_VERSION = "2026-12-01T10:00:00.123456+00:00"
const updateBooking = (bookingId: string, patch: Parameters<typeof updateBookingAt>[1]) => updateBookingAt(bookingId, patch, SEEN_VERSION)
// BOOK-CRE-01: every call is one creation intent with its own key.
const createEvent = (input: Parameters<typeof createEventWithKey>[0]) => createEventWithKey(input, crypto.randomUUID())
import { createBookingPayment, updateBookingPayment } from "@/lib/actions/booking-payments"
import { createBookingStay, createTravelLeg, updateBookingStay, updateTravelLeg } from "@/lib/actions/booking-travel"
import { createArtistTravelDocument, updateArtistTravelDocument } from "@/lib/actions/artist-travel-documents"

type Parsed = { success: boolean; error?: import("zod").ZodError }
const issue = (result: Parsed) => result.success ? null : firstIssue(result.error!)
const id = "11111111-1111-4111-8111-111111111111"
const id2 = "22222222-2222-4222-8222-222222222222"

// Values the native Day-Month-Year segment produced in Chrome for the reported keystrokes.
const KEYSTROKES = { "14122026": "2026-12-14", "1412202612": "2612-12-14", "141226": "0026-12-14" } as const

beforeEach(() => { createClient.mockClear(); db.from.mockClear() })

describe("shared rule (lib/calendar-date)", () => {
  it("states the decided bounds once", () => {
    expect(OPERATIONAL_DATE_RANGE).toEqual({ min: "2000-01-01", max: "2100-12-31" })
    expect(DOCUMENT_DATE_RANGE).toEqual({ min: "1900-01-01", max: "2100-12-31" })
    expect(dateRangeMessage("a booking date", OPERATIONAL_DATE_RANGE)).toBe("Enter a booking date between 2000 and 2100")
  })
  it.each([
    ["1999-12-31", false], ["2000-01-01", true], ["2100-12-31", true], ["2101-01-01", false],
  ])("operational boundary %s accepted=%s", (value, ok) => expect(isDateInRange(value, OPERATIONAL_DATE_RANGE)).toBe(ok))
  it.each([
    ["1899-12-31", false], ["1900-01-01", true], ["2100-12-31", true], ["2101-01-01", false],
  ])("document boundary %s accepted=%s", (value, ok) => expect(isDateInRange(value, DOCUMENT_DATE_RANGE)).toBe(ok))
  it("refuses malformed years and keeps empty optional dates allowed", () => {
    for (const bad of ["0026-12-14", "202612-12-14", "+002026-12-14", "2026-12-14T00:00", "26-12-14"]) {
      expect(isDateInRange(bad, OPERATIONAL_DATE_RANGE), bad).toBe(false)
    }
    expect(dateRangeIssue("", "a due date", OPERATIONAL_DATE_RANGE)).toBeNull()
    expect(dateRangeIssue(null, "a due date", OPERATIONAL_DATE_RANGE)).toBeNull()
    expect(dateRangeIssue("2001-01-01", "a due date", OPERATIONAL_DATE_RANGE)).toBeNull()
    expect(dateRangeIssue("0026-12-14", "a due date", OPERATIONAL_DATE_RANGE)).toBe("Enter a due date between 2000 and 2100")
  })
  it("expiry before issue only when both are present", () => {
    expect(isExpiryBeforeIssue("2030-01-02", "2030-01-01")).toBe(true)
    expect(isExpiryBeforeIssue("2030-01-01", "2030-01-01")).toBe(false)
    expect(isExpiryBeforeIssue("2030-01-01", "2030-01-02")).toBe(false)
    expect(isExpiryBeforeIssue(null, "2030-01-01")).toBe(false)
    expect(isExpiryBeforeIssue("2030-01-01", "")).toBe(false)
  })
})

describe("schemas used by the forms and the server actions", () => {
  const booking = { artistId: id, startTime: "20:00", durationMinutes: 60 }
  const operational: [string, (value: string) => Parsed, string][] = [
    ["booking date (create)", date => createBookingSchema.safeParse({ ...booking, date }), "Enter a booking date between 2000 and 2100"],
    ["booking date (update)", date => updateBookingSchema.safeParse({ date }), "Enter a booking date between 2000 and 2100"],
    ["hold expiry", date => updateBookingSchema.safeParse({ hold_expires_on: date }), "Enter a hold expiry date between 2000 and 2100"],
    ["payment due", date => createPaymentSchema.safeParse({ kind: "deposit", amount_minor: 100, currency: "EUR", due_on: date }), "Enter a due date between 2000 and 2100"],
    ["payment paid (create)", date => createPaymentSchema.safeParse({ kind: "deposit", amount_minor: 100, currency: "EUR", paid_on: date }), "Enter a paid date between 2000 and 2100"],
    ["payment paid (update)", date => updatePaymentSchema.safeParse({ paid_on: date }), "Enter a paid date between 2000 and 2100"],
    ["leg departure", date => travelLegSchema.safeParse({ direction: "inbound", depart_date: date }), "Enter a departure date between 2000 and 2100"],
    ["leg arrival", date => travelLegSchema.safeParse({ direction: "inbound", arrive_date: date }), "Enter an arrival date between 2000 and 2100"],
    ["stay check-in", date => bookingStaySchema.safeParse({ name: "Hotel", check_in_on: date }), "Enter a check-in date between 2000 and 2100"],
    ["stay check-out", date => bookingStaySchema.safeParse({ name: "Hotel", check_out_on: date }), "Enter a check-out date between 2000 and 2100"],
  ]
  it.each(operational)("%s: 2000 to 2100 inclusive, past dates in range kept", (_label, parse, message) => {
    for (const ok of ["2000-01-01", "2010-06-15", "2026-12-14", "2100-12-31"]) expect(issue(parse(ok)), ok).toBeNull()
    for (const bad of ["1999-12-31", "2101-01-01", KEYSTROKES["1412202612"], KEYSTROKES["141226"]]) expect(issue(parse(bad)), bad).toBe(message)
  })
  it("empty optional operational dates stay allowed", () => {
    expect(updateBookingSchema.safeParse({ hold_expires_on: null }).success).toBe(true)
    expect(createPaymentSchema.safeParse({ kind: "deposit", amount_minor: 100, currency: "EUR", due_on: null, paid_on: null }).success).toBe(true)
    expect(travelLegSchema.safeParse({ direction: "inbound", depart_date: "", arrive_date: "" }).success).toBe(true)
    expect(bookingStaySchema.safeParse({ name: "Hotel", check_in_on: "", check_out_on: null }).success).toBe(true)
  })
  it.each([
    ["issued_on", "Enter an issue date between 1900 and 2100"],
    ["expires_on", "Enter an expiry date between 1900 and 2100"],
  ])("document %s: 1900 to 2100 inclusive", (field, message) => {
    const parse = (value: string) => travelDocumentSchema.safeParse({ doc_type: "passport", number: "1", [field]: value })
    for (const ok of ["1900-01-01", "1985-03-01", "2100-12-31"]) expect(issue(parse(ok)), ok).toBeNull()
    for (const bad of ["1899-12-31", "2101-01-01", "0085-03-01"]) expect(issue(parse(bad)), bad).toBe(message)
  })
  it("DOC-01: expiry before issue is refused on both fields; equal and after are accepted; one date alone is accepted", () => {
    const doc = (issued_on: string, expires_on: string) => travelDocumentSchema.safeParse({ doc_type: "passport", number: "1", issued_on, expires_on })
    const before = doc("2020-05-02", "2020-05-01")
    expect(before.success).toBe(false)
    expect(before.error!.issues.map(i => [i.path.join("."), i.message])).toEqual([
      ["expires_on", "Expiry date cannot be before the issue date"],
      ["issued_on", "Expiry date cannot be before the issue date"],
    ])
    expect(doc("2020-05-02", "2020-05-02").success).toBe(true)
    expect(doc("2020-05-02", "2030-05-01").success).toBe(true)
    expect(doc("", "2030-05-01").success).toBe(true)
    expect(doc("2020-05-02", "").success).toBe(true)
  })
  it("date of birth rule is unchanged", () => {
    const dob = dateOfBirthSchema("2026-12-11")
    expect(dob.parse("1900-01-01")).toBe("1900-01-01")
    expect(dob.parse("1950-02-03")).toBe("1950-02-03")
    expect(issue(dob.safeParse("1899-12-31"))).toBe("Enter a date of birth from 1900 onwards")
    expect(issue(dob.safeParse("2026-12-12"))).toBe("Date of birth cannot be in the future")
  })
  it("an unrelated edit on an in-range record is accepted", () => {
    expect(updateBookingSchema.safeParse({ notes: "Soundcheck at 18:00" }).success).toBe(true)
    expect(updateBookingSchema.safeParse({ date: "2010-06-15", notes: "Soundcheck at 18:00" }).success).toBe(true)
    expect(travelDocumentSchema.safeParse({ doc_type: "passport", number: "X1", issued_on: "1995-01-01", expires_on: "2030-01-01", holder_name: "New name" }).success).toBe(true)
  })
})

describe("server actions refuse the same input without writing", () => {
  const leg = (date: string) => ({ direction: "inbound" as const, depart_date: date })
  const stay = (date: string) => ({ name: "Hotel", check_in_on: date })
  const doc = (issued_on: string, expires_on = "") => ({ doc_type: "passport" as const, number: "1", issued_on, expires_on })
  const payment = (due_on: string) => ({ kind: "deposit" as const, amount_minor: 100, currency: "EUR" as const, due_on })
  const writes: [string, (date: string) => Promise<{ success: boolean; error?: string }>, string, string[]][] = [
    ["createBooking", date => createBooking({ artistId: id, date, startTime: "20:00", durationMinutes: 60 }), "a booking date", ["1999-12-31", "2101-01-01", "0026-12-14", "2612-12-14"]],
    ["updateBooking", date => updateBooking(id, { date, notes: "x" }), "a booking date", ["1999-12-31", "2101-01-01", "0026-12-14"]],
    ["updateBooking hold", date => updateBooking(id, { hold_expires_on: date }), "a hold expiry date", ["1999-12-31", "2101-01-01"]],
    ["createEvent", date => createEvent({ title: "Show", date }), "an event date", ["1999-12-31", "2101-01-01", "0026-12-14"]],
    ["updateEvent", date => updateEvent(id, { title: "Show", date, location: null, status: "in_progress", artist_id: null, promoter_id: null }, "2026-12-01T10:00:00.123456+00:00"), "an event date", ["1999-12-31", "2101-01-01"]],
    ["createBookingPayment", date => createBookingPayment(id, payment(date), id2), "a due date", ["1999-12-31", "2101-01-01"]],
    ["updateBookingPayment", date => updateBookingPayment(id, { paid_on: date }), "a paid date", ["1999-12-31", "2101-01-01"]],
    ["createTravelLeg", date => createTravelLeg(id, leg(date)), "a departure date", ["1999-12-31", "2101-01-01"]],
    ["updateTravelLeg", date => updateTravelLeg(id, id2, leg(date)), "a departure date", ["1999-12-31", "2101-01-01"]],
    ["createBookingStay", date => createBookingStay(id, stay(date)), "a check-in date", ["1999-12-31", "2101-01-01"]],
    ["updateBookingStay", date => updateBookingStay(id, id2, stay(date)), "a check-in date", ["1999-12-31", "2101-01-01"]],
    ["createArtistTravelDocument", date => createArtistTravelDocument(id, doc(date)), "an issue date", ["1899-12-31", "2101-01-01"]],
    ["updateArtistTravelDocument", date => updateArtistTravelDocument(id, id2, doc(date)), "an issue date", ["1899-12-31", "2101-01-01"]],
  ]
  it.each(writes)("%s", async (_name, write, what, rejected) => {
    const range = what.includes("issue") ? "1900 and 2100" : "2000 and 2100"
    for (const value of rejected) {
      expect(await write(value), value).toEqual({ success: false, error: `Enter ${what} between ${range}` })
    }
    expect(createClient).not.toHaveBeenCalled()
    expect(db.from).not.toHaveBeenCalled()
    // An in-range day passes validation and reaches the backend (refused here as unauthenticated).
    await write(what.includes("issue") ? "1900-01-01" : "2100-12-31").catch(() => undefined)
    expect(createClient).toHaveBeenCalled()
  })
  it.each([
    ["createArtistTravelDocument", () => createArtistTravelDocument(id, doc("2020-05-02", "2020-05-01"))],
    ["updateArtistTravelDocument", () => updateArtistTravelDocument(id, id2, doc("2020-05-02", "2020-05-01"))],
  ])("%s refuses an expiry before the issue date without writing", async (_name, write) => {
    expect(await write()).toEqual({ success: false, error: "Expiry date cannot be before the issue date" })
    expect(createClient).not.toHaveBeenCalled()
  })
})
