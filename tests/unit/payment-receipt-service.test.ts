import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
  order: [] as string[],
  getUser: vi.fn(), workspace: vi.fn(), rpc: vi.fn(), sessionRpc: vi.fn(), maybeSingle: vi.fn(),
  createSignedUploadUrl: vi.fn(), download: vi.fn(), createSignedUrl: vi.fn(), privileged: vi.fn(), revalidatePath: vi.fn(),
}))
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePath }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => {
  const query = { select: () => query, eq: () => query, maybeSingle: m.maybeSingle }
  return { auth: { getUser: m.getUser }, from: () => query, rpc: m.sessionRpc }
} }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: m.workspace }))
vi.mock("@supabase/supabase-js", () => ({ createClient: (...args: unknown[]) => m.privileged(...args) }))
vi.mock("@/lib/supabase/environment", () => ({ getSupabaseEnvironment: () => ({ url: "https://project.example.test", key: "public" }) }))

import { finalizeReceiptUpload, issueReceiptDownload, reserveReceiptUpload } from "@/lib/payment-receipts/receipt-service"
import { finalizePaymentReceipt, getBookingPaymentReceipts, reservePaymentReceipt, voidPaymentReceipt } from "@/lib/actions/booking-payment-receipts"

const booking = "11111111-1111-4111-8111-111111111111"
const payment = "22222222-2222-4222-8222-222222222222"
const receipt = "33333333-3333-4333-8333-333333333333"
const KEY = "ws/booking/payment/receipt/random"
const pdf = new TextEncoder().encode("%PDF-1.7 synthetic")
const blob = (bytes: Uint8Array) => ({ arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })

beforeEach(() => {
  process.env.PAYMENT_RECEIPTS_ENABLED = "true"
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-credential"
  m.order.length = 0
  m.getUser.mockImplementation(async () => { m.order.push("user"); return { data: { user: { id: "user-1" } }, error: null } })
  m.workspace.mockImplementation(async () => { m.order.push("workspace"); return "ws-1" })
  m.privileged.mockImplementation(() => {
    m.order.push("privileged")
    return { rpc: m.rpc, storage: { from: () => ({ createSignedUploadUrl: m.createSignedUploadUrl, download: m.download, createSignedUrl: m.createSignedUrl }) } }
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const mock of Object.values(m)) if (typeof mock === "function") mock.mockReset()
  delete process.env.PAYMENT_RECEIPTS_ENABLED
  delete process.env.SUPABASE_SERVICE_ROLE_KEY
})

it("does nothing privileged while the flag is off or the credential is missing", async () => {
  process.env.PAYMENT_RECEIPTS_ENABLED = "false"
  expect(await reserveReceiptUpload(payment, "r.pdf")).toEqual({ ok: false, failure: "disabled" })
  expect(await finalizeReceiptUpload(receipt)).toEqual({ ok: false, failure: "disabled" })
  expect(await issueReceiptDownload(receipt)).toEqual({ ok: false, failure: "disabled" })
  expect(await getBookingPaymentReceipts(booking)).toEqual({ enabled: false })
  expect(await voidPaymentReceipt(booking, receipt, "wrong file")).toEqual({ success: false, error: "Receipt storage is not enabled yet." })
  expect(m.getUser).not.toHaveBeenCalled()
  expect(m.privileged).not.toHaveBeenCalled()
  process.env.PAYMENT_RECEIPTS_ENABLED = "true"
  delete process.env.SUPABASE_SERVICE_ROLE_KEY
  expect(await reserveReceiptUpload(payment, "r.pdf")).toEqual({ ok: false, failure: "unavailable" })
  expect(m.privileged).not.toHaveBeenCalled()
})

it("verifies the session user and workspace before the privileged client exists", async () => {
  m.rpc.mockResolvedValueOnce({ data: [{ receipt_id: receipt, object_path: KEY }], error: null })
  m.createSignedUploadUrl.mockResolvedValueOnce({ data: { signedUrl: "https://storage.example.test/upload?token=one-time" }, error: null })
  expect(await reserveReceiptUpload(payment, "bonifico.pdf")).toEqual({ ok: true, receiptId: receipt, uploadUrl: "https://storage.example.test/upload?token=one-time" })
  expect(m.order).toEqual(["user", "workspace", "privileged"])
  expect(m.rpc).toHaveBeenCalledExactlyOnceWith("backbeat_receipt_reserve", { p_actor: "user-1", p_workspace_id: "ws-1", p_payment_id: payment, p_original_name: "bonifico.pdf" })
  expect(m.createSignedUploadUrl).toHaveBeenCalledExactlyOnceWith(KEY)

  m.getUser.mockResolvedValueOnce({ data: { user: null }, error: null })
  expect(await reserveReceiptUpload(payment, "r.pdf")).toEqual({ ok: false, failure: "unauthenticated" })
  expect(m.privileged).toHaveBeenCalledTimes(1)
})

it.each([["BB051", "not_allowed"], ["BB052", "not_found"], ["BB053", "closed_payment"], ["XX000", "unavailable"]])(
  "maps reserve SQLSTATE %s to %s without signing anything", async (code, failure) => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { code, message: "PRIVATE DETAIL" } })
    expect(await reserveReceiptUpload(payment, "r.pdf")).toEqual({ ok: false, failure })
    expect(m.createSignedUploadUrl).not.toHaveBeenCalled()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("PRIVATE DETAIL")
  })

