"use server"

import { readCompleteCollection } from "@/lib/read-complete-collection"

import { createClient } from "@/lib/supabase/server"
import { getCurrentWorkspaceId } from "./workspace"
import { isWorkspaceUnavailable, WORKSPACE_UNAVAILABLE_MESSAGE } from "@/lib/workspace-unavailable"
import { revalidatePath } from "next/cache"
import {
  createArtistSchema,
  ARTIST_TEAM_CONTACT_FIELDS,
  updateArtistSchema,
  withArtistContact,
  type CreateArtistInput,
  type UpdateArtistInput,
  type SocialLink,
} from "@/lib/artist-validation"
import { artistDefaultCommissionSchema, type ArtistDefaultCommissionInput, type CommissionMode, type CommissionType } from "@/lib/booking-finance"
import type { BookingFeeCurrency } from "@/lib/booking-fee"
import { bookingIdSchema } from "@/lib/booking-validation"

export type {
  CreateArtistInput,
  UpdateArtistInput,
  SocialLink,
} from "@/lib/artist-validation"

export type Artist = {
  id: string
  name: string
  email: string | null
  phone: string | null
  notes: string | null
  workspace_id: string
  created_at: string
  // New fields
  stage_name: string
  real_name: string | null
  surname: string | null
  location: string | null
  genre: string | null
  genres: string[]
  fee: number | null
  base_rate: number | null
  currency: string | null
  travel_fee: string | null
  pricing_notes: string | null
  social_links: SocialLink[]
  overview: string | null
  dj_equipment: string | null
  sound_system: string | null
  allergies: string | null
  special_diet: string | null
  special_needs: string | null
  documents: { name: string; url: string }[]
  updated_at: string | null
  profile_image_url: string | null
  /** Present after migration 007. Percent in basis points; all-or-none with the mode. */
  default_commission_type?: CommissionType | null
  default_commission_value?: number | null
  default_commission_mode?: CommissionMode | null
  /** Set exactly when the default type is fixed; the value is in minor units of this currency. */
  default_commission_currency?: BookingFeeCurrency | null
  /** Present after migration 011. User id of the referente (work owner); null = to assign. */
  referente_user_id?: string | null
  /** Present after migration 012. */
  tour_manager_name?: string | null
  tour_manager_phone?: string | null
  tour_manager_email?: string | null
  manager_name?: string | null
  manager_phone?: string | null
  manager_email?: string | null
}


// Explicit profile/list projection. artists.date_of_birth (migration 009) is sensitive and is
// read only by lib/actions/artist-travel-documents.ts: never add it here, never select "*".
const ARTIST_COLUMNS = "id,workspace_id,name,email,phone,notes,stage_name,surname,location,travel_fee,pricing_notes,overview,dj_equipment,sound_system,allergies,special_diet,special_needs,genres,fee,currency,social_links,documents,profile_image_url,default_commission_type,default_commission_value,default_commission_mode,default_commission_currency,referente_user_id,tour_manager_name,tour_manager_phone,tour_manager_email,manager_name,manager_phone,manager_email,created_at,updated_at"
// Fixed copy for a failed single-artist read; the provider message is never shown.
const ARTIST_LOAD_FAILED = "Unable to load the artist."

export async function listArtists(): Promise<Artist[]> {
  const supabase = await createClient()
  const workspaceId = await getCurrentWorkspaceId()

  const data = await readCompleteCollection<Artist>(async (from, to) => {
    const { data, error, count } = await supabase
      .from("artists")
      .select(ARTIST_COLUMNS, { count: "exact" })
      .eq("workspace_id", workspaceId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)

    return {
      data: data as unknown as Artist[] | null,
      error,
      count,
    }
  }, "Artists")

  return data.map((artist) => ({
    ...artist,
    stage_name: artist.stage_name || artist.name || "Unknown",
    real_name: artist.surname
      ? `${artist.name || ""} ${artist.surname}`.trim()
      : artist.name,
    genre: artist.genres?.[0] || null,
    genres: artist.genres ?? [],
    base_rate: artist.fee ?? null,
    social_links: artist.social_links ?? [],
    documents: artist.documents ?? [],
    profile_image_url: artist.profile_image_url ?? null,
  }))
}

// Minimal booking/event selector DTO; the full profile reader remains separate.
export type ArtistOption = Pick<Artist,
  "id" | "name" | "surname" | "stage_name" | "real_name" | "location" |
  "genre" | "genres" | "base_rate" | "currency" | "profile_image_url"
