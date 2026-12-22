// @vitest-environment jsdom
// Mocked server action boundary (QS13). The database rules are proven by tests/sql/workspace-invitations.sql.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const server = vi.hoisted(() => ({ getCurrentUser: vi.fn(), updateProfile: vi.fn(), createWorkspace: vi.fn(), getPendingInvitesForMe: vi.fn(), joinPendingInvite: vi.fn(), push: vi.fn() }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentUser: server.getCurrentUser, updateProfile: server.updateProfile, createWorkspace: server.createWorkspace }))
vi.mock("@/lib/actions/team", () => ({ getPendingInvitesForMe: server.getPendingInvitesForMe, joinPendingInvite: server.joinPendingInvite }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: server.push, replace: server.push }) }))
import OnboardingPage from "@/app/onboarding/page"
import { SUPPORT_LINK_HREF } from "@/lib/support"

const INVITE = "55555555-5555-4555-8555-555555555555"
beforeEach(() => {
  for (const mock of Object.values(server)) mock.mockReset()
  server.getCurrentUser.mockResolvedValue({ user: { id: "invitee" }, profile: { first_name: "Nia", last_name: "New", full_name: "Nia New" }, onboardingStatus: { completed: false }, workspace: null })
  server.getPendingInvitesForMe.mockResolvedValue({ invites: [{ id: INVITE, workspaceName: "Agency A" }], unavailable: false })
  server.joinPendingInvite.mockResolvedValue({ success: true })
})
afterEach(cleanup)

it("QS13: 'Join <workspace>' is shown before 'Create workspace' and joining opens the dashboard without creating a workspace", async () => {
  render(<OnboardingPage />)
  const join = await screen.findByRole("button", { name: "Join Agency A" })
  const create = screen.getByRole("button", { name: "Create workspace" })
  expect(join.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(join)
  await waitFor(() => expect(server.push).toHaveBeenCalledWith("/dashboard"))
  expect(server.joinPendingInvite).toHaveBeenCalledExactlyOnceWith(INVITE)
  expect(server.createWorkspace).not.toHaveBeenCalled()
})

it("no pending invitation (or invitations switched off): onboarding is unchanged", async () => {
  server.getPendingInvitesForMe.mockResolvedValue({ invites: [], unavailable: false })
  render(<OnboardingPage />)
  await screen.findByRole("button", { name: "Create workspace" })
  await waitFor(() => expect(server.getPendingInvitesForMe).toHaveBeenCalledOnce())
  expect(screen.queryByText("Join a workspace")).toBeNull()
  expect(screen.queryByRole("button", { name: /^Join / })).toBeNull()
})

it("a refused join shows the fixed copy with the support link and withdraws the offer; creation stays possible", async () => {
  server.joinPendingInvite.mockResolvedValue({ success: false, error: "This invitation is not valid. Ask for a new one.", refused: true })
  render(<OnboardingPage />)
  fireEvent.click(await screen.findByRole("button", { name: "Join Agency A" }))
  const alert = await screen.findByRole("alert")
  expect(alert.textContent).toContain("This invitation is not valid. Ask for a new one.")
  expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe(SUPPORT_LINK_HREF)
  expect(screen.queryByRole("button", { name: "Join Agency A" })).toBeNull()
  expect(server.push).not.toHaveBeenCalled()
  expect((screen.getByRole("button", { name: "Create workspace" }) as HTMLButtonElement).disabled).toBe(false)
})

it("a failed invitation read is said, not hidden; creating a workspace is still offered", async () => {
  server.getPendingInvitesForMe.mockResolvedValue({ invites: [], unavailable: true })
  render(<OnboardingPage />)
  const notice = await screen.findByText("We could not check for invitations. If you were invited, open your invite link.")
  expect(notice.getAttribute("role")).toBe("status")
  expect(screen.getByRole("button", { name: "Create workspace" })).toBeTruthy()
})

it("OA1: a refused workspace creation (today's block for an inactive-only person) shows the support link", async () => {
  server.getPendingInvitesForMe.mockResolvedValue({ invites: [], unavailable: false })
  server.createWorkspace.mockRejectedValue(new Error("Unable to create workspace. Please try again."))
  render(<OnboardingPage />)
  fireEvent.change(await screen.findByLabelText("Workspace name"), { target: { value: "Own agency" } })
  expect(screen.queryByRole("link", { name: "Contact support" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Create workspace" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Unable to create workspace. Please try again.")
  expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe(SUPPORT_LINK_HREF)
})
