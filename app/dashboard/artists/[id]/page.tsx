import { notFound, unstable_rethrow } from "next/navigation"
import { getArtist } from "@/lib/actions/artists"
import { getArtistTravelProfile, type ArtistTravelProfile } from "@/lib/actions/artist-travel-documents"
import { ArtistTravelDocumentsSection } from "@/components/dashboard/artist-travel-documents-section"
import { ArtistBankAccountsSection } from "@/components/dashboard/artist-bank-accounts-section"
import { getArtistBankAccounts, type ArtistBankAccountsState } from "@/lib/actions/contract-settings"
import { getBookings, type BookingCalendarItem } from "@/lib/actions/bookings"
import { listEvents } from "@/lib/actions/events"
import { getReferenteContext } from "@/lib/actions/referente"
import type { ReferenteContext } from "@/lib/referente"
import { ReferenteControl } from "@/components/dashboard/referente-control"
import { ArtistProfileClient } from "./artist-profile-client"
import { Card, CardContent } from "@/components/ui/card"
import { configuredCalendarDay } from "@/lib/calendar-day"

interface ArtistPageProps {
  params: Promise<{ id: string }>
}

export default async function ArtistPage({ params }: ArtistPageProps) {
  const { id } = await params

  const artist = await getArtist(id)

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

  // Bank accounts for contracts (migration 013): own read, null renders an unavailable state.
  let bankAccounts: ArtistBankAccountsState | null = null
  try {
    bankAccounts = await getArtistBankAccounts(id)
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
      travelDocuments={
        <>
          <ArtistTravelDocumentsSection artistId={artist.id} profile={travelProfile} today={calendarToday} />
          <Card>
            <CardContent className="p-4 sm:p-6">
              <ArtistBankAccountsSection artistId={artist.id} state={bankAccounts} />
            </CardContent>
          </Card>
        </>
      }
    />
  )
}
