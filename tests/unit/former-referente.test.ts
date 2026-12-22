import { beforeEach, expect, it, vi } from "vitest"

type Page = { data: unknown; error: { code?: string; message?: string } | null; count?: number | null }
type Call = { table: string; steps: [string, ...unknown[]][] }
const mocks = vi.hoisted(() => ({
  pages: [] as Page[], calls: [] as Call[], createClient: vi.fn(), workspace: vi.fn(), getTeam: vi.fn(),
  user: { id: "" } as { id: string } | null,
}))
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: mocks.workspace }))
vi.mock("@/lib/actions/team", () => ({ getTeam: mocks.getTeam }))
import { getFormerReferenteNames } from "@/lib/actions/former-referente"
import {
  formerReferenteByBooking,
  formerReferenteName,
  previousReferenteLabel,
  showsPreviousReferente,
} from "@/lib/referente"

const WORKSPACE = "selected-workspace"
const ME = "11111111-1111-4111-8111-111111111111"
const ANNA = "22222222-2222-4222-8222-222222222222"
const BRUNO = "33333333-3333-4333-8333-333333333333"
const B1 = "44444444-4444-4444-8444-444444444441"
const B2 = "44444444-4444-4444-8444-444444444442"
const B3 = "44444444-4444-4444-8444-444444444443"
const row = (subject_id: string, seq: number, from_user_id: string | null, reason: string) => ({ subject_id, seq, from_user_id, reason })
const team = (members: unknown[]) => ({ currentUserId: ME, isMaster: false, invitesEnabled: false, members, invites: [] })
const anna = { userId: ANNA, displayName: " Anna Rossi ", role: null, status: "inactive", email: null }
const step = (call: Call, name: string) => call.steps.filter(([method]) => method === name).map(([, ...args]) => args)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.pages.length = 0
  mocks.calls.length = 0
  mocks.user = { id: ME }
  mocks.workspace.mockResolvedValue(WORKSPACE)
  mocks.getTeam.mockResolvedValue(team([anna]))
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: mocks.user }, error: null }) },
    from: (table: string) => {
      const call: Call = { table, steps: [] }
      mocks.calls.push(call)
      const builder: Record<string, unknown> = {}
      for (const method of ["select", "eq", "is", "order"]) {
        builder[method] = (...args: unknown[]) => { call.steps.push([method, ...args]); return builder }
      }
      builder.range = async (...args: unknown[]) => {
        call.steps.push(["range", ...args])
        const next = mocks.pages.shift()
        if (!next) throw new Error(`unexpected query on ${table}`)
        return next
      }
      return builder
    },
  })
  vi.spyOn(console, "error").mockImplementation(() => {})
})

it("label: 'Previously: <name>', on open unassigned bookings only", () => {
  expect(previousReferenteLabel("Anna Rossi")).toBe("Previously: Anna Rossi")
  for (const status of ["in_progress", "hold", "option", "confirmed"]) {
    expect(showsPreviousReferente({ referente_user_id: null, status })).toBe(true)
  }
  expect(showsPreviousReferente({ referente_user_id: null, status: "completed" })).toBe(false)
  expect(showsPreviousReferente({ referente_user_id: null, status: "cancelled" })).toBe(false)
  expect(showsPreviousReferente({ referente_user_id: ANNA, status: "in_progress" })).toBe(false)
})

it("only the newest clearing of a booking counts, and only a deactivation", () => {
  const former = formerReferenteByBooking([
    { bookingId: B1, seq: 5, fromUserId: ANNA, reason: "membership_end" },
    // B2: deactivation first, then someone was assigned and removed by hand: nothing to show.
    { bookingId: B2, seq: 9, fromUserId: BRUNO, reason: "clear" },
    { bookingId: B2, seq: 3, fromUserId: ANNA, reason: "membership_end" },
    // B3: cleared by hand first, then lost to a deactivation (rows in any order).
    { bookingId: B3, seq: 2, fromUserId: ANNA, reason: "clear" },
    { bookingId: B3, seq: 8, fromUserId: BRUNO, reason: "membership_end" },
  ])
  expect([...former]).toEqual([[B1, ANNA], [B3, BRUNO]])
})

it("name only: trimmed name, honest fallbacks, nothing else of the member", () => {
  expect(formerReferenteName(ANNA, [anna])).toBe("Anna Rossi")
  expect(formerReferenteName(ANNA, [{ userId: ANNA, displayName: "  " }])).toBe("Unnamed member")
  expect(formerReferenteName(ANNA, [{ userId: ANNA, displayName: null }])).toBe("Unnamed member")
  expect(formerReferenteName(ANNA, [])).toBe("Former member")
})

