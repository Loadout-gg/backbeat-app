// @vitest-environment jsdom
import React from "react"
import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { TransportToCity } from "@/lib/booking-travel-validation"

const m = vi.hoisted(() => ({ refresh: vi.fn(), read: vi.fn(), write: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }))
vi.mock("@/lib/actions/booking-travel", () => ({
  getBookingTravel: m.read, updateBookingTransportToCity: m.write,
}))
import { BookingTravelPanel } from "@/components/dashboard/booking-travel/booking-travel-panel"

const ID = "11111111-1111-4111-8111-111111111111"
const retryName = "Retry transport to the city"
const saveError = "Unable to save transport to the city. Please try again."
const select = () => screen.getByLabelText("Who organizes and pays travel to the venue city") as HTMLSelectElement
const change = (value: string) => act(async () => { fireEvent.change(select(), { target: { value } }) })
const panel = (transportToCity: TransportToCity | "unavailable", readId: string) => (
  <BookingTravelPanel bookingId={ID} bookingDate="2026-12-12" artistId="artist-a" artistName="DJ Moon"
    legs={[]} travelProfile={null} transportToCity={transportToCity} today="2026-11-21" readId={readId} />
)
afterEach(() => { cleanup(); vi.resetAllMocks() })

it.each(["not_needed", "promoter"] as const)("a failed save rolls back to artist and a successful Retry reconciles to the stored %s", async (colleagueChoice) => {
  let persisted: TransportToCity = "promoter"
  m.write.mockImplementationOnce(async (_id: string, value: TransportToCity) => {
    persisted = value
    return { success: true }
  }).mockResolvedValueOnce({ success: false, error: saveError })
  m.read.mockImplementation(async () => ({ legs: [], stays: [], transportToCity: persisted }))
  const view = render(panel(persisted, "first-read"))
  m.refresh.mockImplementationOnce(() => { view.rerender(panel("unavailable", "failed-refresh")) })
  expect(select().value).toBe("promoter")
  await change("artist")
  expect(screen.getByText("Saved.")).toBeTruthy()
  expect(screen.getByRole("button", { name: retryName })).toBeTruthy()
  expect(persisted).toBe("artist")
  expect(select().value).toBe("artist")

  await change("not_needed")
  expect(screen.getByText(saveError)).toBeTruthy()
  expect(screen.queryByText("Saved.")).toBeNull()
  expect(select().value).toBe("artist")
  expect(persisted).toBe("artist")
  expect(m.write.mock.calls).toEqual([[ID, "artist"], [ID, "not_needed"]])

  // A colleague writes the authoritative value before the member clicks the section-only Retry.
  persisted = colleagueChoice
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: retryName })) })
  await waitFor(() => expect(screen.queryByRole("button", { name: retryName })).toBeNull())
  expect(m.read.mock.calls).toEqual([[ID]])
  await expect(m.read.mock.results[0].value).resolves.toEqual({ legs: [], stays: [], transportToCity: colleagueChoice })
  expect(m.refresh).toHaveBeenCalledTimes(1)
  expect(m.write).toHaveBeenCalledTimes(2)
  expect(select().value).toBe(colleagueChoice)
})
