import { beforeEach, expect, it, vi } from "vitest"
import { fakeDb } from "./handoff-batch6-fake-db"

// R04 (Alberto): a new artist without a legal name stores "" (NOT NULL column, no schema change),
// never the stage name; CSV and profile show "Not provided" as display text only.
const state = vi.hoisted(() => ({ client: null as unknown }))
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => state.client) }))
vi.mock("@/lib/actions/workspace", () => ({ getCurrentWorkspaceId: vi.fn(async () => "ws-a") }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
import { createArtist, updateArtist } from "@/lib/actions/artists"
import { buildArtistsCsv, type ArtistExportRow } from "@/lib/artist-csv"

let rows: Record<string, Record<string, unknown>[]>
let db: ReturnType<typeof fakeDb>
beforeEach(() => {
  rows = { artists: [] }
  db = fakeDb(rows)
  state.client = db.client
})
const exportRow = (stored: Record<string, unknown>): ArtistExportRow => ({
  id: String(stored.id), name: (stored.name as string | null) ?? null, surname: (stored.surname as string | null) ?? null,
  stage_name: (stored.stage_name as string | null) ?? null, email: null, phone: null, notes: null, location: null,
  genres: [], fee: null, currency: null, travel_fee: null, pricing_notes: null, overview: null, dj_equipment: null,
  sound_system: null, allergies: null, special_diet: null, special_needs: null, social_links: [], documents: [],
  profile_image_url: null, created_at: null, updated_at: null,
})
const csvLine = (stored: Record<string, unknown>) => buildArtistsCsv([exportRow(stored)]).slice(1).split("\r\n")[1].split(",")

it("R04: a new artist without a legal name stores an empty string and the CSV shows Not provided", async () => {
  const created = await createArtist({ stage_name: "DJ Moon" })
  expect(created.success).toBe(true)
  const [stored] = rows.artists
  expect(stored.name).toBe("")
  expect(stored.stage_name).toBe("DJ Moon")
  expect(csvLine(stored).slice(1, 3)).toEqual(["DJ Moon", "Not provided"])
})

it("R04: renaming the artist does not bring the old stage name back as the name in the CSV", async () => {
  await createArtist({ stage_name: "DJ Moon" })
  const [stored] = rows.artists
  expect(await updateArtist(String(stored.id), { stage_name: "DJ Sun" })).toEqual({ success: true })
  expect(stored).toMatchObject({ stage_name: "DJ Sun", name: "" })
  const line = csvLine(stored).join(",")
  expect(line).not.toContain("DJ Moon")
  expect(csvLine(stored).slice(1, 3)).toEqual(["DJ Sun", "Not provided"])
  // "Not provided" is display text: nothing wrote it to the record.
  expect(db.writes.some(write => Object.values(write.patch).includes("Not provided"))).toBe(false)
})

it("R04: a supplied legal name is still stored and exported as given", async () => {
  await createArtist({ stage_name: "DJ Moon", name: "  Luna " })
  expect(rows.artists[0].name).toBe("Luna")
  expect(csvLine(rows.artists[0])[2]).toBe("Luna")
})

it("R04: existing records are untouched: no backfill, no correction of a stored name", async () => {
  // Created before this change: the stage name was copied into name.
  const legacy = { id: "legacy", workspace_id: "ws-a", stage_name: "Old Alias", name: "Old Alias", notes: null }
  rows.artists.push(legacy)
  expect(await updateArtist("legacy", { location: "Rome" })).toEqual({ success: true })
  expect(legacy.name).toBe("Old Alias")
  expect(db.writes.every(write => !("name" in write.patch))).toBe(true)
  expect(csvLine(legacy)[2]).toBe("Old Alias")
})
