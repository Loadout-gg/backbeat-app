// @vitest-environment jsdom
// ROSTER-02 (handoff 2026-12-07): after "Save and complete" the Add/Edit artist wizard keeps the
// sent values on screen until the request settles, and closing cannot pretend to cancel it.
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const { getArtist, updateArtist, createArtist, router } = vi.hoisted(() => ({
  getArtist: vi.fn(), updateArtist: vi.fn(), createArtist: vi.fn(), router: { push: vi.fn() },
}))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/lib/actions/artists", () => ({ getArtist, updateArtist, createArtist }))
import NewArtistPage from "@/app/dashboard/artists/new/page"
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"

afterEach(() => { cleanup(); vi.clearAllMocks() })
const continueTo = (steps: number) => { for (let i = 1; i < steps; i++) fireEvent.click(screen.getByRole("button", { name: "Continue" })) }
// A control inside a disabled <fieldset> is disabled without its own attribute.
const isDisabled = (element: Element) => element.matches(":disabled")
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
const stored = {
  id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: "", location: "", phone: "", email: "",
  fee: null, currency: "€", travel_fee: "", pricing_notes: "", overview: "", genres: [], social_links: [],
  dj_equipment: "", sound_system: "", allergies: "", special_diet: "", special_needs: "", notes: "",
}

it("ROSTER-02: Add artist locks the final fields and Close while saving; a failure unlocks them with the draft kept", async () => {
  const pending = deferred<{ success: boolean; error?: string }>()
  createArtist.mockReturnValue(pending.promise)
  render(<NewArtistPage />)
  fireEvent.change(screen.getByRole("textbox", { name: "Stage name" }), { target: { value: "DJ Sun" } })
  continueTo(4)
  fireEvent.change(screen.getByRole("textbox", { name: "Allergies" }), { target: { value: "Nuts" } })
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  await waitFor(() => expect(createArtist).toHaveBeenCalledOnce())
  expect(createArtist.mock.calls[0][0]).toMatchObject({ stage_name: "DJ Sun", allergies: "Nuts" })

  const allergies = screen.getByRole("textbox", { name: "Allergies" }) as HTMLTextAreaElement
  expect(isDisabled(allergies)).toBe(true)
  expect(isDisabled(screen.getByRole("textbox", { name: "Special diet" }))).toBe(true)
  const close = screen.getByRole("button", { name: "Close without saving, back to artists" }) as HTMLButtonElement
  expect(isDisabled(close)).toBe(true)
  fireEvent.click(close)
  expect(router.push).not.toHaveBeenCalled()

  await act(async () => pending.resolve({ success: false, error: "Server said no" }))
  expect(screen.getByRole("alert").textContent).toBe("Server said no")
  expect(isDisabled(allergies)).toBe(false)
  expect(allergies.value).toBe("Nuts")
  expect(isDisabled(close)).toBe(false)
})

it("ROSTER-02: Edit artist locks the final fields and Close while saving; the confirmed value is the sent value", async () => {
  getArtist.mockResolvedValue(stored)
  const pending = deferred<{ success: boolean }>()
  updateArtist.mockReturnValue(pending.promise)
  render(<EditArtistPage params={Promise.resolve({ id: "artist-a" })} />)
  await screen.findByRole("textbox", { name: "Stage name" })
  continueTo(4)
  fireEvent.change(screen.getByRole("textbox", { name: "Special needs & accessibility" }), { target: { value: "Ramp" } })
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  await waitFor(() => expect(updateArtist).toHaveBeenCalledOnce())
  expect(updateArtist).toHaveBeenCalledWith("artist-a", { special_needs: "Ramp" })

  const needs = screen.getByRole("textbox", { name: "Special needs & accessibility" }) as HTMLTextAreaElement
  expect(isDisabled(needs)).toBe(true)
  const close = screen.getByRole("button", { name: "Close without saving, back to artist profile" }) as HTMLButtonElement
  expect(isDisabled(close)).toBe(true)
  fireEvent.click(close)
  expect(router.push).not.toHaveBeenCalled()

  await act(async () => pending.resolve({ success: true }))
  expect(await screen.findByRole("dialog")).toBeTruthy()
  expect(needs.value).toBe("Ramp")
})
