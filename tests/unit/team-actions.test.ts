import { createHash } from "node:crypto"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), createClient: vi.fn(), workspace: vi.fn(), revalidatePath: vi.fn(),
  user: { id: "" } as { id: string } | null,
}))
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: mocks.workspace }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
import {
  acceptInvite, createInvite, getPendingInvitesForMe, getTeam, joinPendingInvite, revokeInvite, setMemberRole, setMemberStatus,
} from "@/lib/actions/team"
import { INVITE_TOKEN_PATTERN, TEAM_COPY, safeInviteReturnPath } from "@/lib/team"

const WORKSPACE = "99999999-9999-4999-8999-999999999999"
const ME = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"
const GONE = "33333333-3333-4333-8333-333333333333"
const INVITE = "44444444-4444-4444-8444-444444444444"
const TOKEN = "A".repeat(43)
const fail = (code: string) => ({ data: null, error: { code, message: "private database detail with someone@example.test" } })
let logged: ReturnType<typeof vi.spyOn>

// A stand-in for PostgREST on the team-list RPC: it applies the requested order and range, never
// returns more than `limit` rows (its silent max-rows cap) and reports the exact count when asked.
type Row = Record<string, unknown>
type ListCall = { args: unknown; options: unknown; order: [string, unknown][]; range: [number, number] | null }
const list = {
  rows: [] as Row[], limit: 1000, error: null as { code: string; message: string } | null,
  calls: [] as ListCall[], respond: null as null | ((call: ListCall, honest: { data: Row[]; count: number }) => unknown),
}
function listRequest(args: unknown, options: unknown) {
  const call: ListCall = { args, options, order: [], range: null }
  list.calls.push(call)
  const builder = {
    order: (column: string, how: unknown) => { call.order.push([column, how]); return builder },
    range: (from: number, to: number) => { call.range = [from, to]; return builder },
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve().then(() => {
      if (list.error) return { data: null, error: list.error, count: null }
      const text = (value: unknown) => (typeof value === "string" ? value : "\uffff")
      const sorted = [...list.rows].sort((a, b) => text(b.kind).localeCompare(text(a.kind))
        || text(a.user_id).localeCompare(text(b.user_id)) || text(a.invitation_id).localeCompare(text(b.invitation_id)))
      const [from, to] = call.range ?? [0, sorted.length - 1]
      const honest = { data: sorted.slice(from, Math.min(to + 1, from + list.limit)), count: sorted.length }
      const counted = (options as { count?: string } | undefined)?.count === "exact"
      return list.respond ? list.respond(call, honest) : { data: honest.data, error: null, count: counted ? honest.count : null }
    }).then(resolve, reject),
  }
  return builder
}
const uuid = (prefix: string, n: number) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(list, { rows: [], limit: 1000, error: null, respond: null })
  list.calls.length = 0
  mocks.user = { id: ME }
  mocks.workspace.mockResolvedValue(WORKSPACE)
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: mocks.user }, error: null }) },
    rpc: (name: string, args?: unknown, options?: unknown) => (
      name === "backbeat_workspace_team_list" ? listRequest(args, options) : args === undefined ? mocks.rpc(name) : mocks.rpc(name, args)
    ),
    // Any table access from this module is a contract violation: writes go through functions only.
    from: mocks.from.mockImplementation((table: string) => { throw new Error(`unexpected table access: ${table}`) }),
  })
  vi.stubEnv("TEAM_INVITES_ENABLED", "true")
  logged = vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs() })

it("FLAG OFF (default): invite create, revoke, accept, join and the pending read are refused without reaching the database", async () => {
  vi.stubEnv("TEAM_INVITES_ENABLED", "")
  expect(await createInvite("new@example.test")).toStrictEqual({ success: false, error: TEAM_COPY.invitesUnavailable })
  expect(await revokeInvite(INVITE)).toStrictEqual({ success: false, error: TEAM_COPY.invitesUnavailable })
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: false, error: TEAM_COPY.invitesUnavailable, refused: true })
  expect(await joinPendingInvite(INVITE)).toStrictEqual({ success: false, error: TEAM_COPY.invitesUnavailable, refused: true })
  expect(await getPendingInvitesForMe()).toStrictEqual({ invites: [], unavailable: false })
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect(mocks.createClient).not.toHaveBeenCalled()
  // Only the literal "true" switches it on.
  for (const value of ["1", "TRUE", "yes", "on"]) {
    vi.stubEnv("TEAM_INVITES_ENABLED", value)
    expect((await createInvite("new@example.test")).success).toBe(false)
  }
  expect(mocks.rpc).not.toHaveBeenCalled()
})

