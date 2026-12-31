// @vitest-environment jsdom
// F53 and review SHELL-01 on both ways to sign out. The Supabase client is the real one (cookies,
// refresh, cross-tab channel); only the network is simulated.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createBrowserClient } from "@supabase/ssr"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { BookingWithArtist } from "@/lib/actions/bookings"

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock("@/lib/supabase/client", () => ({ createClient }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), back: vi.fn() }) }))
vi.mock("@/lib/actions/bookings", () => ({ updateBooking: vi.fn(), updateBookingStatus: vi.fn(), deleteBooking: vi.fn() }))
vi.mock("@/lib/actions/booking-payments", () => ({ createBookingPayment: vi.fn(), markBookingPaymentPaidToday: vi.fn(), voidBookingPayment: vi.fn() }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import { EndedAccess } from "@/components/dashboard/ended-access"
import { Header } from "@/components/dashboard/header"
import { signOut } from "@/lib/sign-out"

const USER = "11111111-1111-4111-8111-111111111111"
const COOKIE = "sb-synthetic-auth-token"
const DRAFT = "backbeat:payment-draft:booking-a"
const COPY = "Unable to sign out. Please try again."
const originalLocation = window.location
const network = vi.fn<(url: URL, init?: RequestInit) => Promise<Response>>()
const clients: SupabaseClient[] = []
let assign: ReturnType<typeof vi.fn>
let atNavigation: { draft: string | null; session: boolean } | undefined

const json = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const hasSession = () => document.cookie.includes(COOKIE)
const draft = () => window.sessionStorage.getItem(DRAFT)
const session = (expiresIn: number, token = "synthetic-token") => ({
  access_token: token, refresh_token: "synthetic-refresh", token_type: "bearer", expires_in: expiresIn,
  expires_at: Math.floor(Date.now() / 1000) + expiresIn, user: { id: USER, aud: "authenticated" },
})
function storeSession(expiresIn = 3600) {
  document.cookie = `${COOKIE}=base64-${Buffer.from(JSON.stringify(session(expiresIn))).toString("base64url")}; path=/`
}
const requests = (path: string) => network.mock.calls.filter(([url]) => url.pathname === path)
/** A separate client per tab, as each browser tab has its own. */
function openTab(): SupabaseClient {
  const client = createBrowserClient("https://synthetic.example.test", "synthetic-key", {
    isSingleton: false,
    global: { fetch: (input, init) => network(new URL(input instanceof Request ? input.url : input), init) },
  })
  clients.push(client)
  return client
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  network.mockReset().mockImplementation(async (url) => url.pathname === "/auth/v1/logout" ? json(null, 204) : json({}, 404))
  let singleton: SupabaseClient | undefined
  createClient.mockReset().mockImplementation(() => singleton ??= openTab())
  storeSession()
  window.sessionStorage.clear()
  window.sessionStorage.setItem(DRAFT, "unsaved draft")
  window.sessionStorage.setItem("backbeat:unrelated", "keep")
  atNavigation = undefined
  assign = vi.fn(() => { atNavigation = { draft: draft(), session: hasSession() } })
  const { href, origin, pathname, search, hash, host, hostname, protocol } = originalLocation
  Object.defineProperty(window, "location", { configurable: true, value: { href, origin, pathname, search, hash, host, hostname, protocol, assign } })
})
afterEach(async () => {
  cleanup()
  for (const client of clients.splice(0)) {
    await client.auth.stopAutoRefresh()
    ;(client.auth as unknown as { broadcastChannel: BroadcastChannel | null }).broadcastChannel?.close()
  }
  document.cookie = `${COOKIE}=; path=/; max-age=0`
  Object.defineProperty(window, "location", { configurable: true, value: originalLocation })
  vi.restoreAllMocks()
})

const entryPoints = [
  ["account menu", {
    show: () => { render(<Header title="Dashboard" userName="Jane Smith" />) },
    // Opened first, so a click is one event on the item.
    button: () => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Account menu for Jane Smith" }), { key: "Enter" })
      return screen.getByRole("menuitem", { name: "Sign out" })
    },
    secondClick: () => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Account menu for Jane Smith" }), { key: "Enter" })
      return screen.getByRole("menuitem", { name: "Sign out" })
    },
    retry: () => screen.getByRole("button", { name: "Try again" }),
    pending: () => screen.queryByRole("status")?.textContent === "Signing out…",
  }],
  ["ended access", {
    show: () => { render(<EndedAccess />) },
    button: () => screen.getByRole("button", { name: "Sign out" }),
    secondClick: (first: HTMLElement) => first,
    retry: () => screen.getByRole("button", { name: "Sign out" }),
    pending: () => screen.queryByRole("button", { name: "Signing out..." })?.hasAttribute("disabled") === true,
  }],
] as const

it.each(entryPoints)("%s: no client until the click; then one, a global sign-out, cookies and drafts cleared before login loads", async (_name, page) => {
  page.show()
  const button = page.button()
  await act(async () => {})
  expect(createClient).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(page.pending()).toBe(true)
  await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(`${originalLocation.origin}/auth/login`))
  expect(createClient).toHaveBeenCalledOnce()
  expect(requests("/auth/v1/logout").map(([url]) => url.search)).toEqual(["?scope=global"])
  expect(atNavigation).toEqual({ draft: null, session: false })
  expect(window.sessionStorage.getItem("backbeat:unrelated")).toBe("keep")
  // Still leaving: locked, and not shown as failed.
  expect(page.pending()).toBe(true)
  expect(screen.queryByText(COPY, { exact: false })).toBeNull()
})

