// SOURCE_STATIC evidence for the payment receipts app slice (ARCH-20261123-promoter-portal phase 1,
// D2-A). Reads the source; executes no database, Storage or browser.
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|mjs)$/.test(name) ? [path] : []
  })
}
const code = (source: string) => source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, "")
const app = [...files("lib"), ...files("app"), ...files("components")]
const PRIVILEGED = "lib/supabase/privileged.ts"
const SERVICE = "lib/payment-receipts/receipt-service.ts"
const ACTIONS = "lib/actions/booking-payment-receipts.ts"
const ROUTE = "app/api/payment-receipts/[receiptId]/download/route.ts"
const CONTROLS = "components/dashboard/payment-receipt-controls.tsx"

it("the receipts client is behind its own default-off flag and has one importer", () => {
  const privileged = read(PRIVILEGED)
  expect(privileged).toContain('process.env.PAYMENT_RECEIPTS_ENABLED === "true"')
  const factory = privileged.slice(privileged.indexOf("export function createReceiptsPrivilegedClient"))
  expect(factory.indexOf('typeof window !== "undefined"')).toBeGreaterThan(-1)
  expect(factory.indexOf("paymentReceiptsEnabled()")).toBeLessThan(factory.indexOf("SUPABASE_SERVICE_ROLE_KEY"))
  expect(factory).toContain("persistSession: false")
  expect(factory).not.toMatch(/travelDocumentScansEnabled/)
  for (const path of app) {
    const source = code(read(path))
    if (source.includes("createReceiptsPrivilegedClient") && path !== PRIVILEGED) expect(path).toBe(SERVICE)
    if (source.includes("paymentReceiptsEnabled") && path !== PRIVILEGED) expect([SERVICE, ACTIONS]).toContain(path)
    if (source.includes("PAYMENT_RECEIPTS_ENABLED")) expect(path).toBe(PRIVILEGED)
    if (/receipt-service/.test(source)) expect([ACTIONS, ROUTE]).toContain(path)
    if (/PAYMENT_RECEIPT_BUCKET/.test(source)) expect([SERVICE, "lib/payment-receipt-file.ts"]).toContain(path)
  }
  expect(read(ACTIONS)).not.toContain("createReceiptsPrivilegedClient")
})

it("privileged calls come after the session and workspace; nothing sensitive is logged or returned", () => {
  const service = read(SERVICE)
  const scope = service.slice(service.indexOf("async function resolveScope"), service.indexOf("export type ReceiptUploadReservation"))
  expect(scope.indexOf("paymentReceiptsEnabled()")).toBeLessThan(scope.indexOf("auth.getUser()"))
  expect(scope.indexOf("auth.getUser()")).toBeLessThan(scope.indexOf("getCurrentWorkspaceId()"))
  expect(scope.indexOf("getCurrentWorkspaceId()")).toBeLessThan(scope.indexOf("createReceiptsPrivilegedClient()"))
  expect(service.match(/createReceiptsPrivilegedClient\(\)/g)).toHaveLength(1)
  for (const exported of ["reserveReceiptUpload", "finalizeReceiptUpload", "issueReceiptDownload"]) {
    const body = service.slice(service.indexOf(`export async function ${exported}`))
    const firstUse = Math.min(...[".rpc(", ".storage", ".from("].map(token => body.indexOf(token)).filter(index => index > -1))
    expect(body.indexOf("await resolveScope()")).toBeLessThan(firstUse)
  }
  // Only the three trusted functions of migration 014; never a table write with the privileged client.
  expect([...service.matchAll(/\.rpc\("(\w+)"/g)].map(match => match[1]))
    .toEqual(["backbeat_receipt_reserve", "backbeat_receipt_pending_path", "backbeat_receipt_finalize"])
  expect(code(service)).not.toMatch(/admin\.from\(|\.insert\(|\.update\(|\.delete\(|\.upsert\(|getPublicUrl|console\.(log|info|debug)/)
  expect(service.match(/console\.error\(/g)).toHaveLength(1)
  // The member read and the action results never carry a key, digest or user id.
  const actions = read(ACTIONS)
  expect(actions).toContain('const RECEIPT_COLUMNS = "id,payment_id,original_name,state,mime,size_bytes,stored_at,voided_at,void_reason"')
  expect(code(actions)).not.toMatch(/object_path|sha256|uploaded_by|voided_by|signedUrl|\.storage\b/)
})

it("the browser reaches receipts only through the actions and the same-origin POST route", () => {
  for (const path of app.filter(path => /^["']use client["']/.test(read(path).trimStart()))) {
    expect(read(path), path).not.toMatch(/receipt-service|supabase\/privileged|\.storage\b/)
  }
  const route = read(ROUTE)
  expect(route).toContain("isSameOrigin(request)")
  expect(route).toContain('"Cache-Control": "private, no-store, max-age=0"')
  expect(code(route)).not.toMatch(/export async function GET|console\./)
  const controls = read(CONTROLS)
  expect(controls).not.toMatch(/useEffect/)
  // One upload per payment survives the panel unmounting: the guard is module state, not component state.
  expect(controls).toContain("uploads.get(paymentId)?.pending")
  expect(controls.match(/api\/payment-receipts\//g)).toHaveLength(1)
  expect(controls).toContain("onClick={download}")
  expect(controls).toContain('"x-upsert": "false"')
  expect(controls).toContain('credentials: "omit"')
})
