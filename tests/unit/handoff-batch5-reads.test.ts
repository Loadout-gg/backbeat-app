// Review BOOK-READ-08 and R09 (handoff batch 5): single-record reads and partial travel reads.
// The database is a synthetic in-memory table: the session's RLS hides rows it cannot see, and
// PostgREST answers only with the rows left after RLS and the query filters.
import { beforeEach, expect, it, vi } from "vitest"

type Row = Record<string, unknown> & { id: string; workspace_id: string; rlsVisible: boolean }
const { state, db, workspace } = vi.hoisted(() => {
  const state = {
    rows: {} as Record<string, Row[]>,
    failing: new Set<string>(),
    log: [] as string[],
  }
  function builder(table: string) {
    const filters: [string, unknown][] = []
    const answer = () => {
      state.log.push(table)
      if (state.failing.has(table)) return { data: null, error: { code: "08006", message: "PRIVATE_PROVIDER_DETAIL" }, count: null }
      const visible = (state.rows[table] ?? []).filter(row => row.rlsVisible)
      const matches = visible.filter(row => filters.every(([column, value]) => row[column] === value))
      return { data: matches.map(({ rlsVisible: _hidden, ...row }) => row), error: null, count: matches.length }
    }
    const query: Record<string, unknown> = {
      select: () => query,
      eq: (column: string, value: unknown) => { filters.push([column, value]); return query },
      order: () => query,
      range: async () => answer(),
      maybeSingle: async () => {
        const { data, error } = answer()
        return { data: data?.[0] ?? null, error }
      },
      single: async () => {
        const { data, error } = answer()
        if (error) return { data: null, error }
        return data!.length === 1 ? { data: data![0], error: null } : { data: null, error: { code: "PGRST116", message: "no rows" } }
      },
    }
    return query
  }
  return {
    state,
    workspace: vi.fn(async () => "workspace-a"),
    db: { from: vi.fn((table: string) => builder(table)), auth: { getUser: vi.fn(async () => ({ data: { user: { id: "user-a" } } })) } },
  }
})
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: workspace }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/supabase/privileged", () => ({ travelDocumentScansEnabled: () => false }))
vi.mock("@/lib/travel-documents/scan-service", () => ({ SCAN_FAILURE_COPY: {}, reserveScanUpload: vi.fn(), finalizeScanUpload: vi.fn() }))
import { getArtist } from "@/lib/actions/artists"
import { getBooking } from "@/lib/actions/bookings"
import { getBookingTravel } from "@/lib/actions/booking-travel"

const OWN = "11111111-1111-4111-8111-111111111111"
const OTHER_WORKSPACE = "22222222-2222-4222-8222-222222222222"
const RLS_HIDDEN = "33333333-3333-4333-8333-333333333333"
const ABSENT = "44444444-4444-4444-8444-444444444444"

beforeEach(() => {
  state.failing.clear()
  state.log = []
  const record = (id: string, workspace_id: string, rlsVisible: boolean): Row =>
    ({ id, workspace_id, rlsVisible, name: "Luna", stage_name: "DJ Moon", artist_id: OWN, booking_id: OWN, transport_to_city: "promoter" })
  state.rows = {
    artists: [record(OWN, "workspace-a", true), record(OTHER_WORKSPACE, "workspace-b", true), record(RLS_HIDDEN, "workspace-a", false)],
    bookings: [record(OWN, "workspace-a", true), record(OTHER_WORKSPACE, "workspace-b", true), record(RLS_HIDDEN, "workspace-a", false)],
    booking_travel_legs: [{ ...record("leg-1", "workspace-a", true), booking_id: OWN }],
    booking_stays: [{ ...record("stay-1", "workspace-a", true), booking_id: OWN }],
  }
})

const readers = [["getArtist", getArtist], ["getBooking", getBooking]] as const

it.each(readers)("BOOK-READ-08 %s returns the record of the selected workspace", async (_name, read) => {
  expect(await read(OWN)).toMatchObject({ id: OWN, workspace_id: "workspace-a" })
})

it.each(readers)("BOOK-READ-08 %s rejects a provider error with fixed copy instead of reporting not found", async (name, read) => {
  state.failing.add(name === "getArtist" ? "artists" : "bookings")
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    const failure = await read(OWN).then(() => null, (error: unknown) => error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe(name === "getArtist" ? "Unable to load the artist." : "Unable to load the booking.")
    expect(JSON.stringify(log.mock.calls)).not.toContain("PRIVATE_PROVIDER_DETAIL")
  } finally { log.mockRestore() }
})

it.each(readers)("BOOK-READ-08 %s: an inaccessible row (other workspace or hidden by RLS) gives exactly the absent-row result", async (_name, read) => {
  const absent = await read(ABSENT)
  expect(absent).toBeNull()
  expect(await read(OTHER_WORKSPACE)).toStrictEqual(absent)
  expect(await read(RLS_HIDDEN)).toStrictEqual(absent)
  // A malformed ID is the same answer and never reaches the provider.
  state.log = []
  expect(await read("not-a-uuid")).toStrictEqual(absent)
  expect(state.log).toEqual([])
})

it("BOOK-READ-08 a transient fault recovers on the same ID", async () => {
  state.failing.add("bookings")
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    await expect(getBooking(OWN)).rejects.toThrow("Unable to load the booking.")
  } finally { log.mockRestore() }
  state.failing.delete("bookings")
  expect(await getBooking(OWN)).toMatchObject({ id: OWN })
})

// Alberto, 2026-12-11 (4a): Auth temporarily unavailable is a failed read, not a missing booking.
it("BOOK-READ-08 getBooking rejects an unavailable Auth service instead of reporting not found", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    db.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthRetryableFetchError", status: 0, message: "PRIVATE_PROVIDER_DETAIL" } } as never)
    await expect(getBooking(OWN)).rejects.toThrow("Unable to load the booking.")
    expect(state.log).toEqual([])
    expect(JSON.stringify(log.mock.calls)).not.toContain("PRIVATE_PROVIDER_DETAIL")
  } finally { log.mockRestore() }
  // A missing session keeps the null answer, as before.
  db.auth.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" } } as never)
  expect(await getBooking(OWN)).toBeNull()
  db.auth.getUser.mockResolvedValueOnce({ data: { user: null } } as never)
  expect(await getBooking(OWN)).toBeNull()
  // Recovery on the same ID.
  expect(await getBooking(OWN)).toMatchObject({ id: OWN })
})

it("R09 reads legs, stays and transport to the city together when all succeed", async () => {
  expect(await getBookingTravel(OWN)).toMatchObject({
    legs: [{ id: "leg-1" }], stays: [{ id: "stay-1" }], transportToCity: "promoter",
  })
})

it.each([
  ["legs", "booking_travel_legs"],
  ["stays", "booking_stays"],
  ["transportToCity", "bookings"],
] as const)("R09 a failed %s read leaves only that part unavailable and keeps the other parts", async (part, table) => {
  state.failing.add(table)
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    const travel = await getBookingTravel(OWN)
    expect(travel[part]).toBe("unavailable")
    if (part !== "legs") expect(travel.legs).toMatchObject([{ id: "leg-1" }])
    if (part !== "stays") expect(travel.stays).toMatchObject([{ id: "stay-1" }])
    if (part !== "transportToCity") expect(travel.transportToCity).toBe("promoter")
    expect(JSON.stringify(log.mock.calls)).not.toContain("PRIVATE_PROVIDER_DETAIL")
  } finally { log.mockRestore() }
})
