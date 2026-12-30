import { beforeEach, expect, it, vi } from "vitest"

// EVENT-01 and PROMOTER-01 (rule A: conflict without write). The fake evaluates every filter of a
// statement against the stored row and, like migration 016, stamps a new version on each write.
type Row = Record<string, unknown>
const state = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  writes: 0,
  failReadAfterUpdate: false,
  // Runs once, just before the next UPDATE is evaluated: a concurrent commit.
  beforeUpdate: null as null | (() => void),
  revalidatePath: vi.fn(),
  createClient: vi.fn(),
}))
const stamp = () => `2026-12-01T11:00:00.${String(++state.writes).padStart(6, "0")}+00:00`
function from(table: string) {
  const filters: [string, unknown][] = []
  let patch: Row | null = null
  let columns = ""
  const run = async () => {
    if (patch && state.beforeUpdate) { const hook = state.beforeUpdate; state.beforeUpdate = null; hook() }
    if (!patch && state.failReadAfterUpdate) return { data: null, error: { message: "private database detail" } }
    const matched = state.rows[table].filter(row => filters.every(([column, value]) => row[column] === value))
    if (patch) for (const row of matched) Object.assign(row, patch, { updated_at: stamp() })
    return { data: matched.map(row => Object.fromEntries(columns.split(",").map(column => [column, row[column]]))), error: null }
  }
  const chain: Record<string, unknown> = {
    select: (value: string) => { columns = value; return chain },
    update: (value: Row) => { patch = value; return chain },
    eq: (column: string, value: unknown) => { filters.push([column, value]); return chain },
    maybeSingle: async () => { const { data, error } = await run(); return { data: data?.[0] ?? null, error } },
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => run().then(resolve, reject),
  }
  return chain
}
vi.mock("@/lib/supabase/server", () => ({ createClient: state.createClient }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: async () => "workspace-a" }))
vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }))
import { getEvent, updateEvent } from "@/lib/actions/events"
import { getPromoter, updatePromoter } from "@/lib/actions/promoters"
import { EVENT_VERSION_COPY, PROMOTER_VERSION_COPY } from "@/lib/event-promoter-version"

const ID = "11111111-1111-4111-8111-111111111111"
const V1 = "2026-12-01T10:00:00.123456+00:00"
const event = { title: "Synthetic Night", date: "2030-03-01", location: "Rome", status: "confirmed" as const, artist_id: null, promoter_id: null }
const promoter = { name: "Marta Rossi", company_name: "", email: "", phone: "+39 1", notes: "" }
const cases = [
  {
    record: "event", table: "events", copy: EVENT_VERSION_COPY.conflict, missing: "Event not found.", failed: "Unable to save the event. Please try again.",
    save: (version: string, change = "Renamed") => updateEvent(ID, { ...event, title: change }, version),
    read: async () => (await getEvent(ID))!.updated_at, field: "title",
  },
  {
    record: "promoter", table: "promoters", copy: PROMOTER_VERSION_COPY.conflict, missing: "Promoter not found.", failed: "Unable to save the promoter. Please try again.",
    save: (version: string, change = "Renamed") => updatePromoter(ID, { ...promoter, name: change }, version),
    read: async () => (await getPromoter(ID))!.updated_at, field: "name",
  },
]
beforeEach(() => {
  vi.clearAllMocks()
  state.createClient.mockResolvedValue({ from })
  Object.assign(state, { writes: 0, beforeUpdate: null, failReadAfterUpdate: false })
  state.rows = {
    events: [{ id: ID, workspace_id: "workspace-a", ...event, booking_id: null, start_time: null, fee_amount_minor: null, fee_currency: null, updated_at: V1 }],
    promoters: [{ id: ID, workspace_id: "workspace-a", ...promoter, company_name: null, email: null, notes: null, updated_at: V1 }],
  }
})

it("EVENT-01: a title edit cannot restore the old date or a cancelled status", async () => {
  Object.assign(state.rows.events[0], { date: "2030-06-01", status: "cancelled", updated_at: stamp() })
  const before = structuredClone(state.rows.events)
  expect(await updateEvent(ID, { ...event, title: "Renamed" }, V1)).toEqual({ success: false, error: EVENT_VERSION_COPY.conflict, conflict: true })
  expect(state.rows.events).toEqual(before)
  expect(state.revalidatePath).not.toHaveBeenCalled()
})

it("PROMOTER-01: a name edit cannot restore the old phone", async () => {
  Object.assign(state.rows.promoters[0], { phone: "+39 2", updated_at: stamp() })
  const before = structuredClone(state.rows.promoters)
  expect(await updatePromoter(ID, { ...promoter, name: "Marta R." }, V1)).toEqual({ success: false, error: PROMOTER_VERSION_COPY.conflict, conflict: true })
  expect(state.rows.promoters).toEqual(before)
  expect(state.revalidatePath).not.toHaveBeenCalled()
})

for (const { record, table, copy, missing, failed, save, read, field } of cases) {
  it(`${record}: a write committed just before the UPDATE is still a conflict (checked in the same statement)`, async () => {
    state.beforeUpdate = () => Object.assign(state.rows[table][0], { [field]: "Elsewhere", updated_at: stamp() })
    expect(await save(V1)).toMatchObject({ success: false, conflict: true })
    expect(state.rows[table][0][field]).toBe("Elsewhere")
  })

  it.each([undefined, null, "", "infinity", "2026-12-01", "not a version", 1764583200000, new Date(0)])(
    `${record}: a missing or malformed token (%s) is a conflict before any backend access`, async (token) => {
      expect(await save(token as never)).toEqual({ success: false, error: copy, conflict: true })
      expect(state.createClient).not.toHaveBeenCalled()
    },
  )

  it(`${record}: the read returns the untouched token; two consecutive saves work, the replaced token does not`, async () => {
    const opened = await read()
    expect(opened).toBe(V1)
    const first = await save(opened, "First")
    expect(first).toMatchObject({ success: true, version: state.rows[table][0].updated_at })
    const version = (first as { version: string }).version
    expect(version).not.toBe(V1)
    expect(await save(version, "Second")).toMatchObject({ success: true })
    expect(state.rows[table][0][field]).toBe("Second")
    expect(await save(version, "Third")).toMatchObject({ success: false, conflict: true })
    expect(state.rows[table][0][field]).toBe("Second")
  })

  it(`${record}: a missing row and another workspace's row are not found, never a conflict`, async () => {
    state.rows[table][0].workspace_id = "workspace-b"
    expect(await save(V1)).toEqual({ success: false, error: missing })
    state.rows[table] = []
    expect(await save(V1)).toEqual({ success: false, error: missing })
  })

  it(`${record}: when the follow-up read fails the save is reported as failed, without the provider message`, async () => {
    state.rows[table][0].updated_at = stamp()
    state.failReadAfterUpdate = true
    expect(await save(V1)).toEqual({ success: false, error: failed })
  })
}
