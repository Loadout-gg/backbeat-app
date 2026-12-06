import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js"
import { getSupabaseEnvironment } from "./environment"

// Privileged (service-role) Supabase client. Two uses, each with its own flag, factory and single
// importing module:
//   - travel-document scans (owner decision on PR #36, D2): createPrivilegedClient, imported
//     only by lib/travel-documents/scan-service.ts;
//   - payment receipts (ARCH-20261123-promoter-portal phase 1, D2-A; Alberto, Telegram
//     2026-12-05 point 4): createReceiptsPrivilegedClient, imported only by
//     lib/payment-receipts/receipt-service.ts. PROPOSED: this second use is active only after
//     Alberto verifies the candidate, applies migration 014, provisions the bucket and sets the flag.
// What follows was written for the scans and holds for both. Server-only: it never reads cookies, never carries a user session and is never
// imported by a client component. Its key bypasses RLS project-wide, so the only module allowed
// to import this file is lib/travel-documents/scan-service.ts, which calls it strictly after the
// session user was verified, and only for the backbeat_travel_document_* functions and the
// private bucket. Migration 009 gives this role no table privilege on the document tables.
// A static test (tests/unit/travel-documents-static.test.ts) enforces the import boundary.

/** Server flag, default off. Off = no upload, no download, no privileged client. */
export function travelDocumentScansEnabled(): boolean {
  return process.env.TRAVEL_DOC_SCANS_ENABLED === "true"
}

/** null when the flag is off or the server credential is not configured. */
export function createPrivilegedClient(): SupabaseClient | null {
  if (typeof window !== "undefined") throw new Error("Privileged client is server-only")
  if (!travelDocumentScansEnabled()) return null
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  const { url } = getSupabaseEnvironment()
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

/** Server flag, default off. Off = no receipt read, upload or download, and no privileged client. */
export function paymentReceiptsEnabled(): boolean {
  return process.env.PAYMENT_RECEIPTS_ENABLED === "true"
}

/**
 * Privileged client for payment receipts: the backbeat_receipt_* functions of migration 014 and
 * the private payment-receipts bucket only. null when the flag is off or the credential is not set.
 */
export function createReceiptsPrivilegedClient(): SupabaseClient | null {
  if (typeof window !== "undefined") throw new Error("Privileged client is server-only")
  if (!paymentReceiptsEnabled()) return null
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  const { url } = getSupabaseEnvironment()
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
