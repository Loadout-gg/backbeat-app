import { join } from "node:path"
import { beforeEach, expect, it, vi } from "vitest"
import { tableReads } from "./select-projection-scanner"

type Row = Record<string, unknown>
const { db, tables, errors, selects, workspace } = vi.hoisted(() => {
  const tables: Record<string, Row[]> = {}
  const errors: Record<string, { code?: string; message: string } | undefined> = {}
  const selects: [string, string][] = []
  // Applies the filters it is given, so a read that forgets its workspace filter returns the other workspace's row.
  const db = {
    auth: { getUser: vi.fn() },
    from: (table: string) => {
      const filters: [string, unknown][] = []
      const query = {
        select: (columns: string) => { selects.push([table, columns]); return query },
        eq: (column: string, value: unknown) => { filters.push([column, value]); return query },
        maybeSingle: async () => errors[table]
          ? { data: null, error: errors[table] }
          : { data: tables[table].find(row => filters.every(([column, value]) => row[column] === value)) ?? null, error: null },
      }
      return query
    },
  }
  return { db, tables, errors, selects, workspace: vi.fn() }
})
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: workspace }))
import { getBookingArtistContacts } from "@/lib/actions/booking-artist-contacts"

const BOOKING = "11111111-1111-4111-8111-111111111111"
const OTHER_BOOKING = "22222222-2222-4222-8222-222222222222"
const SECRET = "ROW-VALUE-SECRET"
const COLUMNS = "id,tour_manager_name,tour_manager_phone,tour_manager_email,manager_name,manager_phone,manager_email"
const team = { tour_manager_name: "Tina TM", tour_manager_phone: "+39 333 0011", tour_manager_email: null, manager_name: null, manager_phone: null, manager_email: "m@example.test" }

beforeEach(() => {
  selects.length = 0
  for (const key of Object.keys(errors)) delete errors[key]
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "user-a" } } })
  workspace.mockReset().mockResolvedValue("ws-1")
  tables.bookings = [
    { id: BOOKING, workspace_id: "ws-1", artist_id: "artist-1" },
    { id: OTHER_BOOKING, workspace_id: "ws-2", artist_id: "artist-2" },
  ]
  tables.artists = [
    { id: "artist-1", workspace_id: "ws-1", ...team, notes: SECRET, phone: SECRET },
    { id: "artist-2", workspace_id: "ws-2", ...team, tour_manager_name: SECRET },
  ]
})

it("returns only the six team-contact fields of the booking's artist, through explicit columns", async () => {
  expect(await getBookingArtistContacts(BOOKING)).toEqual({
    tourManager: { name: "Tina TM", phone: "+39 333 0011", email: null },
    manager: { name: null, phone: null, email: "m@example.test" },
  })
  expect(selects).toEqual([["bookings", "id,artist_id"], ["artists", COLUMNS]])
})

it("another workspace: its booking gives null and its artist is never read", async () => {
  expect(await getBookingArtistContacts(OTHER_BOOKING)).toBeNull()
  expect(selects.map(([table]) => table)).toEqual(["bookings"])
})

it("another workspace: an artist outside the selected workspace is a failed read, not its contacts", async () => {
  tables.bookings[0].artist_id = "artist-2"
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    await expect(getBookingArtistContacts(BOOKING)).rejects.toThrow("Unable to load the artist contacts. Please try again.")
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  } finally { log.mockRestore() }
})

it.each(["bookings", "artists"])("rejects with fixed copy when the %s read fails; only the code is logged", async (table) => {
  errors[table] = { code: "XX000", message: SECRET }
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    await expect(getBookingArtistContacts(BOOKING)).rejects.toThrow("Unable to load the artist contacts. Please try again.")
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.any(String), { code: "XX000" })
  } finally { log.mockRestore() }
})

it("needs a session, an available workspace and a well-formed id", async () => {
  expect(await getBookingArtistContacts("not-a-uuid")).toBeNull()
  db.auth.getUser.mockResolvedValue({ data: { user: null } })
  await expect(getBookingArtistContacts(BOOKING)).rejects.toThrow("Not authenticated")
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "user-a" } } })
  workspace.mockRejectedValueOnce(new Error("Unable to load your workspace. Please try again."))
  await expect(getBookingArtistContacts(BOOKING)).rejects.toThrow("Unable to load your workspace.")
  expect(selects).toEqual([])
})

it("no bookings read (lists, dashboard, selectors) names a team-contact column", () => {
  const reads = tableReads("bookings")
  expect(reads.some(read => read.file === join("lib", "actions", "booking-artist-contacts.ts"))).toBe(true)
  for (const read of reads) expect(read.columns, `${read.file} ${read.fn}`).not.toMatch(/manager_/)
})