>

type ArtistOptionRow = {
  id: string
  name: string | null
  surname: string | null
  stage_name: string | null
  genres: string[] | null
  location: string | null
  fee: number | null
  currency: string | null
  profile_image_url: string | null
}

export async function getArtists(): Promise<ArtistOption[]> {
  const supabase = await createClient()
  const workspaceId = await getCurrentWorkspaceId()
  const rows = await readCompleteCollection<ArtistOptionRow>(async (from, to) => {
    const { data, error, count } = await supabase
      .from("artists")
      .select("id,name,surname,stage_name,genres,location,fee,currency,profile_image_url", { count: "exact" })
      .eq("workspace_id", workspaceId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
    return { data: data as ArtistOptionRow[] | null, error, count }
  }, "Artist options")

  return rows.map(row => ({
    id: row.id,
    name: row.name ?? "",
    surname: row.surname,
    stage_name: row.stage_name || row.name || "Unknown",
    real_name: row.surname ? `${row.name || ""} ${row.surname}`.trim() : row.name,
    location: row.location,
    genre: row.genres?.[0] ?? null,
    genres: row.genres ?? [],
    base_rate: row.fee,
    currency: row.currency,
    profile_image_url: row.profile_image_url,
  }))
}

/**
 * One artist of the selected workspace (review BOOK-READ-08). Resolves null only when no row is
 * returned: a malformed ID, an absent row, a row of another workspace and a row hidden by RLS
 * all look the same. A provider error rejects with fixed copy, so a failed read is never shown
 * as "not found".
 */
export async function getArtist(id: string): Promise<Artist | null> {
  if (!bookingIdSchema.safeParse(id).success) return null
  const supabase = await createClient()
  const workspaceId = await getCurrentWorkspaceId()

  const { data, error } = await supabase
    .from("artists")
    .select(ARTIST_COLUMNS)
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .maybeSingle()

  if (error) {
    console.error("Error loading artist", { code: error.code ?? "unknown" })
    throw new Error(ARTIST_LOAD_FAILED)
  }
  if (!data) return null

  return {
    ...data,
    stage_name: data.stage_name || data.name || "Unknown",
    real_name: data.surname ? `${data.name || ""} ${data.surname}`.trim() : data.name,
    genre: data.genres?.[0] || null,
    genres: data.genres ?? [],
    base_rate: data.fee ?? null,
    social_links: data.social_links ?? [],
    documents: data.documents ?? [],
    profile_image_url: data.profile_image_url ?? null,
  }
}

export async function createArtist(
  input: CreateArtistInput,
): Promise<{ success: boolean; artistId?: string; error?: string }> {
  const validated = createArtistSchema.safeParse(input)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0].message }
  }
  input = validated.data

  const supabase = await createClient()
  const workspaceId = await getCurrentWorkspaceId()

  const { data, error } = await supabase
    .from("artists")
    .insert({
      workspace_id: workspaceId,
      // R04 (Alberto): no legal name -> empty string (artists.name is NOT NULL), never the stage
      // name, so a later rename cannot leave the old alias as the name. Shown as "Not provided".
      name: input.name?.trim() || "",
      stage_name: input.stage_name,
      surname: input.surname || null,
      location: input.location || null,
      // Contact info - use contact_name for notes if provided
      email: input.email || null,
      phone: input.phone || null,
      notes: withArtistContact(input.notes, input.contact_name),
      // Pricing
      fee: input.fee ?? null,
      currency: input.currency === undefined ? "USD" : input.currency,
      travel_fee: input.travel_fee || null,
      pricing_notes: input.pricing_notes || null,
      social_links: input.social_links || [],
      // Artist overview
      overview: input.overview || null,
      genres: input.genres || [],
      dj_equipment: input.dj_equipment || null,
      sound_system: input.sound_system || null,
      // Documents
      documents: input.documents || [],
      // Special requirements
      allergies: input.allergies || null,
      special_diet: input.special_diet || null,
      special_needs: input.special_needs || null,
    })
    .select("id")
    .single()

  if (error) {
    return { success: false, error: error.message }
  }

  revalidatePath("/dashboard/artists")
  revalidatePath("/dashboard")

  return { success: true, artistId: data.id }
}


