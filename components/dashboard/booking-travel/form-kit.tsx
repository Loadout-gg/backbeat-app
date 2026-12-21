"use client"

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"

/**
 * Duplicate-submit guard shared by the travel, accommodation and travel-document forms:
 * one request at a time (ref, not state, so a double click in the same tick is ignored),
 * fixed error copy on failure, and the caller keeps its draft so a retry resends it.
 */
export function useGuardedAction() {
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(
    action: () => Promise<{ success: boolean; error?: string }>,
    fallback: string,
  ): Promise<boolean> {
    if (inFlight.current) return false
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const result = await action()
      if (!result.success) {
        setError(result.error || fallback)
        return false
      }
      return true
    } catch {
      // The request may or may not have reached the server: say so, never claim success.
      setError("Unable to confirm the change. Reload the page before retrying.")
      return false
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return { pending, error, setError, run }
}

export const EDITOR_SWITCH_BLOCKED = "Save or cancel the open form before editing another row."

export type EditorState = { pending: boolean; dirty: boolean }

/**
 * Review R08: a panel opens one row editor at a time. Replacing it would silently drop its unsaved
 * draft, or the outcome of a save still pending. The open editor reports its state; switching to
 * another row is refused, with a visible reason, while its draft differs from what it opened with:
 * that covers an edited draft being saved too, which stays until the save succeeds. An unedited
 * form has nothing to lose, so it may be replaced even while its (unchanged) save is pending.
 */
export function useEditorSwitchGuard() {
  const state = useRef<EditorState>({ pending: false, dirty: false })
  const [notice, setNotice] = useState("")
  const report = useCallback((next: EditorState) => { state.current = next }, [])
  const requestEdit = (open: () => void, current: string | null, next: string) => {
    if (current !== null && current !== next && state.current.dirty) {
      setNotice(EDITOR_SWITCH_BLOCKED)
      return
    }
    setNotice("")
    open()
  }
  return { report, requestEdit, notice, clearNotice: () => setNotice("") }
}

/** Reports whether the form's draft differs from the one it opened with, and whether a save is pending. */
export function useReportEditorState(report: ((state: EditorState) => void) | undefined, draft: unknown, pending: boolean) {
  const [initial] = useState(() => JSON.stringify(draft))
  const dirty = JSON.stringify(draft) !== initial
  useEffect(() => { report?.({ pending, dirty }) }, [report, pending, dirty])
  useEffect(() => () => report?.({ pending: false, dirty: false }), [report])
}

const controlClass = "h-9 min-w-0 text-sm"
export const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"

export function TextField({ id, label, value, onChange, type = "text", maxLength, autoComplete = "off", className, step }: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  type?: "text" | "date" | "time" | "tel"
  maxLength?: number
  autoComplete?: string
  className?: string
  step?: number
}) {
  return (
    <div className={className ? `min-w-0 ${className}` : "min-w-0"}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-foreground">{label}</label>
      <Input id={id} type={type} value={value} maxLength={maxLength} autoComplete={autoComplete} step={step}
        onChange={event => onChange(event.target.value)} className={controlClass} />
    </div>
  )
}

export function TextAreaField({ id, label, value, onChange, maxLength, className }: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  maxLength?: number
  className?: string
}) {
  return (
    <div className={className ? `min-w-0 ${className}` : "min-w-0"}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-foreground">{label}</label>
      <Textarea id={id} value={value} maxLength={maxLength} onChange={event => onChange(event.target.value)}
        className="min-h-[72px] min-w-0 resize-y text-sm" />
    </div>
  )
}

/**
 * Field group of an inline form. While the submitted draft is in flight the fields are locked,
 * so nothing typed after the click can be dropped when the form closes on success. On a failure
 * the lock lifts and the draft is still there for a retry.
 */
export function FormFields({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={pending} aria-busy={pending} className="m-0 min-w-0 space-y-4 border-0 p-0 disabled:opacity-70">
      {children}
    </fieldset>
  )
}

/** Save / cancel row of an inline form; the error stays visible next to the retry button. */
export function FormActions({ pending, error, saveLabel, onCancel }: {
  pending: boolean
  error: string | null
  saveLabel: string
  onCancel: () => void
}) {
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" aria-disabled={pending} className="aria-disabled:cursor-wait aria-disabled:opacity-50">
          {pending ? "Saving..." : saveLabel}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </div>
  )
}

/**
 * Inline confirmation for a change that takes something out of view (delete, end relationship),
 * the same pattern as the booking delete control. Never used for a read or a download.
 */
