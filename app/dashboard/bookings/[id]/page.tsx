import { notFound, unstable_rethrow } from "next/navigation";
import { getBooking, getBookings } from "@/lib/actions/bookings";
import { getBookingEventLink, type BookingEventLink } from "@/lib/actions/booking-events";
import { listPromoters, type PromoterOption } from "@/lib/actions/events";
import { getBookingPayments } from "@/lib/actions/booking-payments";
import { getBookingPaymentReceipts } from "@/lib/actions/booking-payment-receipts";
import { holdRank } from "@/lib/booking-display";
import type { BookingPayment } from "@/lib/booking-finance";
import { configuredCalendarDay } from "@/lib/calendar-day";
import { createClient } from "@/lib/supabase/server";
import { getBookingTravel } from "@/lib/actions/booking-travel";
import { getArtistTravelProfile } from "@/lib/actions/artist-travel-documents";
import { BookingTravelPanel } from "@/components/dashboard/booking-travel/booking-travel-panel";
import { BookingStaysPanel } from "@/components/dashboard/booking-travel/booking-stays-panel";
import { getBookingArtistContacts } from "@/lib/actions/booking-artist-contacts";
import { BookingArtistContactsPanel } from "@/components/dashboard/booking-artist-contacts-panel";
import { getReferenteContext } from "@/lib/actions/referente";
import { getFormerReferenteNames } from "@/lib/actions/former-referente";
import { showsPreviousReferente } from "@/lib/referente";
import { ReferenteControl } from "@/components/dashboard/referente-control";
import { RecordUnavailable } from "@/components/record-unavailable";
import { EventBookingClient } from "./event-booking-client";

interface EventBookingPageProps {
  params: Promise<{ id: string }>;
}

/** A failed optional read becomes `fallback`, rendered as an explicit unavailable state. */
async function readOr<T, F>(read: () => Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await read();
  } catch (error) {
    unstable_rethrow(error);
    return fallback;
  }
}

/** A failed optional read becomes null, rendered as an explicit unavailable state. */
function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  return readOr(read, null);
}

export default async function EventBookingPage({ params }: EventBookingPageProps) {
  const { id } = await params;
  // Review BOOK-READ-08: a failed read is not "not found". It shows a retry on the same ID;
  // only a booking that is not returned (absent, other workspace or hidden) is not found.
  let booking: Awaited<ReturnType<typeof getBooking>>;
  try {
    booking = await getBooking(id);
  } catch (error) {
    unstable_rethrow(error);
    return <RecordUnavailable heading="Booking unavailable" message="Unable to load the booking. Please try again." />;
  }

  if (!booking) {
    notFound();
  }

  // Every read below depends only on the saved booking, so they run together: the page waits
  // for the slowest read, not for their sum. Each read keeps its own failure state.
  const [artistBookings, promoters, linkedEvent, payments, receipts, draftOwnerId, travel, travelProfile, artistContacts, referenteContext, previousReferenti] =
    await Promise.all([
      readOrNull(() => getBookings({ artistId: booking.artist_id, failOnError: true })),
      // Promoter options and the linked event: a failed read is shown as such in its own
      // control, never as "no promoters" or "no event".
      readOrNull<PromoterOption[]>(() => listPromoters()),
      readOr<BookingEventLink | null, "unavailable">(() => getBookingEventLink(booking.id), "unavailable"),
      // A failed payments read is reported in the Financial tab, never shown as "no payments".
      readOrNull<BookingPayment[]>(() => getBookingPayments(booking.id)),
      // Receipts (flag off: `{ enabled: false }`, no read). A failed read is null: no payment is shown as paid.
      readOrNull(() => getBookingPaymentReceipts(booking.id)),
      // Only the verified request user can own a browser payment draft. A failed lookup
      // leaves recovery off; it never supplies ownership from the browser or booking row.
      readOrNull(async () => {
        const supabase = await createClient();
        const { data: { user }, error } = await supabase.auth.getUser();
        return !error && user ? user.id : null;
      }),
      // Sensitive travel reads: a failed read renders "could not be loaded", never an empty list.
      // Review R09: legs, stays and transport fail independently; null here means none could be scoped.
      readOrNull(() => getBookingTravel(booking.id)),
      readOrNull(() => getArtistTravelProfile(booking.artist_id)),
      // Artist team contacts (Artist contacts tab): a failed read is shown as such, never as "none saved".
      readOrNull(() => getBookingArtistContacts(booking.id)),
      readOrNull(() => getReferenteContext()),
      // "Previously: <name>" for an open booking left unassigned by a deactivation. Failed read: no label.
      readOrNull(() => getFormerReferenteNames(
        showsPreviousReferente({ referente_user_id: booking.referente_user_id ?? null, status: booking.status }) ? [booking.id] : [],
      )),
    ]);

  // Keep other booking records server-side; counts let the notice follow draft date changes.
  let sameDayBookingCounts: Record<string, number> | null = null;
  let holdPosition: ReturnType<typeof holdRank> = null;
  if (artistBookings) {
    const counts = new Map<string, number>();
    for (const other of artistBookings) {
      if (
        !other.date ||
        other.artist_id !== booking.artist_id ||
        other.id === booking.id ||
        other.status === "cancelled"
      ) continue;
      counts.set(other.date, (counts.get(other.date) ?? 0) + 1);
    }
    sameDayBookingCounts = Object.fromEntries(counts);
    // Rank follows the saved booking's artist, date and status, not the draft date.
    holdPosition = holdRank(artistBookings, booking);
  }
  // One id per server read of the travel parts: a part's Retry result never outlives a newer read (Codex P2 on #86).
  const travelReadId = crypto.randomUUID();
  const artistName = booking.artist.stage_name || booking.artist.name || "Unknown";

  return (
    <EventBookingClient
      booking={booking}
      draftOwnerId={draftOwnerId}
      sameDayBookingCounts={sameDayBookingCounts}
      holdPosition={holdPosition}
      today={configuredCalendarDay()}
      payments={payments}
      receipts={receipts}
      promoters={promoters}
      linkedEvent={linkedEvent}
      travelPanel={
        <BookingTravelPanel
          bookingId={booking.id}
          bookingDate={booking.date}
          artistId={booking.artist_id}
          artistName={artistName}
          legs={travel && travel.legs !== "unavailable" ? travel.legs : null}
          travelProfile={travelProfile}
          transportToCity={travel ? travel.transportToCity : "unavailable"}
          today={configuredCalendarDay()}
          readId={travelReadId}
        />
      }
      accommodationPanel={<BookingStaysPanel bookingId={booking.id} stays={travel && travel.stays !== "unavailable" ? travel.stays : null} readId={travelReadId} />}
      artistContactsPanel={
        <BookingArtistContactsPanel
          bookingId={booking.id}
          artistId={booking.artist_id}
          artistName={artistName}
          contacts={artistContacts}
          readId={travelReadId}
        />
      }
      referentePanel={
        <ReferenteControl
          subject={{ kind: "booking", id: booking.id, status: booking.status }}
          current={booking.referente_user_id ?? null}
          context={referenteContext}
          previousName={previousReferenti?.[booking.id] ?? null}
        />
      }
    />
  );
}
