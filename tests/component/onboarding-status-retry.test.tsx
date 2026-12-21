// @vitest-environment jsdom
// Review WORKSPACE-01 (handoff batch 5): the proxy marks a failed onboarding-status read with
// ?status=unavailable (tests/unit/proxy-session-security.test.ts). Mocked action boundary.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
const { getCurrentUser, createWorkspace, push, assign } = vi.hoisted(() => ({ getCurrentUser: vi.fn(), createWorkspace: vi.fn(), push: vi.fn(), assign: vi.fn() }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentUser, updateProfile: vi.fn(), createWorkspace }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: push }) }))
import OnboardingPage from "@/app/onboarding/page"
const originalLocation = window.location
function at(search: string) {
  const url = new URL(`https://app.backbeat.test/onboarding${search}`)
  Object.defineProperty(window, "location", { configurable: true, value: { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, assign } })
}
beforeEach(() => {
  getCurrentUser.mockReset(); createWorkspace.mockReset(); push.mockReset(); assign.mockReset()
  // Profile complete, status row unreadable: the old page showed "Create your workspace" here.
  getCurrentUser.mockResolvedValue({ user: { id: "existing" }, profile: { first_name: "Ada", last_name: "Lovelace", full_name: "Ada Lovelace" }, onboardingStatus: null, workspace: null })
})
afterEach(() => { cleanup(); Object.defineProperty(window, "location", { configurable: true, value: originalLocation }) })

it("WORKSPACE-01 a failed status read shows Retry, never 'Create your workspace'", async () => {
  at("?status=unavailable")
  render(<OnboardingPage />)
  expect((await screen.findByRole("alert")).textContent).toBe("We could not check your workspace. Please try again.")
  expect(screen.queryByText("Create your workspace")).toBeNull()
  expect(screen.queryByLabelText("Workspace name")).toBeNull()
  expect(screen.queryByLabelText("Full name")).toBeNull()
  expect(createWorkspace).not.toHaveBeenCalled()
  // Retry is a new request: the proxy reads the status again and opens the existing workspace once it recovers.
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(assign).toHaveBeenCalledWith("https://app.backbeat.test/onboarding")
})

it("WORKSPACE-01 true first-time setup is unchanged without the marker", async () => {
  at("")
  getCurrentUser.mockResolvedValue({ user: { id: "new" }, profile: { first_name: "Ada", last_name: "Lovelace", full_name: "Ada Lovelace" }, onboardingStatus: { completed: false }, workspace: null })
  render(<OnboardingPage />)
  expect(await screen.findByText("Create your workspace")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull()
})

// Alberto, 2026-12-11: the page's own status read is a second read. When it fails too, only Retry.
it("WORKSPACE-01 a second failed status read (the page's own) shows only Retry, never 'Create your workspace'", async () => {
  at("")
  getCurrentUser.mockResolvedValue({ user: { id: "existing" }, profile: { first_name: "Ada", last_name: "Lovelace", full_name: "Ada Lovelace" }, onboardingStatus: null, onboardingStatusUnavailable: true, workspace: null })
  render(<OnboardingPage />)
  expect((await screen.findByRole("alert")).textContent).toBe("We could not check your workspace. Please try again.")
  expect(screen.queryByText("Create your workspace")).toBeNull()
  expect(screen.queryByLabelText("Workspace name")).toBeNull()
  expect(screen.queryByLabelText("Full name")).toBeNull()
  expect(createWorkspace).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(assign).toHaveBeenCalledWith("https://app.backbeat.test/onboarding")
})
