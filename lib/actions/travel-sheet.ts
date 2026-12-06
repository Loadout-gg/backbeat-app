"use server"

import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getCurrentWorkspaceId } from "./workspace"
import { getBookingTravelSheet } from "./booking-travel"
import { SHEET_BOOKING_DETAILS, TRAVEL_SHEET_LOAD_FAILED, type TravelSheetSource } from "@/lib/travel-sheet"

// Printable travel sheet (F22 slice 1, decision BOOKING-P4-TRAVEL-SHEET). Same audience as the
// booking detail: the session user's selected workspace with an active membership. Every read
// names its columns; nothing here selects notes, fees, commission, payments, allergies, diet,
// needs, travel documents or date of birth. A failed read rejects with fixed copy: the sheet
// is never printed with silently missing sections.

// Literal on purpose: tests/unit/bookings-read-projection.test.ts pins this read to its exact columns.
const BOOKING_COLUMNS = "id,artist_id,promoter_id,date,start_time,duration_minutes,status,venue_name,venue_address,contact_name_main,contact_phone_main,contact_name_secondary,contact_phone_secondary,lineup_open,other_acts,lineup_close,billing,venue_web,doors_open,doors_close,capacity,stage,visuals,hospitality,distance_airport_hotel,distance_hotel_club,emergency_contacts"
const ARTIST_COLUMNS = "id,stage_name,name,surname,phone,dj_equipment,sound_system,tour_manager_name,tour_manager_phone,manager_name,manager_phone"
const PROMOTER_COLUMNS = "id,name,phone"
const EVENT_COLUMNS = "id,title"
const WORKSPACE_COLUMNS = "id,name"

type BookingRow = TravelSheetSource["booking"] & { artist_id: string; promoter_id: string | null }

class SheetReadError extends Error {}

function fail(label: string, error: { code?: string | null } | null): never {
  // SQLSTATE only: provider messages can echo row values.
  console.error(label, { code: error?.code ?? "unknown" })
  throw new SheetReadError(TRAVEL_SHEET_LOAD_FAILED)
}

/** Sheet data of one booking in the selected workspace; null when the booking is not there. */
export async function getTravelSheetSource(bookingId: string): Promise<TravelSheetSource | null> {
  if (!z.guid().safeParse(bookingId).success) return null
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const workspaceId = await getCurrentWorkspaceId()

  try {
    const { data: bookingData, error: bookingError } = await supabase.from("bookings")
      .select(BOOKING_COLUMNS)
      .eq("id", bookingId).eq("workspace_id", workspaceId)
      .maybeSingle()
    if (bookingError) fail("Error reading travel sheet booking:", bookingError)
    const booking = bookingData as BookingRow | null
    if (!booking || booking.id !== bookingId) return null

    const [artistResult, promoterResult, eventResult, workspaceResult, travel] = await Promise.all([
      supabase.from("artists").select(ARTIST_COLUMNS)
        .eq("id", booking.artist_id).eq("workspace_id", workspaceId).maybeSingle(),
      booking.promoter_id
        ? supabase.from("promoters").select(PROMOTER_COLUMNS)
          .eq("id", booking.promoter_id).eq("workspace_id", workspaceId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase.from("events").select(EVENT_COLUMNS)
        .eq("booking_id", bookingId).eq("workspace_id", workspaceId).maybeSingle(),
      supabase.from("workspaces").select(WORKSPACE_COLUMNS).eq("id", workspaceId).maybeSingle(),
      getBookingTravelSheet(bookingId),
    ])
    if (artistResult.error) fail("Error reading travel sheet artist:", artistResult.error)
    if (promoterResult.error) fail("Error reading travel sheet promoter:", promoterResult.error)
    if (eventResult.error) fail("Error reading travel sheet event:", eventResult.error)
    if (workspaceResult.error || !workspaceResult.data) fail("Error reading travel sheet workspace:", workspaceResult.error)

    const artist = artistResult.data as (TravelSheetSource["artist"] & { id: string }) | null
    const promoter = promoterResult.data as { id: string; name: string | null; phone: string | null } | null
    const event = eventResult.data as { id: string; title: string | null } | null
    const workspace = workspaceResult.data as { id: string; name: string | null }

    return {
      booking: {
        id: booking.id,
        date: booking.date,
        start_time: booking.start_time,
        duration_minutes: booking.duration_minutes,
        status: booking.status,
        venue_name: booking.venue_name,
        venue_address: booking.venue_address,
        contact_name_main: booking.contact_name_main,
        contact_phone_main: booking.contact_phone_main,
        ...Object.fromEntries(SHEET_BOOKING_DETAILS.map(key => [key, booking[key]])) as Pick<BookingRow, (typeof SHEET_BOOKING_DETAILS)[number]>,
      },
      artist: artist ? {
        stage_name: artist.stage_name, name: artist.name, surname: artist.surname, phone: artist.phone,
        dj_equipment: artist.dj_equipment, sound_system: artist.sound_system,
        tour_manager_name: artist.tour_manager_name, tour_manager_phone: artist.tour_manager_phone,
        manager_name: artist.manager_name, manager_phone: artist.manager_phone,
      } : null,
      promoter: promoter ? { name: promoter.name, phone: promoter.phone } : null,
      eventTitle: event?.title ?? null,
      workspaceName: workspace.name,
      legs: travel.legs,
      stays: travel.stays,
    }
  } catch (error) {
    if (error instanceof SheetReadError) throw error
    console.error("Error loading travel sheet")
    throw new Error(TRAVEL_SHEET_LOAD_FAILED)
  }
}
