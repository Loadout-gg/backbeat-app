import { beforeEach, describe, expect, it, vi } from "vitest"
const { db, queries } = vi.hoisted(() => ({ db: { auth: { getUser: vi.fn() }, from: vi.fn() }, queries: {} as Record<string, Record<string, ReturnType<typeof vi.fn>>> }))
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }))
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("redirect") }) }))
import { getCurrentUser, getCurrentWorkspaceId } from "@/lib/actions/workspace"
beforeEach(() => {
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "user-a" } } })
  for (const table of ["onboarding_status", "workspace_members"]) {
    const q: Record<string, ReturnType<typeof vi.fn>> = {}
    for (const method of ["select", "eq", "single"]) q[method] = vi.fn(() => q)
    queries[table] = q
  }
  queries.onboarding_status.single.mockResolvedValue({ data: { workspace_id: "workspace-a" }, error: null })
  queries.workspace_members.single.mockResolvedValue({ data: null, error: null })
  db.from.mockImplementation((table: string) => queries[table])
})
it("rejects a selected workspace without active membership", async () => {
  await expect(getCurrentWorkspaceId()).rejects.toThrow("No active workspace membership")
  expect(queries.workspace_members.eq.mock.calls).toEqual([["workspace_id", "workspace-a"], ["user_id", "user-a"], ["status", "active"]])
})
it("resolves the selected active membership (characterization)", async () => {
  queries.workspace_members.single.mockResolvedValue({ data: { workspace_id: "workspace-a" }, error: null })
  expect(await getCurrentWorkspaceId()).toBe("workspace-a")
})
// F50 (b), Alberto, 2026-12-23: a failed membership read is not a refusal; access stays denied.
it.each([
  ["a provider error", { code: "08006", message: "PRIVATE_PROVIDER_DETAIL" }, "08006"],
  ["an error without a code", { message: "PRIVATE_PROVIDER_DETAIL" }, "unknown"],
])("F50 rejects a membership read that fails with %s with the workspace copy, logging the code only", async (_name, error, code) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    // A row next to an error never grants access.
    queries.workspace_members.single.mockResolvedValue({ data: { workspace_id: "workspace-a" }, error })
    const failure = await getCurrentWorkspaceId().catch((caught: unknown) => caught)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe("Unable to load your workspace. Please try again.")
    expect((failure as Error).cause).toBeUndefined()
    expect(logged.mock.calls).toEqual([["Error loading workspace membership", { code }]])
  } finally {
    logged.mockRestore()
  }
})
it("F50 keeps PGRST116 (no active row) a refusal, without a log", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    queries.workspace_members.single.mockResolvedValue({ data: null, error: { code: "PGRST116", message: "no rows" } })
    await expect(getCurrentWorkspaceId()).rejects.toThrow("No active workspace membership")
    expect(logged).not.toHaveBeenCalled()
  } finally {
    logged.mockRestore()
  }
})

// Alberto, 2026-12-11: getCurrentWorkspaceId itself tells a failed read from a truly absent status.
it("WORKSPACE-01 rejects a failed onboarding-status read with fixed copy, never sending to onboarding", async () => {
  queries.onboarding_status.single.mockResolvedValue({ data: null, error: { code: "08006", message: "synthetic secret detail" } })
  const failure = await getCurrentWorkspaceId().catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(Error)
  expect((failure as Error).message).toBe("Unable to load your workspace. Please try again.")
  expect(queries.workspace_members.single).not.toHaveBeenCalled()
})
it("WORKSPACE-01 still sends a truly absent status to onboarding", async () => {
  for (const absent of [
    { data: null, error: { code: "PGRST116", message: "no rows" } },
    { data: { workspace_id: null }, error: null },
  ]) {
    queries.onboarding_status.single.mockResolvedValue(absent)
    await expect(getCurrentWorkspaceId()).rejects.toThrow("redirect")
  }
  expect(queries.workspace_members.single).not.toHaveBeenCalled()
})

// Alberto, 2026-12-11: getCurrentUser reports a failed status read instead of "no workspace".
describe("getCurrentUser onboarding status", () => {
  function serveStatus(result: unknown) {
    const q: Record<string, ReturnType<typeof vi.fn>> = {}
    for (const method of ["select", "eq"]) q[method] = vi.fn(() => q)
    q.single = vi.fn(async () => result)
    const profile: Record<string, ReturnType<typeof vi.fn>> = {}
    for (const method of ["select", "eq"]) profile[method] = vi.fn(() => profile)
    profile.single = vi.fn(async () => ({ data: { full_name: "Ada" }, error: null }))
    db.from.mockImplementation((table: string) => table === "profiles" ? profile : q)
  }
  it("WORKSPACE-01 a failed read is unavailable, not an absent workspace", async () => {
    serveStatus({ data: null, error: { code: "08006", message: "synthetic" } })
    expect(await getCurrentUser()).toMatchObject({ onboardingStatus: null, onboardingStatusUnavailable: true, workspace: null })
  })
  it("WORKSPACE-01 no row is first-time setup, as before", async () => {
    serveStatus({ data: null, error: { code: "PGRST116", message: "no rows" } })
    expect(await getCurrentUser()).toMatchObject({ onboardingStatus: null, onboardingStatusUnavailable: false })
  })
  it("WORKSPACE-01 a readable status is returned unchanged", async () => {
    serveStatus({ data: { completed: true, workspaces: { id: "workspace-a" } }, error: null })
    expect(await getCurrentUser()).toMatchObject({ onboardingStatusUnavailable: false, workspace: { id: "workspace-a" } })
  })
})
