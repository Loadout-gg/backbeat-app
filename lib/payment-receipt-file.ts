import { sniffScanMediaType } from "./travel-document-scan"

// Payment receipt files (migration 014, request ARCH-20261123-promoter-portal phase 1, D2-A).
// Pure: shared by the browser (early feedback) and the server (authoritative check on the
// stored bytes). The same limits are a CHECK in migration 014 and the bucket settings in
// ops/supabase/payment-receipts/storage-provision.sql.

export const PAYMENT_RECEIPT_BUCKET = "payment-receipts"
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024
/** Lifetime of a signed download link, in seconds. Fixed here; never chosen by a request. */
export const RECEIPT_DOWNLOAD_TTL_SECONDS = 60
export const MAX_RECEIPT_VOID_REASON_LENGTH = 500

export const RECEIPT_MEDIA_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"] as const
export type ReceiptMediaType = (typeof RECEIPT_MEDIA_TYPES)[number]
export const RECEIPT_MEDIA_TYPE_LABELS: Record<ReceiptMediaType, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/heic": "HEIC",
  "image/webp": "WebP",
}
const RECEIPT_EXTENSIONS: Record<ReceiptMediaType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/webp": "webp",
}
export const RECEIPT_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.heic,.webp,application/pdf,image/jpeg,image/png,image/heic,image/webp"
export const RECEIPT_SNIFF_BYTES = 4096

export const RECEIPT_TYPE_MESSAGE = "Use a PDF, JPEG, PNG, HEIC or WebP file."
export const RECEIPT_SIZE_MESSAGE = "The file must be 10 MB or smaller."
/** A reservation or a file may already be stored: never claim that nothing was saved. */
export const RECEIPT_UPLOAD_UNCONFIRMED_MESSAGE = "Unable to confirm the upload. Reload the page before retrying."
export const RECEIPT_REQUIRED_MESSAGE = "Attach the receipt before marking this payment as paid."
export const RECEIPT_MISSING_LABEL = "Paid date recorded, receipt missing"

export const RECEIPT_STATES = ["pending", "stored", "voided"] as const
export type ReceiptState = (typeof RECEIPT_STATES)[number]

/** Receipt row as the payments tab shows it. Never the Storage key, the digest or a user id. */
export type PaymentReceipt = {
  id: string
  payment_id: string
  original_name: string
  state: Exclude<ReceiptState, "pending">
  mime: ReceiptMediaType
  size_bytes: number
  stored_at: string
  voided_at: string | null
  void_reason: string | null
}

export function isReceiptMediaType(value: unknown): value is ReceiptMediaType {
  return typeof value === "string" && (RECEIPT_MEDIA_TYPES as readonly string[]).includes(value)
}

/**
 * Media type from the observed leading bytes, never from the declared type or the file name:
 * the scan rules (PDF, JPEG, PNG, HEIC) plus WebP ("RIFF" .... "WEBP"). Null for anything else.
 * A recognised type is not a malware verdict: receipts are only ever delivered as attachments.
 */
export function sniffReceiptMediaType(bytes: Uint8Array): ReceiptMediaType | null {
  const known = sniffScanMediaType(bytes)
  if (known) return known
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp"
  return null
}

/** Server-side verdict on the complete stored object. */
export function inspectReceiptBytes(bytes: Uint8Array): { ok: true; mediaType: ReceiptMediaType; byteSize: number } | { ok: false } {
  if (bytes.length < 1 || bytes.length > RECEIPT_MAX_BYTES) return { ok: false }
  const mediaType = sniffReceiptMediaType(bytes.subarray(0, RECEIPT_SNIFF_BYTES))
  return mediaType ? { ok: true, mediaType, byteSize: bytes.length } : { ok: false }
}

/** Download name without the uploaded file name: only the observed file type. */
export function receiptDownloadName(mediaType: ReceiptMediaType): string {
  return `payment-receipt.${RECEIPT_EXTENSIONS[mediaType]}`
}

/** "1.2 MB", "340 KB". */
export function formatReceiptSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** Payments that count as paid once they also carry a paid date (D3-A): at least one stored receipt. */
export function receiptedPaymentIds(receipts: readonly Pick<PaymentReceipt, "payment_id" | "state">[]): Set<string> {
  return new Set(receipts.filter(receipt => receipt.state === "stored").map(receipt => receipt.payment_id))
}
