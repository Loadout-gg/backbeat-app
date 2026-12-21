"use server";

import { readCompleteCollection } from "@/lib/read-complete-collection";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { getCurrentWorkspaceId } from "./workspace";
import { isWorkspaceUnavailable, WORKSPACE_UNAVAILABLE_MESSAGE } from "@/lib/workspace-unavailable";
import type { BookingFeeCurrency } from "@/lib/booking-fee";
import type { BookingShowDetails } from "@/lib/booking-show-details";
import { BOOKING_COMPLETED_DELETE_MESSAGE, bookingTransitionBlock, canTransitionBooking, type BookingStatus, type BookingTransitionBlock } from "@/lib/booking-status";
import { configuredCalendarDay } from "@/lib/calendar-day";
import { createBookingSchema, updateBookingSchema, bookingStatusSchema, bookingIdSchema } from "@/lib/booking-validation";
import { BOOKING_SAVE_CONFLICT_MESSAGE, isBookingVersion } from "@/lib/booking-version";
import { BOOKING_EVENT_COPY, CONVERTED_BOOKING_CANCELLED_SQLSTATE, isBookingPromoterViolation, isBookingWithEventDeleteViolation } from "@/lib/booking-event";
import {
  BOOKING_HAS_PAYMENTS_MESSAGE, COMMISSION_CURRENCY_CHANGED_MESSAGE, COMMISSION_WITHIN_FEE_MESSAGE, FEE_CURRENCY_LOCKED_MESSAGE,
  artistDefaultCommission, defaultCommissionPrefill,
  type CommissionMode, type CommissionType,
} from "@/lib/booking-finance";

export interface Booking extends Partial<BookingShowDetails> {
  fee_amount_minor: number | null;
  fee_currency: BookingFeeCurrency | null;
  id: string;
  workspace_id: string;
  artist_id: string;
  date: string;
  start_time: string;
  duration_minutes: number | null;
  notes: string | null;
  venue_name: string | null;
  venue_address: string | null;
  contact_name_main: string | null;
  contact_phone_main: string | null;
  contact_email_main: string | null;
  status: BookingStatus;
  /** Present after migration 006; only meaningful while status is "hold". */
  hold_expires_on?: string | null;
  /** Present after migration 008. Optional promoter from the directory; the free-text main contact is separate. */
  promoter_id?: string | null;
  /** Present after migration 007. Percent values are basis points, fixed values minor units of the fee currency. */
  commission_type?: CommissionType | null;
  commission_value?: number | null;
  commission_mode?: CommissionMode | null;
  tax_note?: string | null;
  /** Present after migration 011. Inherited from the artist at creation (database trigger). */
  referente_user_id?: string | null;
  created_at: string;
  updated_at: string;
  artist?: {
    id: string;
    stage_name: string | null;
    name: string | null;
    surname: string | null;
    location: string | null;
    fee: number | null;
    currency: string | null;
    profile_image_url: string | null;
  } | null;
}

export interface BookingWithArtist extends Booking {
  artist: {
    id: string;
    stage_name: string | null;
    name: string | null;
    surname: string | null;
    location: string | null;
    fee: number | null;
    currency: string | null;
    profile_image_url: string | null;
    /** Only on the single-booking read (getBooking), after migration 007. */
    default_commission_type?: string | null;
    default_commission_value?: number | null;
    default_commission_mode?: string | null;
    default_commission_currency?: string | null;
  };
}

// List projections (R17/F19): each caller receives only the fields it renders or
// computes from (duration_minutes: start–end and "next day" times, F20). Notes, contacts, fees, workspace_id and the artist's fee never leave
// the server through a list read; the single-booking detail read (getBooking) is the
// only wide read. Keep these in sync with tests/unit/bookings-read-projection.test.ts.
const BOOKING_LIST_COLUMNS = {
  calendar: "id,artist_id,date,start_time,duration_minutes,status",
  dashboard: "id,artist_id,date,start_time,duration_minutes,status,venue_name,venue_address,artist:artists(stage_name,name)",
  list: "id,artist_id,date,start_time,duration_minutes,status,hold_expires_on,created_at,referente_user_id,venue_name,venue_address,artist:artists(stage_name,name)",
} as const;
const CREATED_BOOKING_COLUMNS = "id,artist_id,date";

