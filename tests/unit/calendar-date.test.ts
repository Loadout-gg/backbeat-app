import { expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { DATE_INPUT_MAX, incompleteDateTimeField, incompleteDateTimeMessage } from "@/lib/calendar-date"
import { createBookingSchema } from "@/lib/booking-validation"

it("review DATE-01: the control stops at a four-digit year; the accepted range is stricter", () => {
  expect(DATE_INPUT_MAX).toBe("9999-12-31")
  const booking = { artistId: "11111111-1111-4111-8111-111111111111", startTime: "20:00", durationMinutes: 60 }
  // Since ARCH-20261207-date-acceptance (option B) the last four-digit day is outside the accepted
  // 2000 to 2100 range; a five- or six-digit year never was valid.
  expect(createBookingSchema.safeParse({ ...booking, date: DATE_INPUT_MAX }).error?.issues[0].message).toBe("Enter a booking date between 2000 and 2100")
  for (const date of ["20261-12-14", "202612-12-14", "+020261-12-14"]) expect(createBookingSchema.safeParse({ ...booking, date }).success, date).toBe(false)
  const input = readFileSync("components/ui/input.tsx", "utf8")
  expect(input).toContain("type === 'date' ? { max: DATE_INPUT_MAX } : null")
  // The caller's own max still wins: the default is spread before the props. No min is imposed.
  expect(input.indexOf("{...range}")).toBeLessThan(input.indexOf("{...props}"))
  expect(input).not.toMatch(/\bmin:/)
})

it("review DATA-01: a partly typed date or time is named instead of being read as empty", () => {
  const control = (type: string, badInput: boolean, label?: string) => ({ type, validity: { badInput }, labels: label ? [{ textContent: label }] : [], getAttribute: () => null })
  expect(incompleteDateTimeField([control("date", false, "Date of birth"), null, control("text", true, "Notes")])).toBeNull()
  expect(incompleteDateTimeField([control("date", false, "Check-in date"), control("date", true, " Check-out date "), control("time", true, "Start time")])).toBe("Check-out date")
  expect(incompleteDateTimeField([control("time", true)])).toBe("date")
  expect(incompleteDateTimeMessage("Date of birth")).toBe("Complete or clear date of birth before saving.")
})

it("every form that can clear a saved date or time checks for a partly typed one", () => {
  for (const path of [
    "components/dashboard/artist-travel-documents-section.tsx", "components/dashboard/booking-travel/booking-stays-panel.tsx",
    "components/dashboard/booking-travel/booking-travel-panel.tsx", "app/dashboard/bookings/[id]/booking-payments.tsx",
    "app/dashboard/bookings/[id]/event-booking-client.tsx", "app/dashboard/events/[id]/event-edit-client.tsx",
  ]) expect(readFileSync(path, "utf8"), path).toContain("incompleteDateTimeField(")
  expect(readFileSync("components/dashboard/artist-travel-documents-section.tsx", "utf8").match(/incompleteDateTimeField\(/g)).toHaveLength(2)
})
