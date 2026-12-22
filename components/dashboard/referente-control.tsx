"use client"

import { useId, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { assignArtistReferente, assignBookingReferente } from "@/lib/actions/referente"
import {
  REFERENTE_COPY,
  allowedReferenteChoices,
  isBookingReferenteLocked,
  previousReferenteLabel,
  referenteLabel,
  type ReferenteContext,
} from "@/lib/referente"

type ReferenteControlProps = {
  subject: { kind: "artist"; id: string } | { kind: "booking"; id: string; status: string }
  /** Stored referente user id; null = to assign. */
  current: string | null
  /** null when the team could not be loaded: the current value is shown, no change is offered. */
  context: ReferenteContext | null
  /** Open booking only: name of the referente it lost to a deactivation. Shown while it is unassigned. */
  previousName?: string | null
}

const NONE = ""

/**
 * Referente (work owner) of an artist or a booking. Work split only: it never changes who can see
 * or edit the record. Admins and the master pick any active member or none; a member can take an
 * empty slot or remove themselves. The database enforces the same rule (migration 011).
 */
export function ReferenteControl({ subject, current, context, previousName = null }: ReferenteControlProps) {
  const router = useRouter()
  const selectId = useId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const choices = context ? allowedReferenteChoices(current, context) : []
  const [selected, setSelected] = useState<string>(NONE)
  const locked = subject.kind === "booking" && isBookingReferenteLocked(subject.status)
  const label = referenteLabel(current, context)
  const showPrevious = previousName !== null && previousName !== "" && subject.kind === "booking" && current === null && !locked
  const helper = subject.kind === "artist" ? "New bookings of this artist start with this referente." : null

  async function save(next: string | null) {
    setPending(true)
    setError(null)
    try {
      const result = subject.kind === "artist"
        ? await assignArtistReferente(subject.id, next, current)
        : await assignBookingReferente(subject.id, next, current, subject.status)
      if (!result.success) {
        setError(result.error ?? REFERENTE_COPY.failed)
      } else {
        setSelected(NONE)
        router.refresh()
      }
    } catch {
      setError(REFERENTE_COPY.failed)
    } finally {
      setPending(false)
    }
  }

  let action: ReactNode = null
  if (locked) {
    action = <p className="text-sm text-muted-foreground">{REFERENTE_COPY.bookingLocked}</p>
  } else if (!context) {
    action = <p className="text-sm text-muted-foreground">Team members could not be loaded. The referente cannot be changed right now.</p>
  } else if (context.canAssignAnyone) {
    action = (
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (selected === NONE) return
          void save(selected === "none" ? null : selected)
        }}
      >
        <div className="min-w-0 space-y-1">
          <label htmlFor={selectId} className="text-sm text-muted-foreground">Change referente</label>
          <select
            id={selectId}
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            disabled={pending}
            className="block h-9 w-full min-w-48 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value={NONE}>Choose…</option>
            {choices.map((choice) => (
              <option key={choice ?? "none"} value={choice ?? "none"}>
                {choice === null ? "No referente (to assign)" : referenteLabel(choice, context)}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" size="sm" disabled={pending || selected === NONE}>
          {pending ? "Saving…" : "Save referente"}
        </Button>
      </form>
    )
  } else if (choices.length === 1 && choices[0] === context.currentUserId) {
    action = <Button size="sm" variant="outline" disabled={pending} onClick={() => void save(context.currentUserId)}>{pending ? "Saving…" : "Assign to me"}</Button>
  } else if (choices.length === 1 && choices[0] === null) {
    action = <Button size="sm" variant="outline" disabled={pending} onClick={() => void save(null)}>{pending ? "Saving…" : "Remove me"}</Button>
  } else {
    action = <p className="text-sm text-muted-foreground">Only an admin can change another member&apos;s assignment.</p>
  }

  return (
    <section aria-label="Referente" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">Referente</p>
        <p className="font-medium" data-testid="referente-current">{label}</p>
        {showPrevious && <p className="text-sm text-muted-foreground" data-testid="referente-previous">{previousReferenteLabel(previousName)}</p>}
        {helper && <p className="text-xs text-muted-foreground">{helper}</p>}
      </div>
      <div className="min-w-0 space-y-1">
        {action}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </section>
  )
}
