import { bookingEventTitle } from "./booking-event"
import { BOOKING_STATUS_LABELS, bookingTimeSortKey, formatBookingTime } from "./booking-display"
import type { BookingStatus } from "./booking-status"
import { STAY_MEAL_LABELS, TRAVEL_DIRECTION_LABELS, type StayMeal, type TravelDirection } from "./booking-travel-validation"
import type { BookingShowDetails } from "./booking-show-details"

// Printable travel sheet (F22 slice 1). Pure mapping from the explicit sheet projections to
// label/value rows. Only the fields named here are ever printed: no notes, fees, commission,
// payments, allergies, special diet or needs, travel documents or date of birth.
// Field map and the "—" rows waiting for slice 2: docs/travel-sheet.md.

export const EMPTY = "—"
/** Migration 012 booking columns printed on the sheet. Event type, expected audience and emails are not printed. */
export const SHEET_BOOKING_DETAILS = [
  "contact_name_secondary", "contact_phone_secondary", "lineup_open", "other_acts", "lineup_close",
  "billing", "venue_web", "doors_open", "doors_close", "capacity", "stage", "visuals", "hospitality",
  "distance_airport_hotel", "distance_hotel_club", "emergency_contacts",
] as const
export const TRAVEL_SHEET_LOAD_FAILED = "The travel sheet could not be loaded. Reload to try again."

/** All printed 012 booking columns unset: the starting point for sources built by hand. */
export const EMPTY_SHEET_BOOKING_DETAILS = Object.fromEntries(
  SHEET_BOOKING_DETAILS.map(key => [key, null]),
) as Pick<BookingShowDetails, (typeof SHEET_BOOKING_DETAILS)[number]>

export interface TravelSheetSource {
  booking: {
    id: string
    date: string
    start_time: string | null
    duration_minutes: number | null
    status: BookingStatus
    venue_name: string | null
    venue_address: string | null
    contact_name_main: string | null
    contact_phone_main: string | null
  } & Pick<BookingShowDetails, (typeof SHEET_BOOKING_DETAILS)[number]>
  artist: {
    stage_name: string | null
    name: string | null
    surname: string | null
    phone: string | null
    dj_equipment: string | null
    sound_system: string | null
    tour_manager_name: string | null
    tour_manager_phone: string | null
    manager_name: string | null
    manager_phone: string | null
  } | null
  /** Directory promoter of the booking, when set and still in the workspace. */
  promoter: { name: string | null; phone: string | null } | null
  /** Title of the event created from this booking, if any. */
  eventTitle: string | null
  workspaceName: string | null
  legs: {
    id: string
    direction: TravelDirection
    mode: string | null
    carrier: string | null
    reference: string | null
    depart_place: string | null
    depart_date: string | null
    depart_time: string | null
    depart_zone: string | null
    arrive_place: string | null
    arrive_date: string | null
    arrive_time: string | null
    arrive_zone: string | null
    travellers: string | null
    driver_name: string | null
    driver_phone: string | null
  }[]
  stays: {
    id: string
    name: string
    address: string | null
    check_in_on: string | null
    check_out_on: string | null
    confirmation_ref: string | null
    phone: string | null
    web: string | null
    booking_name: string | null
    early_check_in: string | null
    late_check_out: string | null
    breakfast_by: StayMeal | null
    dinner_by: StayMeal | null
    room_credit: string | null
  }[]
}

export type SheetRow = { label: string; value: string }
export type SheetBlock = { key: string; title?: string; rows: SheetRow[] }
export type SheetSection = { title: string; blocks: SheetBlock[] }
export type SheetLegRow = {
  key: string
  direction: string
  mode: string
  carrier: string
  reference: string
  depart: string
  arrive: string
}

export interface TravelSheet {
  title: "TRAVEL SHEET"
  subtitle: string
  /** "Not confirmed (<status>)" for any booking that is not confirmed or completed; null when confirmed or completed (Simone, 2026-12-05). */
  statusNotice: string | null
  promoter: SheetSection
  hotel: SheetSection
  club: SheetSection
  performance: SheetSection
  travel: { title: "TRAVEL"; legs: SheetLegRow[]; rows: SheetRow[] }
  emergency: SheetSection
  artistContact: SheetSection
  footer: string
}

