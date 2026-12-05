// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { readFileSync } from "node:fs"

import { ThemeProvider } from "@/components/theme-provider"
import { ThemePreference } from "@/components/settings/theme-preference"

let systemDark = false

// Node 26 exposes its own global localStorage (undefined without --localstorage-file), shadowing jsdom's.
function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key) },
    setItem: (key, value) => { data.set(key, String(value)) },
  }
}

beforeEach(() => {
  systemDark = false
  const storage = memoryStorage()
  vi.stubGlobal("localStorage", storage)
  Object.defineProperty(window, "localStorage", { value: storage, configurable: true })
  document.documentElement.className = ""
  document.documentElement.removeAttribute("style")
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("dark") ? systemDark : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderPreference() {
  return render(
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <ThemePreference />
    </ThemeProvider>,
  )
}

it("defaults to System and follows a dark device setting", async () => {
  systemDark = true
  await act(async () => renderPreference())
  expect((screen.getByRole("radio", { name: "System" }) as HTMLInputElement).checked).toBe(true)
  expect(document.documentElement.classList.contains("dark")).toBe(true)
})

it("defaults to System and stays light on a light device setting", async () => {
  await act(async () => renderPreference())
  expect((screen.getByRole("radio", { name: "System" }) as HTMLInputElement).checked).toBe(true)
  expect(document.documentElement.classList.contains("dark")).toBe(false)
})

it("switches to Dark and Light explicitly and remembers the choice", async () => {
  await act(async () => renderPreference())
  fireEvent.click(screen.getByRole("radio", { name: "Dark" }))
  expect((screen.getByRole("radio", { name: "Dark" }) as HTMLInputElement).checked).toBe(true)
  expect(document.documentElement.classList.contains("dark")).toBe(true)
  expect(window.localStorage.getItem("theme")).toBe("dark")

  fireEvent.click(screen.getByRole("radio", { name: "Light" }))
  expect(document.documentElement.classList.contains("dark")).toBe(false)
  expect(window.localStorage.getItem("theme")).toBe("light")
})

it("names the three options in one labelled radio group", async () => {
  await act(async () => renderPreference())
  const group = screen.getByRole("radiogroup", { name: "Appearance" })
  const radios = group.querySelectorAll<HTMLInputElement>('input[type="radio"]')
  expect(radios.length).toBe(3)
  // One native group: the browser gives arrow-key selection and a single tab stop.
  expect(new Set([...radios].map((r) => r.name))).toEqual(new Set(["theme"]))
})

it("root layout enables the class-based theme with System as default", () => {
  const layout = readFileSync("app/layout.tsx", "utf8")
  expect(layout).toContain('<html lang="en" suppressHydrationWarning>')
  expect(layout).toMatch(/<ThemeProvider attribute="class" defaultTheme="system" enableSystem/)
})
