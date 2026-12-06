import { expect, it } from "vitest"
import {
  RECEIPT_MAX_BYTES, RECEIPT_MEDIA_TYPES, formatReceiptSize, inspectReceiptBytes, isReceiptMediaType, receiptDownloadName,
  receiptedPaymentIds, sniffReceiptMediaType,
} from "@/lib/payment-receipt-file"
import { bookingFinanceTotals, paymentCountsAsPaid } from "@/lib/booking-finance"

const bytes = (...values: number[]) => new Uint8Array(values)
const text = (value: string) => new TextEncoder().encode(value)
const webp = () => new Uint8Array([...text("RIFF"), 0, 0, 0, 0, ...text("WEBP"), ...text("VP8 ")])

it("recognises the five accepted types from the bytes only, as in migration 014", () => {
  expect(RECEIPT_MEDIA_TYPES).toEqual(["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"])
  expect(sniffReceiptMediaType(text("%PDF-1.7"))).toBe("application/pdf")
  expect(sniffReceiptMediaType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg")
  expect(sniffReceiptMediaType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png")
  expect(sniffReceiptMediaType(new Uint8Array([0, 0, 0, 24, ...text("ftypheic"), 0, 0, 0, 0]))).toBe("image/heic")
  expect(sniffReceiptMediaType(webp())).toBe("image/webp")
  for (const other of [text("<html>"), text("RIFF____WAVE"), text("GIF89a"), bytes(0x50, 0x4b, 3, 4), new Uint8Array()]) {
    expect(sniffReceiptMediaType(other)).toBeNull()
  }
  expect(isReceiptMediaType("image/webp")).toBe(true)
  expect(isReceiptMediaType("image/gif")).toBe(false)
})

it("accepts 1 byte to 10 MB of a recognised type and nothing else", () => {
  expect(inspectReceiptBytes(text("%PDF-1.7"))).toEqual({ ok: true, mediaType: "application/pdf", byteSize: 8 })
  expect(inspectReceiptBytes(new Uint8Array())).toEqual({ ok: false })
  expect(inspectReceiptBytes(text("plain text"))).toEqual({ ok: false })
  const large = new Uint8Array(RECEIPT_MAX_BYTES + 1)
  large.set(text("%PDF-"))
  expect(inspectReceiptBytes(large)).toEqual({ ok: false })
  expect(inspectReceiptBytes(large.subarray(0, RECEIPT_MAX_BYTES))).toMatchObject({ ok: true, byteSize: RECEIPT_MAX_BYTES })
})

it("names downloads by type only and formats sizes", () => {
  expect(receiptDownloadName("image/jpeg")).toBe("payment-receipt.jpg")
  expect(receiptDownloadName("application/pdf")).toBe("payment-receipt.pdf")
  expect(formatReceiptSize(300)).toBe("1 KB")
  expect(formatReceiptSize(340 * 1024)).toBe("340 KB")
  expect(formatReceiptSize(1.25 * 1024 * 1024)).toBe("1.3 MB")
})

it("D3-A: paid needs a paid date and a stored receipt once receipts are in force", () => {
  const receipted = receiptedPaymentIds([
    { payment_id: "p1", state: "stored" }, { payment_id: "p2", state: "voided" }, { payment_id: "p1", state: "voided" },
  ])
  expect([...receipted]).toEqual(["p1"])
  expect(paymentCountsAsPaid({ id: "p1", paid_on: "2026-12-01" }, receipted)).toBe(true)
  expect(paymentCountsAsPaid({ id: "p2", paid_on: "2026-12-01" }, receipted)).toBe(false)
  expect(paymentCountsAsPaid({ id: "p1", paid_on: null }, receipted)).toBe(false)
  expect(paymentCountsAsPaid({ paid_on: "2026-12-01" }, receipted)).toBe(false)
  // Receipts not in force: the paid date alone, as before migration 014.
  expect(paymentCountsAsPaid({ id: "p2", paid_on: "2026-12-01" })).toBe(true)

  const payments = [
    { id: "p1", amount_minor: 30000, currency: "EUR" as const, paid_on: "2026-12-01", void_kind: null },
    { id: "p2", amount_minor: 20000, currency: "EUR" as const, paid_on: "2026-12-02", void_kind: null },
    { id: "p3", amount_minor: 10000, currency: "EUR" as const, paid_on: null, void_kind: null },
    { id: "p4", amount_minor: 5000, currency: "EUR" as const, paid_on: "2026-12-02", void_kind: "void" as const },
  ]
  const input = { feeMinor: 100000, currency: "EUR" as const, commission: null, payments }
  expect(bookingFinanceTotals({ ...input, receiptedPaymentIds: receipted }))
    .toMatchObject({ paidTotalMinor: 30000, receiptMissingMinor: 20000, outstandingMinor: 70000 })
  expect(bookingFinanceTotals({ ...input, receiptedPaymentIds: new Set() }))
    .toMatchObject({ paidTotalMinor: 0, receiptMissingMinor: 50000, outstandingMinor: 100000 })
  expect(bookingFinanceTotals(input)).toMatchObject({ paidTotalMinor: 50000, receiptMissingMinor: 0, outstandingMinor: 50000 })
})
