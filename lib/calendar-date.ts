// Native date controls (review of 4 December 2026, DATE-01 and DATA-01).
//
// Without a `max`, a date control lets the year run to six digits; the schemas then refuse the
// value after the click ("Enter a valid booking date"). DATE_INPUT_MAX keeps the control at four
// year digits so the control and the save agree. Which years each date may carry is the
// accepted-date rule below (ARCH-20261207-date-acceptance, option B + D2).

/** `max` of every date control: with a four-digit max the browser stops the year at four digits. */
export const DATE_INPUT_MAX = "9999-12-31"

// Accepted dates (DATE-01, DOC-01; Alberto's decision of 2026-12-09 on ARCH-20261207-date-acceptance,
// option B + D2). One rule for every form and every server action that writes these dates:
// - operational dates (booking, hold expiry, event, payment due/paid, travel leg, stay): 2000 to 2100;
// - travel-document issue and expiry dates: 1900 to 2100, and an expiry never before the issue date;
// - date of birth keeps its own rule (dateOfBirthSchema). Bounds are inclusive. An empty optional
//   date stays allowed; a past date inside the range stays allowed. No database constraint.
export type DateRange = { readonly min: string; readonly max: string }
export const OPERATIONAL_DATE_RANGE: DateRange = { min: "2000-01-01", max: "2100-12-31" }
export const DOCUMENT_DATE_RANGE: DateRange = { min: "1900-01-01", max: "2100-12-31" }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** A four-digit-year ISO day inside the range. Real-calendar validity stays with the caller's schema. */
export function isDateInRange(value: string, range: DateRange): boolean {
  return ISO_DAY.test(value) && value >= range.min && value <= range.max
}

/** "Enter a booking date between 2000 and 2100": names the field and the accepted years. */
export const dateRangeMessage = (what: string, range: DateRange) =>
  `Enter ${what} between ${range.min.slice(0, 4)} and ${range.max.slice(0, 4)}`

/** Client pre-check for one date: null when empty (optional) or accepted, else the range message. */
export function dateRangeIssue(value: string | null | undefined, what: string, range: DateRange): string | null {
  if (!value) return null
  return isDateInRange(value, range) ? null : dateRangeMessage(what, range)
}

export const DOCUMENT_EXPIRY_BEFORE_ISSUE_MESSAGE = "Expiry date cannot be before the issue date"
/** True only when both dates are present and the expiry is earlier than the issue date. */
export function isExpiryBeforeIssue(issuedOn: string | null | undefined, expiresOn: string | null | undefined): boolean {
  return Boolean(issuedOn && expiresOn && expiresOn < issuedOn)
}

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
