// Plausible calendar dates (review DATE-01, DATA-01). A native date control turns a year typed
// as "26" into 0026 and, without a max, accepts six year digits; both produce a value the app
// used to save or to refuse only after the click. One range for the controls and one check for
// every schema keeps what is typed, what is confirmed and what is stored the same.

/** `min` / `max` of every date control. With a four-digit max the browser stops the year at four digits. */
export const DATE_INPUT_MIN = "1900-01-01"
export const DATE_INPUT_MAX = "2100-12-31"
/** Earliest day of anything the agency schedules or bills: bookings, events, holds, travel, stays, payments. */
export const OPERATIONAL_DATE_MIN = "2000-01-01"

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** A four-digit-year ISO day inside [min, DATE_INPUT_MAX]. Real-calendar validity is checked by the caller's schema. */
export function isPlausibleDate(value: string, min: string = DATE_INPUT_MIN): boolean {
  return ISO_DAY.test(value) && value >= min && value <= DATE_INPUT_MAX
}

export const plausibleDateMessage = (what: string, min: string = DATE_INPUT_MIN) =>
  `Enter ${what} between ${min.slice(0, 4)} and ${DATE_INPUT_MAX.slice(0, 4)}`

type Control = { type?: string; validity?: { badInput?: boolean }; id?: string; labels?: ArrayLike<{ textContent: string | null }> | null; getAttribute?: (name: string) => string | null }

/**
 * Name of the first date or time control that is only partly typed (for example day and month
 * without the year), or null. The browser reports such a control with an EMPTY value, so a form
 * that reads the value alone would save "no date" while a date is still on screen.
 */
export function incompleteDateTimeField(controls: Iterable<Control | null | undefined>): string | null {
  for (const control of controls) {
    if (!control || (control.type !== "date" && control.type !== "time")) continue
    if (!control.validity?.badInput) continue
    const label = control.labels?.[0]?.textContent?.trim() || control.getAttribute?.("aria-label") || "date"
    return label
  }
  return null
}

/** Fixed message for a partly typed date or time. */
export const incompleteDateTimeMessage = (label: string) => `Complete or clear ${label.toLowerCase()} before saving.`

/** The date and time controls inside a container (a form, a dialog, a panel). */
export function dateTimeControls(root: ParentNode | null | undefined): HTMLInputElement[] {
  return root ? Array.from(root.querySelectorAll<HTMLInputElement>('input[type="date"], input[type="time"]')) : []
}
