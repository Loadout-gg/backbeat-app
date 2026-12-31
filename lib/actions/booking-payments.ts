"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { readCompleteCollection } from "@/lib/read-complete-collection";
import { getCurrentWorkspaceId } from "./workspace";
import { isWorkspaceUnavailable, WORKSPACE_UNAVAILABLE_MESSAGE } from "@/lib/workspace-unavailable";
import { bookingIdSchema } from "@/lib/booking-validation";
import { configuredCalendarDay } from "@/lib/calendar-day";
import { RECEIPT_REQUIRED_MESSAGE } from "@/lib/payment-receipt-file";
import {
  PAYMENT_ALREADY_CLOSED_MESSAGE, PAYMENT_CHANGED_ELSEWHERE_MESSAGE, PAYMENT_CORRECT_INSTEAD_MESSAGE, PAYMENT_CURRENCY_MESSAGE, PAYMENT_HISTORY_RESERVED_MESSAGE,
  PAYMENT_NEEDS_FEE_MESSAGE, PAYMENT_VERSION_PATTERN, createPaymentSchema, paymentDetailSchema, paymentDetailTakenMessage, updatePaymentSchema, voidPaymentReasonSchema,
  type BookingPayment, type CreatePaymentInput, type PaymentDetail, type UpdatePaymentInput,
} from "@/lib/booking-finance";

// Booking payments (P2, migrations 007, 010, 015 and 018). Workspace-scoped, validated, affected-row
// witness, fixed error copy: provider and database messages are logged, never returned.
// No hard delete: a payment is voided or corrected, and the original stays as history.

const PAYMENT_COLUMNS = "id, booking_id, kind, amount_minor, currency, due_on, paid_on, note, method, payee, voided_at, void_kind, void_reason, replaces_payment_id, updated_at";
const BOOKING_NOT_FOUND = "Booking not found";
const PAYMENT_NOT_FOUND = "Payment not found";
const INVALID_PAYMENT_ID = "Invalid payment ID";
const SAVE_FAILED = "Unable to save the payment. Please try again.";
const RECEIPT_BEFORE_CORRECTION_MESSAGE = "Attach a receipt to the payment before correcting it, or clear the paid date of the correction.";
const RETRY_UNCONFIRMED = "Unable to confirm this payment. Check the booking before starting another payment.";

/**
 * `conflict`: nothing was written because someone else changed the payment first: the one being
 * corrected changed after the correction was opened, or the empty method or payee has another value.
 */
type Result = { success: boolean; error?: string; conflict?: true };
const CORRECTION_CONFLICT: Result = { success: false, error: PAYMENT_CHANGED_ELSEWHERE_MESSAGE, conflict: true };

/**
 * The workspace of a payment write. A failed workspace read happens before any write, so it is
 * returned as a result, as in updateBooking (#86, F47): a rejection would read as unconfirmed.
 */
async function getWriteWorkspace(): Promise<{ workspaceId: string; failure?: never } | { workspaceId?: never; failure: Result }> {
  try {
    return { workspaceId: await getCurrentWorkspaceId() };
  } catch (error) {
    if (isWorkspaceUnavailable(error)) return { failure: { success: false, error: WORKSPACE_UNAVAILABLE_MESSAGE } };
    throw error;
  }
}

function revalidate(bookingId?: string) {
  revalidatePath("/dashboard/bookings");
  if (bookingId) revalidatePath(`/dashboard/bookings/${bookingId}`);
}

/** Payments of one booking, oldest due date first. Read failures reject; they are never an empty list. */
export async function getBookingPayments(bookingId: string): Promise<BookingPayment[]> {
  if (!bookingIdSchema.safeParse(bookingId).success) throw new Error("Invalid booking ID");
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to load payments. Please try again.");
  if (!user) throw new Error("Not authenticated");
  const workspaceId = await getCurrentWorkspaceId();

  try {
    return await readCompleteCollection<BookingPayment>(async (from, to) => {
      const { data, error, count } = await supabase
        .from("booking_payments")
        .select(PAYMENT_COLUMNS, { count: "exact" })
        .eq("workspace_id", workspaceId)
        .eq("booking_id", bookingId)
        .order("due_on", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to);
      return { data: data as unknown as BookingPayment[] | null, error, count };
    }, "Booking payments");
  } catch (error) {
    console.error("Error loading booking payments:", error);
    throw new Error("Unable to load payments. Please try again.");
  }
}

