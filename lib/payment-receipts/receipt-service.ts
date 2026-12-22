import { unstable_rethrow } from "next/navigation"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { createReceiptsPrivilegedClient, paymentReceiptsEnabled } from "@/lib/supabase/privileged"
import { getCurrentWorkspaceId } from "@/lib/actions/workspace"
import { isWorkspaceUnavailable, WORKSPACE_UNAVAILABLE_MESSAGE } from "@/lib/workspace-unavailable"
import {
  PAYMENT_RECEIPT_BUCKET, RECEIPT_DOWNLOAD_TTL_SECONDS, inspectReceiptBytes, isReceiptMediaType, receiptDownloadName,
} from "@/lib/payment-receipt-file"

// Trusted server path for payment receipts (ARCH-20261123-promoter-portal phase 1, D2-A; same
// shape as lib/travel-documents/scan-service.ts). Order of every operation:
//   1. flag on, session user verified with the user client (cookie session, Auth server check);
//   2. canonical workspace = the user's selected workspace with an active membership;
//   3. upload: one backbeat_receipt_* function through the privileged client, which re-reads
//      the actor's membership and the payment or reservation inside the database;
//      download: the receipt row is read with the SESSION client, so row-level security (active
//      member of the workspace) decides whether it exists for this user at all;
//   4. only then Storage (upload URL / read bytes / signed link).
// The browser sends app ids only: never a Storage key or a TTL. It receives a key only inside
// the one-time signed upload URL of its own reservation. Nothing here logs a key, token, link,
// file name, file content or provider message: only a fixed label and the SQLSTATE.

export type ReceiptFailure =
  | "disabled" | "unauthenticated" | "not_found" | "not_allowed" | "closed_payment"
  | "missing_file" | "invalid_file" | "unavailable" | "workspace_unavailable"

export const RECEIPT_FAILURE_COPY: Record<ReceiptFailure, string> = {
  disabled: "Receipt storage is not enabled yet.",
  unauthenticated: "Not authenticated",
  not_found: "Receipt not found.",
  not_allowed: "This receipt is not available. Reload the page and try again.",
  closed_payment: "A voided or corrected payment cannot receive a receipt.",
  missing_file: "The receipt file is missing. Upload it again.",
  invalid_file: "The file was not accepted. Use a PDF, JPEG, PNG, HEIC or WebP file of 10 MB or less.",
  unavailable: "Receipt storage is unavailable. Please try again.",
  workspace_unavailable: WORKSPACE_UNAVAILABLE_MESSAGE,
}
export const RECEIPT_FAILURE_STATUS: Record<ReceiptFailure, number> = {
  disabled: 503, unauthenticated: 401, not_found: 404, not_allowed: 409, closed_payment: 409,
  missing_file: 409, invalid_file: 422, unavailable: 503, workspace_unavailable: 503,
}

type ProviderError = { code?: string | null } | null
type Failed = { ok: false; failure: ReceiptFailure }
type Scope = { ok: true; userId: string; workspaceId: string; session: SupabaseClient; admin: SupabaseClient }

function logFailure(label: string, error: ProviderError | undefined) {
  console.error(label, { code: error?.code ?? "unknown" })
}

function failureFor(error: ProviderError, state: ReceiptFailure): ReceiptFailure {
  switch (error?.code) {
    case "BB051": return "not_allowed"   // actor is not an active member of the workspace
    case "BB052": return "not_found"     // unknown id or outside the selected workspace
    case "BB053": return state           // payment closed, or reservation not pending / not the actor's
    default: return "unavailable"
  }
}

/** True only when Storage says THIS object does not exist. A missing bucket is an outage. */
function isObjectNotFound(error: unknown): boolean {
  const e = error as { status?: unknown; statusCode?: unknown; message?: unknown } | null
  const message = typeof e?.message === "string" ? e.message : ""
  if (/bucket/i.test(message)) return false
  return e?.status === 404 || e?.statusCode === "404" || e?.statusCode === 404 || /not[ _]?found/i.test(message)
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer)
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("")
}

/** Steps 1-2, then the privileged client. No privileged call happens before this resolves. */
async function resolveScope(): Promise<Scope | Failed> {
  if (!paymentReceiptsEnabled()) return { ok: false, failure: "disabled" }
  const session = await createClient()
  const { data: { user }, error } = await session.auth.getUser()
  if (error || !user) return { ok: false, failure: "unauthenticated" }
  let workspaceId: string
  try {
    workspaceId = await getCurrentWorkspaceId()
  } catch (caught) {
    unstable_rethrow(caught)
    // F50: a failed workspace read is not a refusal; nothing privileged has run in this call.
    if (isWorkspaceUnavailable(caught)) return { ok: false, failure: "workspace_unavailable" }
    return { ok: false, failure: "not_allowed" }
  }
  const admin = createReceiptsPrivilegedClient()
  if (!admin) return { ok: false, failure: "unavailable" }
  return { ok: true, userId: user.id, workspaceId, session, admin }
}

export type ReceiptUploadReservation = { ok: true; receiptId: string; uploadUrl: string } | Failed