it("FLAG OFF: deactivate, reactivate and role change stay available (r02 §5.6, Q6)", async () => {
  vi.stubEnv("TEAM_INVITES_ENABLED", "")
  mocks.rpc.mockResolvedValue({ data: null, error: null })
  expect(await setMemberStatus(OTHER, "inactive")).toStrictEqual({ success: true })
  expect(await setMemberStatus(OTHER, "active")).toStrictEqual({ success: true })
  expect(await setMemberRole(OTHER, "admin")).toStrictEqual({ success: true })
  expect(mocks.rpc.mock.calls).toStrictEqual([
    ["backbeat_member_set_status", { p_workspace_id: WORKSPACE, p_user_id: OTHER, p_status: "inactive" }],
    ["backbeat_member_set_status", { p_workspace_id: WORKSPACE, p_user_id: OTHER, p_status: "active" }],
    ["backbeat_member_set_role", { p_workspace_id: WORKSPACE, p_user_id: OTHER, p_role: "admin" }],
  ])
})

it("HASH ONLY: the database receives the sha256 of a fresh 43-character token; the raw token is returned once and never logged", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: INVITE, error: null })
  const result = await createInvite("  New.Person@Example.TEST ")
  if (!result.success) throw new Error("expected success")
  expect(result.token).toMatch(INVITE_TOKEN_PATTERN)
  const [name, args] = mocks.rpc.mock.calls[0]
  expect(name).toBe("backbeat_invite_create")
  expect(args).toStrictEqual({
    p_workspace_id: WORKSPACE, p_email: "new.person@example.test",
    p_token_hash: createHash("sha256").update(result.token, "utf8").digest("hex"),
  })
  expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain(result.token)
  mocks.rpc.mockResolvedValueOnce({ data: INVITE, error: null })
  const second = await createInvite("new.person@example.test")
  expect(second.success && second.token).not.toBe(result.token)
  expect(mocks.from).not.toHaveBeenCalled()
})

it("invite create: an invalid email never reaches the database; failures return fixed copy and log the SQLSTATE only", async () => {
  for (const bad of ["", "nobody", "a b@example.test", "x@y", `${"a".repeat(250)}@example.test`]) {
    expect(await createInvite(bad)).toStrictEqual({ success: false, error: TEAM_COPY.invalidEmail })
  }
  expect(mocks.rpc).not.toHaveBeenCalled()
  mocks.rpc.mockResolvedValueOnce(fail("BB072"))
  expect(await createInvite("new@example.test")).toStrictEqual({ success: false, error: TEAM_COPY.notAllowed })
  mocks.rpc.mockResolvedValueOnce(fail("XX000"))
  expect(await createInvite("new@example.test")).toStrictEqual({ success: false, error: TEAM_COPY.failed })
  const output = JSON.stringify(logged.mock.calls)
  expect(output).toContain("BB072")
  expect(output).not.toMatch(/example\.test|private database detail/)
})

it("UNIFORM REFUSAL: every invalid-invite cause gives the same message; a malformed token is refused without a database call", async () => {
  for (const malformed of ["", "short", `${TOKEN}x`, "../../etc/passwd", `${"A".repeat(42)}/`]) {
    expect(await acceptInvite(malformed)).toStrictEqual({ success: false, error: TEAM_COPY.refusal, refused: true })
  }
  expect(mocks.rpc).not.toHaveBeenCalled()
  mocks.rpc.mockResolvedValueOnce(fail("BB070"))
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: false, error: "This invitation is not valid. Ask for a new one.", refused: true })
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("backbeat_invite_accept", { p_token: TOKEN })
  mocks.rpc.mockResolvedValueOnce(fail("BB070"))
  expect(await joinPendingInvite(INVITE)).toStrictEqual({ success: false, error: TEAM_COPY.refusal, refused: true })
  expect(JSON.stringify(logged.mock.calls)).not.toContain(TOKEN)
})

it("accept requires sign-in: without a user it is the uniform refusal and no database call", async () => {
  mocks.user = null
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: false, error: TEAM_COPY.refusal, refused: true })
  expect(await joinPendingInvite(INVITE)).toStrictEqual({ success: false, error: TEAM_COPY.refusal, refused: true })
  expect(mocks.rpc).not.toHaveBeenCalled()
})

