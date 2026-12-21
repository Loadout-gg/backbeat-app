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

beforeEach(() => {
  vi.clearAllMocks()
  mocks.user = { id: ME }
  mocks.workspace.mockResolvedValue(WORKSPACE)
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: mocks.user }, error: null }) },
    rpc: mocks.rpc,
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

it("NEUTRAL: a refused reactivation never tells the Master that the person is active in another workspace", async () => {
  mocks.rpc.mockResolvedValueOnce(fail("BB073"))
  const result = await setMemberStatus(GONE, "active")
  expect(result).toStrictEqual({ success: false, error: "This person can't be reactivated." })
  expect(JSON.stringify(result)).not.toMatch(/another|other workspace|elsewhere|active in/i)
  mocks.rpc.mockResolvedValueOnce(fail("BB074"))
  expect(await setMemberStatus(GONE, "active")).toStrictEqual({ success: false, error: TEAM_COPY.stateChanged })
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
  mocks.rpc.mockResolvedValueOnce({ data: rows, error: null })
  const team = await getTeam()
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("backbeat_workspace_team_list", { p_workspace_id: WORKSPACE })
  expect(team).toStrictEqual({
    currentUserId: ME, isMaster: true, invitesEnabled: true,
    members: [
      { userId: ME, displayName: "Mara Master", role: "master", status: "active", email: "master@example.test" },
      { userId: OTHER, displayName: "Ada Admin", role: "admin", status: "active", email: "admin@example.test" },
      { userId: GONE, displayName: "Gina Gone", role: null, status: "inactive", email: null },
    ],
    invites: [{ id: INVITE, email: "new@example.test", status: "pending", expiresAt: "2027-01-01T00:00:00+00:00" }],
  })
  expect(JSON.stringify(team)).not.toContain("f".repeat(64))
})

it("TEAM LIST: with invitations off the list stays and pending invitations are not returned", async () => {
  vi.stubEnv("TEAM_INVITES_ENABLED", "")
  mocks.rpc.mockResolvedValueOnce({ data: rows, error: null })
  const team = await getTeam()
  expect(team?.invitesEnabled).toBe(false)
  expect(team?.invites).toStrictEqual([])
  expect(team?.members).toHaveLength(3)
})

it("TEAM LIST: a member is not the Master; a failed, malformed or self-less read is unavailable, never an empty team", async () => {
  mocks.user = { id: OTHER }
  mocks.rpc.mockResolvedValueOnce({ data: rows.slice(0, 3).map((row) => ({ ...row, email: null })), error: null })
  expect((await getTeam())?.isMaster).toBe(false)
  mocks.rpc.mockResolvedValueOnce(fail("42883"))
  expect(await getTeam()).toBeNull()
  mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
  expect(await getTeam()).toBeNull()
  mocks.rpc.mockResolvedValueOnce({ data: [{ kind: "member", user_id: OTHER, role: "superuser", status: "active" }], error: null })
  expect(await getTeam()).toBeNull()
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
