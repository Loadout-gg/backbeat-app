import { beforeEach, expect, it, vi } from "vitest"

type Result = { data: unknown; error: { code?: string; message?: string } | null; count?: number | null }
const { db, workspace, results, calls } = vi.hoisted(() => {
  const results: Record<string, Result> = {}
  const calls: { table: string; method: string; args: unknown[] }[] = []
  const db = {
    auth: { getUser: vi.fn() },
    from: vi.fn((table: string) => {
      const builder: Record<string, unknown> = {}
      for (const method of ["select", "eq", "order"]) {
        builder[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return builder }
      }
      builder.maybeSingle = async () => results[table]
      builder.range = async () => results[table]
      return builder
    }),
  }
  return { db, workspace: vi.fn(async () => "ws-1"), results, calls }
})
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: workspace }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import { getTravelSheetSource } from "@/lib/actions/travel-sheet"
import { TRAVEL_SHEET_LOAD_FAILED } from "@/lib/travel-sheet"

const booking = "11111111-1111-4111-8111-111111111111"
const artist = "33333333-3333-4333-8333-333333333333"
const promoter = "44444444-4444-4444-8444-444444444444"
const SECRET = "ROW-VALUE-SECRET"
const FORBIDDEN_COLUMN = /\*|notes|fee|commission|payment|allerg|diet|special_needs|date_of_birth|document|contact_email|tax_note|public_token|travel_doc/

beforeEach(() => {
  calls.length = 0
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "user-a" } } })
  results.bookings = { data: {
    id: booking, artist_id: artist, promoter_id: promoter, date: "2026-12-05", start_time: "22:00", duration_minutes: 60,
    status: "confirmed", venue_name: "Club", venue_address: null, contact_name_main: "Main", contact_phone_main: "+39 1",
  }, error: null }
  results.artists = { data: { id: artist, stage_name: "DJ TEST Claude", name: "Claude", surname: null, phone: "+39 2", dj_equipment: null, sound_system: null }, error: null }
  results.promoters = { data: { id: promoter, name: "Promo", phone: "+39 3" }, error: null }
  results.events = { data: null, error: null }
  results.workspaces = { data: { id: "ws-1", name: "Agency" }, error: null }
  results.booking_travel_legs = { data: [], count: 0, error: null }
  results.booking_stays = { data: [], count: 0, error: null }
})

it("reads every table with explicit, sheet-only columns scoped to the selected workspace", async () => {
  const sheet = await getTravelSheetSource(booking)
  expect(sheet).toMatchObject({
    booking: { id: booking, status: "confirmed" }, artist: { stage_name: "DJ TEST Claude" },
    promoter: { name: "Promo", phone: "+39 3" }, eventTitle: null, workspaceName: "Agency", legs: [], stays: [],
  })
  const selects = Object.fromEntries(calls.filter(call => call.method === "select").map(call => [call.table, call.args[0]]))
  expect(selects).toEqual({
    bookings: "id,artist_id,promoter_id,date,start_time,duration_minutes,status,venue_name,venue_address,contact_name_main,contact_phone_main,contact_name_secondary,contact_phone_secondary,lineup_open,other_acts,lineup_close,billing,venue_web,doors_open,doors_close,capacity,stage,visuals,hospitality,distance_airport_hotel,distance_hotel_club,emergency_contacts",
    artists: "id,stage_name,name,surname,phone,dj_equipment,sound_system,tour_manager_name,tour_manager_phone,manager_name,manager_phone",
    promoters: "id,name,phone",
    events: "id,title",
    workspaces: "id,name",
    booking_travel_legs: "id,direction,mode,carrier,reference,depart_place,depart_date,depart_time,depart_zone,arrive_place,arrive_date,arrive_time,arrive_zone,travellers,driver_name,driver_phone",
    booking_stays: "id,name,address,check_in_on,check_out_on,confirmation_ref,phone,web,booking_name,early_check_in,late_check_out,breakfast_by,dinner_by,room_credit",
  })
  for (const columns of Object.values(selects)) expect(columns).not.toMatch(FORBIDDEN_COLUMN)
  for (const table of ["bookings", "artists", "promoters", "events", "booking_travel_legs", "booking_stays"]) {
    expect(calls.some(call => call.table === table && call.method === "eq" && call.args[0] === "workspace_id" && call.args[1] === "ws-1"), table).toBe(true)
  }
  expect(calls).toContainEqual({ table: "workspaces", method: "eq", args: ["id", "ws-1"] })
})

it("returns only mapped fields, never extra columns a provider might return", async () => {
  results.artists = { data: { ...(results.artists.data as object), allergies: SECRET, notes: SECRET }, error: null }
  results.bookings = { data: { ...(results.bookings.data as object), notes: SECRET, fee_amount_minor: 1 }, error: null }
  expect(JSON.stringify(await getTravelSheetSource(booking))).not.toContain(SECRET)
})

it("returns null for an invalid id or a booking outside the workspace", async () => {
  expect(await getTravelSheetSource("not-a-uuid")).toBeNull()
  expect(calls).toHaveLength(0)
  results.bookings = { data: null, error: null }
  expect(await getTravelSheetSource(booking)).toBeNull()
})

it("skips the promoter read when the booking has none", async () => {
  results.bookings = { data: { ...(results.bookings.data as object), promoter_id: null }, error: null }
  expect((await getTravelSheetSource(booking))?.promoter).toBeNull()
  expect(calls.some(call => call.table === "promoters")).toBe(false)
})

it.each(["bookings", "artists", "promoters", "events", "workspaces", "booking_travel_legs", "booking_stays"])(
  "rejects with fixed copy when the %s read fails, logging no row values",
  async table => {
    results[table] = { data: null, count: null, error: { code: "XX000", message: SECRET } }
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      await expect(getTravelSheetSource(booking)).rejects.toThrow(TRAVEL_SHEET_LOAD_FAILED)
      expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    } finally { log.mockRestore() }
  },
)

it("requires a session", async () => {
  db.auth.getUser.mockResolvedValue({ data: { user: null } })
  await expect(getTravelSheetSource(booking)).rejects.toThrow("Not authenticated")
})
