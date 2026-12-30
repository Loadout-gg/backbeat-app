// @vitest-environment jsdom
// BACKLOG F52. Mocked provider and router: the harness below writes the URL in an insertion effect, as
// the App Router does, so pages first render on the previous URL. No hosted Auth and no real browser.
import React, { useInsertionEffect, useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn(), verifyOtp: vi.fn(), resend: vi.fn() }))
const nav = vi.hoisted(() => ({ push: vi.fn(), go: (_url: string) => {}, prefetch: [] as { href: string; prefetch: unknown }[] }))
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, refresh: vi.fn() }) }))
vi.mock("next/link", () => ({
  default: ({ href, prefetch, children, ...props }: { href: string; prefetch?: unknown; children: React.ReactNode }) => {
    nav.prefetch.push({ href, prefetch })
    return <a {...props} href={href} onClick={(event) => { event.preventDefault(); nav.push(href) }}>{children}</a>
  },
}))
import LoginPage from "@/app/auth/login/page"
import SignupPage from "@/app/auth/signup/page"
import ConfirmationPage from "@/app/auth/signup-success/page"
import { redactInviteToken } from "@/lib/analytics"
import { inviteReturnKey } from "@/lib/auth/invite-return"

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
const TOKEN = "Ab3_-".repeat(8) + "xYz"
const INVITE = `/invite/${TOKEN}`
const NEXT = `?next=${encodeURIComponent(INVITE)}`
const pages: Record<string, React.ComponentType> = { "/auth/login": LoginPage, "/auth/signup": SignupPage, "/auth/signup-success": ConfirmationPage }
let visited: string[] = []

function App({ initial }: { initial: string }) {
  const [url, setUrl] = useState(initial)
  useInsertionEffect(() => { nav.go = setUrl }, [])
  useInsertionEffect(() => { window.history.pushState(null, "", url); visited.push(window.location.href) }, [url])
  const path = url.split("?")[0]
  const Page = pages[path]
  return Page ? <Page key={path} /> : <p>{`at ${path}`}</p>
}
/** A full page load in the same tab: new document, same sessionStorage. */
function load(url: string) {
  cleanup()
  window.history.replaceState(null, "", url)
  render(<App initial={url} />)
}
const at = () => window.location.pathname + window.location.search
const arrive = (path: string) => screen.findByText(`at ${path}`)
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
const link = (name: string) => fireEvent.click(screen.getByRole("link", { name }))

function login(email = "ada@example.test") {
  fill("Email", email); fill("Password", "12345678")
  fireEvent.submit(screen.getByLabelText("Email").closest("form")!)
}
async function register() {
  fill("Name", "Ada"); fill("Surname", "Lovelace"); fill("Email", "ada@example.test")
  fill("Password", "12345678"); fill("Confirm password", "12345678")
  fireEvent.submit(screen.getByLabelText("Email").closest("form")!)
  await screen.findByLabelText("Confirmation code")
}
async function confirm() {
  fireEvent.change(await screen.findByLabelText("Confirmation code"), { target: { value: "123456" } })
  fireEvent.click(screen.getByRole("button", { name: "Confirm" }))
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  sessionStorage.clear()
  visited = []; nav.prefetch.length = 0
  nav.push.mockImplementation((url: string) => act(() => nav.go(url)))
  auth.signInWithPassword.mockResolvedValue({ data: { user: {}, session: {} }, error: null })
  auth.signUp.mockResolvedValue({ data: {}, error: null })
  auth.verifyOtp.mockResolvedValue({ data: { session: {} }, error: null })
})
afterEach(async () => {
  try {
    cleanup()
    // input-otp leaves selection-sync timeouts pending after unmount.
    await vi.runOnlyPendingTimersAsync()
  } finally { vi.useRealTimers(); window.history.replaceState(null, "", "/") }
})

it("sign-in from an invite returns to it, once", async () => {
  load(`/auth/login${NEXT}`)
  login()
  await arrive(INVITE)
  expect(sessionStorage.getItem(inviteReturnKey)).toBeNull()
})

it("ABANDONED: an invite left at sign-in does not catch the next plain sign-in", async () => {
  load(`/auth/login${NEXT}`)
  load("/auth/login")
  login()
  await arrive("/dashboard")
})

it("ABANDONED: nor the sign-in of a second account after a sign-out", async () => {
  load(`/auth/login${NEXT}`)
  load("/auth/login")
  login("first@example.test")
  await arrive("/dashboard")
  // The invite is opened again and dropped; sign-out then loads /auth/login in full.
  load(`/auth/signup${NEXT}`)
  load("/auth/login")
  login("second@example.test")
  await arrive("/dashboard")
})

it("ABANDONED: nor a plain sign-up, which goes to onboarding", async () => {
  load(`/auth/signup${NEXT}`)
  load("/auth/signup")
  await register()
  await confirm()
  await arrive("/onboarding")
})