export async function updateArtist(
  id: string,
  input: UpdateArtistInput,
): Promise<{ success: boolean; error?: string }> {
  if (typeof id !== "string" || !id.trim()) {
    return { success: false, error: "Artist is required" }
  }
  const validated = updateArtistSchema.safeParse(input)
  if (!validated.success) {
    return { success: false, error: validated.error.issues[0].message }
  }
  input = validated.data
  const supabase = await createClient()
  let workspaceId: string
  try {
    workspaceId = await getCurrentWorkspaceId()
  } catch (error) {
    // F1 (#86 review): nothing was written, so say so with a result, not a rejection.
    if (isWorkspaceUnavailable(error)) return { success: false, error: WORKSPACE_UNAVAILABLE_MESSAGE }
    throw error
  }

  // Read contact-note context only within the authoritative workspace.
  const { data: existing } = await supabase
    .from("artists")
    .select("id, notes")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .single()

  if (!existing) {
    return { success: false, error: "Artist not found" }
  }

  const updateData: Record<string, unknown> = {}

  // Only include fields that are explicitly provided
  if (input.stage_name !== undefined) {
    updateData.stage_name = input.stage_name
  }
  if (input.name !== undefined) updateData.name = input.name
  if (input.surname !== undefined) updateData.surname = input.surname || null
  if (input.location !== undefined) updateData.location = input.location || null
  if (input.email !== undefined) updateData.email = input.email || null
  if (input.phone !== undefined) updateData.phone = input.phone || null
  if (input.notes !== undefined || input.contact_name !== undefined) {
    const notes = input.notes !== undefined ? input.notes : existing.notes
    updateData.notes = withArtistContact(notes, input.contact_name)
  }
  if (input.fee !== undefined) updateData.fee = input.fee
  if (input.currency !== undefined) updateData.currency = input.currency
  if (input.travel_fee !== undefined) updateData.travel_fee = input.travel_fee || null
  if (input.pricing_notes !== undefined) updateData.pricing_notes = input.pricing_notes || null
  if (input.social_links !== undefined) updateData.social_links = input.social_links || []
  if (input.overview !== undefined) updateData.overview = input.overview || null
  if (input.genres !== undefined) updateData.genres = input.genres || []
  if (input.dj_equipment !== undefined) updateData.dj_equipment = input.dj_equipment || null
  if (input.sound_system !== undefined) updateData.sound_system = input.sound_system || null
  if (input.documents !== undefined) updateData.documents = input.documents || []
  if (input.allergies !== undefined) updateData.allergies = input.allergies || null
  if (input.special_diet !== undefined) updateData.special_diet = input.special_diet || null
  if (input.special_needs !== undefined) updateData.special_needs = input.special_needs || null
  for (const field of ARTIST_TEAM_CONTACT_FIELDS) {
    if (input[field] !== undefined) updateData[field] = input[field] || null
  }

  const { data: updated, error } = await supabase
    .from("artists")
    .update(updateData)
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .select("id")
    .single()

  if (error) {
    return { success: false, error: error.message }
  }

  if (!updated) return { success: false, error: "Artist not found" }

  revalidatePath("/dashboard/artists")
  revalidatePath(`/dashboard/artists/${id}`)
  revalidatePath("/dashboard")

  return { success: true }
}

/**
 * Default agency commission of an artist (type, value, mode, and a currency when fixed),
 * prefilled on new bookings.
 * Null clears it. Workspace-scoped, affected-row witness, fixed error copy.
 */
export async function updateArtistDefaultCommission(
  id: string,
  input: ArtistDefaultCommissionInput,
): Promise<{ success: boolean; error?: string }> {
  if (!bookingIdSchema.safeParse(id).success) return { success: false, error: "Invalid artist ID" }
  const validated = artistDefaultCommissionSchema.safeParse(input)
  if (!validated.success) return { success: false, error: validated.error.issues[0].message }
  const supabase = await createClient()
  const workspaceId = await getCurrentWorkspaceId()

  const { data: updated, error } = await supabase
    .from("artists")
    .update({
      default_commission_type: validated.data?.type ?? null,
      default_commission_value: validated.data?.value ?? null,
      default_commission_mode: validated.data?.mode ?? null,
      default_commission_currency: validated.data?.currency ?? null,
    })
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .select("id")
    .maybeSingle()

  if (error) {
    console.error("Error updating the artist default commission:", error)
    return { success: false, error: "Unable to save the default commission. Please try again." }
  }
  if (!updated) return { success: false, error: "Artist not found" }

  revalidatePath(`/dashboard/artists/${id}`)
  return { success: true }
}
