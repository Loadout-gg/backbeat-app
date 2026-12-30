"use server"

import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getCurrentWorkspaceId } from "./workspace"
import { getTeam } from "./team"
import { formerReferenteByBooking, formerReferenteName, type ReferenteClearing } from "@/lib/referente"

/**
 * "Previously: <name>" (F4 slice 1, r02 K1, Simone's display choice): the referente an open,
 * unassigned booking lost when that member was deactivated. No database change: the person is
 * read from the append-only referente_audit of migration 011 (active members of the workspace),
 * the name from the team list of migration 017 (name only for a member who is not active).
 *
 * Pass ONLY bookings that are open and unassigned now: for those the newest audit row that
 * emptied the slot is the newest row of the booking. Returns booking id -> name. Any failed,
 * incomplete or unavailable read (017 not applied included) returns no entry: the label is
 * simply absent, never a guessed name.
 */

const idSchema = z.guid()
const PAGE_SIZE = 500
const MAX_PAGES = 200

function parseRow(row: unknown): ReferenteClearing | null {
  const r = row as { subject_id?: unknown; seq?: unknown; from_user_id?: unknown; reason?: unknown } | null
  if (!r || !idSchema.safeParse(r.subject_id).success || typeof r.seq !== "number" || !Number.isSafeInteger(r.seq)
    || typeof r.reason !== "string" || (r.from_user_id !== null && !idSchema.safeParse(r.from_user_id).success)) return null
  return { bookingId: r.subject_id as string, seq: r.seq, fromUserId: r.from_user_id as string | null, reason: r.reason }
}

export async function getFormerReferenteNames(bookingIds: string[]): Promise<Record<string, string>> {
  if (!Array.isArray(bookingIds)) return {}
  const wanted = new Set(bookingIds.filter((id) => idSchema.safeParse(id).success))
  if (wanted.size === 0) return {}

  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error("Not authenticated")
  const workspaceId = await getCurrentWorkspaceId()

  const unavailable = (code: string | undefined) => {
    console.error("Error loading former referenti", { code: code ?? "incomplete" })
    return {}
  }
  const clearings = () => supabase
    .from("referente_audit")
    .select("subject_id, seq, from_user_id, reason", { count: "exact" })
    .eq("workspace_id", workspaceId)
    .eq("subject_kind", "booking")
    .is("to_user_id", null)

  const rows: ReferenteClearing[] = []
  if (wanted.size === 1) {
    const [bookingId] = wanted
    const { data, error } = await clearings().eq("subject_id", bookingId).order("seq", { ascending: false }).range(0, 0)
    if (error || !Array.isArray(data)) return unavailable(error?.code)
    for (const row of data as unknown[]) {
      const parsed = parseRow(row)
      if (!parsed) return unavailable("malformed")
      rows.push(parsed)
    }
  } else {
    // Whole workspace in pages with an exact count (a capped response is not an error): the map is
    // used only when every counted row was received.
    let total: number | null = null
    for (let page = 0; total === null || rows.length < total; page++) {
      if (page >= MAX_PAGES) return unavailable("incomplete")
      const { data, error, count } = await clearings()
        .order("seq", { ascending: false })
        .range(rows.length, rows.length + PAGE_SIZE - 1)
      if (error || !Array.isArray(data) || typeof count !== "number" || (total !== null && count !== total)) {
        return unavailable(error?.code)
      }
      total = count
      if ((data.length === 0 && rows.length < total) || rows.length + data.length > total) return unavailable("incomplete")
      for (const row of data as unknown[]) {
        const parsed = parseRow(row)
        if (!parsed) return unavailable("malformed")
        rows.push(parsed)
      }
    }
    if (new Set(rows.map((row) => row.seq)).size !== rows.length) return unavailable("incomplete")
  }

  const former = formerReferenteByBooking(rows)
  const hits = [...former].filter(([bookingId]) => wanted.has(bookingId))
  if (hits.length === 0) return {}
  // Names of members who are not active come from the 017 team list only.
  const team = await getTeam()
  if (!team) return {}
  const names: Record<string, string> = {}
  for (const [bookingId, userId] of hits) names[bookingId] = formerReferenteName(userId, team.members)
  return names
}
