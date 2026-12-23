// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

const mocks = vi.hoisted(() => ({
  params: "", router: { push: vi.fn() }, getArtist: vi.fn(), updateArtist: vi.fn(), createArtist: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mocks.params),
  useRouter: () => mocks.router,
  usePathname: () => "/dashboard/artists/artist-a",
}))
vi.mock("@/lib/actions/artists", () => ({
  getArtist: mocks.getArtist, updateArtist: mocks.updateArtist, createArtist: mocks.createArtist,
}))
vi.mock("@/components/dashboard/new-booking-modal", () => ({ NewBookingModal: () => null }))

import { ArtistProfileClient } from "@/app/dashboard/artists/[id]/artist-profile-client"
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"
import NewArtistPage from "@/app/dashboard/artists/new/page"
import type { Artist } from "@/lib/actions/artists"

const NOTICE = "Document upload is not available yet"
const UPLOAD = "Upload documents (unavailable)"
const FALSE_PROMISE = /drag and drop|click to upload|supported formats|max 10 ?MB|coming soon|uploaded yet/i
const artist = { id: "artist-a", name: "Alice", stage_name: "DJ Alice" } as Artist
const stored = { ...artist, documents: [{ name: "Rider", url: "https://example.test/rider.pdf" }] } as Artist

beforeEach(() => { mocks.params = ""; mocks.getArtist.mockReset() })
afterEach(cleanup)

const profile = (value: Artist) =>
  render(<ArtistProfileClient artist={value} bookings={[]} events={[]} calendarToday="2026-12-22" />)
const advanceTo = (heading: string) => {
  for (let step = 1; step < 4 && !screen.queryByRole("heading", { name: heading }); step++) {
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))
  }
  return screen.getByRole("heading", { name: heading }).closest("section")!
}

it.each(["Documents", "Supporting documentation"])("U2: Edit artist, %s, uses the new-artist wizard's upload notice", async (heading) => {
  render(<NewArtistPage />)
  fireEvent.change(screen.getByRole("textbox", { name: "Stage name" }), { target: { value: "X" } })
  const wizardCopy = advanceTo(heading).textContent
  cleanup()

  mocks.getArtist.mockResolvedValueOnce(artist)
  render(<EditArtistPage params={Promise.resolve({ id: "artist-a" })} />)
  await screen.findByRole("textbox", { name: "Stage name" })
  const section = advanceTo(heading)
  expect(section.textContent).toBe(wizardCopy)
  expect(within(section).getByText(NOTICE)).toBeTruthy()
  expect((within(section).getByRole("button", { name: UPLOAD }) as HTMLButtonElement).disabled).toBe(true)
  expect(section.textContent).not.toMatch(FALSE_PROMISE)
})

it("U2: Edit artist still lists the documents already stored", async () => {
  mocks.getArtist.mockResolvedValueOnce(stored)
  render(<EditArtistPage params={Promise.resolve({ id: "artist-a" })} />)
  await screen.findByRole("textbox", { name: "Stage name" })
  expect(within(advanceTo("Documents")).getByText("Rider")).toBeTruthy()
})

it("U3: the profile header says messaging is unavailable and keeps the working actions", () => {
  profile(artist)
  expect((screen.getByRole("button", { name: "Message (unavailable)" }) as HTMLButtonElement).disabled).toBe(true)
  expect(document.querySelector('[title="Coming soon"]')).toBeNull()
  expect(screen.getByRole("link", { name: "Edit" })).toBeTruthy()
  expect((screen.getByRole("button", { name: "New booking" }) as HTMLButtonElement).disabled).toBe(false)
})

it.each([["without", artist], ["with", stored]] as const)("U3: the Documents tab %s documents shows one upload notice", (_label, value) => {
  mocks.params = "tab=documents"
  profile(value)
  const panel = screen.getByRole("tabpanel", { name: "Documents" })
  expect(within(panel).getAllByText(NOTICE)).toHaveLength(1)
  const uploads = within(panel).getAllByRole("button", { name: /upload/i }) as HTMLButtonElement[]
  expect(uploads.map(button => [button.textContent, button.disabled])).toEqual([[UPLOAD, true]])
  expect(panel.textContent).not.toMatch(FALSE_PROMISE)
  expect(panel.querySelector('[title="Coming soon"]')).toBeNull()
})

it("U3: a stored document keeps its working View link", () => {
  mocks.params = "tab=documents"
  profile(stored)
  expect(screen.getByRole("link", { name: "View" }).getAttribute("href")).toBe("https://example.test/rider.pdf")
})
