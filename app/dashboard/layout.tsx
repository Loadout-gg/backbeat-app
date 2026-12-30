import type React from "react"
import { DashboardShell } from "@/components/dashboard/dashboard-shell"
import { EndedAccess } from "@/components/dashboard/ended-access"
import { getCurrentUser } from "@/lib/actions/workspace"
import { getWorkspaceAccess } from "@/lib/actions/workspace-access"
import { redirect } from "next/navigation"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const userData = await getCurrentUser()

  if (!userData) {
    redirect("/auth/login")
  }

  // F4 slice 1: a deactivated member sees the ended-access screen, not a thrown error. The
  // workspace pages are not rendered (their reads would return nothing under RLS anyway).
  if ((await getWorkspaceAccess()) === "ended") {
    return <EndedAccess />
  }

  const { profile } = userData

  return (
    <DashboardShell userName={profile?.full_name || "User"} avatarUrl={profile?.avatar_url}>
      {children}
    </DashboardShell>
  )
}
