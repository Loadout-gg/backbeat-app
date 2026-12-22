/**
 * F4 slice 1, workspace invitations and member activation (ARCH-20261219-workspace-invitations
 * r02, migration 017). Pure values shared by server actions, the proxy and the UI. No secrets.
 */

/** QS12 option A, with Alberto's neutral reactivation refusal (2026-12-21, Simone's wording). */
export const TEAM_COPY = {
  loggedOut: "Sign in or create an account to accept this invitation.",
  refusal: "This invitation is not valid. Ask for a new one.",
  endedAccess: "Your access to this workspace has ended. Contact the workspace owner.",
  otherWorkspace: "This account already belongs to another workspace.",
  // Never says why: the Master must not learn that the person is active in another workspace.
  // The one message of every refused reactivation, whatever the cause.
  reactivationRefused: "This person can't be reactivated.",
  invitesUnavailable: "Invitations are not available",
  teamUnavailable: "Team management is not available.",
  notAllowed: "Only the workspace owner can manage the team.",
  stateChanged: "The team changed in the meantime. Refresh and try again.",
  invalidEmail: "Enter a valid email address.",
  failed: "Unable to save the change. Please try again.",
  acceptFailed: "Unable to accept the invitation. Please try again.",
  linkShownOnce: "Copy this link now and send it to the person you invited. It is shown only once.",
} as const

/** SQLSTATEs raised by migration 017. */
export const TEAM_SQLSTATE = {
  inviteNotValid: "BB070",
  otherWorkspace: "BB071",
  notAllowed: "BB072",
  notReactivatable: "BB073",
  stateChanged: "BB074",
} as const

export const TEAM_ASSIGNABLE_ROLES = ["admin", "member"] as const
export type TeamAssignableRole = (typeof TEAM_ASSIGNABLE_ROLES)[number]

export type TeamMember = {
  userId: string
  displayName: string | null
  /** null for a member who is not active (name and status only). */
  role: "master" | "admin" | "member" | null
  status: "active" | "inactive" | "pending"
  /** Master only, active members only. */
  email: string | null
}
export type TeamInvite = { id: string; email: string; status: "pending" | "expired"; expiresAt: string }
export type Team = {
  currentUserId: string
  isMaster: boolean
  invitesEnabled: boolean
  members: TeamMember[]
  /** Master only, and only while invitations are switched on. */
  invites: TeamInvite[]
}

/** Server flag, default off. Gates invite create/revoke/accept, /invite and onboarding Join only. */
export function teamInvitesEnabled(): boolean {
  return process.env.TEAM_INVITES_ENABLED === "true"
}

/** 32 random bytes as base64url: 43 characters. Mirrors the pattern checked by migration 017. */
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const INVITE_PATH_PATTERN = /^\/invite\/[A-Za-z0-9_-]{43}$/

export function invitePath(token: string): string {
  return `/invite/${token}`
}

/**
 * The only return target sign-in and sign-up accept: an exact invite path. Anything else (another
 * page, another origin, extra query) is dropped, so "next" cannot become an open redirect.
 */
export function safeInviteReturnPath(next: unknown): string | null {
  return typeof next === "string" && INVITE_PATH_PATTERN.test(next) ? next : null
}

export function normalizeInviteEmail(value: unknown): string | null {
  if (typeof value !== "string") return null
  const email = value.trim().toLowerCase()
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\u0000-\u001f\u007f]/.test(value)) return null
  return email
}

export function teamRoleLabel(role: TeamMember["role"]): string {
  return role === "master" ? "Owner" : role === "admin" ? "Admin" : role === "member" ? "Member" : "—"
}

export function teamStatusLabel(status: TeamMember["status"] | TeamInvite["status"]): string {
  return status === "active" ? "Active" : status === "inactive" ? "Deactivated" : status === "expired" ? "Expired" : "Pending"
}
