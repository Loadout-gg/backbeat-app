import Link from "next/link"
import { unstable_rethrow } from "next/navigation"
import { getBookings, type BookingListItem } from "@/lib/actions/bookings"
import { BookingCard } from "@/components/dashboard/booking-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { RetryButton } from "@/components/retry-button"
import { BOOKING_STATUSES } from "@/lib/booking-status"
import {
  BOOKING_STATUS_LABELS,
  bookingArtistName,
  bookingStatusBadgeVariant,
  formatBookingTimeRange,
  holdRank,
  holdRankLabel,
  isHoldExpired,
  parseBookingStatusFilter,
  splitBookingsByDate,
  type BookingStatusFilter,
} from "@/lib/booking-display"
import { configuredCalendarDay } from "@/lib/calendar-day"
import { eventDateParts } from "@/lib/event-date-display"
import { getReferenteContext } from "@/lib/actions/referente"
import { getFormerReferenteNames } from "@/lib/actions/former-referente"
import {
  matchesBookingReferenteFilter,
  parseReferenteFilter,
  previousReferenteLabel,
  referenteLabel,
  showsPreviousReferente,
  type ReferenteContext,
  type ReferenteFilter,
} from "@/lib/referente"

type BookingsPageProps = {
  searchParams?: Promise<{ status?: string | string[]; referente?: string | string[] }>
}

const FILTERS: { value: BookingStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  ...BOOKING_STATUSES.map((status) => ({ value: status, label: BOOKING_STATUS_LABELS[status] })),
]

const REFERENTE_FILTERS: { value: ReferenteFilter; label: string }[] = [
  { value: "all", label: "Everyone's" },
  { value: "mine", label: "My bookings" },
  { value: "unassigned", label: "To assign" },
]

/** Both filters live in the URL; each link keeps the other one. */
function bookingsHref(status: BookingStatusFilter, referente: ReferenteFilter): string {
  const params = new URLSearchParams()
  if (status !== "all") params.set("status", status)
  if (referente !== "all") params.set("referente", referente)
  const query = params.toString()
  return query ? `/dashboard/bookings?${query}` : "/dashboard/bookings"
}

const OPEN_STATUSES = new Set(["in_progress", "hold", "option"])

function BookingRow({ booking, all, today, referenteContext, previousReferente }: { booking: BookingListItem; all: readonly BookingListItem[]; today: string; referenteContext: ReferenteContext | null; previousReferente?: string }) {
  const { month, day } = eventDateParts(booking.date)
  const year = booking.date.slice(0, 4) !== today.slice(0, 4) ? booking.date.slice(0, 4) : undefined
  // Still open after its date: the status needs a decision (completed, cancelled or confirmed).
  const datePassed = booking.date < today && OPEN_STATUSES.has(booking.status)
  // Rank is derived from the complete workspace list, not from the filtered view.
  const priority = holdRankLabel(holdRank(all, booking))
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap gap-1">
        <Badge variant={bookingStatusBadgeVariant(booking.status)}>{BOOKING_STATUS_LABELS[booking.status]}</Badge>
        {isHoldExpired(booking, today) && <Badge variant="destructive">Hold expired</Badge>}
        {priority && <Badge variant="outline">{priority}</Badge>}
        <Badge variant="outline">Referente: {referenteLabel(booking.referente_user_id, referenteContext)}</Badge>
        {previousReferente && showsPreviousReferente(booking) && <Badge variant="outline">{previousReferenteLabel(previousReferente)}</Badge>}
        {datePassed && <Badge variant="outline">Date passed: update status</Badge>}
      </div>
      <BookingCard
        id={booking.id}
        month={month.toUpperCase()}
        day={day}
        artistName={bookingArtistName(booking.artist)}
        venue={booking.venue_name || ""}
        location={booking.venue_address || ""}
        time={formatBookingTimeRange(booking.start_time, booking.duration_minutes)}
        status={booking.status}
        year={year}
      />
    </li>
  )
}

