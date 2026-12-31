"use server"

import { createHash, randomBytes } from "node:crypto"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { getCurrentWorkspaceId } from "./workspace"
import {
  INVITE_TOKEN_PATTERN,
  TEAM_ASSIGNABLE_ROLES,
  TEAM_COPY,
  TEAM_SQLSTATE,
  normalizeInviteEmail,
  teamInvitesEnabled,
  type Team,
  type TeamInvite,
  type TeamMember,
} from "@/lib/team"

/**
 * F4 slice 1 (migration 017). Every membership and invitation write goes through a database
 * function whose actor is auth.uid(); this module never writes workspace_members and uses no
 * privileged client. Fixed copy only: provider messages are never returned, and only the
 * SQLSTATE is logged (never an email or a token).
 */

const idSchema = z.guid()
const TEAM_LIST_PAGE_SIZE = 500
// 100,000 rows at full pages; more pages only when the server returns short pages.
const TEAM_LIST_MAX_PAGES = 200
type Result = { success: true } | { success: false; error: string }

function teamError(code: string | undefined, fallback: string): string {
  if (code === TEAM_SQLSTATE.notAllowed) return TEAM_COPY.notAllowed
  if (code === TEAM_SQLSTATE.notReactivatable) return TEAM_COPY.reactivationRefused
  if (code === TEAM_SQLSTATE.stateChanged) return TEAM_COPY.stateChanged
  return fallback
}

/**
 * ONE result for every refused reactivation (Alberto's review of 017 at d6a05a1): 017 raises
 * BB073 whatever the cause, and the other refusal codes are mapped to the same copy so the
 * causes stay indistinguishable through this action whatever the database returns. An outage is
 * not a refusal and stays the retryable failure.
 */
const REACTIVATION_REFUSED: Result = { success: false, error: TEAM_COPY.reactivationRefused }
const REACTIVATION_REFUSAL_CODES: readonly string[] = [
  TEAM_SQLSTATE.notReactivatable, TEAM_SQLSTATE.notAllowed, TEAM_SQLSTATE.stateChanged,
]

/** Team list of the current workspace, or null when it cannot be read (017 not applied, read failed). */
export async function getTeam(): Promise<Team | null> {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error("Not authenticated")
  const workspaceId = await getCurrentWorkspaceId()

  // The list is read in pages with an exact count and a total order (member rows are unique by
  // user_id, invite rows by invitation_id). PostgREST caps a response at its configured row limit
  // without an error, so a single read could be silently truncated: the team is returned only
  // when every counted row was received exactly once; otherwise it is unavailable.
  const rows: unknown[] = []
  const seen = new Set<string>()
  let total: number | null = null
  for (let page = 0; total === null || rows.length < total; page++) {
    if (page >= TEAM_LIST_MAX_PAGES) {
      console.error("Error loading the team", { code: "incomplete" })
      return null
    }
    const { data, error, count } = await supabase
      .rpc("backbeat_workspace_team_list", { p_workspace_id: workspaceId }, { count: "exact" })
      .order("kind", { ascending: false })
      .order("user_id", { ascending: true })
      .order("invitation_id", { ascending: true })
      .range(rows.length, rows.length + TEAM_LIST_PAGE_SIZE - 1)
    // A count that moves between pages means the list changed while it was read.
    if (error || !Array.isArray(data) || typeof count !== "number" || (total !== null && count !== total)) {
      console.error("Error loading the team", { code: error?.code ?? "incomplete" })
      return null
    }
    total = count
    // The server may return fewer rows than asked (its own limit): the next page starts after
    // what was received. No row before the count is reached, or more than counted: incomplete.
    if ((data.length === 0 && rows.length < total) || rows.length + data.length > total) {
      console.error("Error loading the team", { code: "incomplete" })
      return null
    }
    for (const row of data as unknown[]) {
      const r = row as Record<string, unknown> | null
      const key = `${String(r?.kind)}:${String(r?.user_id ?? r?.invitation_id)}`
      if (seen.has(key)) {
        console.error("Error loading the team", { code: "incomplete" })
        return null
      }
      seen.add(key)
      rows.push(row)
    }
  }
  const invitesEnabled = teamInvitesEnabled()
  const members: TeamMember[] = []
  const invites: TeamInvite[] = []
  for (const row of rows) {
    const r = row as Record<string, unknown> | null
    if (!r) return null
    const text = (value: unknown) => (typeof value === "string" ? value : null)
    if (r.kind === "member") {
      const status = r.status
      const role = r.role ?? null
      if (!idSchema.safeParse(r.user_id).success || (status !== "active" && status !== "inactive" && status !== "pending")
        || (role !== null && role !== "master" && role !== "admin" && role !== "member")) return null
      // Explicit projection. A member who is not active is name and status only.
      members.push({
        userId: r.user_id as string,
        displayName: text(r.display_name),
        role: status === "active" ? role : null,
        status,
        email: status === "active" ? text(r.email) : null,
      })
    } else if (r.kind === "invite") {
      const status = r.status
      if (!idSchema.safeParse(r.invitation_id).success || typeof r.email !== "string" || typeof r.expires_at !== "string"
        || (status !== "pending" && status !== "expired")) return null
      if (invitesEnabled) invites.push({ id: r.invitation_id as string, email: r.email, status, expiresAt: r.expires_at })
    } else {
      return null
    }
  }
  const self = members.find((member) => member.userId === user.id)
  // An active member always finds its own row: no row means no access to this list.
  if (!self) return null
  // Display order (the paging order is by id): active first, then by name; invitations by expiry.
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  members.sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active")
    || Number(a.displayName === null) - Number(b.displayName === null)
    || byText(a.displayName ?? "", b.displayName ?? "") || byText(a.userId, b.userId))
  invites.sort((a, b) => byText(a.expiresAt, b.expiresAt) || byText(a.id, b.id))
  return { currentUserId: user.id, isMaster: self.role === "master" && self.status === "active", invitesEnabled, members, invites }
}

