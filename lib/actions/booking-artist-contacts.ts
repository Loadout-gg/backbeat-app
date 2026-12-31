"use server"

import { createClient } from "@/lib/supabase/server"
import { bookingIdSchema } from "@/lib/booking-validation"
import { getCurrentWorkspaceId } from "./workspace"

// Read-only artist team contacts of one booking (Artist contacts tab, BACKLOG F6; migration 012
// columns). Third-party personal data: explicit projection, single-booking detail page only, never in
// list, selector, dashboard, CSV or log reads (docs/booking-show-details.md). Same audience as the booking.
const CONTACT_COLUMNS = "id,tour_manager_name,tour_manager_phone,tour_manager_email,manager_name,manager_phone,manager_email"
const CONTACTS_LOAD_FAILED = "Unable to load the artist contacts. Please try again."

export interface TeamContact {
  name: string | null
  phone: string | null
  email: string | null
}
export interface BookingArtistContacts {
  tourManager: TeamContact
  manager: TeamContact
}

function fail(label: string, code: string | null | undefined): never {
  // SQLSTATE only: provider messages can echo row values.
  console.error(label, { code: code ?? "unknown" })
  throw new Error(CONTACTS_LOAD_FAILED)
}

/**
 * Team contacts of the booking's artist, scoped to the selected workspace. Null when the booking
 * is not in it. Rejects when a read fails or the artist is not returned: never an empty contact.
 */
export async function getBookingArtistContacts(bookingId: string): Promise<BookingArtistContacts | null> {
  if (!bookingIdSchema.safeParse(bookingId).success) return null
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const workspaceId = await getCurrentWorkspaceId()

  const { data: booking, error: bookingError } = await supabase.from("bookings")
    .select("id,artist_id")
    .eq("id", bookingId).eq("workspace_id", workspaceId)
    .maybeSingle()
  if (bookingError) fail("Error reading the booking of artist contacts:", bookingError.code)
  if (!booking) return null

  const { data: artist, error: artistError } = await supabase.from("artists")
    .select(CONTACT_COLUMNS)
    .eq("id", booking.artist_id).eq("workspace_id", workspaceId)
    .maybeSingle()
  if (artistError || !artist) fail("Error reading artist contacts:", artistError?.code ?? "no_row")

  return {
    tourManager: { name: artist.tour_manager_name, phone: artist.tour_manager_phone, email: artist.tour_manager_email },
    manager: { name: artist.manager_name, phone: artist.manager_phone, email: artist.manager_email },
  }
}