type BookingArtistName = { stage_name: string | null; name: string | null } | null;
/** Artist profile calendar and the same-day notice of the new booking dialog. */
export type BookingCalendarItem = Pick<Booking, "id" | "artist_id" | "date" | "start_time" | "duration_minutes" | "status">;
/** Dashboard "Bookings in progress" cards. */
export type BookingDashboardItem = BookingCalendarItem &
  Pick<Booking, "venue_name" | "venue_address"> & { artist: BookingArtistName };
/** Bookings list page (server-rendered) and server-only counts on the detail page. */
export type BookingListItem = BookingDashboardItem & Pick<Booking, "created_at" | "hold_expires_on"> & { referente_user_id: string | null };
export type BookingFields = keyof typeof BOOKING_LIST_COLUMNS;
type BookingRows = { calendar: BookingCalendarItem; dashboard: BookingDashboardItem; list: BookingListItem };
/** What createBooking returns to the dialog: identity, artist check and the saved date. */
export type CreatedBooking = Pick<Booking, "id" | "artist_id" | "date">;

// Fixed user-facing copy: provider/database messages are logged, never returned.
const TRANSITION_BLOCK_MESSAGES: Record<BookingTransitionBlock, string> = {
  not_allowed: "This status change is not allowed.",
  not_performed_yet: "A booking can be marked as completed only on or after its date.",
};
const BOOKING_NOT_FOUND = "Booking not found";
// Fixed copy for a failed single-booking read; the provider message is never shown.
const BOOKING_LOAD_FAILED = "Unable to load the booking.";
const BOOKING_CHANGED_ELSEWHERE = "This booking was changed elsewhere. Reload and try again.";
const CREATE_FAILED = "Unable to create booking. Please try again.";
/** Only for this workspace's own booking created under the same key with other details. */
const BOOKING_ALREADY_CREATED_MESSAGE = "A booking from this form was already saved with different details. Check Bookings before saving again.";
/** BF02: distinct from every other failure, so the editor can offer to load the current booking. */
const SAVE_CONFLICT = { success: false, error: BOOKING_SAVE_CONFLICT_MESSAGE, conflict: true } as const;


type ProviderError = { code?: string | null; message?: string | null } | null;
/** Migration 007: BB005 fee currency locked by payments; 23514 on the commission-within-fee CHECK. */
function financeErrorMessage(error: ProviderError): string | null {
  if (error?.code === "BB005") return FEE_CURRENCY_LOCKED_MESSAGE;
  // The provider message is only inspected for the constraint name, never returned.
  if (error?.code === "23514" && error.message?.includes("bookings_commission_within_fee_check")) {
    return COMMISSION_WITHIN_FEE_MESSAGE;
  }
  return null;
}
/** SQLSTATEs raised by backbeat_enforce_booking_status (migration 006). */
const COMPLETED_FUTURE_DATE_MESSAGE = "A completed booking cannot be moved to a future date.";
function lifecycleErrorMessage(error: ProviderError): string | null {
  if (error?.code === "BB002") return TRANSITION_BLOCK_MESSAGES.not_allowed;
  if (error?.code === "BB003") return COMPLETED_FUTURE_DATE_MESSAGE;
  return null;
}

