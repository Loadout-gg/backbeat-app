// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { TransportToCity } from "@/lib/booking-travel-validation"

const m = vi.hoisted(() => ({ router: { refresh: vi.fn() }, write: vi.fn(), retryRead: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router }))
vi.mock("@/lib/actions/booking-travel", () => ({
  getBookingTravel: m.retryRead, updateBookingTransportToCity: m.write,
}))
import { BookingTravelPanel } from "@/components/dashboard/booking-travel/booking-travel-panel"

const ID = "11111111-1111-4111-8111-111111111111"
const select = () => screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
const panel = (value: TransportToCity, readId: string) => (
  <BookingTravelPanel bookingId={ID} bookingDate="2026-12-12" artistId="artist-a" artistName="DJ Moon"
    legs={[]} travelProfile={null} transportToCity={value} today="2026-11-21" readId={readId} />
)
afterEach(() => { cleanup(); vi.resetAllMocks() })

// The deferred delivery models only the component boundary; no claim that Next commits this order.
it("does not replace a confirmed choice with a page snapshot taken before the write", async () => {
  const row: { choice: TransportToCity } = { choice: "promoter" }
  const trace: string[] = []
  m.write.mockImplementation(async (_id: string, value: TransportToCity) => {
    trace.push("write-committed")
    row.choice = value
    return { success: true }
  })
  m.router.refresh.mockImplementation(() => { trace.push("post-write-refresh-requested") })
  const view = render(panel(row.choice, "initial"))
  const mountedSelect = select()
  expect(mountedSelect.value).toBe("promoter")
  // The earlier refresh actually sampled the old row; only delivery is delayed.
  const snapshot = row.choice
  let deliver!: () => void
  const held = new Promise<void>(resolve => { deliver = resolve })
  const pageRead = held.then(() => {
    trace.push("pre-write-snapshot-delivered")
    view.rerender(panel(snapshot, "late-pre-write-snapshot"))
  })
  trace.push("pre-write-snapshot-taken")
  await act(async () => { fireEvent.change(mountedSelect, { target: { value: "artist" } }) })
  expect(screen.getByText("Saved.")).toBeTruthy()
  expect(select().value).toBe("artist")
  expect(row.choice).toBe("artist")
  await act(async () => { deliver(); await pageRead })
  expect(select()).toBe(mountedSelect)
  expect(trace).toEqual(["pre-write-snapshot-taken", "write-committed", "post-write-refresh-requested", "pre-write-snapshot-delivered"])
  expect(m.write.mock.calls).toEqual([[ID, "artist"]])
  expect(m.retryRead).not.toHaveBeenCalled()
  expect(row.choice).toBe("artist")
  const afterLate = { selected: select().value, stored: row.choice, savedNotice: !!screen.queryByText("Saved.") }

  // A genuinely fresh read from the save-triggered refresh restores the correct display.
  view.rerender(panel(row.choice, "post-write-snapshot"))
  expect(select().value).toBe("artist")
  expect(m.write.mock.calls).toEqual([[ID, "artist"]])
  expect(afterLate).toEqual({ selected: "artist", stored: "artist", savedNotice: true })
})
