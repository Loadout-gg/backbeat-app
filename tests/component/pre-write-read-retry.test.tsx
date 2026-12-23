// @vitest-environment jsdom
// Alberto's review of PR #86 head 9af3fb6 (2026-12-18), F1: a save refused because the workspace
// read failed BEFORE any write must not make its fields "uncertain". A retry sends only the fields
// the user actually changed, never one that is back at its loaded value, so a colleague's newer
// value for that field survives. Real updateArtist, updateBooking and getCurrentWorkspaceId over a
// fake Supabase client that stores the rows; real Edit artist page and booking editor.
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

const ARTIST = "11111111-1111-4111-8111-111111111111"
const BOOKING = "33333333-3333-4333-8333-333333333333"
const WORKSPACE = "22222222-2222-4222-8222-222222222222"
const V1 = "2026-12-18T10:00:00.123456+00:00"
const V2 = "2026-12-18T10:05:00.654321+00:00"
const V3 = "2026-12-18T10:06:00.000001+00:00"

type Row = Record<string, unknown>
const m = vi.hoisted(() => ({
  workspaceReadFails: false,
  rows: {} as Record<string, Row>,
  updates: [] as { table: string; patch: Row }[],
}))

function query(table: string) {
  const filters: [string, unknown][] = []
  let patch: Row | null = null
  const q: Record<string, unknown> = {}
  for (const method of ["select", "order", "range", "in", "neq", "is"]) q[method] = () => q
  q.eq = (column: string, value: unknown) => { filters.push([column, value]); return q }
  q.update = (values: Row) => { patch = values; return q }
  const answer = async () => {
    if (table === "onboarding_status") {
      return m.workspaceReadFails
        ? { data: null, error: { code: "08006", message: "PRIVATE_PROVIDER_DETAIL" } }
        : { data: { workspace_id: WORKSPACE }, error: null }
    }
    if (table === "workspace_members") return { data: { workspace_id: WORKSPACE }, error: null }
    const row = m.rows[table]
    const matches = row && filters.every(([column, value]) => row[column] === value)
    if (patch) {
      m.updates.push({ table, patch })
      if (!matches) return { data: null, error: null }
      Object.assign(row, patch, table === "bookings" ? { updated_at: V3 } : {})
    }
    return { data: matches ? { ...row } : null, error: null }
  }
  q.single = answer
  q.maybeSingle = answer
  return q
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "user-a" } }, error: null }) },
    from: (table: string) => query(table),
  }),
}))
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), back: vi.fn() }),
}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import EditArtistPage from "@/app/dashboard/artists/[id]/edit/page"
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"
import type { BookingWithArtist } from "@/lib/actions/bookings"

const WORKSPACE_UNAVAILABLE = "Unable to load your workspace. Please try again."

beforeEach(() => {
  m.workspaceReadFails = false
  m.updates = []
  m.rows = {
    artists: {
      id: ARTIST, workspace_id: WORKSPACE, stage_name: "DJ Moon", name: "Luna", phone: "+39 111",
      email: "a@example.test", notes: null, genres: [], social_links: [], documents: [],
    },
    bookings: {
      id: BOOKING, workspace_id: WORKSPACE, artist_id: "artist-a", venue_name: "Hall A", notes: "Original note",
      status: "in_progress", updated_at: V1,
    },
  }
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it("F1 artist phone: after a save refused by a failed workspace read, a phone back at its loaded value is not resent and a colleague's newer phone survives", async () => {
  render(<EditArtistPage params={Promise.resolve({ id: ARTIST })} />)
  const stageName = await screen.findByRole("textbox", { name: "Stage name" })
  const phone = () => screen.getByRole("textbox", { name: "Phone number" }) as HTMLInputElement
  expect(phone().value).toBe("+39 111")
  fireEvent.change(stageName, { target: { value: "DJ Moon Live" } })
  fireEvent.change(phone(), { target: { value: "+39 999" } })
  const toLastStep = () => { for (let i = 1; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Continue" })) }
  toLastStep()

  m.workspaceReadFails = true
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save and complete" })) })
  expect(screen.getByRole("alert").textContent).toBe(WORKSPACE_UNAVAILABLE)
  expect(m.updates).toEqual([])

  // The user puts the phone back; a colleague then changes it.
  for (let i = 1; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Previous" }))
  fireEvent.change(phone(), { target: { value: "+39 111" } })
  m.rows.artists.phone = "+39 222"
  toLastStep()

  m.workspaceReadFails = false
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save and complete" })) })
  expect(m.updates).toEqual([{ table: "artists", patch: { stage_name: "DJ Moon Live" } }])
  expect(m.rows.artists.phone).toBe("+39 222")
})

it("F1 venue: after a save refused by a failed workspace read, a venue back at its loaded value is not resent and a colleague's newer venue survives", async () => {
  const booking = {
    ...m.rows.bookings, date: "2026-12-12", start_time: "19:00:00", duration_minutes: 60, venue_address: null,
    contact_name_main: null, contact_phone_main: null, contact_email_main: null, fee_amount_minor: null, fee_currency: null,
    hold_expires_on: null, tax_note: null, commission_type: null, commission_value: null, commission_mode: null, created_at: "2026-01-02",
    artist: { id: "artist-a", stage_name: "DJ Moon", name: "Luna", surname: null, location: null, fee: null, currency: "EUR", profile_image_url: null },
  } as unknown as BookingWithArtist
  render(<EventBookingClient booking={booking} today="2026-11-21" />)
  const venue = () => screen.getByLabelText("Venue name") as HTMLInputElement
  const save = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
  fireEvent.change(venue(), { target: { value: "Hall B" } })
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "My note" } })

  m.workspaceReadFails = true
  await save()
  expect(screen.getByRole("alert").textContent).toBe(WORKSPACE_UNAVAILABLE)
  expect(m.updates).toEqual([])

  // The user puts the venue back; a colleague then changes it (a new version).
  fireEvent.change(venue(), { target: { value: "Hall A" } })
  Object.assign(m.rows.bookings, { venue_name: "Hall C", updated_at: V2 })

  m.workspaceReadFails = false
  await save()
  // Only the note is sent; the venue is not in the write at all.
  expect(m.updates.map(({ patch }) => Object.keys(patch).filter(key => key !== "updated_at"))).toEqual([["notes"]])
  expect(m.rows.bookings.venue_name).toBe("Hall C")
})
