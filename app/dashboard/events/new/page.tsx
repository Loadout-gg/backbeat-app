"use client"

import type React from "react"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { createEvent, listPromoters, type PromoterOption } from "@/lib/actions/events"
import { getArtists, type ArtistOption } from "@/lib/actions/artists"
import { OPERATIONAL_DATE_RANGE, dateRangeIssue } from "@/lib/calendar-date"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PromoterForm } from "@/components/dashboard/promoter-form"

export default function NewEventPage() {
  const router = useRouter()
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [artists, setArtists] = useState<ArtistOption[]>([])
  const [promoters, setPromoters] = useState<PromoterOption[]>([])
  const [selectedArtist, setSelectedArtist] = useState<string>("none")
  const [selectedPromoter, setSelectedPromoter] = useState<string>("none")
  const [selectedStatus, setSelectedStatus] = useState<string>("in_progress")
  const [lookupState, setLookupState] = useState<"loading" | "ready" | "error">("loading")
  const [lookupAttempt, setLookupAttempt] = useState(0)
  const [promoterDialogOpen, setPromoterDialogOpen] = useState(false)
  const [promoterSaving, setPromoterSaving] = useState(false)
  // BOOK-CRE-01: one id per visit of this page (one creation intent), sent again on every retry and
  // never replaced after a success, so a lost answer or a slow navigation cannot add a second event.
  const [creationKey] = useState(() => crypto.randomUUID())

  useEffect(() => {
    let active = true
    async function loadData() {
      try {
        const [artistsData, promotersData] = await Promise.all([getArtists(), listPromoters()])
        if (!active) return
        setArtists(artistsData)
        setPromoters(promotersData)
        setLookupState("ready")
      } catch {
        if (!active) return
        setArtists([])
        setPromoters([])
        setLookupState("error")
      }
    }
    void loadData()
    return () => { active = false }
  }, [lookupAttempt])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isLoading || lookupState !== "ready") return
    const formData = new FormData(e.currentTarget)
    const title = formData.get("title") as string
    const date = formData.get("date") as string
    const location = formData.get("location") as string
    // DATE-01: nothing is sent for a year outside the accepted range; the form keeps its values.
    const dateIssue = dateRangeIssue(date, "an event date", OPERATIONAL_DATE_RANGE)
    if (dateIssue) { setError(dateIssue); return }

    setIsLoading(true)
    setError(null)

    try {
      const result = await createEvent({
        title,
        date,
        location: location || undefined,
        status: selectedStatus as "in_progress" | "confirmed" | "cancelled",
        artist_id: selectedArtist === "none" ? undefined : selectedArtist,
        promoter_id: selectedPromoter === "none" ? undefined : selectedPromoter,
      }, creationKey)

      if (result.success) {
        // Stay locked until the route changes: re-enabling here would let a
        // second submit insert another event while this page is still shown.
        router.push("/dashboard/events")
      } else {
        setError(result.error || "Failed to create event")
        setIsLoading(false)
      }
    } catch {
      setError(
        "Unable to confirm whether the event was created. Check the event list before retrying."
      )
      setIsLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/dashboard/events" aria-label="Back to events">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold">New event</h1>
          <p className="text-sm text-muted-foreground">Create an event for an artist</p>
        </div>
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Event details</CardTitle>
          <CardDescription>Enter the basic information for this event.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {lookupState === "error" && (
              <div className="space-y-2">
                <p role="alert">Unable to load event options. Please try again.</p>
                <Button type="button" variant="outline" onClick={() => {
                  setLookupState("loading")
                  setLookupAttempt(attempt => attempt + 1)
                }}>Retry loading options</Button>
              </div>
            )}
            {error && (
              <div role="alert" className="p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">{error}</div>
            )}

            <div className="space-y-2">
              <Label htmlFor="title">Title *</Label>
              <Input id="title" name="title" placeholder="Event title" required disabled={isLoading} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="date">Date *</Label>
              <Input id="date" name="date" type="date" required disabled={isLoading} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="location">Location</Label>
              <Input id="location" name="location" placeholder="Venue or city" disabled={isLoading} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select value={selectedStatus} onValueChange={setSelectedStatus} disabled={isLoading}>
                <SelectTrigger id="status">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="in_progress">In progress</SelectItem>
                  <SelectItem value="confirmed">Confirmed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="artist">Artist</Label>
              <Select value={selectedArtist} onValueChange={setSelectedArtist} disabled={isLoading || lookupState !== "ready"}>
                <SelectTrigger id="artist">
                  <SelectValue placeholder="Select artist (optional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {artists.map((artist) => (
                    <SelectItem key={artist.id} value={artist.id}>
                      {artist.stage_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="promoter">Promoter</Label>
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setPromoterDialogOpen(true)} disabled={isLoading || lookupState !== "ready"}>
                  Add promoter
                </Button>
              </div>
              {/* "none" is the explicit empty choice. Radix reports "" while a just-added option is still registering; ignore it. */}
              <Select value={selectedPromoter} onValueChange={(value) => { if (value) setSelectedPromoter(value) }} disabled={isLoading || lookupState !== "ready"}>
                <SelectTrigger id="promoter">
                  <SelectValue placeholder="Select promoter (optional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {promoters.map((promoter) => (
                    <SelectItem key={promoter.id} value={promoter.id}>
                      {promoter.company_name ? `${promoter.name} (${promoter.company_name})` : promoter.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex gap-3 pt-4">
              <Button type="submit" disabled={isLoading || lookupState !== "ready"}>
                {isLoading ? "Creating..." : "Create event"}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href="/dashboard/events">Cancel</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* A save in flight owns the dialog: Escape, overlay and close cannot dismiss it, so a late result never lands on a newer draft. */}
      <Dialog open={promoterDialogOpen} onOpenChange={(open) => { if (!promoterSaving) setPromoterDialogOpen(open) }}>
        <DialogContent showCloseButton={!promoterSaving} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add promoter</DialogTitle>
            <DialogDescription>The new promoter is selected for this event. Your event details are kept.</DialogDescription>
          </DialogHeader>
          <PromoterForm
            onCancel={() => setPromoterDialogOpen(false)}
            onSavingChange={setPromoterSaving}
            onSaved={(promoter) => {
              setPromoters((current) =>
                [...current.filter((item) => item.id !== promoter.id), promoter]
                  .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)))
              setSelectedPromoter(promoter.id)
              setPromoterDialogOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
