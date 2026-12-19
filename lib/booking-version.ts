/**
 * BF02 (Alberto, 2026-12-08, rule A: conflict without write). A booking save carries the
 * `updated_at` of the copy its draft was loaded from, as the exact string the server read
 * returned. It is never parsed into a JS Date (which would drop microseconds): Postgres compares
 * it with the stored value in the same UPDATE statement that writes, so a booking changed in the
 * meantime (another tab, another member) is not written at all.
 */

/** A timestamptz as PostgREST returns it, e.g. 2026-12-11T09:15:02.123456+00:00. */
export const BOOKING_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/;

export function isBookingVersion(value: unknown): value is string {
  return typeof value === "string" && BOOKING_VERSION_PATTERN.test(value);
}

export const BOOKING_SAVE_CONFLICT_MESSAGE =
  "This booking changed after you opened it (for example, in another tab). Nothing was saved and your changes are still on this page. Load the current booking, check it, then make your changes again and save.";

export const BOOKING_CURRENT_LOADED_NOTICE =
  "The current booking is loaded. Your unsaved changes were replaced by the saved booking; make them again and save.";
