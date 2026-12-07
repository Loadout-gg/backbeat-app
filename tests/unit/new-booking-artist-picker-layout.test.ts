// STATIC source contracts only (class strings). No rendering or browser layout is checked here.
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const modal = readFileSync("components/dashboard/new-booking-modal.tsx", "utf8")
const dialog = readFileSync("components/ui/dialog.tsx", "utf8")
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-3"

function stepClass(step: string): string {
  const match = modal.match(new RegExp(`step === "${step}"[\\s\\S]*?\\?[\\s\\S]*?"([^"]*max-w[^"]*)"`))
  return match?.[1] ?? ""
}

it("STATIC: DialogContent base still caps width at sm:max-w-lg, so steps must override at sm", () => {
  expect(dialog).toContain("sm:max-w-lg")
})

it("STATIC: select-artist step overrides the sm cap with sm:max-w-6xl", () => {
  expect(stepClass("select-artist")).toContain("max-w-6xl sm:max-w-6xl")
})

it("STATIC: booking-details step keeps its sm override", () => {
  expect(modal).toContain("max-w-5xl sm:max-w-5xl")
})

it("STATIC: both artist grids use the container-based ARTIST_GRID_CLASS", () => {
  expect(modal).toContain(`const ARTIST_GRID_CLASS = "${GRID}"`)
  expect(modal.match(/className=\{ARTIST_GRID_CLASS\}/g)?.length).toBe(2)
  expect(modal).not.toContain("lg:grid-cols-3 xl:grid-cols-4")
})
