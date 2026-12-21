// @vitest-environment jsdom
import React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { BookingWithArtist } from "@/lib/actions/bookings"

const ID = "11111111-1111-4111-8111-111111111111"
const WORKSPACE = "22222222-2222-4222-8222-222222222222"
const V1 = "2026-12-11T09:15:02.123456+00:00"
const V2 = "2026-12-11T09:30:02.123456+00:00"
const V3 = "2026-12-11T10:00:02.123456+00:00"
type Row = Record<string, unknown>
const m = vi.hoisted(() => ({
  row: {} as Row, failWorkspace: false, failMembershipRead: false, refresh: vi.fn(), push: vi.fn(), revalidate: vi.fn(),
  writes: [] as { patch: Row; filters: [string, unknown][]; matched: boolean }[],
}))

// Model the workspace/record/version predicates, not a hosted DB or its triggers.
function query(table: string) {
  const filters: [string, unknown][] = []
  let patch: Row | undefined
  const answer = async () => {
    if (table === "onboarding_status") {
      return m.failWorkspace
        ? { data: null, error: { code: "08006", message: "SYNTHETIC_READ_FAILURE" } }
        : { data: { workspace_id: WORKSPACE }, error: null }
    }
    if (table === "workspace_members") {
      expect(filters).toEqual([["workspace_id", WORKSPACE], ["user_id", "synthetic-user"], ["status", "active"]])
      return m.failMembershipRead
        ? { data: null, error: { code: "08006", message: "SYNTHETIC_MEMBERSHIP_READ_FAILURE" } }
        : { data: { workspace_id: WORKSPACE }, error: null }
    }
    if (table !== "bookings") throw new Error(`Unexpected table: ${table}`)
    const matched = filters.every(([column, value]) => m.row[column] === value)
    if (patch) {
      m.writes.push({ patch: { ...patch }, filters: [...filters], matched })
      if (matched) Object.assign(m.row, patch, { updated_at: V3 })
    }
    return { data: matched ? { ...m.row } : null, error: null }
  }
  const chain = {
    eq(column: string, value: unknown) { filters.push([column, value]); return chain },
    select() { return chain },
    update(values: Row) { patch = values; return chain },
    single: answer, maybeSingle: answer,
  }
  return chain
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "synthetic-user" } }, error: null }) },
    from: query,
  }),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh, push: m.push }) }))
vi.mock("next/cache", () => ({ revalidatePath: m.revalidate }))
import { EventBookingClient } from "@/app/dashboard/bookings/[id]/event-booking-client"

beforeEach(() => {
  m.failWorkspace = false
  m.failMembershipRead = false
  m.writes = []
  m.row = {
    id: ID, workspace_id: WORKSPACE, artist_id: ID, date: "2026-12-12", start_time: "19:00:00",
    duration_minutes: 60, status: "in_progress", notes: "Original note", venue_name: "Original venue",
    venue_address: null, fee_amount_minor: null, fee_currency: null, updated_at: V1,
    artist: { id: ID, stage_name: "DJ Moon", name: "Luna" },
  }
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const venue = () => screen.getByLabelText("Venue name") as HTMLInputElement
const address = () => screen.getByLabelText("Venue address") as HTMLInputElement
const save = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Update booking" })) })
async function failBeforeWrite() {
  m.failWorkspace = true
  await save()
  expect(screen.getByRole("alert")).toBeTruthy()
  expect(screen.queryByText(/^Booking (?:details )?saved\./)).toBeNull()
  expect(m.refresh).not.toHaveBeenCalled()
  expect(m.push).not.toHaveBeenCalled()
  expect(m.revalidate).not.toHaveBeenCalled()
  expect(m.writes).toEqual([])
  expect(venue().value).toBe("Draft venue")
  m.failWorkspace = false
}

it("a reverted venue is omitted from the stale retry and the colleague's venue survives the version conflict", async () => {
  render(<EventBookingClient booking={{ ...m.row } as unknown as BookingWithArtist} today="2026-11-21" />)
  fireEvent.change(venue(), { target: { value: "Draft venue" } })
  await failBeforeWrite()

  Object.assign(m.row, { venue_name: "Colleague venue", updated_at: V2 })
  fireEvent.change(venue(), { target: { value: "Original venue" } })
  fireEvent.change(address(), { target: { value: "New address" } })
  await save()
  expect(m.writes).toHaveLength(1)
  expect(m.writes[0].filters).toEqual([["id", ID], ["workspace_id", WORKSPACE], ["updated_at", V1]])
  expect(m.writes[0].matched).toBe(false)
  expect(m.row.venue_name).toBe("Colleague venue")
  expect(m.row.venue_address).toBeNull()
  expect(address().value).toBe("New address")
  expect(screen.getByRole("button", { name: "Load current booking" })).toBeTruthy()
  expect(screen.queryByText(/^Booking (?:details )?saved\./)).toBeNull()
  const { updated_at, ...sent } = m.writes[0].patch
  expect(updated_at).toEqual(expect.any(String))
  expect(sent).toEqual({ venue_address: "New address" })
})

it("an intentional venue edit survives the pre-write error and the retry sends and saves it when the version still matches", async () => {
  render(<EventBookingClient booking={{ ...m.row } as unknown as BookingWithArtist} today="2026-11-21" />)
  fireEvent.change(venue(), { target: { value: "Draft venue" } })
  await failBeforeWrite()
  expect(screen.getByRole("alert").textContent).toBe("Unable to load your workspace. Please try again.")
  await save()

  expect(m.writes).toHaveLength(1)
  expect(m.writes[0].filters).toContainEqual(["updated_at", V1])
  expect(m.writes[0].matched).toBe(true)
  const { updated_at, ...sent } = m.writes[0].patch
  expect(updated_at).toEqual(expect.any(String))
  expect(sent).toEqual({ venue_name: "Draft venue" })
  expect(m.row.venue_name).toBe("Draft venue")
  expect(m.row.updated_at).toBe(V3)
  expect(venue().value).toBe("Draft venue")
  expect(screen.queryByRole("alert")).toBeNull()
  expect(screen.getByText("Booking saved.")).toBeTruthy()
})

// Contract boundary, not a pass against a new acceptance requirement: 5ddc046 only
// translates the onboarding_status provider error. Observe the unchanged membership path.
it("characterization: a provider failure reading membership still gets ambiguous booking copy before any update", async () => {
  render(<EventBookingClient booking={{ ...m.row } as unknown as BookingWithArtist} today="2026-11-21" />)
  fireEvent.change(venue(), { target: { value: "Draft venue" } })
  m.failMembershipRead = true
  await save()
  expect(m.writes).toEqual([])
  expect(m.row.venue_name).toBe("Original venue")
  expect(venue().value).toBe("Draft venue")
  expect(screen.queryByText(/^Booking (?:details )?saved\./)).toBeNull()
  expect(screen.getByRole("alert").textContent).toBe(
    "Unable to save booking. The result could not be confirmed. Your changes are still on this page; open this booking in a new tab to check what was saved before saving again.",
  )
})
