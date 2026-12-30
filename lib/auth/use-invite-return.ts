"use client"

import { useEffect, useSyncExternalStore } from "react"
import { rememberInviteReturn, withInviteReturn } from "@/lib/auth/invite-return"
import { safeInviteReturnPath } from "@/lib/team"

const subscribe = () => () => {}
const inviteInUrl = () => safeInviteReturnPath(new URLSearchParams(window.location.search).get("next"))

/**
 * Link props for a navigation inside the sign-in/sign-up flow, carrying the invite of the current
 * URL. On a client navigation the router writes the URL while committing, after the first render:
 * the external store is read again after the commit, so the props end on the new page's URL.
 */
export function useInviteReturnLink() {
  const invite = useSyncExternalStore(subscribe, inviteInUrl, () => null)
  // As on the invite page, a URL that carries the token is not prefetched.
  return (authPath: string) => ({ href: withInviteReturn(authPath, invite), prefetch: invite ? false as const : undefined })
}

/** Aligns the remembered invite with the URL of the auth page shown, also when Back restores the page from memory. */
export function useRememberInviteReturn() {
  useEffect(() => {
    const align = () => rememberInviteReturn(inviteInUrl())
    align()
    window.addEventListener("pageshow", align)
    return () => window.removeEventListener("pageshow", align)
  }, [])
}
