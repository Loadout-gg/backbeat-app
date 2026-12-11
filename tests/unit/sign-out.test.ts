// Review SHELL-01: only a confirmed sign-out navigates to login.
import { beforeEach, expect, it, vi } from "vitest"
const { db } = vi.hoisted(() => ({ db: { auth: { signOut: vi.fn() } } }))
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => db) }))
vi.mock("next/navigation", () => ({ redirect: vi.fn((path: string) => { throw new Error(`REDIRECT:${path}`) }) }))
import { redirect } from "next/navigation"
import { signOut } from "@/lib/actions/workspace"
beforeEach(() => { vi.mocked(redirect).mockClear(); db.auth.signOut.mockReset() })

it("SHELL-01 a confirmed sign-out reports success so the caller clears drafts, then reaches login", async () => {
  db.auth.signOut.mockResolvedValue({ error: null })
  expect(await signOut()).toEqual({ success: true })
  expect(db.auth.signOut).toHaveBeenCalledOnce()
})

it("SHELL-01 a sign-out the provider rejects returns fixed copy and does not navigate to login", async () => {
  db.auth.signOut.mockResolvedValue({ error: { name: "AuthRetryableFetchError", message: "PRIVATE_PROVIDER_DETAIL", status: 0 } })
  expect(await signOut()).toEqual({ success: false, error: "Unable to sign out. Please try again." })
  expect(redirect).not.toHaveBeenCalled()
})

it("SHELL-01 a thrown sign-out failure rejects without navigating to login", async () => {
  db.auth.signOut.mockRejectedValue(new Error("network down"))
  await expect(signOut()).rejects.toThrow("network down")
  expect(redirect).not.toHaveBeenCalled()
})
