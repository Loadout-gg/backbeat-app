// Native date controls (review of 4 December 2026, DATE-01 and DATA-01).
//
// Without a `max`, a date control lets the year run to six digits; the schemas then refuse the
// value after the click ("Enter a valid booking date"). DATE_INPUT_MAX is the last day every
// schema already accepts (z.string().date() takes four-digit years only), so the control and the
// save agree. It is not a business range: which years a booking, event or payment may carry
// (for example whether year 0026 is acceptable) is an open contract decision,
// request ARCH-20261207-date-acceptance.

/** `max` of every date control: with a four-digit max the browser stops the year at four digits. */
export const DATE_INPUT_MAX = "9999-12-31"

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
