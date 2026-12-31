import { createClient } from "@/lib/supabase/client"

export type SignOutResult = { success: true } | { success: false; error: string }

/**
 * The only way out (F53; Alberto, 2026-12-30), shared by the account menu and the ended-access
 * screen. It runs in the browser: a server action that clears the session cookies makes Next.js
 * add a redrawn page to its response, which Firefox aborts when the caller leaves with a full load.
 *
 * Call it on click only. The client is created here, never on render: once it exists it refreshes
 * the session on its own, in parallel with the server.
 *
 * Review SHELL-01: only a confirmed sign-out reports success; the caller then clears payment drafts
 * and loads login, in that order. A provider error returns fixed copy; a thrown failure rejects.
 * The SDK also announces the sign-out to this browser's other tabs, where an open booking clears
 * its own payment drafts (useBookingPaymentsState).
 */
export async function signOut(): Promise<SignOutResult> {
  const { error } = await createClient().auth.signOut()
  if (error) return { success: false, error: "Unable to sign out. Please try again." }
  return { success: true }
}
