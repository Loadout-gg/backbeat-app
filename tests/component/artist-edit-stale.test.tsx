// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
const { getArtist, updateArtist, router } = vi.hoisted(() => ({
  getArtist: vi.fn(), updateArtist: vi.fn(), router: { push: vi.fn() },
}))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
vi.mock("@/lib/actions/artists", () => ({ getArtist, updateArtist }))
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"

afterEach(() => { cleanup(); vi.clearAllMocks() })
const stored = {
  id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: "Rossi", location: "Rome", phone: "+39 1", email: "a@example.test",
  fee: 400, currency: "€", travel_fee: "Included", pricing_notes: "Pn", overview: "Old bio", genres: ["House"], social_links: [],
  dj_equipment: "CDJ", sound_system: "PA", allergies: "None", special_diet: "Veg", special_needs: "Step-free", notes: "Contact: Marta",
  tour_manager_name: "Tom", tour_manager_phone: "1", tour_manager_email: "t@example.test",
  manager_name: "Mia", manager_phone: "2", manager_email: "m@example.test",
}
async function open() {
  render(<EditArtistPage params={Promise.resolve({ id: "artist-a" })} />)
  await screen.findByRole("textbox", { name: "Stage name" })
}
const continueTo = (steps: number) => { for (let i = 1; i < steps; i++) fireEvent.click(screen.getByRole("button", { name: "Continue" })) }
const saveAll = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  await waitFor(() => expect(updateArtist).toHaveBeenCalledOnce())
}

it("EVENT-01: two stale tabs editing different fields each send only their own field", async () => {
  // Both tabs loaded the same record before either saved.
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: false, error: "stop" })

  await open()
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 999" } })
  continueTo(4)
  await saveAll()
  expect(updateArtist).toHaveBeenCalledWith("artist-a", { phone: "+39 999" })
  cleanup(); updateArtist.mockClear()

  await open()
  continueTo(2)
  fireEvent.change(screen.getByRole("textbox", { name: "About artist" }), { target: { value: "New bio" } })
  continueTo(3)
  await saveAll()
  expect(updateArtist).toHaveBeenCalledWith("artist-a", { overview: "New bio" })
})

it("EVENT-01: an explicit clear is still sent as an empty value, next to nothing else", async () => {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: false, error: "stop" })
  await open()
  fireEvent.change(screen.getByRole("textbox", { name: "Email" }), { target: { value: "" } })
  continueTo(4)
  await saveAll()
  expect(updateArtist).toHaveBeenCalledWith("artist-a", { email: "" })
})

it("EVENT-01: clearing the base rate sends null; an untouched rate is not sent", async () => {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: false, error: "stop" })
  await open()
  fireEvent.change(screen.getByRole("spinbutton", { name: "Base rate" }), { target: { value: "" } })
  continueTo(4)
  await saveAll()
  expect(updateArtist).toHaveBeenCalledWith("artist-a", { fee: null })
})

it("EVENT-01: a changed genre list is sent whole; an untouched one is not", async () => {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: false, error: "stop" })
  await open()
  continueTo(2)
  fireEvent.click(screen.getByRole("checkbox", { name: "Techno" }))
  continueTo(3)
  await saveAll()
  expect(updateArtist).toHaveBeenCalledWith("artist-a", { genres: ["House", "Techno"] })
})

it("ROSTER-04: saving with nothing changed writes nothing and claims no update", async () => {
  getArtist.mockResolvedValue(stored)
  await open()
  continueTo(4)
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  expect((await screen.findByRole("status")).textContent).toBe("No changes to save. The artist was not updated.")
  expect(updateArtist).not.toHaveBeenCalled()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(screen.queryByText("Artist successfully updated.")).toBeNull()
  expect(router.push).not.toHaveBeenCalled()
})

it("ROSTER-04: a real change is still confirmed and announced on the profile", async () => {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: true })
  await open()
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 999" } })
  continueTo(4)
  await saveAll()
  expect(await screen.findByText("Artist successfully updated.")).toBeTruthy()
  expect(screen.queryByRole("status")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Ok" }))
  expect(router.push).toHaveBeenCalledWith("/dashboard/artists/artist-a?updated=1")
})

it("EVENT-01: after a confirmed save, restoring the original value is a change against the saved one", async () => {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockResolvedValue({ success: true })
  await open()
  const phone = screen.getByRole("textbox", { name: "Phone number" })
  fireEvent.change(phone, { target: { value: "+39 999" } })
  continueTo(4)
  await saveAll()
  expect(updateArtist).toHaveBeenLastCalledWith("artist-a", { phone: "+39 999" })
  // Dismiss the dialog without leaving, then put the original phone back.
  fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 1" } })
  continueTo(4)
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  await waitFor(() => expect(updateArtist).toHaveBeenCalledTimes(2))
  expect(updateArtist).toHaveBeenLastCalledWith("artist-a", { phone: "+39 1" })
})

it("EVENT-01: after an unconfirmed save the sent field is resent even if restored to its loaded value", async () => {
  getArtist.mockResolvedValue(stored)
  updateArtist.mockRejectedValueOnce(new Error("response lost"))
  updateArtist.mockResolvedValueOnce({ success: false, error: "stop" })
  await open()
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 999" } })
  continueTo(4)
  await saveAll()
  expect(updateArtist).toHaveBeenLastCalledWith("artist-a", { phone: "+39 999" })
  await screen.findByRole("alert")
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value: "+39 1" } })
  continueTo(4)
  fireEvent.click(screen.getByRole("button", { name: "Save and complete" }))
  await waitFor(() => expect(updateArtist).toHaveBeenCalledTimes(2))
  expect(updateArtist).toHaveBeenLastCalledWith("artist-a", { phone: "+39 1" })
})