it.each(entryPoints.flatMap(([name, page]) => [
  [name, "Supabase error", page, async () => json({ msg: "PRIVATE_PROVIDER_DETAIL" }, 500)],
  [name, "lost connection", page, async () => { throw new TypeError("PRIVATE_NETWORK_DETAIL") }],
] as const))("%s, %s: session and draft stay, fixed copy on the same page, then the retry works", async (_name, _cause, page, failure) => {
  network.mockImplementationOnce(failure)
  page.show()
  fireEvent.click(page.button())
  await screen.findByText(COPY, { exact: false })
  expect(document.body.textContent).not.toMatch(/PRIVATE_/)
  expect([hasSession(), draft()]).toEqual([true, "unsaved draft"])
  expect(assign).not.toHaveBeenCalled()
  fireEvent.click(page.retry())
  await waitFor(() => expect(assign).toHaveBeenCalledOnce())
  expect(createClient).toHaveBeenCalledTimes(2)
  expect(atNavigation).toEqual({ draft: null, session: false })
})

it.each(entryPoints)("%s: a thrown failure is reported the same way and can be retried", async (_name, page) => {
  createClient.mockImplementationOnce(() => { throw new Error("PRIVATE_CLIENT_DETAIL") })
  page.show()
  fireEvent.click(page.button())
  await screen.findByText(COPY, { exact: false })
  expect(document.body.textContent).not.toMatch(/PRIVATE_/)
  expect([hasSession(), draft()]).toEqual([true, "unsaved draft"])
  expect(assign).not.toHaveBeenCalled()
  fireEvent.click(page.retry())
  await waitFor(() => expect(assign).toHaveBeenCalledOnce())
  expect(atNavigation).toEqual({ draft: null, session: false })
})

it.each(entryPoints)("%s: a double click signs out once", async (_name, page) => {
  page.show()
  // The second click finds the control as it is then: the menu is opened again.
  const first = page.button()
  fireEvent.click(first); fireEvent.click(first)
  fireEvent.click(page.secondClick(first))
  await waitFor(() => expect(assign).toHaveBeenCalledOnce())
  await act(async () => {})
  expect(createClient).toHaveBeenCalledOnce()
  expect(requests("/auth/v1/logout")).toHaveLength(1)
  expect(assign).toHaveBeenCalledOnce()
})

it.each(entryPoints)("%s: an expired session signs out on the first click, whether or not it can still be refreshed", async (_name, page) => {
  for (const refreshable of [true, false]) {
    cleanup(); network.mockClear(); assign.mockClear(); storeSession(-60)
    window.sessionStorage.setItem(DRAFT, "unsaved draft")
    createClient.mockReset().mockReturnValueOnce(openTabWithExpiredSession(refreshable))
    page.show()
    fireEvent.click(page.button())
    await waitFor(() => expect(assign).toHaveBeenCalledOnce())
    expect(requests("/auth/v1/token")).toHaveLength(1)
    // A session the provider no longer accepts has nothing left to revoke.
    expect(requests("/auth/v1/logout")).toHaveLength(refreshable ? 1 : 0)
    expect(atNavigation).toEqual({ draft: null, session: false })
  }
})
function openTabWithExpiredSession(refreshable: boolean) {
  network.mockImplementation(async (url) => url.pathname === "/auth/v1/logout" ? json(null, 204)
    : refreshable ? json(session(3600, "refreshed-token"))
    : json({ code: "refresh_token_not_found", error_code: "refresh_token_not_found", msg: "x" }, 400))
  return openTab()
}

const booking: BookingWithArtist = {
  id: "booking-a", workspace_id: "workspace-a", artist_id: "artist-a", date: "2026-12-12", start_time: "19:00:00",
  fee_amount_minor: 100000, fee_currency: "EUR", hold_expires_on: null,
  commission_type: null, commission_value: null, commission_mode: null, tax_note: null,
  venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null, contact_email_main: null,
  duration_minutes: 60, notes: null, status: "confirmed", created_at: "2026-01-02", updated_at: "",
  artist: { id: "artist-a", stage_name: "Fixture", name: "Fixture", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
}

it("OTHER TAB: signing out in one tab clears the payment draft started in another; a failed sign-out keeps it", async () => {
  window.sessionStorage.clear()
  window.sessionStorage.setItem("backbeat:unrelated", "keep")
  // Second tab: a booking with a payment typed and not saved.
  const secondTab = openTab()
  createClient.mockReset().mockReturnValue(secondTab)
  render(<EventBookingClient booking={booking} draftOwnerId={USER} today="2026-11-25" payments={[]} />)
  screen.getByRole("tab", { name: "Financial" }).focus()
  fireEvent.keyDown(screen.getByRole("tab", { name: "Performance" }), { key: "ArrowRight" })
  fireEvent.click(await screen.findByRole("button", { name: "Add payment" }))
  const note = await waitFor(() => screen.getByLabelText("Payment note (optional)"))
  fireEvent.change(note, { target: { value: "typed in the second tab" } })
  await waitFor(() => expect(draft()).toContain("typed in the second tab"))

  // First tab: its own client. The helper alone is called, not the header, whose own cleanup would
  // hide the path under test (jsdom has one sessionStorage). Only the SDK channel links the two.
  const firstTab = openTab()
  createClient.mockReturnValue(firstTab)
  network.mockImplementationOnce(async () => json({ msg: "x" }, 500))
  expect((await signOut()).success).toBe(false)
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
  expect(draft()).toContain("typed in the second tab")

  expect(await signOut()).toEqual({ success: true })
  await waitFor(() => expect(draft()).toBeNull())
  await waitFor(() => expect(screen.queryByDisplayValue("typed in the second tab")).toBeNull())
  expect(window.sessionStorage.getItem("backbeat:unrelated")).toBe("keep")
  expect(requests("/auth/v1/logout")).toHaveLength(2)
})
