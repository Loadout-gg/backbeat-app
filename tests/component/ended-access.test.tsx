// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const server = vi.hoisted(() => ({ getCurrentUser: vi.fn(), signOut: vi.fn(), getWorkspaceAccess: vi.fn(), invalidate: vi.fn() }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentUser: server.getCurrentUser }))
vi.mock("@/lib/sign-out", () => ({ signOut: server.signOut }))
vi.mock("@/lib/actions/workspace-access", () => ({ getWorkspaceAccess: server.getWorkspaceAccess }))
vi.mock("@/lib/payment-draft-storage", async (original) => ({ ...(await original<typeof import("@/lib/payment-draft-storage")>()), invalidatePaymentDraftsOnLogout: server.invalidate }))
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", redirect: (url: string) => { throw new Error(`redirect:${url}`) } }))
import DashboardLayout from "@/app/dashboard/layout"
import { SUPPORT_LINK_HREF } from "@/lib/support"

const assign = vi.fn()
const workspacePage = <p>Private workspace data</p>
beforeEach(() => {
  vi.clearAllMocks()
  server.getCurrentUser.mockResolvedValue({ profile: { full_name: "Gina Gone", avatar_url: null } })
  server.signOut.mockResolvedValue({ success: true })
  Object.defineProperty(window, "location", { value: { ...window.location, origin: "https://app.example.test", assign }, configurable: true })
})
afterEach(cleanup)

it("a deactivated member sees the ended-access screen with the support link instead of the workspace", async () => {
  server.getWorkspaceAccess.mockResolvedValue("ended")
  render(await DashboardLayout({ children: workspacePage }))
  expect(screen.getByRole("alert").textContent).toBe("Your access to this workspace has ended. Contact the workspace owner.")
  expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe(SUPPORT_LINK_HREF)
  expect(screen.queryByText("Private workspace data")).toBeNull()
  expect(screen.queryByRole("navigation")).toBeNull()
  // The session is not ended by deactivation: the person can sign out; drafts are cleared first.
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }))
  await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith("https://app.example.test/auth/login"))
  expect(server.invalidate.mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0])
})

it("a failed sign-out stays on the screen with fixed copy", async () => {
  server.getWorkspaceAccess.mockResolvedValue("ended")
  server.signOut.mockResolvedValue({ success: false, error: "Unable to sign out. Please try again." })
  render(await DashboardLayout({ children: workspacePage }))
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }))
  await screen.findByText("Unable to sign out. Please try again.")
  expect(assign).not.toHaveBeenCalled()
  expect(server.invalidate).not.toHaveBeenCalled()
})

it.each(["active", "unknown"])("access %s: the workspace is shown as before (an outage is never 'access ended')", async (access) => {
  server.getWorkspaceAccess.mockResolvedValue(access)
  render(await DashboardLayout({ children: workspacePage }))
  expect(screen.getByText("Private workspace data")).toBeTruthy()
  expect(screen.queryByText("Your access to this workspace has ended. Contact the workspace owner.")).toBeNull()
})
