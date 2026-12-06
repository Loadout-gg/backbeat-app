import { beforeEach, expect, it, vi } from "vitest"

type Result = { data: unknown; error: { code?: string; message?: string } | null }
type Call = { table: string; steps: [string, ...unknown[]][] }
const mocks = vi.hoisted(() => ({
  results: [] as Result[], calls: [] as Call[], rpc: vi.fn(),
  createClient: vi.fn(), workspace: vi.fn(), revalidatePath: vi.fn(), user: { id: "" } as { id: string } | null,
}))
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: mocks.workspace }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
import { assignArtistReferente, assignBookingReferente, getReferenteContext } from "@/lib/actions/referente"
import { REFERENTE_COPY } from "@/lib/referente"

const WORKSPACE = "selected-workspace"
const ME = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"
const ARTIST = "33333333-3333-4333-8333-333333333333"
const BOOKING = "44444444-4444-4444-8444-444444444444"
const queue = (...results: Result[]) => { mocks.results.push(...results) }
const ok = (data: unknown): Result => ({ data, error: null })
const fail = (code: string): Result => ({ data: null, error: { code, message: "private database detail" } })
const step = (call: Call, name: string) => call.steps.filter(([method]) => method === name).map(([, ...args]) => args)
const role = (value: string) => ok({ role: value })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.results.length = 0
  mocks.calls.length = 0
  mocks.user = { id: ME }
  mocks.workspace.mockResolvedValue(WORKSPACE)
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: mocks.user }, error: null }) },
    rpc: mocks.rpc,
    from: (table: string) => {
      const call: Call = { table, steps: [] }
      mocks.calls.push(call)
      const builder: Record<string, unknown> = {}
      for (const method of ["select", "update", "eq", "is"]) {
        builder[method] = (...args: unknown[]) => { call.steps.push([method, ...args]); return builder }
      }
      builder.maybeSingle = async () => {
        call.steps.push(["maybeSingle"])
        const next = mocks.results.shift()
        if (!next) throw new Error(`unexpected query on ${table}`)
        return next
      }
      return builder
    },
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
})

it("context: actor role from the active membership of the current workspace, names through the narrow RPC only", async () => {
  queue(role("admin"))
  mocks.rpc.mockResolvedValueOnce({ data: [{ user_id: OTHER, display_name: "Ada", email: "leak@example.test" }, { user_id: ME, display_name: null }], error: null })
  const context = await getReferenteContext()
  expect(context).toStrictEqual({ currentUserId: ME, canAssignAnyone: true, members: [{ userId: OTHER, displayName: "Ada" }, { userId: ME, displayName: null }] })
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("backbeat_workspace_member_names", { p_workspace_id: WORKSPACE })
  const [membership] = mocks.calls
  expect(membership.table).toBe("workspace_members")
  expect(step(membership, "eq")).toEqual([["workspace_id", WORKSPACE], ["user_id", ME], ["status", "active"]])
  expect(mocks.calls.map((call) => call.table)).not.toContain("profiles")
})

it("context: master assigns anyone, member does not; a failed or malformed read rejects instead of an empty team", async () => {
  queue(role("master"))
  mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
  expect((await getReferenteContext()).canAssignAnyone).toBe(true)
  queue(role("member"))
  mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
  expect((await getReferenteContext()).canAssignAnyone).toBe(false)
  queue(role("member"))
  mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "denied" } })
  await expect(getReferenteContext()).rejects.toThrow("Unable to load team members")
  queue(role("member"))
  mocks.rpc.mockResolvedValueOnce({ data: [{ user_id: "not-a-uuid", display_name: "x" }], error: null })
  await expect(getReferenteContext()).rejects.toThrow("Unable to load team members")
  queue(ok(null))
  await expect(getReferenteContext()).rejects.toThrow("Unable to load team members")
})