/**
 * Records a payment. `operationId` is the payment id and the idempotency key: the editor keeps
 * it with the draft (also across a page reload), so a retry after a lost response adopts the
 * row it already created instead of adding a second one. With `replacesPaymentId` the new
 * payment is a correction: in the same statement the original is marked corrected (010).
 *
 * A correction must carry `expectedVersion`: the original's `updated_at` exactly as it was read
 * when the correction was opened (BF01, migration 015). The insert trigger compares it with the
 * original under the row lock it already holds; if the original changed (for example it was
 * marked as paid elsewhere) nothing is written and the result is a `conflict`. The string goes
 * to the database untouched and is compared there, never through a JS Date.
 */
export async function createBookingPayment(bookingId: string, input: CreatePaymentInput, operationId: string, replacesPaymentId?: string, expectedVersion?: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(bookingId).success) return { success: false, error: "Invalid booking ID" };
  if (!bookingIdSchema.safeParse(operationId).success) return { success: false, error: INVALID_PAYMENT_ID };
  if (replacesPaymentId !== undefined && (!bookingIdSchema.safeParse(replacesPaymentId).success
    || replacesPaymentId.toLowerCase() === operationId.toLowerCase())) return { success: false, error: INVALID_PAYMENT_ID };
  // Only a correction has a version; a correction without a usable one is refused (fail closed).
  if (replacesPaymentId === undefined && expectedVersion !== undefined) return { success: false, error: INVALID_PAYMENT_ID };
  if (replacesPaymentId !== undefined && (typeof expectedVersion !== "string" || !PAYMENT_VERSION_PATTERN.test(expectedVersion))) return CORRECTION_CONFLICT;
  const validation = createPaymentSchema.safeParse(input);
  if (!validation.success) return { success: false, error: validation.error.issues[0].message };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };
  const { workspaceId, failure } = await getWriteWorkspace();
  if (failure) return failure;

  // Currency rule, application side. The trigger (BB004) enforces it for every writer.
  const bookingQuery = () => supabase
    .from("bookings")
    .select("id")
    .eq("id", bookingId)
    .eq("workspace_id", workspaceId);
  const { data: booking, error: bookingError } = await bookingQuery()
    .eq("fee_currency", validation.data.currency).maybeSingle();
  if (bookingError) {
    console.error("Error reading the booking for a payment:", bookingError);
    return { success: false, error: SAVE_FAILED };
  }
  if (!booking) {
    // Preserve the missing/unsaved/mismatched distinctions without projecting a fee field.
    const [noFee, exists] = await Promise.all([
      bookingQuery().is("fee_currency", null).maybeSingle(), bookingQuery().maybeSingle(),
    ]);
    if (noFee.error || exists.error) return { success: false, error: SAVE_FAILED };
    return { success: false, error: !exists.data ? BOOKING_NOT_FOUND
      : noFee.data ? PAYMENT_NEEDS_FEE_MESSAGE : PAYMENT_CURRENCY_MESSAGE };
  }

  const payment = {
    ...validation.data,
    due_on: validation.data.due_on ?? null,
    paid_on: validation.data.paid_on ?? null,
    note: validation.data.note ?? null,
    method: validation.data.method ?? null,
    payee: validation.data.payee ?? null,
    ...(replacesPaymentId !== undefined ? { replaces_payment_id: replacesPaymentId.toLowerCase() } : {}),
  };
  const { data: created, error } = await supabase
    .from("booking_payments")
    .insert({
      ...payment, ...(replacesPaymentId !== undefined ? { replaces_version: expectedVersion } : {}),
      id: operationId, workspace_id: workspaceId, booking_id: bookingId,
    })
    .select("id")
    .maybeSingle();
  // A replayed correction fails BB007 first (its original is already corrected; the trigger
  // checks that before the version), a replayed payment 23505 on its id. Either way, adopt only
  // the identical row created under this key: never a duplicate, never "nothing was saved".
  if (error?.code === "23505" || (replacesPaymentId !== undefined && error?.code === "BB007")) {
    // A timed-out insert may have committed. Never upsert or dedupe by amount/date.
    const replayColumns: string = `kind, amount_minor, currency, due_on, paid_on, note, method, payee${replacesPaymentId !== undefined ? ", replaces_payment_id" : ""}`;
    const { data: existing, error: readError } = await supabase.from("booking_payments")
      .select(replayColumns)
      .eq("id", operationId).eq("workspace_id", workspaceId).eq("booking_id", bookingId).maybeSingle();
    if (readError || !existing || Object.entries(payment).some(([key, value]) => (existing as unknown as Record<string, unknown>)[key] !== value)) {
      return { success: false, error: error.code === "BB007" && !readError && !existing ? PAYMENT_ALREADY_CLOSED_MESSAGE : RETRY_UNCONFIRMED };
    }
    if (replacesPaymentId !== undefined) {
      // Same correction only if it was opened at the same version. The database compares the
      // token as a timestamp; the string is not parsed or reformatted here.
      const { data: sameVersion, error: versionError } = await supabase.from("booking_payments")
        .select("id")
        .eq("id", operationId).eq("workspace_id", workspaceId).eq("booking_id", bookingId)
        .eq("replaces_version", expectedVersion as string).maybeSingle();
      if (versionError || !sameVersion) return { success: false, error: RETRY_UNCONFIRMED };
    }
    revalidate(bookingId);
    return { success: true };
  }
  if (error) {
    console.error("Error creating booking payment:", error);
    if (error.code === "BB004") return { success: false, error: PAYMENT_CURRENCY_MESSAGE };
    // 014 gate: a payment is created paid only as the correction of a payment with a stored receipt.
    if (error.code === "BB050") return { success: false, error: replacesPaymentId !== undefined ? RECEIPT_BEFORE_CORRECTION_MESSAGE : RECEIPT_REQUIRED_MESSAGE };
    if (error.code === "23503") return { success: false, error: replacesPaymentId !== undefined ? PAYMENT_NOT_FOUND : BOOKING_NOT_FOUND };
    if (error.code === "BB007") return { success: false, error: PAYMENT_ALREADY_CLOSED_MESSAGE };
    // 015: the original changed after the correction was opened. Nothing was written.
    if (error.code === "BB060") return CORRECTION_CONFLICT;
    return { success: false, error: SAVE_FAILED };
  }
  if (created?.id !== operationId.toLowerCase()) return { success: false, error: SAVE_FAILED };

  revalidate(bookingId);
  return { success: true };
}

