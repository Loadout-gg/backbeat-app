"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { SupportLink } from "@/components/support-link"
import { acceptInvite } from "@/lib/actions/team"
import { TEAM_COPY } from "@/lib/team"

/**
 * Signed-in step of /invite/<token>. Acceptance is an explicit action (never a side effect of
 * opening the link). A refusal ends the flow with the fixed copy and the support link; any other
 * failure keeps the button for a retry.
 */
export function AcceptInvite({ token }: { token: string }) {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)

  async function accept() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await acceptInvite(token)
      if (result.success) {
        // A full navigation: the proxy reads the new workspace selection.
        window.location.assign(new URL("/dashboard", window.location.origin).href)
        return
      }
      setError(result.error)
      setRefused(result.refused)
    } catch {
      setError(TEAM_COPY.acceptFailed)
    }
    lock.current = false
    setBusy(false)
  }

  if (refused && error) {
    return (
      <>
        <p role="alert" className="text-sm">{error}</p>
        <SupportLink />
      </>
    )
  }
  return (
    <>
      <p className="text-sm">You have been invited to join a workspace on Backbeat.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button onClick={accept} disabled={busy}>{busy ? "Accepting..." : "Accept invitation"}</Button>
    </>
  )
}