/** Trimmed text or "—". */
export function value(text: string | null | undefined): string {
  const trimmed = text?.trim()
  return trimmed ? trimmed : EMPTY
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/

/** Stored calendar date "2026-12-05" as "05/12/2026"; "—" when missing or unreadable. */
export function formatSheetDate(date: string | null | undefined): string {
  const match = DATE_PATTERN.exec(date ?? "")
  return match ? `${match[3]}/${match[2]}/${match[1]}` : EMPTY
}

/** Stored time as 24-hour HH:MM; "—" when missing. */
export function formatSheetTime(time: string | null | undefined): string {
  return formatBookingTime(time) || EMPTY
}

/** Set end from start + duration: "01:30 (next day)" past midnight; "—" without both. */
export function formatSetEnd(start: string | null | undefined, durationMinutes: number | null | undefined): string {
  const startKey = bookingTimeSortKey(start)
  if (startKey >= 24 * 60 || !durationMinutes || durationMinutes <= 0) return EMPTY
  const total = startKey + durationMinutes
  const days = Math.floor(total / (24 * 60))
  const minutes = total % (24 * 60)
  const end = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
  return days === 0 ? end : days === 1 ? `${end} (next day)` : `${end} (${days} days later)`
}

function utcDay(date: string): number | null {
  const match = DATE_PATTERN.exec(date)
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null
}

/** "2 (05/12/2026 – 07/12/2026)"; "—" unless both dates are set. Same-day stays are 0 nights. */
export function formatNights(checkIn: string | null, checkOut: string | null): string {
  if (!checkIn || !checkOut) return EMPTY
  const start = utcDay(checkIn)
  const end = utcDay(checkOut)
  if (start === null || end === null || end < start) return EMPTY
  const nights = Math.round((end - start) / 86_400_000)
  return `${nights} (${formatSheetDate(checkIn)} – ${formatSheetDate(checkOut)})`
}

function joinPresent(parts: (string | null | undefined)[], separator: string): string {
  const present = parts.map(part => part?.trim()).filter((part): part is string => Boolean(part))
  return present.length ? present.join(separator) : EMPTY
}

function endpoint(place: string | null, date: string | null, time: string | null, zone: string | null): string {
  return joinPresent([
    place,
    date ? formatSheetDate(date) : null,
    time ? [formatBookingTime(time), zone?.trim()].filter(Boolean).join(" ") : null,
  ], " · ")
}

/** The leg that brings the artist in: the last inbound leg in schedule order. */
function arrivalLeg(legs: TravelSheetSource["legs"]) {
  const inbound = legs.filter(leg => leg.direction === "inbound")
  return inbound.length ? inbound[inbound.length - 1] : null
}

export function buildTravelSheet(source: TravelSheetSource, printDate: string): TravelSheet {
  const { booking, artist, promoter } = source
  const stageName = value(artist?.stage_name || artist?.name)
  const eventLabel = source.eventTitle?.trim() || bookingEventTitle(artist, booking.venue_name)

  const promoterRows: SheetRow[] = promoter
    ? [{ label: "Name", value: value(promoter.name) }, { label: "Phone", value: value(promoter.phone) }]
    : [{ label: "Name", value: value(booking.contact_name_main) }, { label: "Phone", value: value(booking.contact_phone_main) }]

  const arrival = arrivalLeg(source.legs)
  const hotelDriverRows: SheetRow[] = [
    { label: "Driver airport → hotel", value: value(arrival?.driver_name) },
    { label: "Driver contact", value: value(arrival?.driver_phone) },
  ]
  const hotelBlock = (key: string, stay: TravelSheetSource["stays"][number] | null): SheetBlock => ({
    key,
    rows: [
      { label: "Hotel", value: value(stay?.name) },
      { label: "Address", value: value(stay?.address) },
      { label: "Nights", value: stay ? formatNights(stay.check_in_on, stay.check_out_on) : EMPTY },
      { label: "Booking code", value: value(stay?.confirmation_ref) },
      { label: "Booking name", value: value(stay?.booking_name) },
      { label: "Phone", value: value(stay?.phone) },
      { label: "Web", value: value(stay?.web) },
      { label: "Early check-in", value: formatSheetTime(stay?.early_check_in) },
      { label: "Late check-out", value: formatSheetTime(stay?.late_check_out) },
      { label: "Breakfast", value: stay?.breakfast_by ? STAY_MEAL_LABELS[stay.breakfast_by] : EMPTY },
      { label: "Dinner", value: stay?.dinner_by ? STAY_MEAL_LABELS[stay.dinner_by] : EMPTY },
      { label: "Room credit", value: value(stay?.room_credit) },
      { label: "Booking name", value: value(stay?.booking_name) },
      { label: "Phone", value: value(stay?.phone) },
      { label: "Web", value: value(stay?.web) },
      { label: "Early check-in", value: formatSheetTime(stay?.early_check_in) },
      { label: "Late check-out", value: formatSheetTime(stay?.late_check_out) },
      { label: "Breakfast", value: stay?.breakfast_by ? STAY_MEAL_LABELS[stay.breakfast_by] : EMPTY },
      { label: "Dinner", value: stay?.dinner_by ? STAY_MEAL_LABELS[stay.dinner_by] : EMPTY },
      { label: "Room credit", value: value(stay?.room_credit) },
      ...hotelDriverRows,
    ],
  })
  const hotelBlocks = source.stays.length
    ? source.stays.map(stay => hotelBlock(stay.id, stay))
    : [hotelBlock("none", null)]

  const techRider = joinPresent([
    artist?.dj_equipment?.trim() ? `DJ equipment: ${artist.dj_equipment.trim()}` : null,
    artist?.sound_system?.trim() ? `Sound system: ${artist.sound_system.trim()}` : null,
  ], "\n")

  const travellers = [...new Set(source.legs
    .map(leg => leg.travellers?.trim())
    .filter((text): text is string => Boolean(text)))]

  const artistName = artist?.name?.trim()
    ? [artist.name.trim(), artist.surname?.trim()].filter(Boolean).join(" ")
    : value(artist?.stage_name)

  return {
    title: "TRAVEL SHEET",
    subtitle: [stageName, eventLabel, formatSheetDate(booking.date)].join(" • "),
    statusNotice: booking.status === "confirmed" || booking.status === "completed" ? null : `Not confirmed (${BOOKING_STATUS_LABELS[booking.status] ?? booking.status})`,
    promoter: { title: "PROMOTER", blocks: [{ key: "promoter", rows: promoterRows }] },
    hotel: { title: "HOTEL", blocks: hotelBlocks },
    club: {
      title: "CLUB",
      blocks: [{
        key: "club",
        rows: [
          { label: "Venue", value: value(booking.venue_name) },
          { label: "Address", value: value(booking.venue_address) },
          { label: "Venue contact", value: joinPresent([booking.contact_name_main, booking.contact_phone_main], " · ") },
          { label: "Second contact", value: joinPresent([booking.contact_name_secondary, booking.contact_phone_secondary], " · ") },
          { label: "Web", value: value(booking.venue_web) },
          { label: "Doors open", value: formatSheetTime(booking.doors_open) },
          { label: "Doors close", value: formatSheetTime(booking.doors_close) },
          { label: "Capacity", value: booking.capacity == null ? EMPTY : String(booking.capacity) },
          { label: "Stage", value: value(booking.stage) },
          { label: "Driver hotel → club", value: EMPTY },
        ],
      }],
    },
    performance: {
      title: "PERFORMANCE",
      blocks: [{
        key: "performance",
        rows: [
          { label: "Set time", value: formatSheetTime(booking.start_time) },
          { label: "End", value: formatSetEnd(booking.start_time, booking.duration_minutes) },
          { label: "Tech rider", value: techRider },
          { label: "Billing", value: value(booking.billing) },
          { label: "Opening act", value: value(booking.lineup_open) },
          { label: "Other acts", value: value(booking.other_acts) },
          { label: "Closing act", value: value(booking.lineup_close) },
          { label: "Hospitality", value: value(booking.hospitality) },
          { label: "Visuals", value: value(booking.visuals) },
        ],
      }],
    },
    travel: {
      title: "TRAVEL",
      legs: source.legs.map(leg => ({
        key: leg.id,
        direction: TRAVEL_DIRECTION_LABELS[leg.direction] ?? leg.direction,
        mode: value(leg.mode),
        carrier: value(leg.carrier),
        reference: value(leg.reference),
        depart: endpoint(leg.depart_place, leg.depart_date, leg.depart_time, leg.depart_zone),
        arrive: endpoint(leg.arrive_place, leg.arrive_date, leg.arrive_time, leg.arrive_zone),
      })),
      rows: [
        { label: "Touring party", value: travellers.length ? travellers.join("\n") : EMPTY },
        { label: "Distance airport → hotel", value: value(booking.distance_airport_hotel) },
        { label: "Distance hotel → club", value: value(booking.distance_hotel_club) },
      ],
    },
    emergency: { title: "EMERGENCY CONTACTS", blocks: [{ key: "emergency", rows: [{ label: "Emergency contacts", value: value(booking.emergency_contacts) }] }] },
    artistContact: {
      title: "ARTIST CONTACT",
      blocks: [{
        key: "artist",
        rows: [
          { label: "Artist", value: artistName },
          { label: "Phone", value: value(artist?.phone) },
          { label: "Tour manager", value: joinPresent([artist?.tour_manager_name, artist?.tour_manager_phone], " · ") },
          { label: "Manager", value: joinPresent([artist?.manager_name, artist?.manager_phone], " · ") },
        ],
      }],
    },
    footer: [value(source.workspaceName), formatSheetDate(printDate)].join(" • "),
  }
}