export function DeleteControl({ label, onConfirm, trigger = "Delete", question = "Delete?", confirm = "Yes, delete", working = "Deleting..." }: {
  label: string
  onConfirm: () => Promise<boolean>
  trigger?: string
  question?: string
  confirm?: string
  working?: string
}) {
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  if (!confirming) {
    return (
      <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(true)} aria-label={label}>
        {trigger}
      </Button>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{question}</span>
      <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={async () => {
        if (inFlight.current) return
        inFlight.current = true
        setPending(true)
        try {
          if (await onConfirm()) setConfirming(false)
        } finally {
          inFlight.current = false
          setPending(false)
        }
      }}>
        {pending ? working : confirm}
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setConfirming(false)}>Cancel</Button>
    </div>
  )
}

export function UnavailableNotice({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-lg border border-border p-4 text-sm text-muted-foreground">{children}</p>
}

/** One read of a travel part whose value is shown: a page read or a Retry result (see useRetriedPart). */
export type PartReadSource = { readonly byRetry: boolean }

/** Retry of one travel part: re-reads that part only (see useRetriedPart). */
export type PartRetry = { retry: () => void; pending: boolean; failed: boolean }

/**
 * Review R09: one travel part whose read failed, with its own retry. Retry re-reads only this
 * part (useRetriedPart), never the whole page, so the booking editor and every open draft stay
 * mounted even when the booking read itself is failing (Alberto, 2026-12-11).
 */
export function UnavailablePart({ children, retryLabel, retry }: { children: ReactNode; retryLabel: string; retry: PartRetry }) {
  return (
    <div className="space-y-2">
      <UnavailableNotice>{children}</UnavailableNotice>
      {retry.failed && !retry.pending && <p role="status" className="text-sm text-muted-foreground">Still unavailable. Please try again.</p>}
      <Button type="button" variant="outline" disabled={retry.pending} aria-label={retryLabel} onClick={retry.retry}>
        {retry.pending ? "Retrying…" : retryLabel}
      </Button>
    </div>
  )
}

/**
 * Alberto, 2026-12-11: Retry on a travel part calls that part's read directly instead of
 * refreshing the page, so a failing booking read cannot replace the editor and lose an open draft.
 * The value read on Retry is used only until the next page read of the part arrives, success or
 * failure (Codex P2 on #86): every change of `read` or `readId` starts a new page read, and a Retry
 * result belongs to the page read it was started from. `readId` identifies one server read, so two
 * failed page reads in a row are told apart. `load` answers undefined when the part is still unavailable.
 * `source` is a new object for every read whose value is shown (each page read and each Retry result), so a
 * read that brings the same value as the one before is still a new read (owner retest of #86 at 5fb5cc2).
 * `source.byRetry` tells a Retry result (read after the click) from a page read.
 */
export function useRetriedPart<T>(read: T, readId: string | undefined, load: () => Promise<T | undefined>): { value: T; source: PartReadSource } & PartRetry {
  const [page, setPage] = useState({ read, readId, generation: 0, byRetry: false })
  const [retried, setRetried] = useState<{ generation: number; value: T; byRetry: true } | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const inFlight = useRef(false)
  let generation = page.generation
  if (!Object.is(page.read, read) || page.readId !== readId) {
    generation = page.generation + 1
    setPage({ read, readId, generation, byRetry: false })
    setRetried(null)
    setFailed(false)
  }
  const current = retried && retried.generation === generation ? retried : null
  const value = current ? current.value : read
  const source: PartReadSource = current ?? page
  const retry = () => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setFailed(false)
    const startedAt = generation
    load().then(
      (next) => { if (next === undefined) setFailed(true); else setRetried({ generation: startedAt, value: next, byRetry: true }) },
      () => setFailed(true),
    ).finally(() => { inFlight.current = false; setPending(false) })
  }
  return { value, source, retry, pending, failed }
}

/**
 * Review R09 (Codex P2 on #86): a page refresh (after a save) re-reads every travel part, so a
 * part that loaded before can fail on that request. It then keeps its last loaded value, so its list and any open editor
 * (with its unsaved draft) stay mounted; `stale` says the refresh failed. A part that never loaded
 * has no value and still shows its unavailable state.
 */
export function useLastLoaded<T>(current: T, unavailable: boolean): { value: T | undefined; stale: boolean } {
  const [last, setLast] = useState<{ value: T } | null>(unavailable ? null : { value: current })
  if (!unavailable && (last === null || last.value !== current)) setLast({ value: current })
  if (!unavailable) return { value: current, stale: false }
  return last ? { value: last.value, stale: true } : { value: undefined, stale: false }
}

/** "21:15:00" -> "21:15"; null stays null. Display only. */
export function shortTime(value: string | null): string | null {
  return value ? value.slice(0, 5) : null
}
