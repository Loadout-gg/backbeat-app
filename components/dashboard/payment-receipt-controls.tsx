"use client"

import { useRef, useState, useSyncExternalStore, type ChangeEvent } from "react"
import { useRouter } from "next/navigation"
import { Download, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { finalizePaymentReceipt, reservePaymentReceipt, voidPaymentReceipt } from "@/lib/actions/booking-payment-receipts"
import { getSupabaseEnvironment } from "@/lib/supabase/environment"
import {
  MAX_RECEIPT_VOID_REASON_LENGTH, RECEIPT_FILE_ACCEPT, RECEIPT_MAX_BYTES, RECEIPT_SIZE_MESSAGE, RECEIPT_SNIFF_BYTES,
  RECEIPT_TYPE_MESSAGE, RECEIPT_UPLOAD_UNCONFIRMED_MESSAGE, sniffReceiptMediaType,
} from "@/lib/payment-receipt-file"
import { WORKSPACE_UNAVAILABLE_MESSAGE, WORKSPACE_UNAVAILABLE_NOTHING_SAVED_MESSAGE } from "@/lib/workspace-unavailable"

const DOWNLOAD_FAILED = "Unable to download the receipt. Please try again."
const UPLOAD_FAILED = "Unable to upload the receipt. Please try again."

/** Only for the actions that read the workspace before any write (reserve, void), never after an upload. */
function beforeWriteError(error: string | undefined, fallback: string) {
  return error === WORKSPACE_UNAVAILABLE_MESSAGE ? WORKSPACE_UNAVAILABLE_NOTHING_SAVED_MESSAGE : error || fallback
}

/** Asks the app for a short-lived link to one stored receipt and hands it to the browser as a download. */
export function ReceiptDownloadButton({ receiptId, label }: { receiptId: string; label: string }) {
  const inFlight = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const download = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const response = await fetch(`/api/payment-receipts/${encodeURIComponent(receiptId)}/download`, {
        method: "POST", cache: "no-store", credentials: "same-origin",
      })
      const body: unknown = await response.json().catch(() => null)
      const url = body && typeof body === "object" && "url" in body ? (body as { url: unknown }).url : null
      if (!response.ok || typeof url !== "string" || !url) {
        const message = body && typeof body === "object" && "error" in body ? (body as { error: unknown }).error : null
        setError(typeof message === "string" && message ? message : DOWNLOAD_FAILED)
        return
      }
      // Attachment link: the browser saves the file and stays on this page.
      window.location.assign(url)
    } catch {
      setError(DOWNLOAD_FAILED)
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={download} aria-label={label}
        aria-disabled={pending} className="min-h-9 aria-disabled:cursor-wait aria-disabled:opacity-50">
        <Download className="mr-1 h-4 w-4" aria-hidden="true" />
        {pending ? "Preparing..." : "Download"}
      </Button>
      {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
    </span>
  )
}

// Upload state lives outside the component: the Financial tab unmounts on a tab change while an
// upload is still running, and the button that comes back must still be busy and must still
// show how that upload ended. One upload per payment at a time, for the life of the page.
type UploadState = { pending: boolean; error: string | null; notice: string }
const IDLE: UploadState = { pending: false, error: null, notice: "" }
const uploads = new Map<string, UploadState>()
const listeners = new Set<() => void>()
function setUpload(paymentId: string, state: UploadState) {
  uploads.set(paymentId, state)
  for (const listener of listeners) listener()
}
function subscribeUploads(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
/** Test hook: forget every upload state. */
export function resetReceiptUploads() {
  uploads.clear()
  for (const listener of listeners) listener()
}

/**
 * Attach a receipt to a payment: reserve it, send the file straight to private storage with a
 * one-time upload link, then let the server check the stored bytes. The receipt counts only
 * after that check.
 */
export function ReceiptUploadButton({ bookingId, paymentId, label }: { bookingId: string; paymentId: string; label: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const { pending, error, notice } = useSyncExternalStore(subscribeUploads, () => uploads.get(paymentId) ?? IDLE, () => IDLE)

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || uploads.get(paymentId)?.pending) return
    const fail = (message: string) => setUpload(paymentId, { pending: false, error: message, notice: "" })
    if (file.size < 1 || file.size > RECEIPT_MAX_BYTES) return fail(RECEIPT_SIZE_MESSAGE)
    setUpload(paymentId, { pending: true, error: null, notice: "" })
    try {
      // Early feedback only; the server decides on the stored bytes.
      const mediaType = sniffReceiptMediaType(new Uint8Array(await file.slice(0, RECEIPT_SNIFF_BYTES).arrayBuffer()))
      if (!mediaType) return fail(RECEIPT_TYPE_MESSAGE)
      const reserved = await reservePaymentReceipt(bookingId, paymentId, file.name)
      if (!reserved.success) return fail(beforeWriteError(reserved.error, UPLOAD_FAILED))
      const form = new FormData()
      form.append("cacheControl", "0")
      form.append("", new File([file], "receipt", { type: mediaType }))
      // Session-less request: the public project key only. The one-time token in the link is the
      // only upload capability, and "x-upsert: false" means it can never replace stored bytes.
      const { key } = getSupabaseEnvironment()
      const stored = await fetch(reserved.uploadUrl, {
        method: "PUT", body: form, cache: "no-store", credentials: "omit",
        headers: { "x-upsert": "false", ...(key ? { apikey: key, Authorization: `Bearer ${key}` } : {}) },
      })
      if (!stored.ok) return fail(UPLOAD_FAILED)
      const finalized = await finalizePaymentReceipt(bookingId, reserved.receiptId)
      if (!finalized.success) return fail(finalized.error || UPLOAD_FAILED)
      setUpload(paymentId, { pending: false, error: null, notice: "Receipt attached." })
      router.refresh()
    } catch {
      fail(RECEIPT_UPLOAD_UNCONFIRMED_MESSAGE)
    }
  }

  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
      <input ref={input} type="file" accept={RECEIPT_FILE_ACCEPT} className="sr-only" tabIndex={-1}
        aria-label={label} disabled={pending} onChange={upload} />
      <Button type="button" size="sm" variant="outline" disabled={pending} className="min-h-9"
        onClick={() => input.current?.click()}>
        <Upload className="mr-1 h-4 w-4" aria-hidden="true" />
        {pending ? "Uploading..." : "Attach receipt"}
      </Button>
      <span role="status" aria-live="polite" className="text-sm text-foreground">{notice}</span>
      {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
    </span>
  )
}

/** Void a stored receipt with a reason. The server allows it for a workspace master or admin only. */
export function ReceiptVoidControl({ bookingId, receiptId, label }: { bookingId: string; receiptId: string; label: string }) {
  const router = useRouter()
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (inFlight.current) return
    if (!reason.trim()) {
      setError("Enter why the receipt is voided")
      return
    }
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const result = await voidPaymentReceipt(bookingId, receiptId, reason)
      if (!result.success) {
        setError(beforeWriteError(result.error, "Unable to void the receipt. Please try again."))
        return
      }
      setOpen(false)
      setReason("")
      router.refresh()
    } catch {
      setError("Unable to confirm the change. Reload the page before retrying.")
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  if (!open) {
    return <Button type="button" size="sm" variant="outline" aria-label={label} onClick={() => { setError(null); setOpen(true) }}>Void receipt</Button>
  }
  const fieldId = `receipt-void-reason-${receiptId}`
  return (
    <div role="group" aria-label={label} className="flex w-full min-w-0 flex-col gap-2 sm:w-72">
      <label htmlFor={fieldId} className="text-xs font-medium text-foreground">Why is the receipt voided?</label>
      <Input id={fieldId} type="text" value={reason} disabled={pending} maxLength={MAX_RECEIPT_VOID_REASON_LENGTH}
        className="h-9 min-w-0 text-sm" onChange={event => setReason(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={submit}>{pending ? "Voiding..." : "Void receipt"}</Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => { setOpen(false); setError(null) }}>Keep receipt</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
