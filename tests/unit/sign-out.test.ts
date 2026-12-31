// Review SHELL-01, F53: one way out, through the browser client; only a confirmed one is a success.
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { beforeEach, expect, it, vi } from "vitest"
const { createClient, providerSignOut } = vi.hoisted(() => ({ createClient: vi.fn(), providerSignOut: vi.fn() }))
vi.mock("@/lib/supabase/client", () => ({ createClient }))
import { signOut } from "@/lib/sign-out"
beforeEach(() => { createClient.mockReset().mockReturnValue({ auth: { signOut: providerSignOut } }); providerSignOut.mockReset() })

it("F53 importing the helper creates no client; each call creates one and signs out without options", async () => {
  expect(createClient).not.toHaveBeenCalled()
  providerSignOut.mockResolvedValue({ error: null })
  expect(await signOut()).toEqual({ success: true })
  expect(createClient).toHaveBeenCalledOnce()
  // No options: the provider's default scope is global.
  expect(providerSignOut.mock.calls).toEqual([[]])
})

it("SHELL-01 a sign-out the provider rejects returns fixed copy, never the provider detail", async () => {
  providerSignOut.mockResolvedValue({ error: { name: "AuthRetryableFetchError", message: "PRIVATE_PROVIDER_DETAIL", status: 0 } })
  expect(await signOut()).toEqual({ success: false, error: "Unable to sign out. Please try again." })
})

it("SHELL-01 a thrown failure rejects, also when the client cannot be created", async () => {
  providerSignOut.mockRejectedValueOnce(new Error("network down"))
  await expect(signOut()).rejects.toThrow("network down")
  createClient.mockImplementationOnce(() => { throw new Error("no client") })
  await expect(signOut()).rejects.toThrow("no client")
})

it("F53 no other code ends the session: the server action is gone and only the helper calls the provider", () => {
  const files = ["app", "components", "lib"].flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file)).map((file) => join(root, file)))
  expect(files.filter((file) => /\.auth\s*\.signOut\b/.test(readFileSync(file, "utf8")))).toEqual([join("lib", "sign-out.ts")])
  const named = files.filter((file) => /\bsignOut\b/.test(readFileSync(file, "utf8"))).sort()
  expect(named).toEqual(["components/dashboard/ended-access.tsx", "components/dashboard/header.tsx", "lib/sign-out.ts"].map((file) => join(...file.split("/"))))
  for (const file of named.slice(0, 2)) {
    expect(readFileSync(file, "utf8")).toContain('import { signOut } from "@/lib/sign-out"')
  }
})
