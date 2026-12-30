"use server"

import { createClient } from "@/lib/supabase/server"
import { WORKSPACE_UNAVAILABLE_MESSAGE } from "@/lib/workspace-unavailable"
import { redirect } from "next/navigation"

export async function updateProfile(fullName: string) {
  // Same bounds as the workspace name: 1–200 characters, no control characters.
  if (typeof fullName !== "string" || !fullName.trim() || [...fullName.trim()].length > 200 || /[\u0000-\u001f\u007f]/.test(fullName)) {
    throw new Error("Full name must be 1–200 characters without control characters.")
  }
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    throw new Error("Not authenticated")
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ full_name: fullName.trim() })
    .eq("id", user.id)
    .select("id")

  if (error) {
    throw new Error(error.message)
  }
  // No provider error is not proof of a write: require the actor's own row back.
  if (!Array.isArray(data) || data.length !== 1 || data[0]?.id !== user.id) {
    throw new Error("Unable to save your name. Please try again.")
  }

  return { success: true }
}

export async function createWorkspace(name: string) {
  if (typeof name !== "string" || !name.trim() || [...name.trim()].length > 200 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error("Workspace name must be 1–200 characters without control characters.")
  }
  const supabase = await createClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    throw new Error("Not authenticated")
  }

  try {
    const { data: workspaceId, error } = await supabase.rpc("backbeat_bootstrap_workspace", {
      workspace_name: name.trim(),
    })
    if (error || typeof workspaceId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)) {
      throw new Error("Unable to create workspace. Please try again.")
    }

    return { success: true, workspaceId }
  } catch {
    throw new Error("Unable to create workspace. Please try again.")
  }
}

export async function getCurrentUser() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return null
  }

  // Get profile
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single()

  // Get onboarding status
  const { data: onboardingStatus, error: onboardingError } = await supabase
    .from("onboarding_status")
    .select("*, workspaces(*)")
    .eq("user_id", user.id)
    .single()

  // Review WORKSPACE-01 (Alberto, 2026-12-11): a failed read is not "no workspace". Only PGRST116
  // (no row) is first-time setup; any other error is reported so onboarding offers only Retry.
  const onboardingStatusUnavailable = Boolean(onboardingError) && onboardingError?.code !== "PGRST116"

  return {
    user,
    profile,
    onboardingStatus: onboardingStatusUnavailable ? null : onboardingStatus,
    onboardingStatusUnavailable,
    workspace: onboardingStatusUnavailable ? null : onboardingStatus?.workspaces ?? null,
  }
}

/**
 * Review SHELL-01: only a confirmed sign-out reports success; the caller then clears browser
 * drafts and navigates to login, so the cleanup always precedes the navigation. A provider error
 * returns fixed copy (the session is still open, so the page stays where it is); a thrown
 * failure rejects.
 */
export async function signOut(): Promise<{ success: true } | { success: false; error: string }> {
  const supabase = await createClient()
  const { error } = await supabase.auth.signOut()
  if (error) {
    return { success: false, error: "Unable to sign out. Please try again." }
  }
  return { success: true }
}

/**
 * The selected workspace of the signed-in user, after an active-membership check.
 * Review WORKSPACE-01 (Alberto, 2026-12-11): a failed status read is not "no workspace". It
 * rejects with fixed copy, so a page shows its own unavailable state with Retry on the same URL
 * and a server action leaves the form in place. Only a status that is truly absent (no row,
 * PGRST116, or no selection) goes to onboarding.
 * F50 (b) (Alberto, 2026-12-23): a failed membership read rejects with the same fixed copy. Only a
 * read that found no active membership is a refusal. Neither case returns a workspace.
 */
export async function getCurrentWorkspaceId(): Promise<string> {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    throw new Error("Not authenticated")
  }

  const { data: onboardingStatus, error } = await supabase
    .from("onboarding_status")
    .select("workspace_id")
    .eq("user_id", user.id)
    .single()

  if (error && error.code !== "PGRST116") {
    // SQLSTATE only: the provider message is never logged or returned.
    console.error("Error loading onboarding status", { code: error.code ?? "unknown" })
    throw new Error(WORKSPACE_UNAVAILABLE_MESSAGE)
  }
  if (error || !onboardingStatus?.workspace_id) {
    redirect("/onboarding")
  }

  const { data: membership, error: membershipError } = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("workspace_id", onboardingStatus.workspace_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .single()

  if (membershipError && membershipError.code !== "PGRST116") {
    // SQLSTATE only: the provider message is never logged or returned.
    console.error("Error loading workspace membership", { code: membershipError.code ?? "unknown" })
    throw new Error(WORKSPACE_UNAVAILABLE_MESSAGE)
  }
  if (membershipError || !membership) {
    throw new Error("No active workspace membership")
  }

  return onboardingStatus.workspace_id
}