/**
 * Reserves a pending, unservable receipt of a live payment and returns a create-only signed
 * upload URL for its allocated key. The receipt does not count until finalizeReceiptUpload
 * validated the stored bytes.
 */
export async function reserveReceiptUpload(paymentId: string, originalName: string): Promise<ReceiptUploadReservation> {
  const scope = await resolveScope()
  if (!scope.ok) return scope
  const reserved = await scope.admin.rpc("backbeat_receipt_reserve", {
    p_actor: scope.userId, p_workspace_id: scope.workspaceId, p_payment_id: paymentId, p_original_name: originalName,
  })
  if (reserved.error) {
    logFailure("Payment receipt upload not reserved:", reserved.error)
    return { ok: false, failure: failureFor(reserved.error, "closed_payment") }
  }
  const row = (Array.isArray(reserved.data) ? reserved.data[0] : reserved.data) as
    | { receipt_id?: unknown; object_path?: unknown } | null | undefined
  if (!row || typeof row.receipt_id !== "string" || typeof row.object_path !== "string") {
    return { ok: false, failure: "unavailable" }
  }
  try {
    const signed = await scope.admin.storage.from(PAYMENT_RECEIPT_BUCKET).createSignedUploadUrl(row.object_path)
    if (signed.error || typeof signed.data?.signedUrl !== "string") return { ok: false, failure: "unavailable" }
    return { ok: true, receiptId: row.receipt_id, uploadUrl: signed.data.signedUrl }
  } catch {
    return { ok: false, failure: "unavailable" }
  }
}

export type ReceiptFinalizeResult = { ok: true } | Failed

/**
 * Reads the stored object, observes type, size and digest, and publishes the receipt. Invalid
 * or absent bytes are never finalized: the reservation stays pending and never counts. A
 * transient Storage error leaves it pending too, so the same finalize can be retried.
 */
export async function finalizeReceiptUpload(receiptId: string): Promise<ReceiptFinalizeResult> {
  const scope = await resolveScope()
  if (!scope.ok) return scope
  const { admin, userId, workspaceId } = scope
  const pending = await admin.rpc("backbeat_receipt_pending_path", {
    p_actor: userId, p_workspace_id: workspaceId, p_receipt_id: receiptId,
  })
  if (pending.error || typeof pending.data !== "string") {
    logFailure("Payment receipt upload not finalizable:", pending.error)
    return { ok: false, failure: pending.error ? failureFor(pending.error, "not_allowed") : "unavailable" }
  }
  let bytes: Uint8Array
  try {
    const { data, error } = await admin.storage.from(PAYMENT_RECEIPT_BUCKET).download(pending.data)
    if (error || !data) return { ok: false, failure: isObjectNotFound(error) ? "missing_file" : "unavailable" }
    bytes = new Uint8Array(await data.arrayBuffer())
  } catch {
    return { ok: false, failure: "unavailable" }
  }
  const verdict = inspectReceiptBytes(bytes)
  if (!verdict.ok) return { ok: false, failure: "invalid_file" }
  const finalized = await admin.rpc("backbeat_receipt_finalize", {
    p_actor: userId, p_workspace_id: workspaceId, p_receipt_id: receiptId,
    p_mime: verdict.mediaType, p_size_bytes: verdict.byteSize, p_sha256: await sha256Hex(bytes),
  })
  if (finalized.error) {
    logFailure("Payment receipt upload not finalized:", finalized.error)
    return { ok: false, failure: failureFor(finalized.error, "not_allowed") }
  }
  return { ok: true }
}

export type ReceiptDownloadResult = { ok: true; url: string } | Failed

/**
 * Short-lived attachment link to one stored receipt. The row is read with the session client:
 * a user who is not an active member of the selected workspace gets "not found". Voided and
 * pending receipts are never served.
 */
export async function issueReceiptDownload(receiptId: string): Promise<ReceiptDownloadResult> {
  const scope = await resolveScope()
  if (!scope.ok) return scope
  const { data, error } = await scope.session.from("booking_payment_receipts")
    .select("id,state,mime,object_path")
    .eq("id", receiptId).eq("workspace_id", scope.workspaceId)
    .maybeSingle()
  if (error) {
    logFailure("Payment receipt not readable:", error)
    return { ok: false, failure: "unavailable" }
  }
  const row = data as { id?: unknown; state?: unknown; mime?: unknown; object_path?: unknown } | null
  if (!row || row.id !== receiptId) return { ok: false, failure: "not_found" }
  if (row.state !== "stored" || !isReceiptMediaType(row.mime) || typeof row.object_path !== "string") {
    return { ok: false, failure: "not_allowed" }
  }
  try {
    const signed = await scope.admin.storage.from(PAYMENT_RECEIPT_BUCKET).createSignedUrl(
      row.object_path, RECEIPT_DOWNLOAD_TTL_SECONDS, { download: receiptDownloadName(row.mime) })
    if (signed.error || typeof signed.data?.signedUrl !== "string" || !signed.data.signedUrl) {
      return { ok: false, failure: isObjectNotFound(signed.error) ? "missing_file" : "unavailable" }
    }
    return { ok: true, url: signed.data.signedUrl }
  } catch {
    return { ok: false, failure: "unavailable" }
  }
}
