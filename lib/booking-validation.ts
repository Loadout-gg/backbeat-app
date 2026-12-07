import { z } from "zod"
import { BOOKING_FEE_CURRENCIES, bookingFeeShape, validateBookingFeePair } from "./booking-fee"
import { BOOKING_STATUSES } from "./booking-status"
import { bookingPromoterIdSchema } from "./booking-event"
import { MAX_TAX_NOTE_LENGTH, bookingCommissionShape, validateBookingCommission } from "./booking-finance"
import { BOOKING_DETAIL_FIELDS, type BookingDetailKey } from "./booking-show-details"
import { OPERATIONAL_DATE_MIN, isPlausibleDate, plausibleDateMessage } from "./calendar-date"

// Preserve the incumbent literal UUID-shaped format, including legacy variant bits.
export const bookingIdSchema = z.guid("Invalid booking ID")
export const bookingStatusSchema = z.enum(BOOKING_STATUSES)

const date = z.string().date("Enter a valid booking date")
  .refine(value => isPlausibleDate(value, OPERATIONAL_DATE_MIN), plausibleDateMessage("a booking date", OPERATIONAL_DATE_MIN))
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Enter a valid start time")
const duration = z.number().finite().int().min(0).max(2147483647)

export const createBookingSchema = z.object({
  artistId: z.guid("Choose a valid artist"),
  date,
  startTime: time,
  durationMinutes: duration,
  notes: z.string().optional(),
  promoterId: bookingPromoterIdSchema.optional(),
})
const optionalBookingText = (max: number, label: string) => z.string().trim()
  .max(max, `${label} must be at most ${max} characters`).nullable().optional()
  .transform(value => value === "" ? null : value)

const optionalEmail = (label: string, message: string) => optionalBookingText(254, label)
  .refine(value => value == null || z.string().email().safeParse(value).success, message)
const optionalCount = (max: number, label: string) => z.number(`${label} must be a whole number`)
  .int(`${label} must be a whole number`).min(0, `${label} cannot be negative`)
  .max(max, `${label} is too large`).nullable().optional()
const optionalClockTime = (label: string) => z.union([z.literal(""), z.string().regex(
  /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, `Enter a valid time for ${label.toLowerCase()}`,
)]).nullable().optional().transform(value => value === "" ? null : value)

// Migration 012 show details: one optional key per column, built from the shared definitions.
function showDetailField(field: (typeof BOOKING_DETAIL_FIELDS)[number]) {
  if (field.kind === "count") return optionalCount(field.max, field.label)
  if (field.kind === "time") return optionalClockTime(field.label)
  if (field.kind === "email") return optionalEmail(field.label, "Enter a valid secondary contact email")
  return optionalBookingText(field.max, field.label)
}
type ShowDetailShape = { [F in (typeof BOOKING_DETAIL_FIELDS)[number] as F["key"]]:
  F["kind"] extends "count" ? ReturnType<typeof optionalCount>
  : F["kind"] extends "time" ? ReturnType<typeof optionalClockTime>
  : F["kind"] extends "email" ? ReturnType<typeof optionalEmail>
  : ReturnType<typeof optionalBookingText> }
const bookingShowDetailShape = Object.fromEntries(
  BOOKING_DETAIL_FIELDS.map(field => [field.key, showDetailField(field)]),
) as { [K in BookingDetailKey]: ShowDetailShape[K] }

export const updateBookingSchema = z.object({
  ...bookingShowDetailShape,
  ...bookingFeeShape,
  ...bookingCommissionShape,
  // Not a column: the fee currency a fixed commission was entered in, when the fee is not sent.
  expected_fee_currency: z.enum(BOOKING_FEE_CURRENCIES).optional(),
  tax_note: optionalBookingText(MAX_TAX_NOTE_LENGTH, "Tax note"),
  venue_name: optionalBookingText(200, "Venue name"),
  venue_address: optionalBookingText(1000, "Venue address"),
  contact_name_main: optionalBookingText(200, "Contact name"),
  contact_phone_main: optionalBookingText(100, "Phone number"),
  contact_email_main: optionalBookingText(254, "Email").refine(value => value == null || z.string().email().safeParse(value).success, "Enter a valid primary contact email"),
  date: date.optional(),
  start_time: time.optional(),
  duration_minutes: duration.nullable().optional(),
  notes: z.string().nullable().optional(),
  hold_expires_on: z.string().date("Enter a valid hold expiry date")
    .refine(value => isPlausibleDate(value, OPERATIONAL_DATE_MIN), plausibleDateMessage("a hold expiry date", OPERATIONAL_DATE_MIN)).nullable().optional(),
  promoter_id: bookingPromoterIdSchema.nullable().optional(),
  // Status changes go through updateBookingStatus only (transition graph + compare-and-set).
  status: z.undefined("Change the booking status with the status control").optional(),
}).superRefine(validateBookingFeePair).superRefine(validateBookingCommission)