it("ABANDONED: nor a plain sign-in page that Back restores from memory", async () => {
  load("/auth/login")
  // Another document of this tab kept an invite; no effect runs again on this one, only pageshow.
  sessionStorage.setItem(inviteReturnKey, INVITE)
  fireEvent(window, new Event("pageshow"))
  login()
  await arrive("/dashboard")
})

it("CARRIED: invite, login, sign-up, confirmation, confirm returns to the invite", async () => {
  load(`/auth/login${NEXT}`)
  link("Sign up")
  expect(at()).toBe(`/auth/signup${NEXT}`)
  await register()
  expect(at()).toBe(`/auth/signup-success${NEXT}`)
  await confirm()
  await arrive(INVITE)
  expect(JSON.stringify(auth.signUp.mock.calls)).not.toContain(TOKEN)
})

it("CARRIED: sign-up back to login keeps the invite", async () => {
  load(`/auth/signup${NEXT}`)
  link("Login")
  expect(at()).toBe(`/auth/login${NEXT}`)
  login()
  await arrive(INVITE)
})

it.each(["the Continue confirmation button", "the same email submitted again"])("CARRIED: confirmation closed and reopened with %s returns to the invite", async (how) => {
  load(`/auth/signup${NEXT}`)
  await register()
  fireEvent.click(screen.getByRole("button", { name: "Close confirmation" }))
  expect(at()).toBe(`/auth/signup${NEXT}`)
  expect(nav.push).toHaveBeenLastCalledWith(`/auth/signup${NEXT}`, { scroll: false })
  const opener = screen.getByRole("button", { name: "Continue confirmation" })
  // UX-FOCUS is unchanged on a URL that carries the invite.
  expect(document.activeElement).toBe(opener)
  if (how.startsWith("the Continue")) fireEvent.click(opener)
  else fireEvent.submit(screen.getByLabelText("Email").closest("form")!)
  expect(at()).toBe(`/auth/signup-success${NEXT}`)
  expect(auth.signUp).toHaveBeenCalledOnce()
  await confirm()
  await arrive(INVITE)
})

it("CARRIED: the 'Already have a code?' link keeps the invite", async () => {
  load(`/auth/signup${NEXT}`)
  link("Continue confirmation")
  expect(at()).toBe(`/auth/signup-success${NEXT}`)
  expect(sessionStorage.getItem(inviteReturnKey)).toBe(INVITE)
})

it("CARRIED: an unconfirmed email at sign-in goes through confirmation to the invite", async () => {
  auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: "email_not_confirmed", status: 400 } })
  load(`/auth/login${NEXT}`)
  login()
  await screen.findByRole("alert")
  link("Continue confirmation")
  expect(at()).toBe(`/auth/signup-success${NEXT}`)
  await confirm()
  await arrive(INVITE)
})

it("CARRIED: a reload on the confirmation step keeps the invite", async () => {
  load(`/auth/signup${NEXT}`)
  await register()
  load(at())
  await confirm()
  await arrive(INVITE)
})

it.each([
  ["external", "https://evil.example/invite/" + TOKEN], ["protocol-relative", "//evil.example" + INVITE],
  ["another page", "/dashboard"], ["short token", "/invite/short"], ["extra query", `${INVITE}?x=1`], ["empty", ""],
])("INVALID next (%s) is ignored, not carried, and clears the invite kept before", async (_name, next) => {
  load(`/auth/login${NEXT}`)
  load(`/auth/signup?next=${encodeURIComponent(next)}`)
  expect(sessionStorage.getItem(inviteReturnKey)).toBeNull()
  expect(screen.getByRole("link", { name: "Login" }).getAttribute("href")).toBe("/auth/login")
  link("Login")
  login()
  await arrive("/dashboard")
})

it("an invite that cannot be stored does not leave an older one behind", () => {
  sessionStorage.setItem(inviteReturnKey, `/invite/${"O".repeat(43)}`)
  const storage = vi.spyOn(Object.getPrototypeOf(window.sessionStorage), "setItem").mockImplementation(() => { throw new Error("quota") })
  try { load(`/auth/login${NEXT}`) } finally { storage.mockRestore() }
  expect(sessionStorage.getItem(inviteReturnKey)).toBeNull()
})

it("PRIVACY: every auth URL of the flow is sent to analytics without the token, and none is prefetched with it", async () => {
  load(`/auth/login${NEXT}`)
  link("Sign up")
  await register()
  fireEvent.click(screen.getByRole("button", { name: "Close confirmation" }))
  const carrying = visited.filter((url) => url.includes(TOKEN)).map((url) => new URL(url).pathname)
  expect(carrying).toEqual(["/auth/login", "/auth/signup", "/auth/signup-success", "/auth/signup"])
  expect(visited.map(redactInviteToken).join(" ")).not.toContain(TOKEN)
  const links = nav.prefetch.filter(({ href }) => href.includes("invite"))
  expect(links.length).toBeGreaterThan(0)
  expect(links.every(({ prefetch }) => prefetch === false)).toBe(true)
})