/** Marks an unpaid payment as paid. Any other change is a correction or a void. */
export async function updateBookingPayment(paymentId: string, patch: UpdatePaymentInput): Promise<Result> {
  if (!bookingIdSchema.safeParse(paymentId).success) return { success: false, error: INVALID_PAYMENT_ID };
  if (patch && typeof patch === "object" && Object.keys(patch).some((key) => key !== "paid_on")) {
    return { success: false, error: PAYMENT_CORRECT_INSTEAD_MESSAGE };
  }
  const validation = updatePaymentSchema.safeParse(patch);
  if (!validation.success) return { success: false, error: validation.error.issues[0].message };
  if (validation.data.paid_on === null) return { success: false, error: PAYMENT_HISTORY_RESERVED_MESSAGE };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };
  const { workspaceId, failure } = await getWriteWorkspace();
  if (failure) return failure;

  // The schema is the write allowlist: no currency, booking or workspace can be changed here.
  const dbPatch: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(validation.data)) {
    if (value !== undefined) dbPatch[field] = value;
  }
  const { data: changed, error } = await supabase
    .from("booking_payments")
    .update(dbPatch)
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId)
    .select("id, booking_id")
    .maybeSingle();
  if (error) {
    console.error("Error updating booking payment:", error);
    return { success: false, error: error.code === "BB006" ? PAYMENT_HISTORY_RESERVED_MESSAGE
      : error.code === "BB050" ? RECEIPT_REQUIRED_MESSAGE
      : error.code === "BB004" ? PAYMENT_CURRENCY_MESSAGE : SAVE_FAILED };
  }
  if (!changed) return { success: false, error: PAYMENT_NOT_FOUND };

  revalidate(changed.booking_id);
  return { success: true };
}

/**
 * "Mark as paid today" (BOOK-PAY-04). The day is computed here, at the click, in the configured
 * calendar (BACKBEAT_CALENDAR_TIME_ZONE, UTC when unset): a tab left open across midnight
 * cannot send yesterday. The write applies only while the payment is still unpaid, so a
 * repeated click or a retry after a lost response never rewrites a recorded paid date.
 */
