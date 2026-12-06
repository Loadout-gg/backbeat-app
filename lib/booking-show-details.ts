// Show details of a booking (migration 012, decision F6/A1): one definition per column, shared
// by the write schema, the editor and the travel sheet. Every limit mirrors a CHECK in
// migrations/012_booking_show_details.sql. Blank is stored as NULL.

export type BookingDetailKind = "text" | "multiline" | "email" | "count" | "time"

export const BOOKING_DETAIL_FIELDS = [
  { key: "event_type", label: "Event type", kind: "text", max: 200 },
  { key: "expected_audience", label: "Expected audience", kind: "count", max: 10_000_000 },
  { key: "lineup_open", label: "Opening act", kind: "text", max: 200 },
  { key: "other_acts", label: "Other acts", kind: "multiline", max: 2000 },
  { key: "lineup_close", label: "Closing act", kind: "text", max: 200 },
  { key: "billing", label: "Billing", kind: "text", max: 200 },
  { key: "venue_web", label: "Venue website", kind: "text", max: 500 },
  { key: "doors_open", label: "Doors open", kind: "time", max: 0 },
  { key: "doors_close", label: "Doors close", kind: "time", max: 0 },
  { key: "capacity", label: "Capacity", kind: "count", max: 10_000_000 },
  { key: "stage", label: "Stage", kind: "text", max: 200 },
  { key: "visuals", label: "Visuals", kind: "multiline", max: 1000 },
  { key: "hospitality", label: "Hospitality", kind: "multiline", max: 2000 },
  { key: "distance_airport_hotel", label: "Distance airport → hotel", kind: "text", max: 200 },
  { key: "distance_hotel_club", label: "Distance hotel → club", kind: "text", max: 200 },
  { key: "emergency_contacts", label: "Emergency contacts", kind: "multiline", max: 2000 },
  { key: "contact_name_secondary", label: "Contact name (secondary)", kind: "text", max: 200 },
  { key: "contact_phone_secondary", label: "Phone number (secondary)", kind: "text", max: 100 },
  { key: "contact_email_secondary", label: "Email (secondary)", kind: "email", max: 254 },
] as const satisfies readonly { key: string; label: string; kind: BookingDetailKind; max: number }[]

export type BookingDetailField = (typeof BOOKING_DETAIL_FIELDS)[number]
export type BookingDetailKey = BookingDetailField["key"]
type KeysOfKind<K extends BookingDetailKind> = Extract<BookingDetailField, { kind: K }>["key"]

/** Stored shape of the show details on a booking row. */
export type BookingShowDetails =
  & { [K in KeysOfKind<"text" | "multiline" | "email" | "time">]: string | null }
  & { [K in KeysOfKind<"count">]: number | null }

export type BookingDetailDraft = Record<BookingDetailKey, string>

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/
const COUNT_PATTERN = /^\d{1,8}$/

/** Editor text of the saved values: times as HH:MM, counts as digits, missing as "". */
export function bookingDetailDraft(saved: Partial<BookingShowDetails>): BookingDetailDraft {
  const draft = {} as BookingDetailDraft
  for (const field of BOOKING_DETAIL_FIELDS) {
    const stored = saved[field.key]
    draft[field.key] = stored == null ? ""
      : field.kind === "time" ? String(stored).slice(0, 5)
      : String(stored)
  }
  return draft
}

/** Whitespace-only edits are not changes: the server trims and stores blank as NULL. */
export function sameBookingDetail(draft: string, saved: string): boolean {
  return draft.trim() === saved.trim()
}

export type BookingDetailValue =
  | { success: true; value: string | number | null }
  | { success: false; error: string }

/** One draft text as the value sent to updateBooking, or the message to show. */
export function bookingDetailValue(field: BookingDetailField, draft: string): BookingDetailValue {
  const text = draft.trim()
  if (text === "") return { success: true, value: null }
  if (field.kind === "count") {
    if (!COUNT_PATTERN.test(text) || Number(text) > field.max) {
      return { success: false, error: `${field.label} must be a whole number` }
    }
    return { success: true, value: Number(text) }
  }
  if (field.kind === "time") {
    return TIME_PATTERN.test(text)
      ? { success: true, value: text }
      : { success: false, error: `Enter a valid time for ${field.label.toLowerCase()}` }
  }
  if (text.length > field.max) {
    return { success: false, error: `${field.label} must be at most ${field.max} characters` }
  }
  return { success: true, value: text }
}
