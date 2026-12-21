"use server"

import { createClient } from "@/lib/supabase/server"

/**
 * F4 slice 1 (r02 §5.4): whether the signed-in user's SELECTED workspace still admits them.
 * "ended" only when the selection exists and the membership read succeeded without an active
 * row (deactivated; an inactive member cannot read their own row, so "inactive" and "removed"
 * look the same here). A failed read is "unknown": the page keeps its own unavailable state and
 * never shows the ended-access screen for an outage. No selection is left to the proxy.
 */
export async function getWorkspaceAccess(): Promise<"active" | "ended" | "unknown"> {
  try {
    return await readWorkspaceAccess()
  } catch (error) {
    // Next's own control-flow errors (they carry a digest) pass through; anything else is an
    // outage, not an ended access.
    if (typeof error === "object" && error !== null && "digest" in error) throw error
    return "unknown"
  }
}

async function readWorkspaceAccess(): Promise<"active" | "ended" | "unknown"> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return "unknown"
  const { data: onboardingStatus, error } = await supabase
    .from("onboarding_status")
    .select("workspace_id")
    .eq("user_id", user.id)
    .maybeSingle()
  if (error || !onboardingStatus?.workspace_id) return "unknown"
  const { data: membership, error: membershipError } = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("workspace_id", onboardingStatus.workspace_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle()
  if (membershipError) return "unknown"
  return membership ? "active" : "ended"
}
