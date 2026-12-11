"use client"

import { useState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { X, Plus, ChevronRight, FileText, Upload, Trash2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { getArtist, updateArtist, type SocialLink, type UpdateArtistInput } from "@/lib/actions/artists"
import { ARTIST_TEAM_CONTACT_FIELDS, parseSocialLinks, parseDocuments, type ArtistTeamContactField } from "@/lib/artist-validation"

const STEPS = [
  { number: 1, label: "General info" },
  { number: 2, label: "Artist overview" },
  { number: 3, label: "Documents" },
  { number: 4, label: "Special requirements" },
]

const MUSIC_GENRES = [
  "Tech House",
  "Drum & Bass",
  "Minimal / Deep Tech",
  "Bass / Club",
  "Latin",
  "House",
  "Afro House / African",
  "Indie Dance / Nu Disco",
  "Hip-Hop / R&B",
  "UK Garage",
  "Techno",
  "Progressive House",
  "Dubstep",
  "Pop / Dance / Electro Pop",
]

const CURRENCIES = ["$", "€", "£", "¥"]
const TRAVEL_FEE_OPTIONS = ["Included", "Not included", "Negotiable", "Per event"]
// R03: a select item cannot carry an empty value; this one stands for "no travel fee recorded".
const TRAVEL_FEE_NOT_SPECIFIED = "not-specified"
const SOCIAL_LINK_TYPES = ["Website", "Instagram", "Facebook", "Twitter", "SoundCloud", "Spotify", "YouTube", "TikTok"]

type FormData = {
  stage_name: string
  name: string
  surname: string
  location: string
  contact_name: string
  phone: string
  email: string
  fee: string
  currency: string
  travel_fee: string
  pricing_notes: string
  social_links: SocialLink[]
  overview: string
  genres: string[]
  dj_equipment: string
  sound_system: string
  documents: { name: string; url: string }[]
  allergies: string
  special_diet: string
  special_needs: string
} & Record<ArtistTeamContactField, string>

const TEAM_CONTACT_INPUTS: { field: ArtistTeamContactField; label: string; type?: "email" }[] = [
  { field: "tour_manager_name", label: "Tour manager name" },
  { field: "tour_manager_phone", label: "Tour manager phone" },
  { field: "tour_manager_email", label: "Tour manager email", type: "email" },
  { field: "manager_name", label: "Manager name" },
  { field: "manager_phone", label: "Manager phone" },
  { field: "manager_email", label: "Manager email", type: "email" },
]

interface EditArtistPageProps {
  params: Promise<{ id: string }>
}

export default function EditArtistPage({ params }: EditArtistPageProps) {
  const router = useRouter()
  const [artistId, setArtistId] = useState<string | null>(null)
  const [currentStep, setCurrentStep] = useState(1)
  const [formData, setFormData] = useState<FormData | null>(null)
  const savedTeamContacts = useRef<Record<ArtistTeamContactField, string> | null>(null)
  // Values this editor loaded: a field is sent only when the draft differs from them (review EVENT-01).
  const savedForm = useRef<FormData | null>(null)
  // Fields sent by a save whose outcome was not confirmed: their stored value is unknown, so they are
  // resent with the current draft until a save is confirmed.
  const uncertainFields = useRef(new Set<string>())
  const [isLoading, setIsLoading] = useState(false)
  // Saving with nothing changed writes nothing, so it must not be announced as an update.
  const [noChanges, setNoChanges] = useState(false)
  const [isFetching, setIsFetching] = useState(true)
  const [socialLinksDirty, setSocialLinksDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showSuccess, setShowSuccess] = useState(false)
  const [newLinkType, setNewLinkType] = useState("")
  const [newLinkUrl, setNewLinkUrl] = useState("")
  const [currencyDirty, setCurrencyDirty] = useState(false)

  // Review BOOK-READ-08: a failed read offers a retry on the same ID; only an artist that is not
  // returned (absent, other workspace or hidden) is reported as not found. Neither writes anything.
  const [loadState, setLoadState] = useState<"loading" | "failed" | "not-found" | "loaded">("loading")
  const [loadAttempt, setLoadAttempt] = useState(0)

  // Load artist data
  useEffect(() => {
    let active = true
    async function loadArtist() {
      const { id } = await params
      if (!active) return
      setArtistId(id)
      setSocialLinksDirty(false)
      setLoadState("loading")
      let artist: Awaited<ReturnType<typeof getArtist>>
      try {
        artist = await getArtist(id)
      } catch {
        if (active) setLoadState("failed")
        return
      }
      if (!active) return

      if (!artist) {
        setLoadState("not-found")
        return
      }

      // Extract contact name from notes if available
      const contactName = artist.notes?.startsWith("Contact: ")
        ? artist.notes.replace("Contact: ", "").split("\n")[0]
        : ""

      const socialLinks = parseSocialLinks(artist.social_links)
      const teamContacts = Object.fromEntries(
        ARTIST_TEAM_CONTACT_FIELDS.map(field => [field, artist[field] ?? ""]),
      ) as Record<ArtistTeamContactField, string>
      savedTeamContacts.current = teamContacts

      const loaded: FormData = {
        stage_name: artist.stage_name || artist.name || "",
        name: artist.name || "",
        surname: artist.surname || "",
        location: artist.location || "",
        contact_name: contactName,
        phone: artist.phone || "",
        email: artist.email || "",
        fee: artist.fee?.toString() || "",
        currency: artist.currency ?? "",
        travel_fee: artist.travel_fee || "",
        pricing_notes: artist.pricing_notes || "",
        social_links: socialLinks,
        overview: artist.overview || "",
        genres: artist.genres || [],
        dj_equipment: artist.dj_equipment || "",
        sound_system: artist.sound_system || "",
        documents: parseDocuments(artist.documents),
        allergies: artist.allergies || "",
        special_diet: artist.special_diet || "",
        special_needs: artist.special_needs || "",
        ...teamContacts,
      }
      savedForm.current = loaded
      setFormData(loaded)
      setCurrencyDirty(false)
      setIsFetching(false)
      setLoadState("loaded")
    }
    void loadArtist()
    return () => { active = false }
  }, [params, loadAttempt])

  const updateField = <K extends keyof FormData>(field: K, value: FormData[K]) => {
    setFormData((prev) => prev ? { ...prev, [field]: value } : null)
  }

  const toggleGenre = (genre: string) => {
    setFormData((prev) => {
      if (!prev) return null
      return {
        ...prev,
        genres: prev.genres.includes(genre) 
          ? prev.genres.filter((g) => g !== genre) 
          : [...prev.genres, genre],
      }
    })
  }

  const addSocialLink = () => {
    if (newLinkType && newLinkUrl && formData) {
      setSocialLinksDirty(true)
      setFormData((prev) => prev ? {
        ...prev,
        social_links: [...prev.social_links, { type: newLinkType, url: newLinkUrl }],
      } : null)
      setNewLinkType("")
      setNewLinkUrl("")
    }
  }

  const removeSocialLink = (index: number) => {
    setSocialLinksDirty(true)
    setFormData((prev) => prev ? {
      ...prev,
      social_links: prev.social_links.filter((_, i) => i !== index),
    } : null)
  }

  // Leaving cannot cancel a request already sent, so close waits for its outcome.
  const handleClose = () => {
    if (isLoading) return
    router.push(`/dashboard/artists/${artistId}`)
  }

  const handlePrevious = () => {
    if (currentStep > 1) setCurrentStep(currentStep - 1)
  }

  const handleNext = () => {
    if (currentStep < 4) setCurrentStep(currentStep + 1)
  }

  const handleSubmit = async () => {
    if (!formData || !artistId) return
    
    if (!formData.stage_name.trim()) {
      setError("Stage name is required")
      setCurrentStep(1)
      return
    }

    setIsLoading(true)
    setError(null)
    setNoChanges(false)

    // Send only what this editor changed since it loaded the artist, so a stale tab cannot overwrite
    // a colleague's change to another field. Omitted = unchanged (updateArtist), "" or null = cleared.
    const saved = savedForm.current
    const uncertain = uncertainFields.current
    const changed = (field: keyof FormData) => !saved || formData[field] !== saved[field] || uncertain.has(field)
    const text = (field: "stage_name" | "name" | "surname" | "location" | "contact_name" | "phone" | "email"
      | "pricing_notes" | "overview" | "dj_equipment" | "sound_system" | "allergies" | "special_diet" | "special_needs") =>
      changed(field) ? { [field]: formData[field] } : {}
    const input: UpdateArtistInput = {
      ...text("stage_name"),
      ...text("name"),
      ...text("surname"),
      ...text("location"),
      ...text("contact_name"),
      ...text("phone"),
      ...text("email"),
      ...(!saved || formData.fee.trim() !== saved.fee.trim() || uncertain.has("fee") ? { fee: formData.fee.trim() ? Number(formData.fee) : null } : {}),
      ...(currencyDirty ? { currency: formData.currency } : {}),
      // R03 (Alberto, option A): an untouched travel fee is not written; one cleared on purpose saves null.
      ...(changed("travel_fee") ? { travel_fee: formData.travel_fee || null } : {}),
      ...text("pricing_notes"),
      ...(socialLinksDirty ? { social_links: formData.social_links } : {}),
      ...text("overview"),
      ...(!saved || JSON.stringify(formData.genres) !== JSON.stringify(saved.genres) || uncertain.has("genres") ? { genres: formData.genres } : {}),
      ...text("dj_equipment"),
      ...text("sound_system"),
      // Document editing is disabled. Never persist a filtered read projection here.
      ...text("allergies"),
      ...text("special_diet"),
      ...text("special_needs"),
      // Sent only when edited, so a concurrent change to another contact is not overwritten.
      ...Object.fromEntries(ARTIST_TEAM_CONTACT_FIELDS
        .filter(field => formData[field].trim() !== (savedTeamContacts.current?.[field] ?? "").trim() || uncertain.has(field))
        .map(field => [field, formData[field]])),
    }

    try {
      // Nothing changed: there is nothing to write (an empty patch is not a valid update).
      if (Object.keys(input).length === 0) {
        setNoChanges(true)
        return
      }
      const result = await updateArtist(artistId, input)
      if (result.success) {
        // The dialog can be dismissed without leaving: later edits compare with what was just saved.
        savedForm.current = formData
        savedTeamContacts.current = Object.fromEntries(
          ARTIST_TEAM_CONTACT_FIELDS.map(field => [field, formData[field]]),
        ) as Record<ArtistTeamContactField, string>
        uncertain.clear()
        setSocialLinksDirty(false)
        setCurrencyDirty(false)
        setShowSuccess(true)
      } else setError(result.error || "Failed to update artist")
    } catch {
      // The write may have committed: keep these fields in every later save until one is confirmed.
      for (const field of Object.keys(input)) uncertain.add(field)
      setError("Unable to save artist. Please try again.")
    } finally {
      setIsLoading(false)
    }
  }

  const handleSuccessClose = () => {
    setShowSuccess(false)
    router.push(`/dashboard/artists/${artistId}?updated=1`)
  }

  if (loadState === "failed" || loadState === "not-found") {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
        <div role="dialog" aria-modal="true" aria-labelledby="edit-artist-load-heading" className="bg-card text-card-foreground rounded-lg shadow-xl p-8 space-y-4 max-w-md">
          <h1 id="edit-artist-load-heading" className="text-xl font-semibold">
            {loadState === "failed" ? "Artist unavailable" : "Artist not found"}
          </h1>
          <p role="alert" className="text-sm text-muted-foreground">
            {loadState === "failed"
              ? "Unable to load the artist. Please try again."
              : "This artist does not exist or is not available in this workspace."}
          </p>
          <div className="flex flex-wrap gap-2">
            {loadState === "failed" && (
              <Button type="button" onClick={() => setLoadAttempt(attempt => attempt + 1)}>Retry</Button>
            )}
            <Button type="button" variant="outline" onClick={() => router.push("/dashboard/artists")}>Back to artists</Button>
          </div>
        </div>
      </div>
    )
  }

  if (isFetching || !formData) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
        <div className="bg-card text-card-foreground rounded-lg shadow-xl p-8">
          <Loader2 className="h-8 w-8 animate-spin mx-auto" />
          <p className="mt-4 text-muted-foreground">Loading artist...</p>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
        <div className="bg-card text-card-foreground rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 p-4 border-b sm:p-6">
            <h1 className="text-2xl font-semibold">Edit artist</h1>
            <Button variant="ghost" size="icon" onClick={handleClose} disabled={isLoading} aria-label="Close without saving, back to artist profile">
              <X aria-hidden="true" className="h-5 w-5" />
            </Button>
          </div>

          {/* Stepper */}
          <div className="bg-muted px-4 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
              {STEPS.map((step, idx) => (
                <div key={step.number} className="flex items-center">
                  <div
                    className={`flex items-center gap-2 ${
                      currentStep === step.number ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    <span
                      className={`flex items-center justify-center w-7 h-7 rounded-full text-sm font-medium ${
                        currentStep === step.number
                          ? "bg-primary text-primary-foreground"
                          : currentStep > step.number
                            ? "bg-primary/10 text-foreground"
                            : "bg-border text-muted-foreground"
                      }`}
                    >
                      {step.number}
                    </span>
                    <span className="text-sm font-medium">{step.label}</span>
                  </div>
                  {idx < STEPS.length - 1 && <ChevronRight className="h-4 w-4 mx-3 text-muted-foreground" />}
                </div>
              ))}
            </div>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {error && (
              <div role="alert" className="mb-4 p-3 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md">{error}</div>
            )}
            {noChanges && (
              <p role="status" className="mb-4 p-3 text-sm bg-muted border rounded-md">
                No changes to save. The artist was not updated.
              </p>
            )}

            {/* While saving the fields stay as sent, so the confirmation describes what was written.
                A failed save unlocks them with the draft intact. */}
            <fieldset disabled={isLoading} className="min-w-0">
            {/* Step 1: General Info */}
            {currentStep === 1 && (
              <div className="space-y-6">
                <section>
                  <h2 className="text-lg font-medium mb-4">Artist info</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="flex flex-col gap-6 sm:flex-row">
                      <div className="flex-shrink-0">
                        <div className="w-40 h-40 rounded-full bg-border flex items-center justify-center text-4xl font-semibold">
                          {formData.stage_name.charAt(0).toUpperCase() || "A"}
                        </div>
                      </div>
                      <div className="flex-1 space-y-4">
                        <div>
                          <Label htmlFor="stage_name">Stage name</Label>
                          <Input
                            id="stage_name"
                            placeholder="Enter stage name"
                            value={formData.stage_name}
                            onChange={(e) => updateField("stage_name", e.target.value)}
                          />
                        </div>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <Label htmlFor="name">Name</Label>
                            <Input
                              id="name"
                              placeholder="Enter artist name"
                              value={formData.name}
                              onChange={(e) => updateField("name", e.target.value)}
                            />
                          </div>
                          <div>
                            <Label htmlFor="surname">Surname</Label>
                            <Input
                              id="surname"
                              placeholder="Enter artist surname"
                              value={formData.surname}
                              onChange={(e) => updateField("surname", e.target.value)}
                            />
                          </div>
                        </div>
                        <div>
                          <Label htmlFor="location">Artist location</Label>
                          <Input
                            id="location"
                            placeholder='Enter artist location (i.e. "Rome, Italy")'
                            value={formData.location}
                            onChange={(e) => updateField("location", e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <section>
                  <h2 className="text-lg font-medium mb-4">Contact info</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <Label htmlFor="contact_name">Contact name</Label>
                        <Input
                          id="contact_name"
                          placeholder="Contact name"
                          value={formData.contact_name}
                          onChange={(e) => updateField("contact_name", e.target.value)}
                        />
                      </div>
                      <div>
                        <Label htmlFor="phone">Phone number</Label>
                        <Input
                          id="phone"
                          placeholder="Phone number"
                          value={formData.phone}
                          onChange={(e) => updateField("phone", e.target.value)}
                        />
                      </div>
                      <div>
                        <Label htmlFor="email">Email</Label>
                        <Input
                          id="email"
                          type="email"
                          placeholder="Email"
                          value={formData.email}
                          onChange={(e) => updateField("email", e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                </section>

                <section>
                  <h2 className="text-lg font-medium mb-4">Team contacts</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      {TEAM_CONTACT_INPUTS.map(({ field, label, type }) => (
                        <div key={field}>
                          <Label htmlFor={field}>{label}</Label>
                          <Input
                            id={field}
                            type={type}
                            placeholder={label}
                            value={formData[field]}
                            onChange={(e) => updateField(field, e.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                <section>
                  <h2 className="text-lg font-medium mb-4">Pricing</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <Label htmlFor="fee">Base rate</Label>
                        <div className="flex gap-2">
                          <Select
                            value={formData.currency}
                            onValueChange={(value) => {
                              setCurrencyDirty(true)
                              updateField("currency", value)
                            }}
                          >
                            <SelectTrigger id="currency" aria-label="Artist currency" className="w-36">
                              <SelectValue placeholder="Currency unavailable" />
                            </SelectTrigger>
                            <SelectContent>
                              {formData.currency && !CURRENCIES.includes(formData.currency) && (
                                <SelectItem value={formData.currency}>
                                  {formData.currency.trim() ? formData.currency : "Currency unavailable"}
                                </SelectItem>
                              )}
                              {CURRENCIES.map((c) => (
                                <SelectItem key={c} value={c}>{c}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            id="fee"
                            type="number"
                            placeholder="2,500"
                            value={formData.fee}
                            onChange={(e) => updateField("fee", e.target.value)}
                            className="flex-1"
                          />
                        </div>
                      </div>
                      <div>
                        <Label htmlFor="travel_fee">Travel fee</Label>
                        <Select value={formData.travel_fee || TRAVEL_FEE_NOT_SPECIFIED}
                          onValueChange={(value) => updateField("travel_fee", value === TRAVEL_FEE_NOT_SPECIFIED ? "" : value)}>
                          <SelectTrigger id="travel_fee">
                            <SelectValue placeholder="Select an option" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={TRAVEL_FEE_NOT_SPECIFIED}>Not specified</SelectItem>
                            {TRAVEL_FEE_OPTIONS.map((opt) => (
                              <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="pricing_notes">Additional note</Label>
                        <Input
                          id="pricing_notes"
                          placeholder="Type your note here."
                          value={formData.pricing_notes}
                          onChange={(e) => updateField("pricing_notes", e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                </section>

                <section>
                  <h2 className="text-lg font-medium mb-4">Social media and website</h2>
                  <div className="border rounded-lg p-4 sm:p-6 space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 items-end">
                      <div>
                        <Label htmlFor="social_link_type">Type of link</Label>
                        <Select value={newLinkType} onValueChange={setNewLinkType}>
                          <SelectTrigger id="social_link_type">
                            <SelectValue placeholder="Select an option" />
                          </SelectTrigger>
                          <SelectContent>
                            {SOCIAL_LINK_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>{type}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="social_link_url">Link</Label>
                        <Input id="social_link_url" placeholder="Link" value={newLinkUrl} onChange={(e) => setNewLinkUrl(e.target.value)} />
                      </div>
                      <div />
                    </div>
                    <Button variant="default" size="sm" onClick={addSocialLink}>
                      <Plus className="h-4 w-4 mr-2" />
                      Add
                    </Button>
                    {formData.social_links.length > 0 && (
                      <div className="space-y-2 pt-2">
                        {formData.social_links.map((link, idx) => (
                          <div key={idx} className="flex items-center justify-between p-2 bg-muted/50 rounded">
                            <span className="text-sm">{link.type}: {link.url}</span>
                            <Button variant="ghost" size="icon" onClick={() => removeSocialLink(idx)} aria-label={`Remove ${link.type} link`}>
                              <Trash2 aria-hidden="true" className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* Step 2: Artist Overview */}
            {currentStep === 2 && (
              <div className="space-y-6">
                <section>
                  <h2 className="text-lg font-medium mb-4">Artist details</h2>
                  <div className="border rounded-lg p-4 sm:p-6 space-y-6">
                    <div>
                      <Label htmlFor="overview">About artist</Label>
                      <Textarea
                        id="overview"
                        placeholder="Write a compelling bio about the artist..."
                        value={formData.overview}
                        onChange={(e) => updateField("overview", e.target.value)}
                        rows={5}
                      />
                    </div>
                    <div>
                      <Label id="genres-label" className="mb-3 block">Music genres</Label>
                      <div role="group" aria-labelledby="genres-label" className="grid grid-cols-5 gap-3">
                        {MUSIC_GENRES.map((genre) => (
                          <div key={genre} className="flex items-center gap-2 border rounded-lg px-3 py-2">
                            <Checkbox
                              id={`genre-${genre}`}
                              checked={formData.genres.includes(genre)}
                              onCheckedChange={() => toggleGenre(genre)}
                            />
                            <label htmlFor={`genre-${genre}`} className="text-sm cursor-pointer flex-1">
                              {genre}
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                <section>
                  <h2 className="text-lg font-medium mb-4">Equipment</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="dj_equipment">DJ equipment</Label>
                        <Textarea
                          id="dj_equipment"
                          placeholder="List all equipment the artist provides"
                          value={formData.dj_equipment}
                          onChange={(e) => updateField("dj_equipment", e.target.value)}
                          rows={4}
                        />
                      </div>
                      <div>
                        <Label htmlFor="sound_system">Sound system</Label>
                        <Textarea
                          id="sound_system"
                          placeholder="Specify technical requirements from venue"
                          value={formData.sound_system}
                          onChange={(e) => updateField("sound_system", e.target.value)}
                          rows={4}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* Step 3: Documents */}
            {currentStep === 3 && (
              <div className="space-y-6">
                <section>
                  <h2 className="text-lg font-medium mb-4">Documents</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="bg-muted/50 border-2 border-dashed rounded-lg p-12 text-center">
                      <FileText className="h-10 w-10 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-sm font-medium mb-1">Drag and drop documents here or click to upload</p>
                      <p className="text-xs text-muted-foreground mb-4">
                        Supported formats: PDF, DOC, DOCX, JPG, PNG (Max 10MB)
                      </p>
                      <Button variant="outline" disabled>
                        <Upload className="h-4 w-4 mr-2" />
                        Upload documents
                      </Button>
                      <p className="text-xs text-muted-foreground mt-2">Coming soon</p>
                    </div>
                    {formData.documents.length > 0 && (
                      <div className="mt-4 space-y-2">
                        {formData.documents.map((doc, idx) => (
                          <div key={idx} className="flex items-center justify-between p-3 border rounded-lg">
                            <div className="flex items-center gap-3">
                              <FileText className="h-4 w-4 text-muted-foreground" />
                              <span className="text-sm">{doc.name}</span>
                            </div>
                            <Button variant="ghost" size="icon" disabled aria-label={`Remove ${doc.name} (not available yet)`}>
                              <Trash2 aria-hidden="true" className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* Step 4: Special Requirements */}
            {currentStep === 4 && (
              <div className="space-y-6">
                <section>
                  <h2 className="text-lg font-medium mb-1">Special requirements</h2>
                  <p className="text-sm text-muted-foreground mb-4">
                    Document any special needs, dietary restrictions or accessibility requirements.
                  </p>
                  <div className="space-y-4">
                    <div>
                      <Label htmlFor="allergies">Allergies</Label>
                      <Textarea
                        id="allergies"
                        placeholder="Specify allergies (i.e. Nuts, Shellfish)"
                        value={formData.allergies}
                        onChange={(e) => updateField("allergies", e.target.value)}
                        rows={3}
                      />
                    </div>
                    <div>
                      <Label htmlFor="special_diet">Special diet</Label>
                      <Textarea
                        id="special_diet"
                        placeholder="Specify dietary requirements, preferences or restrictions"
                        value={formData.special_diet}
                        onChange={(e) => updateField("special_diet", e.target.value)}
                        rows={3}
                      />
                    </div>
                    <div>
                      <Label htmlFor="special_needs">Special needs & accessibility</Label>
                      <Textarea
                        id="special_needs"
                        placeholder="Specify special needs and accessibility issues"
                        value={formData.special_needs}
                        onChange={(e) => updateField("special_needs", e.target.value)}
                        rows={3}
                      />
                    </div>
                  </div>
                </section>

                <section>
                  <h2 className="text-lg font-medium mb-4">Supporting documentation</h2>
                  <div className="border rounded-lg p-4 sm:p-6">
                    <div className="bg-muted/50 border-2 border-dashed rounded-lg p-12 text-center">
                      <FileText className="h-10 w-10 mx-auto mb-4 text-muted-foreground" />
                      <p className="text-sm font-medium mb-1">Drag and drop documents here or click to upload</p>
                      <p className="text-xs text-muted-foreground mb-4">
                        Supported formats: PDF, DOC, DOCX, JPG, PNG (Max 10MB)
                      </p>
                      <Button variant="outline" disabled>
                        <Upload className="h-4 w-4 mr-2" />
                        Upload documents
                      </Button>
                      <p className="text-xs text-muted-foreground mt-2">Coming soon</p>
                    </div>
                  </div>
                </section>
              </div>
            )}
            </fieldset>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-end gap-3 p-4 border-t bg-muted/50 sm:p-6">
            {currentStep > 1 && (
              <Button variant="outline" onClick={handlePrevious} disabled={isLoading}>
                Previous
              </Button>
            )}
            {currentStep < 4 ? (
              <Button onClick={handleNext}>Continue</Button>
            ) : (
              <Button onClick={handleSubmit} disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  "Save and complete"
                )}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Success Dialog */}
      <Dialog open={showSuccess} onOpenChange={setShowSuccess}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">Artist successfully updated.</DialogTitle>
          </DialogHeader>
          <div className="flex justify-end pt-4">
            <Button onClick={handleSuccessClose}>Ok</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
