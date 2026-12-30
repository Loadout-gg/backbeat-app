import Link from "next/link"
import { unstable_rethrow } from "next/navigation"
import { Plus, MapPin } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { listEvents, type EventWithRelations } from "@/lib/actions/events"
import { bookingTimeSortKey } from "@/lib/booking-display"
import { eventDateParts } from "@/lib/event-date-display"
import { RetryButton } from "@/components/retry-button"
import { configuredCalendarDay } from "@/lib/calendar-day"

function getStatusBadgeVariant(status: string) {
  switch (status) {
    case "confirmed":
      return "default"
    case "in_progress":
      return "secondary"
    case "cancelled":
      return "destructive"
    default:
      return "outline"
  }
}

function formatStatus(status: string) {
  return status.replace("_", " ").replace(/\b\w/g, (l) => l.toUpperCase())
}

const EVENT_FILTERS = [
  { value: "all", label: "All" },
  { value: "in_progress", label: "In progress" },
  { value: "confirmed", label: "Confirmed" },
  { value: "cancelled", label: "Cancelled" },
] as const
type EventFilter = (typeof EVENT_FILTERS)[number]["value"]

function parseEventFilter(value: string | string[] | undefined): EventFilter {
  const raw = Array.isArray(value) ? value[0] : value
  return EVENT_FILTERS.some((option) => option.value === raw) ? (raw as EventFilter) : "all"
}

function EventRow({ event, today }: { event: EventWithRelations; today: string }) {
  const { month, day } = eventDateParts(event.date)
  const year = event.date.slice(0, 4) !== today.slice(0, 4) ? event.date.slice(0, 4) : undefined
  const artistName = event.artists ? (event.artists.stage_name || event.artists.name) : null
  return (
    <li>
      <Card>
        <CardContent className="flex items-center justify-between p-4">
          <div className="flex items-center gap-4">
            <div className="flex flex-col items-center justify-center w-14 h-14 bg-muted rounded-md text-center">
              <span className="text-xs uppercase text-muted-foreground">{month}</span>
              <span className="text-lg font-semibold leading-tight">{day}</span>
              {year && <span className="text-[10px] text-muted-foreground">{year}</span>}
            </div>
            <div>
              <h3 className="font-medium">
                <Link href={`/dashboard/events/${event.id}`} className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  {event.title}
                </Link>
              </h3>
              <div className="flex flex-wrap items-center gap-3 mt-1 text-sm text-muted-foreground">
                {/* The title already is the artist when the event has no venue: do not repeat it. */}
                {artistName && artistName !== event.title && <span>{artistName}</span>}
                {event.location ? (
                  <span className="flex items-center gap-1">
                    <MapPin className="h-3 w-3" />
                    {event.location}
                  </span>
                ) : (
                  <span>No venue</span>
                )}
                {event.promoters && <span>{event.promoters.company_name || event.promoters.name}</span>}
              </div>
            </div>
          </div>
          <Badge variant={getStatusBadgeVariant(event.status)}>{formatStatus(event.status)}</Badge>
        </CardContent>
      </Card>
    </li>
  )
}

/** Same-day order: by start time, untimed last; ties keep the order read (the sort is stable). */
function compareStartTime(a: EventWithRelations, b: EventWithRelations) {
  return bookingTimeSortKey(a.start_time) - bookingTimeSortKey(b.start_time)
}

type EventsPageProps = {
  searchParams?: Promise<{ status?: string | string[] }>
}

export default async function EventsPage({ searchParams }: EventsPageProps = {}) {
  const filter = parseEventFilter((await searchParams)?.status)
  let events: EventWithRelations[] = []
  let loadError = false
  try {
    events = await listEvents()
  } catch (error) {
    unstable_rethrow(error)
    loadError = true
  }

  const today = configuredCalendarDay()
  const visible = filter === "all" ? events : events.filter((event) => event.status === filter)
  // Upcoming soonest day first, past most recent day first; within a day always by start time.
  const upcoming = visible.filter((event) => event.date >= today).sort((a, b) => a.date.localeCompare(b.date) || compareStartTime(a, b))
  const past = visible.filter((event) => event.date < today).sort((a, b) => b.date.localeCompare(a.date) || compareStartTime(a, b))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Events</h1>
          <p className="text-sm text-muted-foreground">The events you create for your artists</p>
        </div>
        <Button asChild>
          <Link href="/dashboard/events/new">
            <Plus className="mr-2 h-4 w-4" />
            New event
          </Link>
        </Button>
      </div>

      {!loadError && events.length > 0 && (
        <nav aria-label="Filter events by status" className="flex flex-wrap gap-2">
          {EVENT_FILTERS.map((option) => {
            const active = option.value === filter
            return (
              <Button key={option.value} asChild size="sm" variant={active ? "secondary" : "outline"}>
                <Link
                  href={option.value === "all" ? "/dashboard/events" : `/dashboard/events?status=${option.value}`}
                  aria-current={active ? "page" : undefined}
                >
                  {option.label}
                </Link>
              </Button>
            )
          })}
        </nav>
      )}

      {loadError ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-destructive">Unable to load events. Please refresh and try again.</p>
          <RetryButton label="Retry loading events" />
        </div>
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-muted-foreground mb-4">No events yet. Create your first event to get started.</p>
            <Button asChild>
              <Link href="/dashboard/events/new">
                <Plus className="mr-2 h-4 w-4" />
                New event
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {visible.length === 0 && (
            <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">No events with this status.</p>
          )}
          {upcoming.length > 0 && (
            <section aria-labelledby="events-upcoming" className="space-y-3">
              <h2 id="events-upcoming" className="text-base font-semibold">Upcoming</h2>
              <ul className="grid gap-4">{upcoming.map((event) => <EventRow key={event.id} event={event} today={today} />)}</ul>
            </section>
          )}
          {past.length > 0 && (
            <section aria-labelledby="events-past" className="space-y-3">
              <h2 id="events-past" className="text-base font-semibold">Past</h2>
              <ul className="grid gap-4">{past.map((event) => <EventRow key={event.id} event={event} today={today} />)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