it("the action sends a bare file name and returns fixed copy", async () => {
  m.rpc.mockResolvedValueOnce({ data: [{ receipt_id: receipt, object_path: KEY }], error: null })
  m.createSignedUploadUrl.mockResolvedValueOnce({ data: { signedUrl: "https://storage.example.test/u" }, error: null })
  expect(await reservePaymentReceipt(booking, payment.toUpperCase(), "C:\\Users\\me\\Desktop\\ricevuta\u0007.pdf"))
    .toEqual({ success: true, receiptId: receipt, uploadUrl: "https://storage.example.test/u" })
  expect(m.rpc.mock.calls[0][1]).toMatchObject({ p_payment_id: payment, p_original_name: "ricevuta.pdf" })
  expect(await reservePaymentReceipt(booking, "not-an-id", "r.pdf")).toEqual({ success: false, error: "Payment not found" })
  m.rpc.mockResolvedValueOnce({ data: null, error: { code: "BB053" } })
  expect(await reservePaymentReceipt(booking, payment, "r.pdf")).toEqual({ success: false, error: "A voided or corrected payment cannot receive a receipt." })
})

it("finalizes with the type, size and digest observed from the stored bytes", async () => {
  m.rpc.mockResolvedValueOnce({ data: KEY, error: null }).mockResolvedValueOnce({ data: null, error: null })
  m.download.mockResolvedValueOnce({ data: blob(pdf), error: null })
  expect(await finalizeReceiptUpload(receipt)).toEqual({ ok: true })
  expect(m.rpc.mock.calls[0]).toEqual(["backbeat_receipt_pending_path", { p_actor: "user-1", p_workspace_id: "ws-1", p_receipt_id: receipt }])
  expect(m.download).toHaveBeenCalledExactlyOnceWith(KEY)
  const [name, args] = m.rpc.mock.calls[1]
  expect(name).toBe("backbeat_receipt_finalize")
  expect(args).toMatchObject({ p_actor: "user-1", p_workspace_id: "ws-1", p_receipt_id: receipt, p_mime: "application/pdf", p_size_bytes: pdf.length })
  expect(args.p_sha256).toMatch(/^[0-9a-f]{64}$/)
})

it("never finalizes bytes that are invalid, absent or unreadable", async () => {
  m.rpc.mockResolvedValue({ data: KEY, error: null })
  m.download.mockResolvedValueOnce({ data: blob(new TextEncoder().encode("<html>not a receipt</html>")), error: null })
  expect(await finalizeReceiptUpload(receipt)).toEqual({ ok: false, failure: "invalid_file" })
  m.download.mockResolvedValueOnce({ data: null, error: { status: 404, message: "Object not found" } })
  expect(await finalizeReceiptUpload(receipt)).toEqual({ ok: false, failure: "missing_file" })
  m.download.mockResolvedValueOnce({ data: null, error: { status: 404, message: "Bucket not found" } })
  expect(await finalizeReceiptUpload(receipt)).toEqual({ ok: false, failure: "unavailable" })
  expect(m.rpc.mock.calls.every(call => call[0] === "backbeat_receipt_pending_path")).toBe(true)
  m.rpc.mockReset()
  m.rpc.mockResolvedValueOnce({ data: null, error: { code: "BB053" } })
  expect(await finalizeReceiptUpload(receipt)).toEqual({ ok: false, failure: "not_allowed" })
  expect(m.download).toHaveBeenCalledTimes(3)
})

