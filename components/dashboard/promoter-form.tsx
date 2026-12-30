"use client"

import { useId, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { createPromoter, getPromoter, updatePromoter, type PromoterDetail, type PromoterWriteResult } from "@/lib/actions/promoters"
import { PROMOTER_LIMITS, promoterSchema } from "@/lib/promoter-validation"
import { PROMOTER_VERSION_COPY } from "@/lib/event-promoter-version"
import { SaveFeedback } from "./save-feedback"
import { useSavedVersion } from "./use-saved-version"

type SavedPromoter = Extract<PromoterWriteResult, { success: true }>["promoter"]

interface PromoterFormProps {
  /** Present when editing; absent when creating. */
  promoter?: PromoterDetail
  onSaved: (promoter: SavedPromoter) => void
  onCancel: () => void
  /** Lets a host (for example a dialog) refuse dismissal while a save is in flight. */
  onSavingChange?: (saving: boolean) => void
}

const UNCONFIRMED = "Unable to confirm whether the promoter was saved. Check the promoter list before retrying."

const draftOf = (promoter?: PromoterDetail) => ({
  name: promoter?.name ?? "",
  company_name: promoter?.company_name ?? "",
  email: promoter?.email ?? "",
  phone: promoter?.phone ?? "",
  notes: promoter?.notes ?? "",
})

export function PromoterForm({ promoter, onSaved, onCancel, onSavingChange }: PromoterFormProps) {
  const id = useId()
  const [values, setValues] = useState(() => draftOf(promoter))
  // The values the draft started from: what "edited" is measured against.
  const [base, setBase] = useState(values)
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // PROMOTER-01: every save is checked against the version of the copy the draft started from.
  const saved = useSavedVersion({
    saved: promoter,
    readCurrent: async () => promoter ? getPromoter(promoter.id) : null,
    isSaving,
    isEdited: () => (Object.keys(base) as (keyof typeof base)[]).some((field) => values[field] !== base[field]),
    replaceDraft: (current) => {
      setBase(draftOf(current))
      setValues(draftOf(current))
      setError(null)
    },
  })
  const isBusy = isSaving || saved.isLoading

  const set = (field: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // This form can render inside a dialog opened from another form: keep the submit local.
    event.stopPropagation()
    if (isBusy) return
    saved.startSave()
    const validation = promoterSchema.safeParse(values)
    if (!validation.success) {
      setError(validation.error.issues[0].message)
      return
    }
    setError(null)
    setIsSaving(true)
    onSavingChange?.(true)
    try {
      if (!promoter) {
        const result = await createPromoter(values)
        if (result.success) onSaved(result.promoter)
        else setError(result.error)
        return
      }
      const result = await updatePromoter(promoter.id, values, saved.version)
      if (result.success) {
        saved.confirmed(result.version)
        setBase(values)
        onSaved(result.promoter)
        return
      }
      // Conflict: nothing was written; the draft stays as typed until the current promoter is loaded.
      if (result.conflict) saved.refused()
      setError(result.error)
    } catch {
      setError(UNCONFIRMED)
    } finally {
      setIsSaving(false)
      onSavingChange?.(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <SaveFeedback error={error} saved={saved} copy={PROMOTER_VERSION_COPY} />
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>Name *</Label>
        <Input id={`${id}-name`} value={values.name} onChange={set("name")} maxLength={PROMOTER_LIMITS.name} required autoComplete="off" disabled={isBusy} placeholder="Contact person" />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-company`}>Company</Label>
        <Input id={`${id}-company`} value={values.company_name} onChange={set("company_name")} maxLength={PROMOTER_LIMITS.company} autoComplete="off" disabled={isBusy} placeholder="Optional" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${id}-email`}>Email</Label>
          <Input id={`${id}-email`} type="email" value={values.email} onChange={set("email")} maxLength={PROMOTER_LIMITS.email} autoComplete="off" disabled={isBusy} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-phone`}>Phone</Label>
          <Input id={`${id}-phone`} type="tel" value={values.phone} onChange={set("phone")} maxLength={PROMOTER_LIMITS.phone} autoComplete="off" disabled={isBusy} />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-notes`}>Notes</Label>
        <Textarea id={`${id}-notes`} value={values.notes} onChange={set("notes")} maxLength={PROMOTER_LIMITS.notes} disabled={isBusy} rows={4} />
      </div>
      <div className="flex flex-wrap gap-3 pt-2">
        <Button type="submit" disabled={isBusy}>
          {isSaving ? "Saving..." : promoter ? "Save changes" : "Add promoter"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isBusy}>Cancel</Button>
      </div>
    </form>
  )
}
