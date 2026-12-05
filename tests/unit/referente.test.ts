import { expect, it } from "vitest"
import {
  allowedReferenteChoices,
  canAssignAnyone,
  isBookingReferenteLocked,
  matchesArtistReferenteFilter,
  matchesBookingReferenteFilter,
  parseReferenteFilter,
  referenteErrorMessage,
  referenteLabel,
  REFERENTE_COPY,
  type ReferenteContext,
} from "@/lib/referente"
import { BOOKING_STATUSES } from "@/lib/booking-status"

const ME = "me"
const member: ReferenteContext = { currentUserId: ME, canAssignAnyone: false, members: [{ userId: ME, displayName: "Mo" }, { userId: "b", displayName: "Bea" }, { userId: "c", displayName: null }] }
const admin: ReferenteContext = { ...member, canAssignAnyone: true }

it("only active master and admin use the administrative path", () => {
  expect(["master", "admin", "member", "pending", "", null, undefined].map(canAssignAnyone)).toEqual([true, true, false, false, false, false, false])
})

it("member choices: self into an empty slot, remove self, nothing on another member's slot", () => {
  expect(allowedReferenteChoices(null, member)).toEqual([ME])
  expect(allowedReferenteChoices(ME, member)).toEqual([null])
  expect(allowedReferenteChoices("b", member)).toEqual([])
})

it("admin choices: any active member or none, never the current value", () => {
  expect(allowedReferenteChoices("b", admin)).toEqual([null, ME, "c"])
  expect(allowedReferenteChoices(null, admin)).toEqual([ME, "b", "c"])
})

it("labels: to assign, you, the name, an unnamed member, a former member, or an honest unknown", () => {
  expect(referenteLabel(null, member)).toBe("To assign")
  expect(referenteLabel(ME, member)).toBe("You")
  expect(referenteLabel("b", member)).toBe("Bea")
  expect(referenteLabel("c", member)).toBe("Unnamed member")
  // Kept on a completed/cancelled booking after the member was deactivated.
  expect(referenteLabel("zzz", member)).toBe("Former member")
  expect(referenteLabel("b", null)).toBe("Assigned")
})

it("completed and cancelled bookings are locked; every other status is not", () => {
  expect(BOOKING_STATUSES.filter(isBookingReferenteLocked)).toEqual(["cancelled", "completed"])
})

it("filters: mine, to assign (artists), to assign (open bookings only)", () => {
  expect(parseReferenteFilter("mine")).toBe("mine")
  expect(parseReferenteFilter("unassigned")).toBe("unassigned")
  expect(parseReferenteFilter(["mine"])).toBe("all")
  expect(parseReferenteFilter("x")).toBe("all")
  expect(matchesArtistReferenteFilter({ referente_user_id: ME }, "mine", ME)).toBe(true)
  expect(matchesArtistReferenteFilter({ referente_user_id: "b" }, "mine", ME)).toBe(false)
  expect(matchesArtistReferenteFilter({ referente_user_id: ME }, "mine", null)).toBe(false)
  expect(matchesArtistReferenteFilter({ referente_user_id: null }, "unassigned", ME)).toBe(true)
  const open = BOOKING_STATUSES.filter((status) => matchesBookingReferenteFilter({ referente_user_id: null, status }, "unassigned", ME))
  expect(open).toEqual(["in_progress", "hold", "option", "confirmed"])
  expect(matchesBookingReferenteFilter({ referente_user_id: ME, status: "completed" }, "mine", ME)).toBe(true)
  expect(matchesBookingReferenteFilter({ referente_user_id: "b", status: "completed" }, "all", ME)).toBe(true)
})

it("SQLSTATEs map to fixed copy", () => {
  expect(["BB022", "BB023", "BB024", "BB025", "BB026", undefined].map(referenteErrorMessage)).toEqual([
    REFERENTE_COPY.notAssignable, REFERENTE_COPY.slotTaken, REFERENTE_COPY.notAllowed, REFERENTE_COPY.bookingLocked, null, null,
  ])
})