// failOnError is retained for source compatibility only.
// Collection/auth failures always reject; false no longer means "return []".
export async function getBookings<F extends BookingFields = "list">(
  options: { artistId?: string; failOnError?: boolean; fields?: F } = {}
): Promise<BookingRows[F][]> {
  const fields = options.fields ?? "list";
  if (!Object.hasOwn(BOOKING_LIST_COLUMNS, fields)) throw new Error("Invalid booking fields");
  const columns: string = BOOKING_LIST_COLUMNS[fields];
  if (
    options.artistId !== undefined &&
    !createBookingSchema.shape.artistId.safeParse(options.artistId).success
  ) {
    throw new Error("Invalid artist ID");
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) {
    throw new Error("Unable to load bookings. Please try again.");
  }
  if (!user) throw new Error("Not authenticated");

  const workspaceId = await getCurrentWorkspaceId();

  try {
    return await readCompleteCollection<BookingRows[F]>(async (from, to) => {
      let query = supabase
        .from("bookings")
        .select(columns, { count: "exact" })
        .eq("workspace_id", workspaceId);

      if (options.artistId !== undefined) {
        query = query.eq("artist_id", options.artistId);
      }

      const { data, error, count } = await query
        .order("date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to);

      return {
        data: data as unknown as BookingRows[F][] | null,
        error,
        count,
      };
    }, "Bookings");
  } catch {
    throw new Error("Unable to load bookings. Please try again.");
  }
}

/**
 * BOOK-CRE-01: `operationId` is the new booking's id and the idempotency key. The dialog creates
 * one per creation intent and sends it again on every retry, so a retry after a lost response
 * adopts the booking the first attempt created instead of adding a second one.
 */
export async function createBooking(formData: {
  artistId: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  notes?: string;
  promoterId?: string;
}, operationId: string): Promise<{ success: boolean; error?: string; booking?: CreatedBooking }> {
  const validation = createBookingSchema.safeParse(formData);
  if (!validation.success) return { success: false, error: validation.error.issues[0].message };
  if (!bookingIdSchema.safeParse(operationId).success) return { success: false, error: CREATE_FAILED };
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Not authenticated" };
  }

  const workspaceId = await getCurrentWorkspaceId();

  // The artist default commission is copied once, at creation; later edits of the default do
  // not rewrite existing bookings. A booking is created without a fee, so only a percent
  // default can be copied here: a fixed default is in its own currency and is prefilled by
  // the editor when the booking gets a fee in that currency (defaultCommissionPrefill).
  const { data: artistRow, error: artistError } = await supabase
    .from("artists")
    .select("id, default_commission_type, default_commission_value, default_commission_mode, default_commission_currency")
    .eq("id", formData.artistId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (artistError) {
    console.error("Error reading the artist default commission:", artistError);
    return { success: false, error: "Unable to create booking. Please try again." };
  }
  if (!artistRow) return { success: false, error: "Artist not found" };
  const prefill = defaultCommissionPrefill(artistDefaultCommission(artistRow), null);
  const commission = prefill.status === "applied"
    ? { commission_type: prefill.commission.type, commission_value: prefill.commission.value, commission_mode: prefill.commission.mode }
    : {};

  const submitted = {
    artist_id: formData.artistId,
    date: formData.date,
    start_time: formData.startTime,
    duration_minutes: formData.durationMinutes || null,
    notes: formData.notes || null,
    promoter_id: validation.data.promoterId ?? null,
  };
  const { data: booking, error } = await supabase
    .from("bookings")
    .insert({
      id: operationId,
      workspace_id: workspaceId,
      artist_id: submitted.artist_id,
      date: submitted.date,
      start_time: submitted.start_time,
      duration_minutes: submitted.duration_minutes,
      notes: submitted.notes,
      status: "in_progress",
      ...(validation.data.promoterId ? { promoter_id: validation.data.promoterId } : {}),
      ...commission,
    })
    .select(CREATED_BOOKING_COLUMNS)
    .single();

  if (error?.code === "23505") {
    // The id is taken. Adopt it only when it is this workspace's booking with the submitted
    // details (the first attempt of this intent landed). A row this user cannot read gets the
    // generic copy: the reply never says that the id exists elsewhere. The details are compared
    // by the database (filters), so no private column is read back.
    const ownBooking = () => supabase
      .from("bookings")
      .select(CREATED_BOOKING_COLUMNS)
      .eq("id", operationId)
      .eq("workspace_id", workspaceId);
    const { data: own, error: ownError } = await ownBooking().maybeSingle();
    if (ownError || !own) {
      if (ownError) console.error("Error reading the booking of a repeated creation:", ownError);
      return { success: false, error: CREATE_FAILED };
    }
    let same = ownBooking().eq("artist_id", submitted.artist_id).eq("date", submitted.date).eq("start_time", submitted.start_time);
    same = submitted.duration_minutes === null ? same.is("duration_minutes", null) : same.eq("duration_minutes", submitted.duration_minutes);
    same = submitted.notes === null ? same.is("notes", null) : same.eq("notes", submitted.notes);
    same = submitted.promoter_id === null ? same.is("promoter_id", null) : same.eq("promoter_id", submitted.promoter_id);
    const { data: existing, error: sameError } = await same.maybeSingle();
    if (sameError) {
      console.error("Error reading the booking of a repeated creation:", sameError);
      return { success: false, error: CREATE_FAILED };
    }
    if (!existing) return { success: false, error: BOOKING_ALREADY_CREATED_MESSAGE };
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/bookings");
    revalidatePath("/dashboard/artists");
    const row = existing as unknown as CreatedBooking;
    return { success: true, booking: { id: row.id, artist_id: row.artist_id, date: row.date } };
  }
  if (error) {
    console.error("Error creating booking:", error);
    if (isBookingPromoterViolation(error)) return { success: false, error: BOOKING_EVENT_COPY.promoterGone };
    return { success: false, error: CREATE_FAILED };
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/artists");

  return { success: true, booking: booking as CreatedBooking };
}

export async function updateBookingStatus(
  bookingId: string,
  status: BookingStatus,
  expectedStatus: BookingStatus
): Promise<{ success: boolean; error?: string }> {
  if (!bookingIdSchema.safeParse(bookingId).success) return { success: false, error: "Invalid booking ID" };
  if (!bookingStatusSchema.safeParse(status).success || !bookingStatusSchema.safeParse(expectedStatus).success) {
    return { success: false, error: "Invalid booking status" };
  }
  // Graph check before any backend access; the date rule needs the stored date (below).
  if (!canTransitionBooking(expectedStatus, status)) {
    return { success: false, error: TRANSITION_BLOCK_MESSAGES.not_allowed };
  }
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Not authenticated" };
  }

  const workspaceId = await getCurrentWorkspaceId();
  const today = configuredCalendarDay();

  // Compare-and-set: the write matches only while the stored status is still the one
  // the user saw. "completed" additionally requires the stored date to be today or earlier.
  let write = supabase
    .from("bookings")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", bookingId)
    .eq("workspace_id", workspaceId)
    .eq("status", expectedStatus);
  if (status === "completed") write = write.lte("date", today);
  const { data: changedBooking, error } = await write.select("id").maybeSingle();

  if (error) {
    console.error("Error updating booking status:", error);
    if (error.code === CONVERTED_BOOKING_CANCELLED_SQLSTATE) {
      return { success: false, error: BOOKING_EVENT_COPY.convertedStaysCancelled };
    }
    return {
      success: false,
      error: lifecycleErrorMessage(error) ?? "Unable to update the booking status. Please try again.",
    };
  }

  if (!changedBooking) {
    // Zero rows: tell a stale status apart from a missing or out-of-workspace booking.
    const { data: current, error: readError } = await supabase
      .from("bookings")
      .select("id, status, date")
      .eq("id", bookingId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (readError) {
      console.error("Error reading booking after a status conflict:", readError);
      return { success: false, error: "Unable to update the booking status. Please try again." };
    }
    if (!current) return { success: false, error: BOOKING_NOT_FOUND };
    if (current.status !== expectedStatus) return { success: false, error: BOOKING_CHANGED_ELSEWHERE };
    const block = bookingTransitionBlock(expectedStatus, status, current.date, today);
    return { success: false, error: block ? TRANSITION_BLOCK_MESSAGES[block] : BOOKING_CHANGED_ELSEWHERE };
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/artists");
  revalidatePath(`/dashboard/bookings/${bookingId}`);
  // Cancelling a converted booking also cancels its event (migration 008 trigger).
  if (status === "cancelled") revalidatePath("/dashboard/events", "layout");

  return { success: true };
}

export async function deleteBooking(
  bookingId: string
): Promise<{ success: boolean; error?: string }> {
  if (!bookingIdSchema.safeParse(bookingId).success) return { success: false, error: "Invalid booking ID" };
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Not authenticated" };
  }

  const workspaceId = await getCurrentWorkspaceId();

  const { data: changedBooking, error } = await supabase
    .from("bookings")
    .delete()
    .eq("id", bookingId)
    .eq("workspace_id", workspaceId)
    // A completed booking is history and is never deleted (app guard; see BOOKING_COMPLETED_DELETE_MESSAGE).
    .neq("status", "completed")
    .select("id")
    .maybeSingle();

  if (error) {
    // A booking that has an event is kept (migration 008); cancelling it is the way out.
    if (isBookingWithEventDeleteViolation(error)) return { success: false, error: BOOKING_EVENT_COPY.bookingHasEvent };
    console.error("Error deleting booking:", error);
    // PostgreSQL reports the RESTRICT FK as 23503 or 23001 depending on its version.
    const hasPayments = (error.code === "23503" || error.code === "23001") &&
      error.message?.includes('"booking_payments_booking_fkey"');
    return { success: false, error: hasPayments ? BOOKING_HAS_PAYMENTS_MESSAGE : "Unable to delete booking. Please try again." };
  }
  if (!changedBooking) {
    // Nothing deleted: say why when the booking exists but is completed.
    const { data: kept } = await supabase
      .from("bookings")
      .select("status")
      .eq("id", bookingId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    return { success: false, error: kept?.status === "completed" ? BOOKING_COMPLETED_DELETE_MESSAGE : BOOKING_NOT_FOUND };
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/artists");

  return { success: true };
}

/**
 * One booking of the selected workspace (review BOOK-READ-08). Resolves null only when no row is
 * returned: a malformed ID, an absent row, a row of another workspace and a row hidden by RLS
 * all look the same. A provider error rejects with fixed copy, so a failed read is never shown
 * as "not found".
 */
export async function getBooking(
  bookingId: string
): Promise<BookingWithArtist | null> {
  if (!bookingIdSchema.safeParse(bookingId).success) return null;
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  // Alberto, 2026-12-11 (4a): Auth being unavailable is a failed read, not a missing booking.
  // Only a missing session (no user, or AuthSessionMissingError) keeps the null answer.
  if (authError && authError.name !== "AuthSessionMissingError") {
    console.error("Error fetching booking", { code: authError.code ?? "auth" });
    throw new Error(BOOKING_LOAD_FAILED);
  }
  if (!user) return null;

  const workspaceId = await getCurrentWorkspaceId();

  const { data: booking, error } = await supabase
    .from("bookings")
    .select(
      `
      *,
      artist:artists(id, stage_name, name, surname, location, fee, currency, profile_image_url,
        default_commission_type, default_commission_value, default_commission_mode, default_commission_currency)
    `
    )
    .eq("id", bookingId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (error) {
    // SQLSTATE only: the provider message can echo stored values.
    console.error("Error fetching booking", { code: error.code ?? "unknown" });
    throw new Error(BOOKING_LOAD_FAILED);
  }
  if (!booking) return null;

  return booking as BookingWithArtist;
}

export async function updateBooking(
  bookingId: string,
  patch: {
    fee_amount_minor?: number | null;
    fee_currency?: string | null;
    commission_type?: string | null;
    commission_value?: number | null;
    commission_mode?: string | null;
    expected_fee_currency?: string;
    tax_note?: string | null;
    date?: string;
    start_time?: string;
    duration_minutes?: number | null;
    notes?: string | null;
    hold_expires_on?: string | null;
    promoter_id?: string | null;
    venue_name?: string | null;
    venue_address?: string | null;
    contact_name_main?: string | null;
    contact_phone_main?: string | null;
    contact_email_main?: string | null;
  } & Partial<BookingShowDetails>,
  /** BF02: updated_at of the read the draft was loaded from, untouched (see lib/booking-version.ts). */
  expectedVersion: string
): Promise<{ success: boolean; error?: string; conflict?: true; version?: string }> {
  if (!bookingIdSchema.safeParse(bookingId).success) return { success: false, error: "Invalid booking ID" };
  if (!isBookingVersion(expectedVersion)) return SAVE_CONFLICT;
  const validation = updateBookingSchema.safeParse(patch);
  if (!validation.success) return { success: false, error: validation.error.issues[0].message };
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Not authenticated" };
  }

  let workspaceId: string;
  try {
    workspaceId = await getCurrentWorkspaceId();
  } catch (error) {
    // F1 (#86 review): nothing was written, so say so with a result, not a rejection.
    if (isWorkspaceUnavailable(error)) return { success: false, error: WORKSPACE_UNAVAILABLE_MESSAGE };
    throw error;
  }

  // Only update fields that are in the bookings table schema
  const dbPatch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  // The schema is the write allowlist and carries normalized M2 values.
  const { expected_fee_currency: expectedFeeCurrency, ...columns } = validation.data;
  for (const [field, value] of Object.entries(columns)) {
    if (value !== undefined) dbPatch[field] = value;
  }
  // A fixed commission is minor units of the fee currency it was entered in. Without the fee
  // in the same patch, the write applies only while that currency is still the saved one.
  const commissionCurrency = validation.data.commission_type === "fixed" && validation.data.fee_currency === undefined
    ? expectedFeeCurrency
    : undefined;
  if (validation.data.commission_type === "fixed" && validation.data.fee_currency === undefined && !commissionCurrency) {
    return { success: false, error: COMMISSION_CURRENCY_CHANGED_MESSAGE };
  }

  // Decision 6, application side: with payments recorded the fee amount may change but the
  // currency may not (also not by clearing the fee). The database trigger (BB005) is the
  // backstop for a payment recorded between this read and the write.
  if (validation.data.fee_currency !== undefined) {
    const currencyQuery = supabase
      .from("bookings")
      .select("id")
      .eq("id", bookingId)
      .eq("workspace_id", workspaceId);
    const { data: matchingCurrency, error: currentError } = await (validation.data.fee_currency === null
      ? currencyQuery.is("fee_currency", null)
      : currencyQuery.eq("fee_currency", validation.data.fee_currency)).maybeSingle();
    if (currentError) {
      console.error("Error reading the booking fee currency:", currentError);
      return { success: false, error: "Unable to save booking. Please try again." };
    }
    if (!matchingCurrency) {
      const { count, error: countError } = await supabase
        .from("booking_payments")
        .select("id", { count: "exact", head: true })
        .eq("booking_id", bookingId)
        .eq("workspace_id", workspaceId);
      if (countError || typeof count !== "number") {
        console.error("Error counting booking payments:", countError);
        return { success: false, error: "Unable to save booking. Please try again." };
      }
      if (count > 0) return { success: false, error: FEE_CURRENCY_LOCKED_MESSAGE };
    }
  }

  // BOOK-STATE-07: the same day as the completion guard (configured calendar, UTC when unset).
  // A completed booking keeps a date on or before today; the database backstop allows tomorrow (UTC).
  const futureDate = validation.data.date !== undefined && validation.data.date > configuredCalendarDay();
  // BF02: the version check and the write are one statement; a stale draft writes nothing.
  let updateQuery = supabase
    .from("bookings")
    .update(dbPatch)
    .eq("id", bookingId)
    .eq("workspace_id", workspaceId)
    .eq("updated_at", expectedVersion);
  if (commissionCurrency) updateQuery = updateQuery.eq("fee_currency", commissionCurrency);
  if (futureDate) updateQuery = updateQuery.neq("status", "completed");
  const { data: changedBooking, error } = await updateQuery
    .select("id, updated_at")
    .maybeSingle();

  if (error) {
    console.error("Error updating booking:", error);
    // 23514 with an expiry in the patch = bookings_hold_expires_on_check (status is not "hold").
    const holdExpiry = error.code === "23514" && validation.data.hold_expires_on != null
      ? "A hold expiry date can only be set while the booking is on hold."
      : null;
    return {
      success: false,
      error: lifecycleErrorMessage(error) ?? financeErrorMessage(error) ?? holdExpiry
        ?? (isBookingPromoterViolation(error) ? BOOKING_EVENT_COPY.promoterGone : null)
        ?? "Unable to save booking. Please try again.",
    };
  }
  if (!changedBooking) {
    // Distinguish a changed booking (BF02), a completed booking or a changed fee currency from a
    // booking that is gone or out of scope. Postgres compares the version: the string is not parsed here.
    const { data: stillVisible, error: readError } = await supabase
      .from("bookings")
      .select("id, status")
      .eq("id", bookingId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (readError) {
      console.error("Error reading the booking after a conditional update matched no row:", readError);
      return { success: false, error: "Unable to save booking. Please try again." };
    }
    if (stillVisible) {
      const { data: sameVersion, error: versionError } = await supabase
        .from("bookings")
        .select("id")
        .eq("id", bookingId)
        .eq("workspace_id", workspaceId)
        .eq("updated_at", expectedVersion)
        .maybeSingle();
      if (versionError) {
        console.error("Error reading the booking version after a conditional update matched no row:", versionError);
        return { success: false, error: "Unable to save booking. Please try again." };
      }
      if (!sameVersion) return SAVE_CONFLICT;
      if (futureDate && stillVisible.status === "completed") {
        return { success: false, error: COMPLETED_FUTURE_DATE_MESSAGE };
      }
      return { success: false, error: commissionCurrency ? COMMISSION_CURRENCY_CHANGED_MESSAGE : BOOKING_CHANGED_ELSEWHERE };
    }
  }
  if (!changedBooking) return { success: false, error: BOOKING_NOT_FOUND };

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/artists");
  revalidatePath(`/dashboard/bookings/${bookingId}`);

  // The new version, as the server returned it: the editor's next save is checked against it.
  const version = (changedBooking as { updated_at?: unknown }).updated_at;
  return { success: true, ...(isBookingVersion(version) ? { version } : {}) };
}
