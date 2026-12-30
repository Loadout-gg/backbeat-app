import { safeInviteReturnPath } from "@/lib/team"

/**
 * Tab-scoped memory of the invite a visitor came from, so sign-in and the sign-up code step
 * return to it instead of the dashboard or onboarding. Only an exact invite path is kept, it is
 * read once, and it never leaves the browser (it is not put in the confirmation email).
 */
export const inviteReturnKey = "backbeat.invite-return"

export function rememberInviteReturn(next: unknown): void {
  const path = safeInviteReturnPath(next)
  if (!path || typeof window === "undefined") return
  try { sessionStorage.setItem(inviteReturnKey, path) } catch { /* Without storage the visitor reopens the link. */ }
}

export function takeInviteReturn(): string | null {
  if (typeof window === "undefined") return null
  try {
    const path = safeInviteReturnPath(sessionStorage.getItem(inviteReturnKey))
    sessionStorage.removeItem(inviteReturnKey)
    return path
  } catch { return null }
}
