import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { RECEIPT_FAILURE_COPY, RECEIPT_FAILURE_STATUS, issueReceiptDownload } from "@/lib/payment-receipts/receipt-service"

// Download of one stored payment receipt (ARCH-20261123-promoter-portal phase 1, D2-A): a
// same-origin, authenticated POST that carries an app receipt id only. Never a Storage key or a
// TTL. The response is the short-lived signed link, or fixed copy; never cacheable, never logged.

export const dynamic = "force-dynamic"

const NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
} as const

const idSchema = z.guid()

function reply(body: { url: string } | { error: string }, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE })
}

/** Browsers send Origin on every POST: it must name this deployment's own host. */
function isSameOrigin(request: NextRequest): boolean {
  if ((request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") return false
  const origin = request.headers.get("origin")
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  if (!origin || !host) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ receiptId: string }> }) {
  if (!isSameOrigin(request)) return reply({ error: "Request not allowed." }, 403)
  const { receiptId } = await context.params
  if (!idSchema.safeParse(receiptId).success) return reply({ error: RECEIPT_FAILURE_COPY.not_found }, 404)
  const result = await issueReceiptDownload(receiptId.toLowerCase())
  if (!result.ok) return reply({ error: RECEIPT_FAILURE_COPY[result.failure] }, RECEIPT_FAILURE_STATUS[result.failure])
  return reply({ url: result.url }, 200)
}