/**
 * Creates an invitation for one email and returns the raw token ONCE. The token is generated
 * here, only its sha256 is sent to the database, and it is neither stored nor logged.
 */
export async function createInvite(email: string): Promise<{ success: true; token: string } | { success: false; error: string }> {
  if (!teamInvitesEnabled()) return { success: false, error: TEAM_COPY.invitesUnavailable }
  const normalized = normalizeInviteEmail(email)
  if (!normalized) return { success: false, error: TEAM_COPY.invalidEmail }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  const workspaceId = await getCurrentWorkspaceId()

  const token = randomBytes(32).toString("base64url")
  const { data, error } = await supabase.rpc("backbeat_invite_create", {
    p_workspace_id: workspaceId,
    p_email: normalized,
    p_token_hash: createHash("sha256").update(token, "utf8").digest("hex"),
  })
  if (error || !idSchema.safeParse(data).success) {
    console.error("Error creating an invitation", { code: error?.code ?? "unknown" })
    return { success: false, error: teamError(error?.code, TEAM_COPY.failed) }
  }
  revalidatePath("/dashboard/settings")
  return { success: true, token }
}

export async function revokeInvite(invitationId: string): Promise<Result> {
  if (!teamInvitesEnabled()) return { success: false, error: TEAM_COPY.invitesUnavailable }
  if (!idSchema.safeParse(invitationId).success) return { success: false, error: TEAM_COPY.stateChanged }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  const { error } = await supabase.rpc("backbeat_invite_revoke", { p_invitation_id: invitationId })
  if (error) {
    console.error("Error revoking an invitation", { code: error.code ?? "unknown" })
    return { success: false, error: teamError(error.code, TEAM_COPY.failed) }
  }
  revalidatePath("/dashboard/settings")
  return { success: true }
}

/** Deactivate or reactivate a member. Not gated by the invitations flag (r02 §5.6, Q6). */
export async function setMemberStatus(userId: string, status: "active" | "inactive"): Promise<Result> {
  if (status !== "active" && status !== "inactive") return { success: false, error: TEAM_COPY.stateChanged }
  if (!idSchema.safeParse(userId).success) {
    return status === "active" ? REACTIVATION_REFUSED : { success: false, error: TEAM_COPY.stateChanged }
  }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  const workspaceId = await getCurrentWorkspaceId()
  const { error } = await supabase.rpc("backbeat_member_set_status", {
    p_workspace_id: workspaceId, p_user_id: userId, p_status: status,
  })
  if (error) {
    console.error("Error changing a member status", { code: error.code ?? "unknown" })
    if (status === "active" && REACTIVATION_REFUSAL_CODES.includes(error.code ?? "")) return REACTIVATION_REFUSED
    return { success: false, error: teamError(error.code, TEAM_COPY.failed) }
  }
  revalidatePath("/dashboard", "layout")
  return { success: true }
}