it("signs a download only for a stored receipt the session user can read", async () => {
  m.maybeSingle.mockResolvedValueOnce({ data: { id: receipt, state: "stored", mime: "image/jpeg", object_path: KEY }, error: null })
  m.createSignedUrl.mockResolvedValueOnce({ data: { signedUrl: "https://storage.example.test/signed" }, error: null })
  expect(await issueReceiptDownload(receipt)).toEqual({ ok: true, url: "https://storage.example.test/signed" })
  expect(m.createSignedUrl).toHaveBeenCalledExactlyOnceWith(KEY, 60, { download: "payment-receipt.jpg" })

  // Row-level security hides the row from a non-member: nothing is signed.
  m.maybeSingle.mockResolvedValueOnce({ data: null, error: null })
  expect(await issueReceiptDownload(receipt)).toEqual({ ok: false, failure: "not_found" })
  for (const state of ["voided", "pending"]) {
    m.maybeSingle.mockResolvedValueOnce({ data: { id: receipt, state, mime: "image/jpeg", object_path: KEY }, error: null })
    expect(await issueReceiptDownload(receipt)).toEqual({ ok: false, failure: "not_allowed" })
  }
  m.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: "42501" } })
  expect(await issueReceiptDownload(receipt)).toEqual({ ok: false, failure: "unavailable" })
  expect(m.createSignedUrl).toHaveBeenCalledTimes(1)
  expect(m.rpc).not.toHaveBeenCalled()
})

it("voids through the member function with fixed copy per SQLSTATE", async () => {
  m.sessionRpc.mockResolvedValueOnce({ error: null })
  expect(await voidPaymentReceipt(booking, receipt, "  wrong transfer  ")).toEqual({ success: true })
  expect(m.sessionRpc).toHaveBeenCalledExactlyOnceWith("backbeat_receipt_void", { p_workspace_id: "ws-1", p_receipt_id: receipt, p_reason: "wrong transfer" })
  expect(m.privileged).not.toHaveBeenCalled()
  expect(await voidPaymentReceipt(booking, receipt, "   ")).toEqual({ success: false, error: "Enter why the receipt is voided" })
  for (const [code, error] of [
    ["BB051", "Only a workspace master or admin can void a receipt."], ["BB052", "Receipt not found."],
    ["BB053", "This receipt is not available. Reload the page and try again."], ["XX000", "Unable to void the receipt. Please try again."],
  ]) {
    m.sessionRpc.mockResolvedValueOnce({ error: { code, message: "PRIVATE" } })
    expect(await voidPaymentReceipt(booking, receipt, "reason")).toEqual({ success: false, error })
  }
})

// --- F50: a failed workspace read happens before any write of the call ---
const WORKSPACE_ERROR = "Unable to load your workspace. Please try again."
const nothingRan = () => {
  expect(m.privileged).not.toHaveBeenCalled()
  expect(m.rpc).not.toHaveBeenCalled()
  expect(m.sessionRpc).not.toHaveBeenCalled()
  expect(m.revalidatePath).not.toHaveBeenCalled()
}
it("F50 attach: a failed workspace read before the reservation returns the workspace error, nothing privileged runs", async () => {
  m.workspace.mockRejectedValue(new Error(WORKSPACE_ERROR))
  expect(await reservePaymentReceipt(booking, payment, "r.pdf")).toEqual({ success: false, error: WORKSPACE_ERROR })
  nothingRan()
})
it("F50 void: a failed workspace read returns the workspace error without calling the void function", async () => {
  m.workspace.mockRejectedValue(new Error(WORKSPACE_ERROR))
  await expect(voidPaymentReceipt(booking, receipt, "wrong file")).resolves.toEqual({ success: false, error: WORKSPACE_ERROR })
  nothingRan()
})
it("F50 finalize: the upload has already started, so the same failure is unconfirmed", async () => {
  m.workspace.mockRejectedValue(new Error(WORKSPACE_ERROR))
  expect(await finalizePaymentReceipt(booking, receipt)).toEqual({ success: false, error: "Unable to confirm the upload. Reload the page before retrying." })
  nothingRan()
})
it("F50: no active membership is still a refusal on attach and still rejects on void", async () => {
  m.workspace.mockRejectedValue(new Error("No active workspace membership"))
  expect(await reservePaymentReceipt(booking, payment, "r.pdf")).toEqual({ success: false, error: "This receipt is not available. Reload the page and try again." })
  await expect(voidPaymentReceipt(booking, receipt, "wrong file")).rejects.toThrow("No active workspace membership")
  nothingRan()
})
it("F50 void: a failure after the void function was called still rejects (unconfirmed)", async () => {
  m.sessionRpc.mockRejectedValueOnce(new Error("connection lost"))
  await expect(voidPaymentReceipt(booking, receipt, "wrong file")).rejects.toThrow("connection lost")
  expect(m.sessionRpc).toHaveBeenCalledOnce()
})
