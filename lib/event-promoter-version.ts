/**
 * EVENT-01 and PROMOTER-01 (Alberto, rule A: conflict without write; migration 016). An event or
 * promoter save carries the `updated_at` of the copy its draft was loaded from, as the exact string
 * the server read returned (never parsed: a JS Date drops microseconds). Same rule and token format
 * as bookings: see lib/booking-version.ts.
 */
export { isBookingVersion as isRecordVersion } from "./booking-version"

const versionCopy = (record: "event" | "promoter") => ({
  conflict: `This ${record} changed after you opened it (for example, in another tab). Nothing was saved and your changes are still on this page. Load the current ${record}, check it, then make your changes again and save.`,
  loaded: `The current ${record} is loaded. Your unsaved changes were replaced by the saved ${record}; make them again and save.`,
  loadFailed: `Unable to load the current ${record}. Your changes are still on this page. Please try again.`,
  gone: `This ${record} was deleted, or you no longer have access to it. Nothing was saved. Your changes are still on this page: copy anything you need before you leave.`,
  load: `Load current ${record}`,
})
export type VersionCopy = ReturnType<typeof versionCopy>

export const EVENT_VERSION_COPY = versionCopy("event")
export const PROMOTER_VERSION_COPY = versionCopy("promoter")
