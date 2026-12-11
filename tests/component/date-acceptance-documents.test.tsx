// @vitest-environment jsdom
// DOC-01 and DATE-01 on travel documents: 1900 to 2100, expiry never before issue (both fields named).
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
const m = vi.hoisted(() => ({ refresh: vi.fn(), create: vi.fn(), update: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }) }))
vi.mock("@/lib/actions/artist-travel-documents", () => ({
  createArtistTravelDocument: m.create, updateArtistTravelDocument: m.update,
  deleteArtistTravelDocument: vi.fn(), updateArtistDateOfBirth: vi.fn(), restoreArtistTravelDocument: vi.fn(),
  endArtistRelationship: vi.fn(), resumeArtistRelationship: vi.fn(),
  reserveTravelDocumentScan: vi.fn(), finalizeTravelDocumentScan: vi.fn(),
}))
import { ArtistTravelDocumentsSection } from "@/components/dashboard/artist-travel-documents-section"
import type { ArtistTravelProfile } from "@/lib/actions/artist-travel-documents"

const profile: ArtistTravelProfile = {
  artistId: "artist-a", dateOfBirth: "1990-02-03",
  documents: [
    { id: "doc-1", artist_id: "artist-a", doc_type: "passport", number: "YA0000001", issuing_country: "France", nationality: "Italian",
      issued_on: "1995-01-02", expires_on: "2030-01-01", holder_name: "MOON LUNA", scan: null },
  ],
  archived: [], relationshipEndedAt: null, activity: [], scansEnabled: false,
}
beforeEach(() => { vi.clearAllMocks(); m.create.mockResolvedValue({ success: true }); m.update.mockResolvedValue({ success: true }) })
afterEach(cleanup)

function newDocument(issued: string, expires: string) {
  render(<ArtistTravelDocumentsSection artistId="artist-a" profile={profile} today="2026-12-11" />)
  fireEvent.click(screen.getByRole("button", { name: "Add travel document" }))
  const form = within(screen.getByRole("form", { name: "New travel document" }))
  fireEvent.change(form.getByLabelText("Document number"), { target: { value: "CA00001" } })
  fireEvent.change(form.getByLabelText("Issue date"), { target: { value: issued } })
  fireEvent.change(form.getByLabelText("Expiry date"), { target: { value: expires } })
  return form
}
const submit = async (form: ReturnType<typeof within>) => {
  await act(async () => { fireEvent.click(form.getByRole("button", { name: "Add travel document" })) })
}

it.each([
  ["2020-05-02", "2020-05-01", "Expiry date cannot be before the issue date"],
  ["1899-12-31", "", "Enter an issue date between 1900 and 2100"],
  ["", "2101-01-01", "Enter an expiry date between 1900 and 2100"],
])("issue %s / expiry %s is not written: %s", async (issued, expires, message) => {
  const form = newDocument(issued, expires)
  await submit(form)
  expect(m.create).not.toHaveBeenCalled()
  expect(form.getByRole("alert").textContent).toBe(message)
  expect((form.getByLabelText("Document number") as HTMLInputElement).value).toBe("CA00001")
})

it.each([
  ["2020-05-02", "2020-05-02"], ["2020-05-02", "2030-05-01"], ["1900-01-01", "2100-12-31"], ["", "2030-01-01"],
])("issue %s / expiry %s is written", async (issued, expires) => {
  const form = newDocument(issued, expires)
  await submit(form)
  expect(m.create).toHaveBeenCalledOnce()
})

it("an unrelated edit on an in-range document saves", async () => {
  render(<ArtistTravelDocumentsSection artistId="artist-a" profile={profile} today="2026-12-11" />)
  fireEvent.click(screen.getByRole("button", { name: "Edit travel document: Passport" }))
  const form = within(screen.getByRole("form", { name: "Edit travel document" }))
  fireEvent.change(form.getByLabelText("Name on document"), { target: { value: "LUNA MOON" } })
  await act(async () => { fireEvent.click(form.getByRole("button", { name: "Save travel document" })) })
  expect(m.update).toHaveBeenCalledExactlyOnceWith("artist-a", "doc-1", expect.objectContaining({ holder_name: "LUNA MOON", issued_on: "1995-01-02", expires_on: "2030-01-01" }))
})