it("no candidate booking: no read at all", async () => {
  expect(await getFormerReferenteNames([])).toEqual({})
  expect(await getFormerReferenteNames(["not-a-uuid"])).toEqual({})
  expect(await getFormerReferenteNames(null as unknown as string[])).toEqual({})
  expect(mocks.createClient).not.toHaveBeenCalled()
  expect(mocks.getTeam).not.toHaveBeenCalled()
})

it("one booking: newest clearing row of that booking in the current workspace, name from the team list", async () => {
  mocks.pages.push({ data: [row(B1, 7, ANNA, "membership_end")], error: null, count: 3 })
  expect(await getFormerReferenteNames([B1])).toEqual({ [B1]: "Anna Rossi" })
  const [read] = mocks.calls
  expect(read.table).toBe("referente_audit")
  expect(step(read, "select")).toEqual([["subject_id, seq, from_user_id, reason", { count: "exact" }]])
  expect(step(read, "eq")).toEqual([["workspace_id", WORKSPACE], ["subject_kind", "booking"], ["subject_id", B1]])
  expect(step(read, "is")).toEqual([["to_user_id", null]])
  expect(step(read, "order")).toEqual([["seq", { ascending: false }]])
  expect(step(read, "range")).toEqual([[0, 0]])
})

it("one booking emptied by hand, or never assigned: no label and no team read", async () => {
  mocks.pages.push({ data: [row(B1, 7, ANNA, "clear")], error: null })
  expect(await getFormerReferenteNames([B1])).toEqual({})
  mocks.pages.push({ data: [], error: null })
  expect(await getFormerReferenteNames([B1])).toEqual({})
  expect(mocks.getTeam).not.toHaveBeenCalled()
})

it("list: pages until the exact count, keeps only the asked bookings", async () => {
  mocks.pages.push(
    { data: [row(B2, 9, BRUNO, "clear"), row(B1, 7, ANNA, "membership_end")], error: null, count: 4 },
    { data: [row(B3, 4, ANNA, "membership_end"), row(B2, 3, ANNA, "membership_end")], error: null, count: 4 },
  )
  expect(await getFormerReferenteNames([B1, B2])).toEqual({ [B1]: "Anna Rossi" })
  expect(mocks.calls.map((call) => step(call, "range")[0])).toEqual([[0, 499], [2, 501]])
  expect(mocks.calls.every((call) => step(call, "eq").length === 2)).toBe(true)
})

it("a failed, moving, short, duplicated or malformed read gives no label, never a guess", async () => {
  mocks.pages.push({ data: null, error: { code: "42501", message: "private database detail" } })
  expect(await getFormerReferenteNames([B1, B2])).toEqual({})
  mocks.pages.push({ data: [row(B1, 7, ANNA, "membership_end")], error: null, count: 2 }, { data: [row(B2, 6, ANNA, "membership_end")], error: null, count: 3 })
  expect(await getFormerReferenteNames([B1, B2])).toEqual({})
  mocks.pages.push({ data: [row(B1, 7, ANNA, "membership_end")], error: null, count: 2 }, { data: [], error: null, count: 2 })
  expect(await getFormerReferenteNames([B1, B2])).toEqual({})
  mocks.pages.push({ data: [row(B1, 7, ANNA, "membership_end")], error: null, count: 2 }, { data: [row(B1, 7, ANNA, "membership_end")], error: null, count: 2 })
  expect(await getFormerReferenteNames([B1, B2])).toEqual({})
  mocks.pages.push({ data: [{ subject_id: B1, seq: "7", from_user_id: ANNA, reason: "membership_end" }], error: null, count: 1 })
  expect(await getFormerReferenteNames([B1, B2])).toEqual({})
  mocks.pages.push({ data: [row(B1, 7, ANNA, "membership_end")], error: null })
  expect(await getFormerReferenteNames([B1, B2])).toEqual({})
  expect(mocks.getTeam).not.toHaveBeenCalled()
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("private database detail")
})

it("team list unavailable (017 not applied, read failed): no label", async () => {
  mocks.getTeam.mockResolvedValueOnce(null)
  mocks.pages.push({ data: [row(B1, 7, ANNA, "membership_end")], error: null })
  expect(await getFormerReferenteNames([B1])).toEqual({})
})

it("a signed-out caller is rejected before any read", async () => {
  mocks.user = null
  await expect(getFormerReferenteNames([B1])).rejects.toThrow("Not authenticated")
  expect(mocks.calls).toEqual([])
})

it("WIRING: the booking page asks only for its own open unassigned booking and passes the name to the control", async () => {
  const { readFileSync } = await import("node:fs")
  const page = readFileSync("app/dashboard/bookings/[id]/page.tsx", "utf8").replace(/\s+/g, " ")
  expect(page).toContain("getFormerReferenteNames( showsPreviousReferente({ referente_user_id: booking.referente_user_id ?? null, status: booking.status }) ? [booking.id] : [], )")
  expect(page).toContain("previousName={previousReferenti?.[booking.id] ?? null}")
})
