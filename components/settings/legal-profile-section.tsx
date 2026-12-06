"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { saveLegalProfile, type LegalProfileState } from "@/lib/actions/contract-settings"
import {
  LEGAL_PROFILE_BANK_FIELDS, LEGAL_PROFILE_FIELDS, formatBankCode, legalProfileDraft, legalProfileSchema,
  type LegalProfileDraft, type LegalProfileInput,
} from "@/lib/contract-settings"

const labelClass = "mb-1.5 block text-xs font-medium text-foreground"
type Field = (typeof LEGAL_PROFILE_FIELDS)[number] | (typeof LEGAL_PROFILE_BANK_FIELDS)[number]

/**
 * Agency legal profile used on contracts (migration 013). Every active member reads it; the
 * database lets only a master or admin save it. `state === null`: the read failed.
 */
export function LegalProfileSection({ state }: { state: LegalProfileState | null }) {
  const router = useRouter()
  const profile = state?.available ? state.profile : null
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<LegalProfileDraft>(() => legalProfileDraft(profile))
  // Version of the profile the draft was filled from (null = none existed). Kept for the whole
  // edit: a page refresh that brings a newer profile must not make this stale draft look current.
  const [draftVersion, setDraftVersion] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState("")
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)

  const heading = <h2 id="legal-profile-heading" className="text-lg font-medium text-foreground">Agency legal profile</h2>
  if (state === null) {
    return (
      <section aria-labelledby="legal-profile-heading" className="w-full space-y-2 text-left">
        {heading}
        <p role="alert" className="text-sm text-destructive">The legal profile could not be loaded. Reload the page to try again.</p>
      </section>
    )
  }
  if (!state.available) {
    return (
      <section aria-labelledby="legal-profile-heading" className="w-full space-y-2 text-left">
        {heading}
        <p className="text-sm text-muted-foreground">Contracts are not enabled on this workspace yet.</p>
      </section>
    )
  }

  const startEdit = () => {
    setDraft(legalProfileDraft(profile))
    setDraftVersion(profile?.updated_at ?? null)
    setError(null)
    setNotice("")
    setEditing(true)
  }

  const save = async () => {
    if (inFlight.current) return
    const parsed = legalProfileSchema.safeParse({ ...draft, contract_prefix: draft.contract_prefix.toUpperCase() })
    if (!parsed.success) {
      setError(parsed.error.issues[0].message)
      return
    }
    inFlight.current = true
    setSaving(true)
    setError(null)
    try {
      const result = await saveLegalProfile(parsed.data as unknown as LegalProfileInput, draftVersion)
      if (!result.success) {
        setError(result.error || "Unable to save. Please try again.")
        return
      }
      setEditing(false)
      setNotice("Legal profile saved.")
      router.refresh()
    } catch {
      setError("Unable to confirm the save. Reload the page before retrying.")
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  const input = (field: Field) => {
    const id = `legal-${field.key.replaceAll("_", "-")}`
    const common = {
      id, value: draft[field.key], disabled: saving, maxLength: field.kind === "code" ? undefined : field.max,
      "aria-describedby": "hint" in field ? `${id}-hint` : undefined,
      onChange: (event: { target: { value: string } }) => setDraft(current => ({ ...current, [field.key]: event.target.value })),
    }
    return (
      <div key={field.key} className={`min-w-0 ${field.kind === "multiline" ? "sm:col-span-2" : ""}`}>
        <label htmlFor={id} className={labelClass}>{field.label}{"required" in field ? "" : " (optional)"}</label>
        {field.kind === "multiline"
          ? <Textarea {...common} className="min-h-[72px] min-w-0 text-sm" />
          : <Input {...common} type={field.kind === "email" ? "email" : "text"} autoComplete="off" spellCheck={false} className="h-9 min-w-0 text-sm" />}
        {"hint" in field && <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{field.hint}</p>}
      </div>
    )
  }
  const shown = (field: Field) => {
    const value = profile?.[field.key]
    return (
      <div key={field.key} className={`min-w-0 ${field.kind === "multiline" ? "sm:col-span-2" : ""}`}>
        <dt className="text-xs text-muted-foreground">{field.label}</dt>
        <dd className="whitespace-pre-line break-words text-sm text-foreground">
          {value ? (field.kind === "code" && field.key !== "contract_prefix" ? formatBankCode(value) : value) : "—"}
        </dd>
      </div>
    )
  }

  return (
    <section aria-labelledby="legal-profile-heading" className="w-full space-y-4 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {heading}
        {state.canEdit && !editing && (
          <Button type="button" size="sm" variant="outline" onClick={startEdit}>{profile ? "Edit legal profile" : "Set up legal profile"}</Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Printed on every contract of this workspace. All members can read it; only a workspace master or admin can change it.
        {" "}A contract already sent keeps the details it was sent with.
      </p>
      <p role="status" aria-live="polite" className="text-sm text-foreground">{notice}</p>
      {!editing && !profile && (
        <p className="text-sm text-muted-foreground">
          {state.canEdit ? "No legal profile yet. Contracts cannot be created until it is set up." : "No legal profile yet. Ask a workspace master or admin to set it up."}
        </p>
      )}
      {!editing && profile && (
        <>
          <dl className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">{LEGAL_PROFILE_FIELDS.map(shown)}</dl>
          <h3 className="text-base font-medium text-foreground">Agency bank account</h3>
          <dl className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">{LEGAL_PROFILE_BANK_FIELDS.map(shown)}</dl>
        </>
      )}
      {editing && (
        <form className="space-y-4" noValidate onSubmit={event => { event.preventDefault(); void save() }}>
          <div className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">{LEGAL_PROFILE_FIELDS.map(input)}</div>
          <h3 className="text-base font-medium text-foreground">Agency bank account</h3>
          <p className="text-sm text-muted-foreground">Used on contracts where the booking fee is paid to the agency.</p>
          <div className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">{LEGAL_PROFILE_BANK_FIELDS.map(input)}</div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={saving}>{saving ? "Saving..." : "Save legal profile"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => { setEditing(false); setError(null) }}>Cancel</Button>
          </div>
        </form>
      )}
    </section>
  )
}
