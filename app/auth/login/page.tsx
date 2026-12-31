"use client"

import type React from "react"

import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { BackbeatLogoFull } from "@/components/backbeat-logo"
import { pendingSignupKey, readPendingSignup } from "@/lib/auth/pending-signup"
import { takeInviteReturn } from "@/lib/auth/invite-return"
import { useInviteReturnLink, useRememberInviteReturn } from "@/lib/auth/use-invite-return"

const unconfirmedEmailMessage = "Confirm your email before logging in."

// Confirmation reads its email from the tab draft: keep a draft for this address, otherwise hand off the email alone.
// Done before the link renders, so a new-tab open (no click handler) sees the same draft.
function handOffConfirmationEmail(email: string) {
  if (readPendingSignup()?.email.toLowerCase() === email.toLowerCase()) return
  try { sessionStorage.setItem(pendingSignupKey, JSON.stringify({ email, firstName: "", lastName: "" })) }
  catch {
    // Without the handoff, confirmation must ask for the address instead of resuming another one.
    try { sessionStorage.removeItem(pendingSignupKey) } catch { /* Unreadable storage yields no draft. */ }
  }
}

export default function LoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const router = useRouter()
  // F4: a visitor sent here from /invite/<token> returns to that invite after signing in. F52: any
  // other visit forgets an earlier invite, and the links below carry the current one.
  useRememberInviteReturn()
  const inviteReturnLink = useInviteReturnLink()

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    const supabase = createClient()
    setIsLoading(true)
    setError(null)

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (error) throw error
      router.refresh()
      // Small delay to ensure session cookies are set before navigation
      const inviteReturn = takeInviteReturn()
      setTimeout(() => {
        router.push(inviteReturn ?? "/dashboard")
      }, 100)
    } catch (error: unknown) {
      // Fixed copy only: provider messages are never rendered.
      const failure = error as { code?: string; status?: number }
      if (failure?.code === "email_not_confirmed") handOffConfirmationEmail(email.trim())
      setError(failure?.code === "invalid_credentials"
        ? "Email or password is incorrect."
        : failure?.status === 429
          ? "Too many attempts. Please wait, then try again."
          : failure?.code === "email_not_confirmed"
            ? unconfirmedEmailMessage
            : "Could not log in. Check your connection and try again.")
    } finally {
      setIsLoading(false)
    }
  }

  // F42: on short viewports (phone landscape) tighter spacing keeps the links below the form in view.
  return (
    <main className="flex min-h-svh w-full items-center justify-center p-6 md:p-10 [@media(max-height:540px)]:py-2">
      <div className="w-full max-w-sm">
        <div className="flex flex-col gap-6 [@media(max-height:540px)]:gap-2">
          <div className="flex justify-center">
            <BackbeatLogoFull />
          </div>
          <Card className="[@media(max-height:540px)]:gap-2 [@media(max-height:540px)]:py-2">
            <CardHeader>
              <CardTitle><h1 className="text-2xl">Welcome back</h1></CardTitle>
              <CardDescription>Enter your email below to login to your account</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLogin}>
                <div className="flex flex-col gap-6 [@media(max-height:540px)]:gap-2">
                  <div className="grid gap-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="username"
                      placeholder="you@example.com"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  {error && <p role="alert" className="text-sm text-destructive">
                    {error}
                    {error === unconfirmedEmailMessage && <> <Link {...inviteReturnLink("/auth/signup-success")} className="underline underline-offset-4">Continue confirmation</Link></>}
                  </p>}
                  <Button type="submit" className="w-full" disabled={isLoading}>
                    {isLoading ? "Logging in..." : "Login"}
                  </Button>
                </div>
                <div className="mt-4 text-center text-sm [@media(max-height:540px)]:mt-2">
                  Don&apos;t have an account?{" "}
                  <Link {...inviteReturnLink("/auth/signup")} className="underline underline-offset-4">
                    Sign up
                  </Link>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  )
}