it("member self-assigns an empty artist slot with compare-and-set on NULL", async () => {
  queue(role("member"), ok({ id: ARTIST }))
  expect(await assignArtistReferente(ARTIST, ME, null)).toEqual({ success: true })
  const write = mocks.calls[1]
  expect(write.table).toBe("artists")
  expect(step(write, "update")).toEqual([[{ referente_user_id: ME }]])
  expect(step(write, "eq")).toEqual([["id", ARTIST], ["workspace_id", WORKSPACE]])
  expect(step(write, "is")).toEqual([["referente_user_id", null]])
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard/artists")
})

it("member removes self with compare-and-set on the current value", async () => {
  queue(role("member"), ok({ id: BOOKING }))
  expect(await assignBookingReferente(BOOKING, null, ME, "in_progress")).toEqual({ success: true })
  expect(step(mocks.calls[1], "eq")).toEqual([["id", BOOKING], ["workspace_id", WORKSPACE], ["referente_user_id", ME]])
})

it("member cannot take, hand over or clear another member's slot: refused before any write", async () => {
  queue(role("member"))
  expect(await assignArtistReferente(ARTIST, ME, OTHER)).toEqual({ success: false, error: REFERENTE_COPY.slotTaken })
  queue(role("member"))
  expect(await assignArtistReferente(ARTIST, OTHER, null)).toEqual({ success: false, error: REFERENTE_COPY.notAllowed })
  queue(role("member"))
  expect(await assignArtistReferente(ARTIST, null, OTHER)).toEqual({ success: false, error: REFERENTE_COPY.notAllowed })
  expect(mocks.calls.some((call) => step(call, "update").length > 0)).toBe(false)
})

it("admin reassigns anyone; database refusals map to fixed copy, never the provider message", async () => {
  queue(role("admin"), ok({ id: ARTIST }))
  expect(await assignArtistReferente(ARTIST, OTHER, ME)).toEqual({ success: true })
  for (const [code, copy] of [["BB022", REFERENTE_COPY.notAssignable], ["BB023", REFERENTE_COPY.slotTaken],
    ["BB024", REFERENTE_COPY.notAllowed], ["BB025", REFERENTE_COPY.bookingLocked], ["XX000", REFERENTE_COPY.failed]] as const) {
    queue(role("admin"), fail(code))
    const result = await assignBookingReferente(BOOKING, OTHER, null, "confirmed")
    expect(result).toEqual({ success: false, error: copy })
    expect(JSON.stringify(result)).not.toContain("private")
  }
})

it("zero rows: changed elsewhere vs not found", async () => {
  queue(role("admin"), ok(null), ok({ id: ARTIST, referente_user_id: OTHER }))
  expect(await assignArtistReferente(ARTIST, ME, null)).toEqual({ success: false, error: REFERENTE_COPY.changedElsewhere })
  queue(role("admin"), ok(null), ok(null))
  expect(await assignBookingReferente(BOOKING, ME, null, "in_progress")).toEqual({ success: false, error: REFERENTE_COPY.bookingNotFound })
})

it("completed or cancelled bookings, invalid ids and no-op changes never reach the database", async () => {
  expect(await assignBookingReferente(BOOKING, ME, null, "completed")).toEqual({ success: false, error: REFERENTE_COPY.bookingLocked })
  expect(await assignBookingReferente(BOOKING, ME, null, "cancelled")).toEqual({ success: false, error: REFERENTE_COPY.bookingLocked })
  expect(await assignArtistReferente("not-an-id", ME, null)).toEqual({ success: false, error: REFERENTE_COPY.artistNotFound })
  expect(await assignArtistReferente(ARTIST, "not-an-id", null)).toEqual({ success: false, error: REFERENTE_COPY.invalid })
  expect(await assignArtistReferente(ARTIST, ME, ME)).toEqual({ success: true })
  expect(mocks.calls).toHaveLength(0)
  expect(mocks.createClient).not.toHaveBeenCalled()
})

it("an actor without an active membership is refused", async () => {
  queue(ok(null))
  expect(await assignArtistReferente(ARTIST, ME, null)).toEqual({ success: false, error: REFERENTE_COPY.failed })
  mocks.user = null
  expect(await assignArtistReferente(ARTIST, ME, null)).toEqual({ success: false, error: "Not authenticated" })
})
