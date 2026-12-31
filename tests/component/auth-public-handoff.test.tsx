// @vitest-environment jsdom
// Fix handoff of 7 December 2026, public auth pages: UI-LOGIN, UX-FOCUS, UI-AUTOFILL.
// Mocked provider boundary: markup and focus only, no hosted Auth behaviour.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: {
  // Like a request that never reached the provider: it fails later, never inside the click.
  signUp: () => new Promise((_, reject) => { setTimeout(() => reject(new Error("offline")), 0) }),
} }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
import LoginPage from "@/app/auth/login/page"
import SignupPage from "@/app/auth/signup/page"
import ConfirmationPage from "@/app/auth/signup-success/page"
import { CardTitle } from "@/components/ui/card"
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  sessionStorage.clear()
  push.mockReset()
})
afterEach(async () => {
  try {
    cleanup()
    // input-otp leaves selection-sync timeouts pending after unmount.
    await vi.runOnlyPendingTimersAsync()
  } finally { vi.useRealTimers() }
})

it("UI-LOGIN: the login page has a main region with a level-1 heading, and tab order stays Email, Password, Login, Sign up", () => {
  render(<LoginPage />)
  const main = screen.getByRole("main")
  expect(within(main).getByRole("heading", { level: 1, name: "Welcome back" })).toBeTruthy()
  const focusable = Array.from(main.querySelectorAll<HTMLElement>("input, button, a[href]"))
    .filter((element) => element.tabIndex >= 0)
  expect(focusable.map((element) => element.getAttribute("id") ?? element.textContent?.trim()))
    .toEqual(["email", "password", "Login", "Sign up"])
  // Other Card users keep a plain title element: CardTitle itself is unchanged.
  cleanup()
  render(<CardTitle>Plain title</CardTitle>)
  expect(screen.queryByRole("heading")).toBeNull()
})

it("UI-AUTOFILL: login and sign-up fields carry autocomplete hints", () => {
  render(<LoginPage />)
  expect(screen.getByLabelText("Email").getAttribute("autocomplete")).toBe("username")
  expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("current-password")
  cleanup()
  render(<SignupPage />)
  expect(screen.getByLabelText("Email").getAttribute("autocomplete")).toBe("email")
})

it.each([
  ["no pending sign-up", null, "Already have a code?"],
  ["a sign-up awaiting confirmation", "ada@example.test", "Your registration is awaiting email confirmation."],
])("F42: sign-up offers Continue confirmation and Login before its fields, with %s", (_name, email, copy) => {
  if (email) sessionStorage.setItem("backbeat.pending-signup", JSON.stringify({ email, firstName: "Ada", lastName: "Lovelace" }))
  const { container } = render(<SignupPage />)
  expect(container.textContent).toContain(copy)
  // Document order is also reading and tab order; the visible position was measured in Chrome (HANDOVER).
  const order = Array.from(container.querySelectorAll<HTMLElement>("input, button, a[href]"))
    .map((element) => element.getAttribute("id") ?? element.textContent?.trim())
  expect(order.slice(1)).toEqual(["Login", "first-name", "last-name", "email", "password", "repeat-password", "Create account"])
  expect(container.querySelectorAll("a[href], button")[0].textContent).toBe("Continue confirmation")
})

it("sign-up shows a form error at the top, next to Continue confirmation", async () => {
  render(<SignupPage />)
  for (const [label, value] of [["Name", "Ada"], ["Surname", "Lovelace"], ["Email", "ada@example.test"], ["Password", "synthetic-1"], ["Confirm password", "synthetic-1"]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  // The provider mock fails without a code: the generic connection copy.
  fireEvent.click(screen.getByRole("button", { name: "Create account" }))
  const alert = await screen.findByRole("alert")
  expect(alert.textContent).toBe("Could not create your account. Check your connection and try again. If you already received a code, continue confirmation.")
  expect(alert.nextElementSibling?.contains(screen.getByRole("link", { name: "Continue confirmation" }))).toBe(true)
  expect(alert.compareDocumentPosition(screen.getByLabelText("Name")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it.each([
  ["smoothly", false, "smooth"],
  ["at once with reduced motion", true, "instant"],
])("a failed sign-up scrolls to its error %s, on every attempt, without moving focus to it", async (_name, reduce, behavior) => {
  const scrolled: { target: Element; options: unknown }[] = []
  Element.prototype.scrollIntoView = function (this: Element, options?: unknown) { scrolled.push({ target: this, options }) }
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query === "(prefers-reduced-motion: reduce)" }))
  try {
    render(<SignupPage />)
    const submit = screen.getByRole("button", { name: "Create account" })
    // Field errors keep their own behaviour: focus on the field, no form error, no scroll.
    fireEvent.click(submit)
    expect(document.activeElement).toBe(screen.getByLabelText("Name"))
    expect(screen.queryByRole("alert")).toBeNull()
    expect(scrolled).toEqual([])
    for (const [label, value] of [["Name", "Ada"], ["Surname", "Lovelace"], ["Email", "ada@example.test"], ["Password", "synthetic-1"], ["Confirm password", "synthetic-1"]]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    }
    for (let attempt = 1; attempt <= 2; attempt++) {
      fireEvent.click(submit)
      await vi.waitFor(() => expect(scrolled).toHaveLength(attempt))
      const alerts = screen.getAllByRole("alert")
      expect(alerts).toHaveLength(1)
      expect(scrolled[attempt - 1]).toEqual({ target: alerts[0], options: { behavior, block: "center" } })
      expect(document.activeElement).not.toBe(alerts[0])
    }
    // Typing afterwards re-renders the form but never scrolls again.
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada B" } })
    expect(scrolled).toHaveLength(2)
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    delete (globalThis as { matchMedia?: unknown }).matchMedia
  }
})

it("UX-FOCUS: Escape from the confirmation returns focus to the Continue confirmation opener and keeps it visible", async () => {
  sessionStorage.setItem("backbeat.pending-signup", JSON.stringify({ email: "ada@example.test", firstName: "Ada", lastName: "Lovelace" }))
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  try {
    render(<ConfirmationPage />)
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" })
    // Same scroll position: the return does not jump to the top of sign-up.
    expect(push).toHaveBeenCalledExactlyOnceWith("/auth/signup", { scroll: false })
    // The router renders the sign-up route in place of the confirmation route.
    cleanup()
    await vi.runOnlyPendingTimersAsync()
    render(<SignupPage />)
    const opener = screen.getByRole("button", { name: "Continue confirmation" })
    expect(document.activeElement).toBe(opener)
    expect(scrollIntoView).toHaveBeenCalled()
    // A later visit to sign-up does not steal focus again.
    cleanup()
    render(<SignupPage />)
    expect(document.activeElement).toBe(document.body)
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  }
})
