import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { db, onboarding } = vi.hoisted(() => {
  const onboarding: Record<string, ReturnType<typeof vi.fn>> = {}
  for (const method of ["select", "eq", "single"]) onboarding[method] = vi.fn()
  return { db: { auth: { getUser: vi.fn() }, from: vi.fn() }, onboarding }
})
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn(() => ({ auth: db.auth, from: db.from })) }))
vi.mock("@/lib/supabase/environment", () => ({ getSupabaseEnvironment: () => ({ url: "https://synthetic.invalid", key: "synthetic-public-key" }) }))
import { updateSession } from "@/lib/supabase/proxy"

const TOKEN = "t".repeat(43)
const request = (path: string) => new NextRequest(`https://app.example.test${path}`)

beforeEach(() => {
  vi.clearAllMocks()
  for (const method of Object.values(onboarding)) method.mockReturnValue(onboarding)
  onboarding.single.mockResolvedValue({ data: { completed: true, workspace_id: "11111111-1111-4111-8111-111111111111" }, error: null })
  db.from.mockImplementation(() => onboarding)
  db.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
})

function expectInviteHeaders(response: Response) {
  expect(response.headers.get("cache-control")).toBe("no-store")
  expect(response.headers.get("x-robots-tag")).toBe("noindex")
  expect(response.headers.get("referrer-policy")).toBe("no-referrer")
}

it("D6-A: /invite/<token> is public for a signed-out visitor and carries no-store, noindex, no-referrer", async () => {
  const response = await updateSession(request(`/invite/${TOKEN}`))
  expect(response.headers.get("location")).toBeNull()
  expect(response.status).toBe(200)
  expectInviteHeaders(response)
  // Routing only: the proxy never looks the token up.
  expect(db.from).not.toHaveBeenCalled()
})

it("D6-A: a signed-in visitor reaches the invite whether onboarded or not (never sent to onboarding or the dashboard)", async () => {
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "actor" } }, error: null })
  for (const status of [{ completed: true, workspace_id: "11111111-1111-4111-8111-111111111111" }, { completed: false, workspace_id: null }]) {
    onboarding.single.mockResolvedValue({ data: status, error: null })
    const response = await updateSession(request(`/invite/${TOKEN}`))
    expect(response.headers.get("location")).toBeNull()
    expectInviteHeaders(response)
  }
})

it("the headers are for the invite route only; other protected routes still need a session", async () => {
  const response = await updateSession(request("/dashboard"))
  expect(new URL(response.headers.get("location")!).pathname).toBe("/auth/login")
  expect(response.headers.get("x-robots-tag")).toBeNull()
  const lookalike = await updateSession(request(`/invited/${TOKEN}`))
  expect(new URL(lookalike.headers.get("location")!).pathname).toBe("/auth/login")
})

it("sign-in and sign-up return to the invite: a signed-in visitor on an auth page with a valid next goes to that invite", async () => {
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "actor" } }, error: null })
  for (const page of ["/auth/login", "/auth/signup"]) {
    const response = await updateSession(request(`${page}?next=${encodeURIComponent(`/invite/${TOKEN}`)}`))
    const location = new URL(response.headers.get("location")!)
    expect(location.origin + location.pathname + location.search).toBe(`https://app.example.test/invite/${TOKEN}`)
  }
})

it("next is not an open redirect: anything but an exact invite path keeps today's routing", async () => {
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "actor" } }, error: null })
  for (const next of ["https://evil.test/", `//evil.test/invite/${TOKEN}`, "/dashboard/settings", `/invite/${TOKEN}/../../x`, "/invite/short"]) {
    const response = await updateSession(request(`/auth/login?next=${encodeURIComponent(next)}`))
    const location = new URL(response.headers.get("location")!)
    expect(location.origin).toBe("https://app.example.test")
    expect(location.pathname).toBe("/dashboard")
  }
  // A signed-out visitor is not redirected by next at all.
  db.auth.getUser.mockResolvedValue({ data: { user: null }, error: null })
  const response = await updateSession(request(`/auth/login?next=${encodeURIComponent(`/invite/${TOKEN}`)}`))
  expect(response.headers.get("location")).toBeNull()
})
