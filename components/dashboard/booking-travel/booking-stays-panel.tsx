"use client"

import { dateTimeControls, incompleteDateTimeField, incompleteDateTimeMessage } from "@/lib/calendar-date"
import { useId, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  createBookingStay, deleteBookingStay, getBookingTravel, updateBookingStay, type BookingStay,
} from "@/lib/actions/booking-travel"
import { STAY_MEAL_LABELS, STAY_MEAL_VALUES, bookingStaySchema, firstIssue, type BookingStayInput } from "@/lib/booking-travel-validation"
import {
  DeleteControl, FormActions, FormFields, TextAreaField, TextField, UnavailablePart, selectClass, shortTime, useLastLoaded, useRetriedPart,
  useEditorSwitchGuard, useGuardedAction, useReportEditorState, type EditorState,
} from "./form-kit"

type StayDraft = {
  name: string
  address: string
  check_in_on: string
  check_out_on: string
  confirmation_ref: string
  notes: string
  phone: string
  web: string
  booking_name: string
  early_check_in: string
  late_check_out: string
  breakfast_by: string
  dinner_by: string
  room_credit: string
}

// Review TRAVEL-01: whole minutes edit as HH:MM; stored seconds are kept (same rule as travel legs),
// so a notes-only edit never rewrites 06:45:30 as 06:45. Changing or clearing the time still works.
function editableTime(value: string | null | undefined): string {
  if (!value) return ""
  return value.endsWith(":00") ? (shortTime(value) ?? "") : value
}

function draftFrom(stay?: BookingStay): StayDraft {
  return {
    name: stay?.name ?? "",
    address: stay?.address ?? "",
    check_in_on: stay?.check_in_on ?? "",
    check_out_on: stay?.check_out_on ?? "",
    confirmation_ref: stay?.confirmation_ref ?? "",
    notes: stay?.notes ?? "",
    phone: stay?.phone ?? "",
    web: stay?.web ?? "",
    booking_name: stay?.booking_name ?? "",
    early_check_in: editableTime(stay?.early_check_in),
    late_check_out: editableTime(stay?.late_check_out),
    breakfast_by: stay?.breakfast_by ?? "",
    dinner_by: stay?.dinner_by ?? "",
    room_credit: stay?.room_credit ?? "",
  }
}

interface BookingStaysPanelProps {
  bookingId: string
  /** null: the scoped read failed; the panel says so instead of showing an empty list. */
  stays: BookingStay[] | null
  /** Identifies this server read of the travel parts: a newer read discards a Retry result. */
  readId?: string
}

