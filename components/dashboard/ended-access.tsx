"use client"

import { useState } from "react"
import { BackbeatLogoFull } from "@/components/backbeat-logo"
import { Button } from "@/components/ui/button"
import { SupportLink } from "@/components/support-link"
import { signOut } from "@/lib/actions/workspace"
import { invalidatePaymentDraftsOnLogout } from "@/lib/payment-draft-storage"
import { TEAM_COPY } from "@/lib/team"

/**
 * F4 slice 1 (r02 §5.4, D8-A): shown instead of the workspace when the selected membership is
 * no longer active. The session is not ended by deactivation, so the person can sign out here.
 * OA1 (Alberto, 2026-12-21): such a person still cannot create a workspace; support link shown.
 */
export function EndedAccess() {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function leave() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await signOut()
      if (result.success) {
        // Same order as the header: drafts are cleared before the navigation starts.
        invalidatePaymentDraftsOnLogout()
        window.location.assign(new URL("/auth/login", window.location.origin).href)
        return
      }
      setError(result.error)
    } catch {
      setError("Unable to sign out. Please try again.")
    }
    setBusy(false)
  }

  return (
    <main className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6 text-center">
        <div className="flex justify-center"><BackbeatLogoFull /></div>
        <h1 className="text-2xl font-semibold">Access ended</h1>
        <p role="alert" className="text-sm">{TEAM_COPY.endedAccess}</p>
        <SupportLink />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button variant="outline" onClick={leave} disabled={busy}>{busy ? "Signing out..." : "Sign out"}</Button>
      </div>
    </main>
  )
}
