// @vitest-environment jsdom
// Review SHELL-01 / Simone 2026-12-09: payment drafts are kept until sign-out is confirmed.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
const { signOut } = vi.hoisted(() => ({ signOut: vi.fn() }))
vi.mock("@/lib/actions/workspace", () => ({ signOut }))
import { Header } from "@/components/dashboard/header"

const DRAFT = "backbeat:payment-draft:booking-a"
const OTHER = "backbeat:payment-draft:booking-b"
const originalLocation = window.location
let assign: ReturnType<typeof vi.fn>
let draftsAtNavigation: (string | null)[] | undefined

beforeEach(() => {
  signOut.mockReset()
  window.sessionStorage.clear()
  window.sessionStorage.setItem(DRAFT, "unsaved draft A")
  window.sessionStorage.setItem(OTHER, "unsaved draft B")
  window.sessionStorage.setItem("backbeat:unrelated", "keep")
  draftsAtNavigation = undefined
  assign = vi.fn(() => { draftsAtNavigation = [window.sessionStorage.getItem(DRAFT), window.sessionStorage.getItem(OTHER)] })
  const url = new URL("http://localhost/dashboard/bookings/booking-a")
  Object.defineProperty(window, "location", { configurable: true, value: { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, assign } })
})
afterEach(() => { cleanup(); Object.defineProperty(window, "location", { configurable: true, value: originalLocation }) })

function chooseSignOut() {
  render(<Header title="Booking" userName="Jane Smith" />)
  fireEvent.keyDown(screen.getByRole("button", { name: "Account menu for Jane Smith" }), { key: "Enter" })
  fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }))
}
const drafts = () => [window.sessionStorage.getItem(DRAFT), window.sessionStorage.getItem(OTHER)]

it("SHELL-01 (a) a sign-out the provider rejects keeps the payment drafts, also while pending", async () => {
  let finish!: (value: unknown) => void
  signOut.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  chooseSignOut()
  expect(screen.getByRole("status").textContent).toBe("Signing out…")
  expect(drafts()).toEqual(["unsaved draft A", "unsaved draft B"])
  await act(async () => { finish({ success: false, error: "Unable to sign out. Please try again." }) })
  expect((await screen.findByRole("alert")).textContent).toContain("Unable to sign out. Please try again.")
  expect(drafts()).toEqual(["unsaved draft A", "unsaved draft B"])
  expect(assign).not.toHaveBeenCalled()
})

it("SHELL-01 (b) a thrown sign-out failure keeps the payment drafts", async () => {
  signOut.mockRejectedValueOnce(new Error("network down"))
  chooseSignOut()
  expect((await screen.findByRole("alert")).textContent).toContain("Unable to sign out. Please try again.")
  expect(drafts()).toEqual(["unsaved draft A", "unsaved draft B"])
  expect(assign).not.toHaveBeenCalled()
})

it("SHELL-01 (c) a confirmed sign-out clears every payment draft before navigating to login", async () => {
  signOut.mockResolvedValueOnce({ success: true })
  chooseSignOut()
  await act(async () => {})
  expect(assign).toHaveBeenCalledOnce()
  expect(assign).toHaveBeenCalledWith("http://localhost/auth/login")
  expect(draftsAtNavigation).toEqual([null, null])
  expect(drafts()).toEqual([null, null])
  expect(window.sessionStorage.getItem("backbeat:unrelated")).toBe("keep")
  // Still leaving: not presented as an open, idle session, and not sent twice.
  expect(screen.getByRole("status").textContent).toBe("Signing out…")
  expect(screen.queryByRole("alert")).toBeNull()
  expect(signOut).toHaveBeenCalledOnce()
})
