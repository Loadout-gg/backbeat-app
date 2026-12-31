// @vitest-environment jsdom
// Mocked server boundary: no database and no Auth. Headers are proven by tests/unit/team-proxy.test.ts
// and tests/runtime/security-headers.test.cjs.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const server = vi.hoisted(() => ({ user: null as { id: string; email?: string } | null, createClient: vi.fn(), acceptInvite: vi.fn(), rpc: vi.fn(), from: vi.fn(), push: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: server.push }) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: server.createClient }))
vi.mock("@/lib/actions/team", () => ({ acceptInvite: server.acceptInvite }))
import InvitePage, { metadata } from "@/app/invite/[token]/page"
import { SUPPORT_LINK_HREF } from "@/lib/support"

const TOKEN = "Z".repeat(43)
const page = (token = TOKEN) => InvitePage({ params: Promise.resolve({ token }) })
const assign = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  server.user = null
  server.createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: server.user } }) }, rpc: server.rpc, from: server.from })
  vi.stubEnv("TEAM_INVITES_ENABLED", "true")
  Object.defineProperty(window, "location", { value: { ...window.location, origin: "https://app.example.test", assign }, configurable: true })
})
afterEach(() => { cleanup(); vi.unstubAllEnvs() })

it("FLAG OFF (default): the route only says that invitations are not available and reads nothing", async () => {
  vi.stubEnv("TEAM_INVITES_ENABLED", "")
  server.user = { id: "actor" }
  render(await page())
  expect(screen.getByRole("status").textContent).toBe("Invitations are not available")
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.queryByRole("link")).toBeNull()
  expect(server.createClient).not.toHaveBeenCalled()
})

it("logged out: a generic page with sign-in and sign-up that return to the invite; no workspace name, no email, no lookup", async () => {
  render(await page())
  expect(screen.getByText("Sign in or create an account to accept this invitation.")).toBeTruthy()
  const next = encodeURIComponent(`/invite/${TOKEN}`)
  expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(`/auth/login?next=${next}`)
  expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe(`/auth/signup?next=${next}`)
  expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull()
  expect(document.body.textContent).not.toMatch(/@|Workspace A|Agency/)
  // The token is not looked up for a signed-out visitor: nothing can be learned from the page.
  expect(server.rpc).not.toHaveBeenCalled()
  expect(server.from).not.toHaveBeenCalled()
  expect(server.acceptInvite).not.toHaveBeenCalled()
  expect(metadata.robots).toStrictEqual({ index: false, follow: false })
  expect(metadata.referrer).toBe("no-referrer")
})

it("a malformed token is the uniform refusal with the support link, signed in or not", async () => {
  server.user = { id: "actor" }
  render(await page("not-a-token"))
  expect(screen.getByRole("alert").textContent).toBe("This invitation is not valid. Ask for a new one.")
  expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe(SUPPORT_LINK_HREF)
  expect(server.createClient).not.toHaveBeenCalled()
})

it("signed in: accepting is an explicit action, never a side effect of opening the link", async () => {
  server.user = { id: "actor" }
  server.acceptInvite.mockResolvedValue({ success: true })
  render(await page())
  expect(server.acceptInvite).not.toHaveBeenCalled()
  expect(document.body.textContent).not.toMatch(/@|Workspace A/)
  fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }))
  await waitFor(() => expect(server.push).toHaveBeenCalledExactlyOnceWith("/dashboard"))
  // F53: a full navigation would abort a page still arriving with the action response (Firefox).
  expect(assign).not.toHaveBeenCalled()
  expect(server.acceptInvite).toHaveBeenCalledExactlyOnceWith(TOKEN)
})

it.each([
  ["invalid, expired, used, revoked or wrong email", "This invitation is not valid. Ask for a new one."],
  ["active in another workspace", "This account already belongs to another workspace."],
])("refusal (%s): fixed copy, the support link, and no way to retry", async (_cause, copy) => {
  server.user = { id: "actor" }
  server.acceptInvite.mockResolvedValue({ success: false, error: copy, refused: true })
  render(await page())
  fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }))
  expect((await screen.findByRole("alert")).textContent).toBe(copy)
  expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe(SUPPORT_LINK_HREF)
  expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull()
  expect(server.push).not.toHaveBeenCalled()
  expect(assign).not.toHaveBeenCalled()
})

it("an outage is not a refusal: the error is shown and the invitation can be accepted again; a double click sends once", async () => {
  server.user = { id: "actor" }
  server.acceptInvite.mockRejectedValueOnce(new Error("offline"))
  render(await page())
  fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Unable to accept the invitation. Please try again.")
  expect(server.push).not.toHaveBeenCalled()
  let release: (value: unknown) => void = () => {}
  server.acceptInvite.mockReturnValueOnce(new Promise((resolve) => { release = resolve }))
  const button = screen.getByRole("button", { name: "Accept invitation" })
  fireEvent.click(button); fireEvent.click(button)
  expect(server.acceptInvite).toHaveBeenCalledTimes(2)
  release({ success: true })
  await waitFor(() => expect(server.push).toHaveBeenCalledExactlyOnceWith("/dashboard"))
  expect(assign).not.toHaveBeenCalled()
})