it("5c: an invitee active in another workspace gets its own copy; an outage is retryable, not a refusal", async () => {
  mocks.rpc.mockResolvedValueOnce(fail("BB071"))
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: false, error: "This account already belongs to another workspace.", refused: true })
  mocks.rpc.mockResolvedValueOnce(fail("57014"))
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: false, error: TEAM_COPY.acceptFailed, refused: false })
  mocks.rpc.mockResolvedValueOnce({ data: WORKSPACE, error: null })
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: true })
  mocks.rpc.mockResolvedValueOnce({ data: WORKSPACE, error: null })
  expect(await joinPendingInvite(INVITE)).toStrictEqual({ success: true })
  expect(mocks.rpc).toHaveBeenLastCalledWith("backbeat_invite_accept_pending", { p_invitation_id: INVITE })
})

it("F53: accepting by link never revalidates, on success or failure (the caller requests the dashboard itself)", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: WORKSPACE, error: null })
  expect(await acceptInvite(TOKEN)).toStrictEqual({ success: true })
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
  for (const code of ["BB070", "BB071", "57014"]) {
    mocks.rpc.mockResolvedValueOnce(fail(code))
    expect((await acceptInvite(TOKEN)).success, code).toBe(false)
  }
  mocks.rpc.mockResolvedValueOnce({ data: null, error: null })
  expect((await acceptInvite(TOKEN)).success).toBe(false)
  expect((await acceptInvite("short")).success).toBe(false)
  mocks.user = null
  expect((await acceptInvite(TOKEN)).success).toBe(false)
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
})

it("F53: joining from onboarding still revalidates on success only (the caller uses a client navigation)", async () => {
  mocks.rpc.mockResolvedValueOnce(fail("BB070"))
  expect((await joinPendingInvite(INVITE)).success).toBe(false)
  expect(mocks.revalidatePath).not.toHaveBeenCalled()
  mocks.rpc.mockResolvedValueOnce({ data: WORKSPACE, error: null })
  expect(await joinPendingInvite(INVITE)).toStrictEqual({ success: true })
  expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout")
})

it("NEUTRAL: every refused reactivation is one result, whatever the cause (never that the person is active in another workspace)", async () => {
  const refused = { success: false, error: "This person can't be reactivated." }
  // 017 raises BB073 for every refused reactivation; BB072 and BB074 are mapped as well, so an
  // older or changed database function cannot make the causes distinguishable through the action.
  for (const code of ["BB073", "BB072", "BB074"]) {
    mocks.rpc.mockResolvedValueOnce(fail(code))
    const result = await setMemberStatus(GONE, "active")
    expect(result, code).toStrictEqual(refused)
    expect(JSON.stringify(result)).not.toMatch(/another|other workspace|elsewhere|active in|owner|meantime/i)
  }
  expect(mocks.rpc).toHaveBeenCalledTimes(3)
  // Refused before the database (not a person id): the same result.
  expect(await setMemberStatus("not-an-id", "active")).toStrictEqual(refused)
  expect(mocks.rpc).toHaveBeenCalledTimes(3)
  // An outage is not a refusal: it stays the retryable failure.
  mocks.rpc.mockResolvedValueOnce(fail("57014"))
  expect(await setMemberStatus(GONE, "active")).toStrictEqual({ success: false, error: TEAM_COPY.failed })
  // Deactivation keeps its own answers.
  mocks.rpc.mockResolvedValueOnce(fail("BB072"))
  expect(await setMemberStatus(GONE, "inactive")).toStrictEqual({ success: false, error: TEAM_COPY.notAllowed })
  mocks.rpc.mockResolvedValueOnce(fail("BB074"))
  expect(await setMemberStatus(GONE, "inactive")).toStrictEqual({ success: false, error: TEAM_COPY.stateChanged })
})

