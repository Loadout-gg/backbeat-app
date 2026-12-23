"use client"

import { useRef, useState, type ReactNode } from "react"
import { ChevronDown, LogOut } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { unstable_rethrow } from "next/navigation"
import { signOut } from "@/lib/actions/workspace"
import { invalidatePaymentDraftsOnLogout } from "@/lib/payment-draft-storage"

interface HeaderProps {
  title: string
  userName?: string
  avatarUrl?: string | null
  navigation?: ReactNode
}

export function Header({ title, userName = "User", avatarUrl, navigation }: HeaderProps) {
  const displayName = userName.trim().replace(/\s+/g, " ") || "User"
  const initials = displayName.split(" ").map((name) => name[0]).join("").toUpperCase().slice(0, 2)

  // Review SHELL-01: a failed sign-out is reported here and can be retried; only a confirmed one
  // navigates to login. While it is in flight the session is still open.
  // Payment drafts (Simone, 2026-12-09) are kept until the sign-out is confirmed: a pending or
  // failed request leaves them untouched. On confirmation they are cleared synchronously, before
  // the navigation starts, so none survives for the next user of this browser.
  const [signOutState, setSignOutState] = useState<"idle" | "pending" | "failed">("idle")
  const pendingSignOut = useRef(false)
  const handleSignOut = async () => {
    if (pendingSignOut.current) return
    pendingSignOut.current = true
    setSignOutState("pending")
    try {
      const result = await signOut()
      if (result?.success === true) {
        invalidatePaymentDraftsOnLogout()
        // Stay pending and locked: the page is leaving. A full load also drops the client cache.
        window.location.assign(new URL("/auth/login", window.location.origin).href)
        return
      }
      setSignOutState("failed")
    } catch (error) {
      unstable_rethrow(error)
      setSignOutState("failed")
    }
    pendingSignOut.current = false
  }

  return (
    <header className="flex min-h-16 min-w-0 items-center justify-between gap-3 bg-background">
      <div className="flex min-w-0 items-center gap-2">
        {navigation}
        <p className="truncate text-lg font-medium sm:text-xl">{title}</p>
      </div>
      <div className="flex min-w-0 items-center gap-2">
      {signOutState === "pending" && <p role="status" className="text-sm text-muted-foreground">Signing out…</p>}
      {signOutState === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          Unable to sign out. Please try again.{" "}
          <Button type="button" variant="link" className="h-auto p-0 align-baseline" onClick={() => { void handleSignOut() }}>
            Try again
          </Button>
        </p>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" aria-label={`Account menu for ${displayName}`} className="h-11 min-w-11 shrink-0 gap-2 px-2">
            <Avatar>
              <AvatarImage src={avatarUrl || undefined} alt="" className="object-cover" />
              <AvatarFallback className="text-xs font-medium">{initials}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 truncate text-sm sm:block">{displayName}</span>
            <ChevronDown aria-hidden="true" className="hidden size-4 text-muted-foreground sm:block" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem asChild>
            <a href="/dashboard/settings">Settings</a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => { void handleSignOut() }} disabled={signOutState === "pending"} className="text-destructive">
            <LogOut aria-hidden="true" className="mr-2 size-4" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      </div>
    </header>
  )
}