/** member <-> admin. master is never sent: the database refuses it as well. */
export async function setMemberRole(userId: string, role: string): Promise<Result> {
  if (!idSchema.safeParse(userId).success) return { success: false, error: TEAM_COPY.stateChanged }
  if (!(TEAM_ASSIGNABLE_ROLES as readonly string[]).includes(role)) return { success: false, error: TEAM_COPY.notAllowed }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  const workspaceId = await getCurrentWorkspaceId()
  const { error } = await supabase.rpc("backbeat_member_set_role", {
    p_workspace_id: workspaceId, p_user_id: userId, p_role: role,
  })
  if (error) {
    console.error("Error changing a member role", { code: error.code ?? "unknown" })
    return { success: false, error: teamError(error.code, TEAM_COPY.failed) }
  }
  revalidatePath("/dashboard", "layout")
  return { success: true }
}

type AcceptResult = { success: true } | { success: false; error: string; refused: boolean }

function acceptFailure(code: string | undefined): AcceptResult {
  if (code === TEAM_SQLSTATE.otherWorkspace) return { success: false, error: TEAM_COPY.otherWorkspace, refused: true }
  // One message for unknown, expired, used, revoked and wrong-email invitations.
  if (code === TEAM_SQLSTATE.inviteNotValid) return { success: false, error: TEAM_COPY.refusal, refused: true }
  return { success: false, error: TEAM_COPY.acceptFailed, refused: false }
}

/** Accept by link. Requires a signed-in user; the database checks the confirmed email. */
export async function acceptInvite(token: string): Promise<AcceptResult> {
  if (!teamInvitesEnabled()) return { success: false, error: TEAM_COPY.invitesUnavailable, refused: true }
  if (typeof token !== "string" || !INVITE_TOKEN_PATTERN.test(token)) return acceptFailure(TEAM_SQLSTATE.inviteNotValid)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return acceptFailure(TEAM_SQLSTATE.inviteNotValid)
  const { data, error } = await supabase.rpc("backbeat_invite_accept", { p_token: token })
  if (error || !idSchema.safeParse(data).success) {
    console.error("Error accepting an invitation", { code: error?.code ?? "unknown" })
    return acceptFailure(error?.code)
  }
  // No revalidatePath here (F53): it would add a re-render of this page to the action response, and
  // the caller leaves with a full navigation while that is still arriving. Firefox aborts it and
  // Next.js shows "This page couldn't load". The dashboard is loaded from scratch anyway.
  return { success: true }
}

export type PendingInvite = { id: string; workspaceName: string }

/**
 * Valid invitations for the signed-in user's confirmed email (onboarding "Join <workspace>",
 * QS13). Empty when invitations are off. `unavailable` when the read failed: onboarding then
 * says so instead of pretending there is none.
 */
export async function getPendingInvitesForMe(): Promise<{ invites: PendingInvite[]; unavailable: boolean }> {
  if (!teamInvitesEnabled()) return { invites: [], unavailable: false }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { invites: [], unavailable: false }
  const { data: rows, error } = await supabase.rpc("backbeat_invite_pending_for_me")
  if (error || !Array.isArray(rows)) {
    console.error("Error loading pending invitations", { code: error?.code ?? "unknown" })
    return { invites: [], unavailable: true }
  }
  const invites: PendingInvite[] = []
  for (const row of rows as unknown[]) {
    const r = row as { invitation_id?: unknown; workspace_name?: unknown } | null
    if (!r || !idSchema.safeParse(r.invitation_id).success || typeof r.workspace_name !== "string") {
      return { invites: [], unavailable: true }
    }
    invites.push({ id: r.invitation_id as string, workspaceName: r.workspace_name })
  }
  return { invites, unavailable: false }
}

/** Onboarding "Join": accept without the link (Alberto, 2026-12-21); same database checks. */
export async function joinPendingInvite(invitationId: string): Promise<AcceptResult> {
  if (!teamInvitesEnabled()) return { success: false, error: TEAM_COPY.invitesUnavailable, refused: true }
  if (!idSchema.safeParse(invitationId).success) return acceptFailure(TEAM_SQLSTATE.inviteNotValid)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return acceptFailure(TEAM_SQLSTATE.inviteNotValid)
  const { data, error } = await supabase.rpc("backbeat_invite_accept_pending", { p_invitation_id: invitationId })
  if (error || !idSchema.safeParse(data).success) {
    console.error("Error joining a workspace", { code: error?.code ?? "unknown" })
    return acceptFailure(error?.code)
  }
  revalidatePath("/", "layout")
  return { success: true }
}