it("MASTER NEVER: the master role is refused before the database, and the actor is never sent", async () => {
  for (const role of ["master", "owner", "", "MASTER"]) {
    expect(await setMemberRole(OTHER, role)).toStrictEqual({ success: false, error: TEAM_COPY.notAllowed })
  }
  expect(mocks.rpc).not.toHaveBeenCalled()
  mocks.rpc.mockResolvedValueOnce(fail("BB072"))
  expect(await setMemberRole(ME, "admin")).toStrictEqual({ success: false, error: TEAM_COPY.notAllowed })
  // The function takes the actor from auth.uid(): no argument names it.
  expect(Object.keys(mocks.rpc.mock.calls[0][1])).toStrictEqual(["p_workspace_id", "p_user_id", "p_role"])
  expect(await setMemberStatus("not-an-id", "inactive")).toStrictEqual({ success: false, error: TEAM_COPY.stateChanged })
  expect(await setMemberStatus(OTHER, "pending" as "active")).toStrictEqual({ success: false, error: TEAM_COPY.stateChanged })
})

const rows = [
  { kind: "member", user_id: ME, display_name: "Mara Master", role: "master", status: "active", email: "master@example.test" },
  { kind: "member", user_id: OTHER, display_name: "Ada Admin", role: "admin", status: "active", email: "admin@example.test" },
  // Even if the database returned more, an inactive member leaves the server as name and status only.
  { kind: "member", user_id: GONE, display_name: "Gina Gone", role: "admin", status: "inactive", email: "gone@example.test" },
  { kind: "invite", invitation_id: INVITE, status: "pending", email: "new@example.test", expires_at: "2027-01-01T00:00:00+00:00", token_hash: "f".repeat(64) },
]

it("TEAM LIST: explicit projection; inactive members are name and status only; no token hash leaves the server", async () => {
  list.rows = rows
  const team = await getTeam()
  expect(list.calls).toHaveLength(1)
  expect(list.calls[0].args).toStrictEqual({ p_workspace_id: WORKSPACE })
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect(team).toStrictEqual({
    currentUserId: ME, isMaster: true, invitesEnabled: true,
    // Active members by name, then the others.
    members: [
      { userId: OTHER, displayName: "Ada Admin", role: "admin", status: "active", email: "admin@example.test" },
      { userId: ME, displayName: "Mara Master", role: "master", status: "active", email: "master@example.test" },
      { userId: GONE, displayName: "Gina Gone", role: null, status: "inactive", email: null },
    ],
    invites: [{ id: INVITE, email: "new@example.test", status: "pending", expiresAt: "2027-01-01T00:00:00+00:00" }],
  })
  expect(JSON.stringify(team)).not.toContain("f".repeat(64))
})

it("TEAM LIST: with invitations off the list stays and pending invitations are not returned", async () => {
  vi.stubEnv("TEAM_INVITES_ENABLED", "")
  list.rows = rows
  const team = await getTeam()
  expect(team?.invitesEnabled).toBe(false)
  expect(team?.invites).toStrictEqual([])
  expect(team?.members).toHaveLength(3)
})

it("TEAM LIST: a member is not the Master; a failed, malformed or self-less read is unavailable, never an empty team", async () => {
  mocks.user = { id: OTHER }
  list.rows = rows.slice(0, 3).map((row) => ({ ...row, email: null }))
  expect((await getTeam())?.isMaster).toBe(false)
  list.error = { code: "42883", message: "private database detail" }
  expect(await getTeam()).toBeNull()
  list.error = null
  list.rows = []
  expect(await getTeam()).toBeNull()
  list.rows = [{ kind: "member", user_id: OTHER, role: "superuser", status: "active" }]
  expect(await getTeam()).toBeNull()
})

// Codex P2 on #99 at d6a05a1: PostgREST returns at most its configured row limit, without an error.
function bigTeam(members: number, invites: number): Row[] {
  return [
    { kind: "member", user_id: ME, display_name: "Mara Master", role: "master", status: "active", email: "master@example.test" },
    ...Array.from({ length: members - 1 }, (_, n) => ({
      kind: "member", user_id: uuid("a", n), display_name: `Member ${String(n).padStart(5, "0")}`, role: "member",
      status: n % 7 === 0 ? "inactive" : "active", email: `m${n}@example.test`,
    })),
    ...Array.from({ length: invites }, (_, n) => ({
      kind: "invite", invitation_id: uuid("b", n), status: "pending", email: `i${n}@example.test`, expires_at: "2027-01-01T00:00:00+00:00",
    })),
  ]
}

