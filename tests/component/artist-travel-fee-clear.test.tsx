// @vitest-environment jsdom
import React from "react"
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const { getArtist, updateArtist, router } = vi.hoisted(() => ({
  getArtist: vi.fn(), updateArtist: vi.fn(), router: { push: vi.fn() },
}))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/lib/actions/artists", () => ({ getArtist, updateArtist }))
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"

// R03 (Alberto, option A): untouched travel fee -> not written; cleared on purpose -> null.
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView")
beforeAll(() => { Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() }) })
afterAll(() => {
  if (original) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original)
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView")
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

const stored = { id: "artist-a", stage_name: "DJ Moon", name: "Luna", fee: 400, currency: "€", travel_fee: "Included" }
async function open() {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: false, error: "stop" })
  render(<EditArtistPage params={Promise.resolve({ id: "artist-a" })} />)
  await screen.findByRole("textbox", { name: "Stage name" })
}
const save = async () => {
  for (let step = 1; step < 4; step++) fireEvent.click(screen.getByRole("button", { name: "Continue" }))
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  await waitFor(() => expect(updateArtist).toHaveBeenCalledOnce())
  return updateArtist.mock.calls[0][1] as Record<string, unknown>
}

it("R03: a travel fee cleared on purpose is saved as null (not specified)", async () => {
  await open()
  const control = screen.getByRole("combobox", { name: "Travel fee" })
  expect(control.textContent).toContain("Included")
  fireEvent.keyDown(control, { key: "Enter" })
  fireEvent.click(await screen.findByRole("option", { name: "Not specified" }))
  expect(control.textContent).toContain("Not specified")
  expect(await save()).toEqual({ travel_fee: null })
})

it("R03: an untouched travel fee is not written", async () => {
  await open()
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 999" } })
  const payload = await save()
  expect(payload).toEqual({ phone: "+39 999" })
  expect(Object.prototype.hasOwnProperty.call(payload, "travel_fee")).toBe(false)
})

it("R03: choosing a different travel fee still sends only that value", async () => {
  await open()
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Travel fee" }), { key: "Enter" })
  fireEvent.click(await screen.findByRole("option", { name: "Negotiable" }))
  expect(await save()).toEqual({ travel_fee: "Negotiable" })
})
