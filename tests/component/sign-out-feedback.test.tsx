// @vitest-environment jsdom
// Review SHELL-01 (handoff batch 5): sign-out has a distinct failure and in-flight state.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const { signOut, invalidate } = vi.hoisted(() => ({ signOut: vi.fn(), invalidate: vi.fn() }))
vi.mock("@/lib/actions/workspace", () => ({ signOut }))
vi.mock("@/lib/payment-draft-storage", () => ({ invalidatePaymentDraftsOnLogout: invalidate }))
import { Header } from "@/components/dashboard/header"
beforeEach(() => { signOut.mockReset(); invalidate.mockReset() })
afterEach(cleanup)

function openMenu() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Account menu for Jane Smith" }), { key: "Enter" })
  return screen.getByRole("menuitem", { name: "Sign out" })
}

it.each([
  ["returned", () => signOut.mockResolvedValueOnce({ success: false, error: "Unable to sign out. Please try again." })],
  ["rejected", () => signOut.mockRejectedValueOnce(new Error("network down"))],
])("SHELL-01 a %s sign-out shows the error on the same page and can be retried", async (_kind, fail) => {
  fail()
  let finish: (value: unknown) => void = () => {}
  signOut.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  render(<Header title="Dashboard" userName="Jane Smith" />)
  fireEvent.click(openMenu())
  expect((await screen.findByRole("alert")).textContent).toContain("Unable to sign out. Please try again.")
  expect(screen.queryByText(/network down/)).toBeNull()
  // Retry on the same page: while it is in flight the session is not presented as closed.
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  await waitFor(() => expect(signOut).toHaveBeenCalledTimes(2))
  expect(screen.getByRole("status").textContent).toBe("Signing out…")
  expect(screen.queryByRole("alert")).toBeNull()
  // A second request is not sent while one is pending.
  const item = openMenu()
  expect(item.getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(item)
  expect(signOut).toHaveBeenCalledTimes(2)
  fireEvent.keyDown(item, { key: "Escape" })
  await act(async () => { finish({ success: false, error: "Unable to sign out. Please try again." }) })
  expect((await screen.findByRole("alert")).textContent).toContain("Unable to sign out. Please try again.")
})
