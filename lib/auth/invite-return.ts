import { safeInviteReturnPath } from "@/lib/team"

/**
 * Tab-scoped memory of the invite a visitor came from, so sign-in and the sign-up code step
 * return to it instead of the dashboard or onboarding. Only an exact invite path is kept, it is
 * read once, and it is never put in the confirmation email.
 *
 * F52: the "next" of the auth page being shown decides. Navigations inside the sign-in/sign-up
 * flow carry it (`withInviteReturn`), so a page opened without a valid one is a fresh entry and
 * forgets an invite abandoned earlier in the same tab.
 */
export const inviteReturnKey = "backbeat.invite-return"

function forgetInviteReturn(): void {
  try { sessionStorage.removeItem(inviteReturnKey) } catch { /* Unreadable storage yields no invite. */ }
}

/** Keeps the invite path of `next`; anything else clears the one kept before. */
export function rememberInviteReturn(next: unknown): void {
  if (typeof window === "undefined") return
  const path = safeInviteReturnPath(next)
  if (!path) { forgetInviteReturn(); return }
  // Without storage the visitor reopens the link; an older invite must not stay in its place.
  try { sessionStorage.setItem(inviteReturnKey, path) } catch { forgetInviteReturn() }
}

export function takeInviteReturn(): string | null {
  if (typeof window === "undefined") return null
  try {
    const path = safeInviteReturnPath(sessionStorage.getItem(inviteReturnKey))
    sessionStorage.removeItem(inviteReturnKey)
    return path
  } catch { return null }
}

/** An auth page path that carries the invite path as "next"; unchanged when there is no valid one. */
export function withInviteReturn(authPath: string, next: unknown): string {
  const path = safeInviteReturnPath(next)
  return path ? `${authPath}?next=${encodeURIComponent(path)}` : authPath
}
