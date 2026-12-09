import { notFound, unstable_rethrow } from "next/navigation"
import { getArtist } from "@/lib/actions/artists"
import { getArtistTravelProfile, type ArtistTravelProfile } from "@/lib/actions/artist-travel-documents"
import { ArtistTravelDocumentsSection } from "@/components/dashboard/artist-travel-documents-section"
import { getBookings, type BookingCalendarItem } from "@/lib/actions/bookings"
import { listEvents } from "@/lib/actions/events"
import { getReferenteContext } from "@/lib/actions/referente"
import type { ReferenteContext } from "@/lib/referente"
import { ReferenteControl } from "@/components/dashboard/referente-control"
import { RecordUnavailable } from "@/components/record-unavailable"
import { ArtistProfileClient } from "./artist-profile-client"
import { configuredCalendarDay } from "@/lib/calendar-day"

interface ArtistPageProps {
  params: Promise<{ id: string }>
}

export default async function ArtistPage({ params }: ArtistPageProps) {
  const { id } = await params

  // Review BOOK-READ-08: a failed read is not "not found". It shows a retry on the same ID;
  // only an artist that is not returned (absent, other workspace or hidden) is not found.
  let artist: Awaited<ReturnType<typeof getArtist>>
  try {
    artist = await getArtist(id)
  } catch (error) {
    unstable_rethrow(error)
    return <RecordUnavailable heading="Artist unavailable" message="Unable to load the artist. Please try again." />
  }

  if (!artist) {
    notFound()
  }

  let bookings: BookingCalendarItem[] = []
  let events: Awaited<ReturnType<typeof listEvents>> = []
  let calendarError = false
  try {
    const results = await Promise.all([
      getBookings({ artistId: id, failOnError: true, fields: "calendar" }),
      listEvents({ artistId: id }),
    ])
    bookings = results[0].filter((booking) => booking.artist_id === id)
    events = results[1].filter((event) => event.artist_id === id)
  } catch (error) {
    unstable_rethrow(error)
    calendarError = true
  }

  const calendarToday = configuredCalendarDay()

  // Sensitive travel documents: separate explicit read, null renders an unavailable state.
  let travelProfile: ArtistTravelProfile | null = null
  try {
    travelProfile = await getArtistTravelProfile(id)
  } catch (error) {
    unstable_rethrow(error)
  }

  // A failed team read shows the current referente and offers no change.
  let referenteContext: ReferenteContext | null = null
  try {
    referenteContext = await getReferenteContext()
  } catch (error) {
    unstable_rethrow(error)
  }

  return (
    <ArtistProfileClient
      artist={artist}
      bookings={bookings}
      events={events}
      calendarError={calendarError}
      calendarToday={calendarToday}
      referentePanel={<ReferenteControl subject={{ kind: "artist", id: artist.id }} current={artist.referente_user_id ?? null} context={referenteContext} />}
      travelDocuments={<ArtistTravelDocumentsSection artistId={artist.id} profile={travelProfile} today={calendarToday} />}
    />
  )
}