it.each([
  ["the hosted default limit of 1000", 1000],
  ["a limit below the page size", 120],
  ["a limit of one row", 1],
])("TEAM LIST PAGING: more rows than the PostgREST limit (%s) are all returned, each exactly once", async (_name, limit) => {
  list.rows = bigTeam(limit === 1 ? 40 : 2300, limit === 1 ? 5 : 450)
  list.limit = limit
  const total = list.rows.length
  expect(total).toBeGreaterThan(limit)
  const team = await getTeam()
  if (!team) throw new Error("expected the full team")
  expect(team.members.length + team.invites.length).toBe(total)
  expect(new Set(team.members.map((member) => member.userId)).size).toBe(team.members.length)
  expect(new Set(team.invites.map((invite) => invite.id)).size).toBe(team.invites.length)
  expect(team.members).toHaveLength(list.rows.filter((row) => row.kind === "member").length)
  expect(team.isMaster).toBe(true)
  // One request was not enough, every request asked for the exact count under the same total
  // order, and each page started right after the rows already received.
  expect(list.calls.length).toBeGreaterThan(1)
  let received = 0
  for (const call of list.calls) {
    expect(call.options).toStrictEqual({ count: "exact" })
    expect(call.order).toStrictEqual([["kind", { ascending: false }], ["user_id", { ascending: true }], ["invitation_id", { ascending: true }]])
    expect(call.range?.[0]).toBe(received)
    received += Math.min(limit, call.range![1] - call.range![0] + 1, total - received)
  }
  expect(received).toBe(total)
  // Display order: active members first.
  const firstInactive = team.members.findIndex((member) => member.status !== "active")
  expect(team.members.slice(firstInactive).every((member) => member.status !== "active")).toBe(true)
})

it.each<[string, (call: ListCall, honest: { data: Row[]; count: number }) => unknown]>([
  ["the count is missing", (_call, honest) => ({ data: honest.data, error: null, count: null })],
  ["a later page is empty before the count is reached", (call, honest) => ({ data: call.range![0] === 0 ? honest.data : [], error: null, count: honest.count })],
  ["a later page fails", (call, honest) => (call.range![0] === 0 ? { data: honest.data, error: null, count: honest.count } : { data: null, error: { code: "57014", message: "x" }, count: null })],
  ["the count changes between pages", (call, honest) => ({ data: honest.data, error: null, count: honest.count + (call.range![0] === 0 ? 0 : 1) })],
  ["a row is delivered twice", (call, honest) => ({ data: call.range![0] === 0 ? honest.data : list.rows.slice(0, honest.data.length), error: null, count: honest.count })],
  ["more rows arrive than were counted", (_call, honest) => ({ data: honest.data, error: null, count: honest.data.length - 1 })],
])("TEAM LIST PAGING: an incomplete read is unavailable, never a shorter team (%s)", async (_name, respond) => {
  list.rows = bigTeam(1400, 100)
  list.respond = respond
  expect(await getTeam()).toBeNull()
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(/example\.test/)
})

it("TEAM LIST PAGING: a server that never completes the list stops after a bounded number of requests", async () => {
  list.rows = bigTeam(10, 0)
  list.respond = (_call, honest) => ({ data: honest.data.slice(0, 0), error: null, count: 0 })
  expect(await getTeam()).toBeNull()
  list.respond = null
  list.limit = 1
  list.rows = bigTeam(260, 0)
  expect(await getTeam()).toBeNull()
  expect(list.calls.length).toBeLessThanOrEqual(202)
})

it("QS13: pending invitations are id and workspace name only; a failed read is reported as unavailable", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: [{ invitation_id: INVITE, workspace_name: "Agency A", email: "x@example.test" }], error: null })
  expect(await getPendingInvitesForMe()).toStrictEqual({ invites: [{ id: INVITE, workspaceName: "Agency A" }], unavailable: false })
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("backbeat_invite_pending_for_me")
  mocks.rpc.mockResolvedValueOnce(fail("42883"))
  expect(await getPendingInvitesForMe()).toStrictEqual({ invites: [], unavailable: true })
})

it("return path: only an exact invite path is accepted (no open redirect)", () => {
  expect(safeInviteReturnPath(`/invite/${TOKEN}`)).toBe(`/invite/${TOKEN}`)
  for (const bad of [null, undefined, 7, "", "/dashboard", "/invite/", "/invite/short", `/invite/${TOKEN}/x`, `/invite/${TOKEN}?a=1`,
    `//evil.test/invite/${TOKEN}`, `https://evil.test/invite/${TOKEN}`, ` /invite/${TOKEN}`, `/invite/${TOKEN}\n`]) {
    expect(safeInviteReturnPath(bad), String(bad)).toBeNull()
  }
})