export async function markBookingPaymentPaidToday(paymentId: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(paymentId).success) return { success: false, error: INVALID_PAYMENT_ID };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };
  const { workspaceId, failure } = await getWriteWorkspace();
  if (failure) return failure;

  const { data: changed, error } = await supabase
    .from("booking_payments")
    .update({ paid_on: configuredCalendarDay() })
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId)
    .is("paid_on", null)
    .select("id, booking_id")
    .maybeSingle();
  if (error) {
    console.error("Error marking booking payment as paid:", error);
    return { success: false, error: error.code === "BB006" ? PAYMENT_HISTORY_RESERVED_MESSAGE
      : error.code === "BB050" ? RECEIPT_REQUIRED_MESSAGE
      : error.code === "BB004" ? PAYMENT_CURRENCY_MESSAGE : SAVE_FAILED };
  }
  if (changed) {
    revalidate(changed.booking_id);
    return { success: true };
  }
  // Zero rows: already paid (a repeat keeps the recorded date), or missing/out of scope.
  const { data: current, error: readError } = await supabase
    .from("booking_payments")
    .select("id, booking_id, paid_on")
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (readError) {
    console.error("Error reading booking payment after mark-as-paid matched no row:", readError);
    return { success: false, error: SAVE_FAILED };
  }
  if (!current) return { success: false, error: PAYMENT_NOT_FOUND };
  if (!current.paid_on) return { success: false, error: SAVE_FAILED };
  revalidate(current.booking_id);
  return { success: true };
}

/**
 * Fills an empty method or payee once (018). The write applies only while the field is empty, so
 * a value saved by someone else is never overwritten. When no row changes, the saved value
 * decides: success only if it equals the requested one (a retry, or the same choice made twice);
 * otherwise a `conflict` that names the saved value.
 */
export async function fillBookingPaymentDetail(paymentId: string, detail: PaymentDetail): Promise<Result> {
  if (!bookingIdSchema.safeParse(paymentId).success) return { success: false, error: INVALID_PAYMENT_ID };
  const validation = paymentDetailSchema.safeParse(detail);
  if (!validation.success) return { success: false, error: validation.error.issues[0].message };
  const { field, value } = validation.data;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };
  const { workspaceId, failure } = await getWriteWorkspace();
  if (failure) return failure;

  const { data: changed, error } = await supabase
    .from("booking_payments")
    .update({ [field]: value })
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId)
    .is(field, null)
    .select("id, booking_id")
    .maybeSingle();
  if (error) {
    console.error("Error filling a booking payment detail:", error);
    // The filter leaves only empty fields, so the guard refuses here only a voided or corrected row.
    return { success: false, error: error.code === "BB006" ? PAYMENT_ALREADY_CLOSED_MESSAGE : SAVE_FAILED };
  }
  if (changed) {
    revalidate(changed.booking_id);
    return { success: true };
  }
  // Zero rows: already filled, or missing/out of scope.
  const { data: current, error: readError } = await supabase
    .from("booking_payments")
    .select("id, booking_id, method, payee")
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (readError) {
    console.error("Error reading booking payment after filling a detail matched no row:", readError);
    return { success: false, error: SAVE_FAILED };
  }
  if (!current) return { success: false, error: PAYMENT_NOT_FOUND };
  const saved = paymentDetailSchema.safeParse({ field, value: current[field] });
  if (!saved.success) return { success: false, error: SAVE_FAILED };
  revalidate(current.booking_id);
  if (saved.data.value === value) return { success: true };
  return { success: false, error: paymentDetailTakenMessage(saved.data), conflict: true };
}

/**
 * Voids a payment (e.g. the event was cancelled). The row stays as history with its reason and
 * the database time; it no longer counts in totals. An identical retry is a no-op success.
 */
export async function voidBookingPayment(paymentId: string, reason: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(paymentId).success) return { success: false, error: INVALID_PAYMENT_ID };
  const validation = voidPaymentReasonSchema.safeParse(reason);
  if (!validation.success) return { success: false, error: validation.error.issues[0].message };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not authenticated" };
  const { workspaceId, failure } = await getWriteWorkspace();
  if (failure) return failure;

  const { data: changed, error } = await supabase
    .from("booking_payments")
    .update({ void_kind: "void", void_reason: validation.data })
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId)
    .select("id, booking_id")
    .maybeSingle();
  if (error) {
    console.error("Error voiding booking payment:", error);
    return { success: false, error: error.code === "BB006" || error.code === "BB007" ? PAYMENT_ALREADY_CLOSED_MESSAGE : SAVE_FAILED };
  }
  if (!changed) return { success: false, error: PAYMENT_NOT_FOUND };

  revalidate(changed.booking_id);
  return { success: true };
}

export async function deleteBookingPayment(paymentId: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(paymentId).success) return { success: false, error: INVALID_PAYMENT_ID };
  // Keep obsolete callers fail-closed without looking up or mutating any record.
  return { success: false, error: PAYMENT_HISTORY_RESERVED_MESSAGE };
}
