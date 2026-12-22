"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { paymentReceiptsEnabled } from "@/lib/supabase/privileged"
import { readCompleteCollection } from "@/lib/read-complete-collection"
import { getCurrentWorkspaceId } from "./workspace"
import { bookingIdSchema } from "@/lib/booking-validation"
import { isWorkspaceUnavailable, WORKSPACE_UNAVAILABLE_MESSAGE } from "@/lib/workspace-unavailable"
import { MAX_RECEIPT_VOID_REASON_LENGTH, RECEIPT_UPLOAD_UNCONFIRMED_MESSAGE, type PaymentReceipt } from "@/lib/payment-receipt-file"
import { RECEIPT_FAILURE_COPY, finalizeReceiptUpload, reserveReceiptUpload } from "@/lib/payment-receipts/receipt-service"

// Payment receipts of a booking (migration 014). Reads use the session client and explicit
// columns: never the Storage key, the digest or a user id. Uploads go through the trusted
// server path in lib/payment-receipts/receipt-service.ts; voiding is a member function that the
// database limits to an active master or admin. Fixed error copy; only SQLSTATEs are logged.

const RECEIPT_COLUMNS = "id,payment_id,original_name,state,mime,size_bytes,stored_at,voided_at,void_reason"
const LOAD_FAILED = "Unable to load receipts. Please try again."
const VOID_FAILED = "Unable to void the receipt. Please try again."
const VOID_NOT_ALLOWED = "Only a workspace master or admin can void a receipt."
const UPLOAD_NAME_FALLBACK = "receipt"

export type BookingPaymentReceipts =
  /** Flag off: the feature does not exist for this deployment; "paid" is the paid date alone. */
  | { enabled: false }
  | { enabled: true; receipts: PaymentReceipt[] }
type Result = { success: boolean; error?: string }
export type ReceiptReservationResult = { success: true; receiptId: string; uploadUrl: string } | { success: false; error: string }

const originalNameSchema = z.string().transform(name => {
  // File name only: no path, no control characters; the database trims and caps it at 200.
  const base = name.replace(/[\u0000-\u001f\u007f]/g, "").split(/[\\/]/).pop()?.trim() ?? ""
  return (base || UPLOAD_NAME_FALLBACK).slice(0, 200)
})
const voidReasonSchema = z.string().trim()
  .min(1, "Enter why the receipt is voided")
  .max(MAX_RECEIPT_VOID_REASON_LENGTH, `The reason must be at most ${MAX_RECEIPT_VOID_REASON_LENGTH} characters`)

function revalidate(bookingId: string) {
  revalidatePath("/dashboard/bookings")
  revalidatePath(`/dashboard/bookings/${bookingId}`)
}

/** Stored and voided receipts of one booking. Rejects on a failed read: never an empty list. */
export async function getBookingPaymentReceipts(bookingId: string): Promise<BookingPaymentReceipts> {
  if (!bookingIdSchema.safeParse(bookingId).success) throw new Error("Invalid booking ID")
  if (!paymentReceiptsEnabled()) return { enabled: false }
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError) throw new Error(LOAD_FAILED)
  if (!user) throw new Error("Not authenticated")
  const workspaceId = await getCurrentWorkspaceId()
  try {
    const receipts = await readCompleteCollection<PaymentReceipt>(async (from, to) => {
      const { data, error, count } = await supabase.from("booking_payment_receipts")
        .select(RECEIPT_COLUMNS, { count: "exact" })
        .eq("workspace_id", workspaceId).eq("booking_id", bookingId)
        .in("state", ["stored", "voided"])
        .order("stored_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
      return { data: data as unknown as PaymentReceipt[] | null, error, count }
    }, "Payment receipts")
    return { enabled: true, receipts }
  } catch {
    console.error("Error loading payment receipts")
    throw new Error(LOAD_FAILED)
  }
}

export async function reservePaymentReceipt(bookingId: string, paymentId: string, fileName: string): Promise<ReceiptReservationResult> {
  if (!bookingIdSchema.safeParse(bookingId).success || !bookingIdSchema.safeParse(paymentId).success) {
    return { success: false, error: "Payment not found" }
  }
  const name = originalNameSchema.safeParse(fileName)
  const reserved = await reserveReceiptUpload(paymentId.toLowerCase(), name.success ? name.data : UPLOAD_NAME_FALLBACK)
  if (!reserved.ok) return { success: false, error: reserved.failure === "not_found" ? "Payment not found" : RECEIPT_FAILURE_COPY[reserved.failure] }
  return { success: true, receiptId: reserved.receiptId, uploadUrl: reserved.uploadUrl }
}

export async function finalizePaymentReceipt(bookingId: string, receiptId: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(bookingId).success || !bookingIdSchema.safeParse(receiptId).success) {
    return { success: false, error: RECEIPT_FAILURE_COPY.not_found }
  }
  const finalized = await finalizeReceiptUpload(receiptId.toLowerCase())
  if (!finalized.ok) {
    // F50: the receipt is already reserved and its file may be stored, so a failed workspace read
    // here is unconfirmed, never "nothing was saved".
    return { success: false, error: finalized.failure === "workspace_unavailable"
      ? RECEIPT_UPLOAD_UNCONFIRMED_MESSAGE : RECEIPT_FAILURE_COPY[finalized.failure] }
  }
  revalidate(bookingId)
  return { success: true }
}

/** Voids a stored receipt with a reason. The row and the file stay; the payment may go back to due. */
export async function voidPaymentReceipt(bookingId: string, receiptId: string, reason: string): Promise<Result> {
  if (!bookingIdSchema.safeParse(bookingId).success || !bookingIdSchema.safeParse(receiptId).success) {
    return { success: false, error: RECEIPT_FAILURE_COPY.not_found }
  }
  if (!paymentReceiptsEnabled()) return { success: false, error: RECEIPT_FAILURE_COPY.disabled }
  const validation = voidReasonSchema.safeParse(reason)
  if (!validation.success) return { success: false, error: validation.error.issues[0].message }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  let workspaceId: string
  try {
    workspaceId = await getCurrentWorkspaceId()
  } catch (error) {
    // F50: nothing was written, so say so with a result, as updateBooking (#86) and payments (F47).
    if (isWorkspaceUnavailable(error)) return { success: false, error: WORKSPACE_UNAVAILABLE_MESSAGE }
    throw error
  }
  const { error } = await supabase.rpc("backbeat_receipt_void", {
    p_workspace_id: workspaceId, p_receipt_id: receiptId.toLowerCase(), p_reason: validation.data,
  })
  if (error) {
    console.error("Error voiding payment receipt:", { code: error.code ?? "unknown" })
    return { success: false, error: error.code === "BB051" ? VOID_NOT_ALLOWED
      : error.code === "BB052" ? RECEIPT_FAILURE_COPY.not_found
      : error.code === "BB053" ? RECEIPT_FAILURE_COPY.not_allowed : VOID_FAILED }
  }
  revalidate(bookingId)
  return { success: true }
}
