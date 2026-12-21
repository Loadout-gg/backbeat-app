"use client"

import type React from "react"

import { useEffect, useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BackbeatLogoFull } from "@/components/backbeat-logo"
import { getCurrentUser, updateProfile, createWorkspace } from "@/lib/actions/workspace"
import { getPendingInvitesForMe, joinPendingInvite, type PendingInvite } from "@/lib/actions/team"
import { SupportLink } from "@/components/support-link"
import { TEAM_COPY } from "@/lib/team"
import { User, Building2, ArrowRight, Check } from "lucide-react"

// The proxy's marker only changes with a new request, so there is nothing to subscribe to.
const subscribeToNothing = () => () => {}

export default function OnboardingPage() {
  const { push } = useRouter()
  const [step, setStep] = useState(0)
  const [fullName, setFullName] = useState("")
  const [workspaceName, setWorkspaceName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  // The workspace name of a create whose outcome is not known. A retry of a create that already
  // committed opens that workspace under this name: a different name typed since does not rename it.
  const [unconfirmedName, setUnconfirmedName] = useState<string | null>(null)

  // F4 slice 1 (QS13): valid invitations for the signed-in, confirmed email are offered as
  // "Join <workspace>" before "Create workspace". Empty while invitations are switched off.
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([])
  const [invitesUnavailable, setInvitesUnavailable] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)
  // A failed creation may be today's block for a person whose only membership is inactive (OA1).
  const [createFailed, setCreateFailed] = useState(false)

  const [loadAttempt, setLoadAttempt] = useState(0)
  // Review WORKSPACE-01: the proxy marks a request whose onboarding status could not be read.
  // An existing workspace must not be offered "Create your workspace": only Retry is shown.
  const statusMarked = useSyncExternalStore(
    subscribeToNothing,
    () => new URLSearchParams(window.location.search).get("status") === "unavailable",
    () => false,
  )
  // Alberto, 2026-12-11: the page's own status read can fail too (a second failure after the
  // proxy's). That is still not "no workspace": only Retry is shown, never "Create your workspace".
  const [statusReadFailed, setStatusReadFailed] = useState(false)
  const statusUnavailable = statusMarked || statusReadFailed
  useEffect(() => {
    if (statusUnavailable) return
    let active = true
    getCurrentUser().then((current) => {
      if (!active) return
      if (!current?.user) { push("/auth/login"); return }
      if (current.onboardingStatusUnavailable) { setStatusReadFailed(true); return }
      if (current.onboardingStatus?.completed && current.workspace) { push("/dashboard"); return }
      const profile = current.profile
      if (!profile) throw new Error("Profile unavailable")
      setFullName(profile?.full_name || "")
      setStep(profile?.first_name?.trim() && profile?.last_name?.trim() ? 2 : 1)
      // After the profile: the setup steps never wait for this read.
      getPendingInvitesForMe().then((pending) => {
        if (!active) return
        setPendingInvites(pending.invites)
        setInvitesUnavailable(pending.unavailable)
      }).catch(() => { if (active) setInvitesUnavailable(true) })
    }).catch(() => { if (active) setError("Could not load your profile. Please try again.") })
    return () => { active = false }
  }, [loadAttempt, push, statusUnavailable])

  const handleStepOne = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLoading) return
    setError(null)
    setIsLoading(true)

    try {
      await updateProfile(fullName)
      setStep(2)
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred")
    } finally {
      setIsLoading(false)
    }
  }

  const handleJoin = async (invite: PendingInvite) => {
    if (isLoading) return
    setJoinError(null)
    setIsLoading(true)
    try {
      const result = await joinPendingInvite(invite.id)
      if (result.success) {
        push("/dashboard")
        return
      }
      setJoinError(result.error)
      // A refused invitation is no longer offered.
      if (result.refused) setPendingInvites((current) => current.filter((pending) => pending.id !== invite.id))
    } catch {
      setJoinError(TEAM_COPY.acceptFailed)
    }
    setIsLoading(false)
  }

  const handleStepTwo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLoading) return
    setError(null)
    setCreateFailed(false)
    setIsLoading(true)

    const sentName = workspaceName
    try {
      const result = await createWorkspace(sentName)
      if (result.success) {
        push("/dashboard")
        return
      }
      setError("Unable to create workspace. Please try again.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "An error occurred")
    }
    setCreateFailed(true)
    // The fields unlock with the draft as typed; the request may still have created the workspace.
    setUnconfirmedName(sentName.trim())
    setIsLoading(false)
  }

  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-md">
        <div className="flex flex-col gap-6">
          <div className="flex justify-center">
            <BackbeatLogoFull />
          </div>

          {statusUnavailable && <div className="grid gap-4">
            <p role="alert" className="text-sm text-destructive">We could not check your workspace. Please try again.</p>
            {/* A full request: the proxy reads the status again and opens the existing workspace once it recovers. */}
            <Button onClick={() => { window.location.assign(new URL("/onboarding", window.location.origin).href) }}>Retry</Button>
          </div>}
          {!statusUnavailable && step === 0 && (error ? <div className="grid gap-4">
            <p role="alert" className="text-sm text-destructive">{error}</p>
            <Button onClick={() => { setError(null); setLoadAttempt((attempt) => attempt + 1) }}>Try again</Button>
          </div> : <p role="status" className="text-center text-sm text-muted-foreground">Loading your profile...</p>)}
          {/* Progress indicator */}
          <div className="flex items-center justify-center gap-2">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-full ${
                step >= 1 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
              }`}
            >
              {step > 1 ? <Check className="h-4 w-4" /> : "1"}
            </div>
            <div className={`h-0.5 w-12 ${step > 1 ? "bg-primary" : "bg-muted"}`} />
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-full ${
                step >= 2 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
              }`}
            >
              2
            </div>
          </div>

          {step === 1 && (
            <Card>
              <CardHeader className="text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                  <User className="h-6 w-6 text-primary" />
                </div>
                <CardTitle className="text-2xl">Welcome to Backbeat</CardTitle>
                <CardDescription>Let&apos;s start by setting up your profile</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleStepOne}>
                  <div className="flex flex-col gap-6">
                    <div className="grid gap-2">
                      <Label htmlFor="fullName">Full name</Label>
                      <Input
                        id="fullName"
                        type="text"
                        placeholder="John Smith"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        disabled={isLoading}
                      />
                    </div>
                    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                    <Button type="submit" className="w-full" disabled={isLoading}>
                      {isLoading ? (
                        "Saving..."
                      ) : (
                        <>
                          Continue
                          <ArrowRight className="ml-2 h-4 w-4" />
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          {step === 2 && (pendingInvites.length > 0 || joinError || invitesUnavailable) && (
            <Card>
              <CardHeader className="text-center">
                <CardTitle className="text-2xl">Join a workspace</CardTitle>
                <CardDescription>You have been invited to an existing workspace</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {pendingInvites.map((invite) => (
                  <Button key={invite.id} className="w-full" disabled={isLoading} onClick={() => { void handleJoin(invite) }}>
                    Join {invite.workspaceName}
                  </Button>
                ))}
                {joinError && <p role="alert" className="text-sm text-destructive">{joinError} <SupportLink /></p>}
                {invitesUnavailable && <p role="status" className="text-sm text-muted-foreground">We could not check for invitations. If you were invited, open your invite link.</p>}
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <Card>
              <CardHeader className="text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                  <Building2 className="h-6 w-6 text-primary" />
                </div>
                <CardTitle className="text-2xl">Create your workspace</CardTitle>
                <CardDescription>A workspace is where you&apos;ll manage your artists and bookings</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleStepTwo}>
                  <div className="flex flex-col gap-6">
                    <div className="grid gap-2">
                      <Label htmlFor="workspaceName">Workspace name</Label>
                      <Input
                        id="workspaceName"
                        type="text"
                        placeholder="My Agency"
                        required
                        value={workspaceName}
                        onChange={(e) => setWorkspaceName(e.target.value)}
                        disabled={isLoading}
                      />
                      <p className="text-xs text-muted-foreground">This is typically your agency or company name</p>
                    </div>
                    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                    {error && createFailed && <p className="text-sm text-muted-foreground">If this keeps happening, <SupportLink /></p>}
                    {error && unconfirmedName !== null && workspaceName.trim() !== unconfirmedName && (
                      <p role="note" className="text-sm text-muted-foreground">
                        If the workspace “{unconfirmedName}” was already created, trying again opens it with that name. A different name here does not rename it.
                      </p>
                    )}
                    <Button type="submit" className="w-full" disabled={isLoading}>
                      {isLoading ? "Creating workspace..." : "Create workspace"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
