import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), results: [] as { data: unknown; error: unknown }[], tables: [] as string[], user: { id: "actor" } as { id: string } | null }))
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }))
import { getWorkspaceAccess } from "@/lib/actions/workspace-access"

const WORKSPACE = "11111111-1111-4111-8111-111111111111"
beforeEach(() => {
  vi.clearAllMocks()
  mocks.results.length = 0
  mocks.tables.length = 0
  mocks.user = { id: "actor" }
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: mocks.user } }) },
    from: (table: string) => {
      mocks.tables.push(table)
      const builder: Record<string, unknown> = {}
      for (const method of ["select", "eq"]) builder[method] = () => builder
      builder.maybeSingle = async () => mocks.results.shift()
      return builder
    },
  })
})

it("ended: a selected workspace whose membership read succeeds without an active row", async () => {
  mocks.results.push({ data: { workspace_id: WORKSPACE }, error: null }, { data: null, error: null })
  expect(await getWorkspaceAccess()).toBe("ended")
  expect(mocks.tables).toStrictEqual(["onboarding_status", "workspace_members"])
})

it("active: the selected workspace has an active membership", async () => {
  mocks.results.push({ data: { workspace_id: WORKSPACE }, error: null }, { data: { workspace_id: WORKSPACE }, error: null })
  expect(await getWorkspaceAccess()).toBe("active")
})

it("unknown, never ended: no selection, a failed read, no user or a thrown outage", async () => {
  mocks.results.push({ data: { workspace_id: null }, error: null })
  expect(await getWorkspaceAccess()).toBe("unknown")
  mocks.results.push({ data: null, error: { code: "57014" } })
  expect(await getWorkspaceAccess()).toBe("unknown")
  mocks.results.push({ data: { workspace_id: WORKSPACE }, error: null }, { data: null, error: { code: "57014" } })
  expect(await getWorkspaceAccess()).toBe("unknown")
  mocks.user = null
  expect(await getWorkspaceAccess()).toBe("unknown")
  mocks.createClient.mockRejectedValueOnce(new Error("offline"))
  expect(await getWorkspaceAccess()).toBe("unknown")
})

it("Next control-flow errors are not swallowed", async () => {
  mocks.createClient.mockRejectedValueOnce(Object.assign(new Error("dynamic"), { digest: "DYNAMIC_SERVER_USAGE" }))
  await expect(getWorkspaceAccess()).rejects.toThrow("dynamic")
})