export function BookingStaysPanel({ bookingId, stays: staysRead, readId }: BookingStaysPanelProps) {
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const guard = useEditorSwitchGuard()
  // Retry re-reads only the stays, never the page (Alberto, 2026-12-11).
  const staysRetry = useRetriedPart(staysRead, readId, async () => {
    const travel = await getBookingTravel(bookingId)
    return travel.stays === "unavailable" ? undefined : travel.stays
  })
  // A failed refresh after a successful read keeps the last stays and any open editor (R09).
  const loadedStays = useLastLoaded(staysRetry.value, staysRetry.value === null)
  const stays = loadedStays.value ?? null

  return (
    <section aria-labelledby="booking-stays-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="booking-stays-heading" className="text-base font-medium text-foreground">Accommodation</h2>
        {stays !== null && !adding && (
          <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="mr-1 h-4 w-4" />
            Add accommodation
          </Button>
        )}
      </div>
      {stays === null ? (
        <UnavailablePart retryLabel="Retry accommodation" retry={staysRetry}>Accommodation could not be loaded. Reload the page to try again.</UnavailablePart>
      ) : (
        <>
          {loadedStays.stale && (
            <UnavailablePart retryLabel="Retry accommodation" retry={staysRetry}>Accommodation could not be refreshed. Showing the last loaded accommodation; unsaved changes are kept.</UnavailablePart>
          )}
          {adding && <StayForm bookingId={bookingId} onDone={() => setAdding(false)} />}
          {/* Review 4b (Alberto, 2026-12-11): after a failed re-read the last list may be out of date. */}
          {stays.length === 0 && !adding && !loadedStays.stale && (
            <p className="text-sm text-muted-foreground">No accommodation yet.</p>
          )}
          {guard.notice && editingId !== null && <p role="alert" className="text-sm text-destructive">{guard.notice}</p>}
          <ul className="space-y-3">
            {stays.map(stay => (
              <li key={stay.id}>
                {editingId === stay.id ? (
                  <StayForm bookingId={bookingId} stay={stay} onState={guard.report}
                    onDone={() => setEditingId(current => current === stay.id ? null : current)} />
                ) : (
                  <StayCard bookingId={bookingId} stay={stay} onEdit={() => guard.requestEdit(() => setEditingId(stay.id), editingId, stay.id)} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function StayCard({ bookingId, stay, onEdit }: { bookingId: string; stay: BookingStay; onEdit: () => void }) {
  const router = useRouter()
  const remove = useGuardedAction()
  const details: [string, string | null][] = [
    ["Address", stay.address],
    ["Check-in", stay.check_in_on],
    ["Check-out", stay.check_out_on],
    ["Confirmation reference", stay.confirmation_ref],
    ["Booking name", stay.booking_name],
    ["Phone", stay.phone],
    ["Website", stay.web],
    ["Early check-in", shortTime(stay.early_check_in)],
    ["Late check-out", shortTime(stay.late_check_out)],
    ["Breakfast", stay.breakfast_by ? STAY_MEAL_LABELS[stay.breakfast_by] : null],
    ["Dinner", stay.dinner_by ? STAY_MEAL_LABELS[stay.dinner_by] : null],
    ["Room credit", stay.room_credit],
    ["Notes", stay.notes],
  ]
  return (
    <article aria-label={`Accommodation: ${stay.name}`} className="min-w-0 space-y-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 break-words font-medium text-foreground">{stay.name}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onEdit} aria-label={`Edit accommodation: ${stay.name}`}>Edit</Button>
          <DeleteControl label={`Delete accommodation: ${stay.name}`} onConfirm={async () => {
            const ok = await remove.run(() => deleteBookingStay(bookingId, stay.id), "Unable to delete the accommodation. Please try again.")
            if (ok) router.refresh()
            return ok
          }} />
        </div>
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {details.filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className="min-w-0 whitespace-pre-wrap break-words">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {remove.error && <p role="alert" className="text-sm text-destructive">{remove.error}</p>}
    </article>
  )
}

function StayForm({ bookingId, stay, onDone, onState }: { bookingId: string; stay?: BookingStay; onDone: () => void; onState?: (state: EditorState) => void }) {
  const router = useRouter()
  const id = useId()
  const [draft, setDraft] = useState<StayDraft>(() => draftFrom(stay))
  const save = useGuardedAction()
  useReportEditorState(onState, draft, save.pending)
  const set = (field: keyof StayDraft) => (value: string) => setDraft(current => ({ ...current, [field]: value }))
  const fieldId = (name: string) => `${id}-${name}`

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    // Review DATA-01: a partly typed date reads as empty and would be saved as "no date".
    const incomplete = incompleteDateTimeField(dateTimeControls(event.currentTarget as HTMLFormElement))
    if (incomplete) {
      save.setError(incompleteDateTimeMessage(incomplete))
      return
    }
    const parsed = bookingStaySchema.safeParse(draft)
    if (!parsed.success) {
      save.setError(firstIssue(parsed.error))
      return
    }
    // Parsed above: the meal values are the schema's vocabulary. The actions validate again.
    const input = draft as BookingStayInput
    const ok = await save.run(
      () => stay ? updateBookingStay(bookingId, stay.id, input) : createBookingStay(bookingId, input),
      "Unable to save the accommodation. Please try again.",
    )
    if (ok) {
      onDone()
      router.refresh()
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label={stay ? "Edit accommodation" : "New accommodation"}
      className="min-w-0 space-y-4 rounded-lg border border-border bg-muted/30 p-4">
      <FormFields pending={save.pending}>
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField id={fieldId("name")} label="Accommodation name" value={draft.name} onChange={set("name")} maxLength={200} />
        <TextField id={fieldId("confirmation")} label="Confirmation reference" value={draft.confirmation_ref} onChange={set("confirmation_ref")} maxLength={100} />
        <TextField id={fieldId("check-in")} label="Check-in date" type="date" value={draft.check_in_on} onChange={set("check_in_on")} />
        <TextField id={fieldId("check-out")} label="Check-out date" type="date" value={draft.check_out_on} onChange={set("check_out_on")} />
        <TextField id={fieldId("booking-name")} label="Booking name" value={draft.booking_name} onChange={set("booking_name")} maxLength={200} />
        <TextField id={fieldId("phone")} label="Hotel phone" type="tel" value={draft.phone} onChange={set("phone")} maxLength={100} />
        <TextField id={fieldId("web")} label="Hotel website" value={draft.web} onChange={set("web")} maxLength={500} />
        <TextField id={fieldId("room-credit")} label="Room credit" value={draft.room_credit} onChange={set("room_credit")} maxLength={200} />
        <TextField id={fieldId("early-check-in")} label="Early check-in" type="time" step={draft.early_check_in.length > 5 ? 1 : undefined} value={draft.early_check_in} onChange={set("early_check_in")} />
        <TextField id={fieldId("late-check-out")} label="Late check-out" type="time" step={draft.late_check_out.length > 5 ? 1 : undefined} value={draft.late_check_out} onChange={set("late_check_out")} />
        <MealField id={fieldId("breakfast")} label="Breakfast" value={draft.breakfast_by} onChange={set("breakfast_by")} />
        <MealField id={fieldId("dinner")} label="Dinner" value={draft.dinner_by} onChange={set("dinner_by")} />
        <TextAreaField id={fieldId("address")} label="Address" value={draft.address} onChange={set("address")} maxLength={1000} />
        <TextAreaField id={fieldId("notes")} label="Notes" value={draft.notes} onChange={set("notes")} maxLength={2000} />
      </div>
      </FormFields>
      <FormActions pending={save.pending} error={save.error} saveLabel={stay ? "Save accommodation" : "Add accommodation"} onCancel={onDone} />
    </form>
  )
}

function MealField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-foreground">{label}</label>
      <select id={id} value={value} onChange={event => onChange(event.target.value)} className={selectClass}>
        <option value="">Not set</option>
        {STAY_MEAL_VALUES.map(meal => <option key={meal} value={meal}>{STAY_MEAL_LABELS[meal]}</option>)}
      </select>
    </div>
  )
}
