import { expect, it } from "vitest"
import { readFileSync } from "node:fs"
import {
  DATE_INPUT_MAX, DATE_INPUT_MIN, OPERATIONAL_DATE_MIN, incompleteDateTimeField, incompleteDateTimeMessage, isPlausibleDate,
} from "@/lib/calendar-date"
import { createBookingSchema, updateBookingSchema } from "@/lib/booking-validation"
import { bookingStaySchema, dateOfBirthSchema, travelDocumentSchema, travelLegSchema } from "@/lib/booking-travel-validation"
import { createPaymentSchema, updatePaymentSchema } from "@/lib/booking-finance"

const first = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.success ? null : result.error!.issues[0].message
const artistId = "11111111-1111-4111-8111-111111111111"

it("accepts four-digit years inside the range only", () => {
  expect([DATE_INPUT_MIN, DATE_INPUT_MAX, OPERATIONAL_DATE_MIN]).toEqual(["1900-01-01", "2100-12-31", "2000-01-01"])
  for (const ok of ["1900-01-01", "2026-12-14", "2100-12-31"]) expect(isPlausibleDate(ok), ok).toBe(true)
  for (const bad of ["0026-12-14", "1899-12-31", "2101-01-01", "202612-12-14", "20261-12-14", "+002026-12-14", "", "2026-12-14T00:00"]) expect(isPlausibleDate(bad), bad).toBe(false)
  expect(isPlausibleDate("1999-12-31", OPERATIONAL_DATE_MIN)).toBe(false)
  expect(isPlausibleDate("2000-01-01", OPERATIONAL_DATE_MIN)).toBe(true)
})

it("review DATE-01: year 26 and six-digit years never reach a booking, a hold, an event-shaped date, a leg, a stay or a payment", () => {
  const booking = { artistId, startTime: "20:00", durationMinutes: 60 }
  expect(createBookingSchema.safeParse({ ...booking, date: "2026-12-14" }).success).toBe(true)
  for (const date of ["0026-12-14", "1999-12-31", "2101-01-01"]) {
    expect(first(createBookingSchema.safeParse({ ...booking, date })), date).toBe("Enter a booking date between 2000 and 2100")
    expect(first(updateBookingSchema.safeParse({ date })), date).toBe("Enter a booking date between 2000 and 2100")
    expect(first(updateBookingSchema.safeParse({ hold_expires_on: date })), date).toBe("Enter a hold expiry date between 2000 and 2100")
  }
  expect(first(createBookingSchema.safeParse({ ...booking, date: "202612-12-14" }))).toBe("Enter a valid booking date")
  expect(updateBookingSchema.safeParse({ hold_expires_on: null }).success).toBe(true)
  expect(first(travelLegSchema.safeParse({ direction: "inbound", depart_date: "0026-01-20" }))).toBe("Enter a departure date between 2000 and 2100")
  expect(first(travelLegSchema.safeParse({ direction: "inbound", arrive_date: "2101-01-20" }))).toBe("Enter an arrival date between 2000 and 2100")
  expect(first(bookingStaySchema.safeParse({ name: "Hotel", check_in_on: "0026-01-20" }))).toBe("Enter a check-in date between 2000 and 2100")
  expect(first(bookingStaySchema.safeParse({ name: "Hotel", check_out_on: "0027-01-20" }))).toBe("Enter a check-out date between 2000 and 2100")
  const payment = { kind: "deposit", amount_minor: 1000, currency: "EUR" }
  expect(first(createPaymentSchema.safeParse({ ...payment, due_on: "0026-12-14" }))).toBe("Enter a valid due date between 2000 and 2100")
  expect(first(createPaymentSchema.safeParse({ ...payment, paid_on: "0026-12-14" }))).toBe("Enter a valid paid date between 2000 and 2100")
  expect(first(updatePaymentSchema.safeParse({ paid_on: "0026-12-14" }))).toBe("Enter a valid paid date between 2000 and 2100")
  expect(createPaymentSchema.safeParse({ ...payment, due_on: "2026-12-14", paid_on: null }).success).toBe(true)
})

it("documents and dates of birth keep their own, older range", () => {
  expect(travelDocumentSchema.safeParse({ doc_type: "passport", number: "1", issued_on: "1985-03-01", expires_on: "1995-03-01" }).success).toBe(true)
  expect(first(travelDocumentSchema.safeParse({ doc_type: "passport", number: "1", issued_on: "0085-03-01" }))).toBe("Enter an issue date between 1900 and 2100")
  expect(first(travelDocumentSchema.safeParse({ doc_type: "passport", number: "1", expires_on: "2134-03-01" }))).toBe("Enter an expiry date between 1900 and 2100")
  const dob = dateOfBirthSchema("2026-12-07")
  expect(dob.parse("1990-02-03")).toBe("1990-02-03")
  expect(first(dob.safeParse("0090-02-03"))).toBe("Enter a date of birth from 1900 onwards")
})

it("review DATA-01: a partly typed date or time is named instead of being read as empty", () => {
  const control = (type: string, badInput: boolean, label?: string) => ({ type, validity: { badInput }, labels: label ? [{ textContent: label }] : [], getAttribute: () => null })
  expect(incompleteDateTimeField([control("date", false, "Date of birth"), null, control("text", true, "Notes")])).toBeNull()
  expect(incompleteDateTimeField([control("date", false, "Check-in date"), control("date", true, " Check-out date "), control("time", true, "Start time")])).toBe("Check-out date")
  expect(incompleteDateTimeField([control("time", true)])).toBe("date")
  expect(incompleteDateTimeMessage("Date of birth")).toBe("Complete or clear date of birth before saving.")
})

it("every date control gets the four-digit range, and every form that can clear a date checks for a partly typed one", () => {
  const input = readFileSync("components/ui/input.tsx", "utf8")
  expect(input).toContain("type === 'date' ? { min: DATE_INPUT_MIN, max: DATE_INPUT_MAX } : null")
  // The caller's own min / max still win: the range is spread before the props.
  expect(input.indexOf("{...range}")).toBeLessThan(input.indexOf("{...props}"))
  for (const path of [
    "components/dashboard/artist-travel-documents-section.tsx", "components/dashboard/booking-travel/booking-stays-panel.tsx",
    "components/dashboard/booking-travel/booking-travel-panel.tsx", "app/dashboard/bookings/[id]/booking-payments.tsx",
    "app/dashboard/bookings/[id]/event-booking-client.tsx", "app/dashboard/events/[id]/event-edit-client.tsx",
  ]) expect(readFileSync(path, "utf8"), path).toContain("incompleteDateTimeField(")
  expect(readFileSync("components/dashboard/artist-travel-documents-section.tsx", "utf8").match(/incompleteDateTimeField\(/g)).toHaveLength(2)
})
