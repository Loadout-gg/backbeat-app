"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getCurrentWorkspaceId } from "./workspace"
import {
  REFERENTE_COPY,
  canAssignAnyone,
  isBookingReferenteLocked,
  referenteErrorMessage,
  type ReferenteContext,
  type ReferenteMember,
} from "@/lib/referente"

const idSchema = z.guid()
const referenteSchema = z.guid().nullable()

type Result = { success: boolean; error?: string }

/**
 * Picker context for the current workspace: the actor, whether they use the administrative
 * path (active master/admin), and user_id + full name of its ACTIVE members through
 * backbeat_workspace_member_names (migration 011). Rejects on any failed read.
 */
export async function getReferenteContext(): Promise<ReferenteContext> {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error("Not authenticated")
  const workspaceId = await getCurrentWorkspaceId()

  const { data: membership, error: roleError } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle()
  if (roleError || !membership || typeof membership.role !== "string") {
    throw new Error("Unable to load team members")
  }

  const { data: rows, error: namesError } = await supabase.rpc("backbeat_workspace_member_names", {
    p_workspace_id: workspaceId,
  })
  if (namesError || !Array.isArray(rows)) throw new Error("Unable to load team members")
  const members: ReferenteMember[] = []
  for (const row of rows as unknown[]) {
    const candidate = row as { user_id?: unknown; display_name?: unknown } | null
    if (!candidate || !idSchema.safeParse(candidate.user_id).success
      || (candidate.display_name != null && typeof candidate.display_name !== "string")) {
      throw new Error("Unable to load team members")
    }
    // Explicit projection: only the id and the display name leave the server.
    members.push({ userId: candidate.user_id as string, displayName: (candidate.display_name as string | null) ?? null })
  }

  return { currentUserId: user.id, canAssignAnyone: canAssignAnyone(membership.role), members }
}

type Subject = { table: "artists" | "bookings"; id: string }

/**
 * Compare-and-set of one referente slot: the write applies only while the slot still holds the
 * value the user saw. The database trigger enforces the role rule for every writer; the
 * pre-check here only gives a clear message without a round trip.
 */
async function assignReferente(subject: Subject, referenteUserId: string | null, expected: string | null): Promise<Result> {
  const notFound = subject.table === "artists" ? REFERENTE_COPY.artistNotFound : REFERENTE_COPY.bookingNotFound
  if (!idSchema.safeParse(subject.id).success) return { success: false, error: notFound }
  if (!referenteSchema.safeParse(referenteUserId).success || !referenteSchema.safeParse(expected).success) {
    return { success: false, error: REFERENTE_COPY.invalid }
  }
  if (referenteUserId === expected) return { success: true }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  const workspaceId = await getCurrentWorkspaceId()

  const { data: membership, error: roleError } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle()
  if (roleError || !membership) {
    console.error("Error reading the actor role:", roleError)
    return { success: false, error: REFERENTE_COPY.failed }
  }
  if (!canAssignAnyone(membership.role)) {
    const selfAssign = expected === null && referenteUserId === user.id
    const selfRemove = expected === user.id && referenteUserId === null
    if (!selfAssign && !selfRemove) {
      return { success: false, error: expected !== null && referenteUserId === user.id ? REFERENTE_COPY.slotTaken : REFERENTE_COPY.notAllowed }
    }
  }

  const update = supabase
    .from(subject.table)
    .update({ referente_user_id: referenteUserId })
    .eq("id", subject.id)
    .eq("workspace_id", workspaceId)
  const { data: changed, error } = await (expected === null
    ? update.is("referente_user_id", null)
    : update.eq("referente_user_id", expected))
    .select("id")
    .maybeSingle()

  if (error) {
    console.error("Error saving the referente:", error)
    return { success: false, error: referenteErrorMessage(error.code) ?? REFERENTE_COPY.failed }
  }
  if (!changed) {
    // Zero rows: a slot changed meanwhile, a locked booking, or a missing/out-of-workspace row.
    const { data: current, error: readError } = await supabase
      .from(subject.table)
      .select(subject.table === "bookings" ? "id,referente_user_id,status" : "id,referente_user_id")
      .eq("id", subject.id)
      .eq("workspace_id", workspaceId)
      .maybeSingle()
    if (readError) {
      console.error("Error reading the referente after a conflict:", readError)
      return { success: false, error: REFERENTE_COPY.failed }
    }
    if (!current) return { success: false, error: notFound }
    return { success: false, error: REFERENTE_COPY.changedElsewhere }
  }

  revalidatePath("/dashboard/artists")
  revalidatePath("/dashboard/bookings")
  revalidatePath(`/dashboard/${subject.table}/${subject.id}`)
  return { success: true }
}

/** Artist referente. A change affects bookings created afterwards only. */
export async function assignArtistReferente(artistId: string, referenteUserId: string | null, expected: string | null): Promise<Result> {
  return assignReferente({ table: "artists", id: artistId }, referenteUserId, expected)
}

/** Booking referente. Completed and cancelled bookings are locked (BB025). */
export async function assignBookingReferente(
  bookingId: string,
  referenteUserId: string | null,
  expected: string | null,
  status?: string,
): Promise<Result> {
  if (status !== undefined && isBookingReferenteLocked(status)) return { success: false, error: REFERENTE_COPY.bookingLocked }
  return assignReferente({ table: "bookings", id: bookingId }, referenteUserId, expected)
}