export default async function BookingsPage({ searchParams }: BookingsPageProps = {}) {
  const params = await searchParams
  const filter = parseBookingStatusFilter(params?.status)
  const referenteFilter = parseReferenteFilter(params?.referente)
  let bookings: BookingListItem[] = []
  let loadError = false
  try {
    bookings = await getBookings({ failOnError: true })
  } catch (error) {
    unstable_rethrow(error)
    loadError = true
  }
  // A failed team read hides the referente filters; the list still renders.
  let referenteContext: ReferenteContext | null = null
  if (!loadError) {
    try {
      referenteContext = await getReferenteContext()
    } catch (error) {
      unstable_rethrow(error)
    }
  }
  const activeReferenteFilter: ReferenteFilter = referenteContext ? referenteFilter : "all"
  // "Previously: <name>" on open bookings left unassigned by a deactivation. A failed read shows no label.
  let previousReferenti: Record<string, string> = {}
  if (!loadError) {
    try {
      previousReferenti = await getFormerReferenteNames(bookings.filter(showsPreviousReferente).map((booking) => booking.id))
    } catch (error) {
      unstable_rethrow(error)
    }
  }

  const visible = bookings
    .filter((booking) => filter === "all" || booking.status === filter)
    .filter((booking) => matchesBookingReferenteFilter(booking, activeReferenteFilter, referenteContext?.currentUserId ?? null))
  const today = configuredCalendarDay()
  const { upcoming, past } = splitBookingsByDate(visible, today)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Bookings</h1>
        <p className="mt-1 text-sm text-muted-foreground">All bookings in your workspace.</p>
      </div>
      <nav aria-label="Filter bookings by status" className="flex flex-wrap gap-2">
        {FILTERS.map((option) => {
          const active = option.value === filter
          return (
            <Button key={option.value} asChild size="sm" variant={active ? "secondary" : "outline"}>
              <Link
                href={bookingsHref(option.value, activeReferenteFilter)}
                aria-current={active ? "page" : undefined}
              >
                {option.label}
              </Link>
            </Button>
          )
        })}
      </nav>
      {referenteContext && (
        <nav aria-label="Filter bookings by referente" className="flex flex-wrap gap-2">
          {REFERENTE_FILTERS.map((option) => {
            const active = option.value === activeReferenteFilter
            return (
              <Button key={option.value} asChild size="sm" variant={active ? "secondary" : "outline"}>
                <Link href={bookingsHref(filter, option.value)} aria-current={active ? "page" : undefined}>
                  {option.label}
                </Link>
              </Button>
            )
          })}
        </nav>
      )}
      <div className="space-y-3">
        {loadError && (
          <>
            <p role="alert" className="text-sm text-destructive">Unable to load bookings. Please refresh and try again.</p>
            <RetryButton label="Retry loading bookings" />
          </>
        )}
        {!loadError && bookings.length === 0 && (
          // No artist count is read here: the way out is valid with or without artists.
          <div className="space-y-3 rounded-lg border bg-card p-5">
            <p className="text-sm text-muted-foreground">No bookings in your workspace yet.</p>
            <p className="text-sm text-muted-foreground">A booking starts from an artist. Add an artist, or open one from Artists and choose New booking.</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/dashboard/artists/new">Add artist</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/artists">View artists</Link>
              </Button>
            </div>
          </div>
        )}
        {!loadError && bookings.length > 0 && visible.length === 0 && (
          <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">
            {activeReferenteFilter === "unassigned" ? "No open bookings to assign with these filters." : activeReferenteFilter === "mine" ? "No bookings of yours with these filters." : "No bookings with this status."}
          </p>
        )}
        {upcoming.length > 0 && (
          <section aria-labelledby="bookings-upcoming" className="space-y-3">
            <h2 id="bookings-upcoming" className="text-base font-semibold">Upcoming</h2>
            <ul className="space-y-3">
              {upcoming.map((booking) => <BookingRow key={booking.id} booking={booking} all={bookings} today={today} referenteContext={referenteContext} previousReferente={previousReferenti[booking.id]} />)}
            </ul>
          </section>
        )}
        {past.length > 0 && (
          <section aria-labelledby="bookings-past" className="space-y-3">
            <h2 id="bookings-past" className="text-base font-semibold">Past</h2>
            <ul className="space-y-3">
              {past.map((booking) => <BookingRow key={booking.id} booking={booking} all={bookings} today={today} referenteContext={referenteContext} previousReferente={previousReferenti[booking.id]} />)}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
