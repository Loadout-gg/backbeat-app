// F24 referente (work owner) of artists and bookings. Display and UX helpers only: the rules are
// enforced by the database (migrations/011_referente.sql); these copies let the UI and the
// server actions answer without a round trip. See docs/referente.md.

/** SQLSTATEs raised by backbeat_referente_enforce (migration 011). */
export const REFERENTE_SQLSTATE = {
  notAssignable: "BB022",
  slotTaken: "BB023",
  notAllowed: "BB024",
  bookingLocked: "BB025",
} as const

/** Fixed user-facing copy: provider/database messages are logged, never returned. */
export const REFERENTE_COPY = {
  notAssignable: "Only active members of this workspace can be the referente.",
  slotTaken: "Someone else is already the referente. Reload to see who.",
  notAllowed: "Only an admin can assign or remove another member.",
  bookingLocked: "Completed and cancelled bookings keep their referente.",
  changedElsewhere: "The referente was changed elsewhere. Reload and try again.",
  failed: "Unable to save the referente. Please try again.",
  artistNotFound: "Artist not found",
  bookingNotFound: "Booking not found",
  invalid: "Invalid referente",
} as const

export type ReferenteMember = { userId: string; displayName: string | null }

/** What the picker needs: who is asking, whether they may assign anyone, and the active members. */
export type ReferenteContext = {
  currentUserId: string
  canAssignAnyone: boolean
  members: ReferenteMember[]
}

/** Roles that use the administrative assignment path (PDR; Alberto's r02 decision). */
export const REFERENTE_ADMIN_ROLES = ["master", "admin"] as const

export function canAssignAnyone(role: string | null | undefined): boolean {
  return (REFERENTE_ADMIN_ROLES as readonly string[]).includes(role ?? "")
}

export function referenteErrorMessage(code: string | null | undefined): string | null {
  switch (code) {
    case REFERENTE_SQLSTATE.notAssignable: return REFERENTE_COPY.notAssignable
    case REFERENTE_SQLSTATE.slotTaken: return REFERENTE_COPY.slotTaken
    case REFERENTE_SQLSTATE.notAllowed: return REFERENTE_COPY.notAllowed
    case REFERENTE_SQLSTATE.bookingLocked: return REFERENTE_COPY.bookingLocked
    default: return null
  }
}

/** Completed and cancelled bookings keep their referente and are never "to assign". */
export const REFERENTE_LOCKED_BOOKING_STATUSES = ["completed", "cancelled"] as const

export function isBookingReferenteLocked(status: string): boolean {
  return (REFERENTE_LOCKED_BOOKING_STATUSES as readonly string[]).includes(status)
}

/**
 * "You", the member's name, or an honest fallback. null = "To assign". A stored referente that
 * is not an active member (kept as locked history on a completed/cancelled booking) is shown as
 * "Former member": inactive members' names are not readable (migration 011). Without the team
 * read, "Assigned".
 */
export function referenteLabel(referenteUserId: string | null, context: ReferenteContext | null): string {
  if (referenteUserId === null) return "To assign"
  if (!context) return "Assigned"
  if (context.currentUserId === referenteUserId) return "You"
  const member = context.members.find((candidate) => candidate.userId === referenteUserId)
  if (!member) return "Former member"
  return member.displayName?.trim() || "Unnamed member"
}

/**
 * "Previously: <name>" (r02 K1, Simone): an OPEN booking that went back to "to assign" because
 * its referente was deactivated shows who held it, until someone is assigned. Completed and
 * cancelled bookings keep the member itself, so they never show it.
 */
export function showsPreviousReferente(booking: { referente_user_id: string | null; status: string }): boolean {
  return booking.referente_user_id === null && !isBookingReferenteLocked(booking.status)
}

/** One referente_audit row (migration 011) that emptied a booking slot. */
export type ReferenteClearing = { bookingId: string; seq: number; fromUserId: string | null; reason: string }

/**
 * booking id -> the member whose deactivation emptied the slot. Only the NEWEST clearing of a
 * booking counts: a slot emptied by hand later ("clear") has no former referente to show.
 */
export function formerReferenteByBooking(rows: readonly ReferenteClearing[]): Map<string, string> {
  const newest = new Map<string, ReferenteClearing>()
  for (const row of rows) {
    const known = newest.get(row.bookingId)
    if (!known || row.seq > known.seq) newest.set(row.bookingId, row)
  }
  const former = new Map<string, string>()
  for (const [bookingId, row] of newest) {
    if (row.reason === "membership_end" && row.fromUserId !== null) former.set(bookingId, row.fromUserId)
  }
  return former
}

/** Name only (QS8/D9): no role, status or email of the former referente is used. */
export function formerReferenteName(
  userId: string,
  members: readonly { userId: string; displayName: string | null }[],
): string {
  const member = members.find((candidate) => candidate.userId === userId)
  if (!member) return "Former member"
  return member.displayName?.trim() || "Unnamed member"
}

export function previousReferenteLabel(name: string): string {
  return `Previously: ${name}`
}

/**
 * The changes this actor may make from the current value (UX mirror of the database rule):
 * admin/master: any active member or none; member: self into an empty slot, or remove self.
 */
export function allowedReferenteChoices(current: string | null, context: ReferenteContext): (string | null)[] {
  if (context.canAssignAnyone) {
    return [null, ...context.members.map((member) => member.userId)].filter((choice) => choice !== current)
  }
  if (current === null) return [context.currentUserId]
  if (current === context.currentUserId) return [null]
  return []
}

export const REFERENTE_FILTERS = ["all", "mine", "unassigned"] as const
export type ReferenteFilter = (typeof REFERENTE_FILTERS)[number]

export function parseReferenteFilter(value: string | string[] | undefined): ReferenteFilter {
  return typeof value === "string" && (REFERENTE_FILTERS as readonly string[]).includes(value)
    ? value as ReferenteFilter
    : "all"
}

export function matchesArtistReferenteFilter(
  artist: { referente_user_id: string | null },
  filter: ReferenteFilter,
  currentUserId: string | null,
): boolean {
  if (filter === "mine") return currentUserId !== null && artist.referente_user_id === currentUserId
  if (filter === "unassigned") return artist.referente_user_id === null
  return true
}

export function matchesBookingReferenteFilter(
  booking: { referente_user_id: string | null; status: string },
  filter: ReferenteFilter,
  currentUserId: string | null,
): boolean {
  if (filter === "mine") return currentUserId !== null && booking.referente_user_id === currentUserId
  if (filter === "unassigned") return booking.referente_user_id === null && !isBookingReferenteLocked(booking.status)
  return true
}
