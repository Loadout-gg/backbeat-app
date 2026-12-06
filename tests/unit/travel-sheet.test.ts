import { describe, expect, it } from "vitest"
import {
  EMPTY, EMPTY_SHEET_BOOKING_DETAILS, buildTravelSheet, formatNights, formatSetEnd, formatSheetDate, formatSheetTime, type TravelSheetSource,
} from "@/lib/travel-sheet"

const FORBIDDEN = ["NOTE-SECRET", "FEE-SECRET", "ALLERGY-SECRET", "DIET-SECRET", "NEEDS-SECRET", "PASSPORT-SECRET", "1990-01-01"]

const NO_STAY_DETAILS = { phone: null, web: null, booking_name: null, early_check_in: null, late_check_out: null, breakfast_by: null, dinner_by: null, room_credit: null }

function source(overrides: Partial<TravelSheetSource> = {}): TravelSheetSource {
  return {
    booking: {
      id: "b1", date: "2026-12-05", start_time: "23:30:00", duration_minutes: 120, status: "confirmed",
      venue_name: "Club Nova", venue_address: "Via Roma 1, Milano",
      contact_name_main: "Luca Main", contact_phone_main: "+39 333 0001",
      ...EMPTY_SHEET_BOOKING_DETAILS,
    },
    artist: {
      stage_name: "DJ TEST Claude", name: "Claude", surname: "Tester", phone: "+39 333 0002",
      dj_equipment: "2x CDJ-3000, DJM-V10", sound_system: "Booth monitors L/R",
      tour_manager_name: null, tour_manager_phone: null, manager_name: null, manager_phone: null,
    },
    promoter: { name: "Promo Srl Contact", phone: "+39 333 0003" },
    eventTitle: null,
    workspaceName: "Backbeat Agency",
    legs: [
      {
        id: "l1", direction: "inbound", mode: "Flight", carrier: "ITA", reference: "AZ123",
        depart_place: "Rome FCO", depart_date: "2026-12-05", depart_time: "10:00:00", depart_zone: null,
        arrive_place: "Milan LIN", arrive_date: "2026-12-05", arrive_time: "11:10:00", arrive_zone: "CET",
        travellers: "Claude Tester, Tour Buddy", driver_name: "Marco Driver", driver_phone: "+39 333 0004",
      },
      {
        id: "l2", direction: "outbound", mode: "Train", carrier: null, reference: null,
        depart_place: "Milano Centrale", depart_date: "2026-12-06", depart_time: "12:00", depart_zone: null,
        arrive_place: null, arrive_date: null, arrive_time: null, arrive_zone: null,
        travellers: "Claude Tester, Tour Buddy", driver_name: "Outbound Driver", driver_phone: "+39 333 0005",
      },
    ],
    stays: [{ id: "s1", name: "Hotel Moon", address: "Corso Como 2", check_in_on: "2026-12-05", check_out_on: "2026-12-07", confirmation_ref: "HM-777", ...NO_STAY_DETAILS }],
    ...overrides,
  }
}

const rows = (sheet: ReturnType<typeof buildTravelSheet>, section: "promoter" | "hotel" | "club" | "performance" | "emergency" | "artistContact", block = 0) =>
  Object.fromEntries(sheet[section].blocks[block].rows.map(row => [row.label, row.value]))

describe("travel sheet formatting", () => {
  it("prints dates as DD/MM/YYYY and times as 24h HH:MM", () => {
    expect(formatSheetDate("2026-12-05")).toBe("05/12/2026")
    expect(formatSheetDate(null)).toBe(EMPTY)
    expect(formatSheetTime("09:05:00")).toBe("09:05")
    expect(formatSheetTime(null)).toBe(EMPTY)
  })

  it("computes the set end with (next day) past midnight", () => {
    expect(formatSetEnd("21:00", 90)).toBe("22:30")
    expect(formatSetEnd("23:30:00", 120)).toBe("01:30 (next day)")
    expect(formatSetEnd("23:00", 60)).toBe("00:00 (next day)")
    expect(formatSetEnd("22:00", null)).toBe(EMPTY)
    expect(formatSetEnd(null, 60)).toBe(EMPTY)
  })

  it("counts nights from check-in and check-out", () => {
    expect(formatNights("2026-12-05", "2026-12-07")).toBe("2 (05/12/2026 – 07/12/2026)")
    expect(formatNights("2026-12-05", "2026-12-05")).toBe("0 (05/12/2026 – 05/12/2026)")
    expect(formatNights("2026-12-05", null)).toBe(EMPTY)
  })
})

describe("travel sheet field map", () => {
  it("builds header, sections and footer in the specified order and content", () => {
    const sheet = buildTravelSheet(source(), "2026-12-04")
    expect(sheet.title).toBe("TRAVEL SHEET")
    expect(sheet.subtitle).toBe("DJ TEST Claude • DJ TEST Claude @ Club Nova • 05/12/2026")
    expect(sheet.statusNotice).toBeNull()
    expect([sheet.promoter, sheet.hotel, sheet.club, sheet.performance, sheet.travel, sheet.emergency, sheet.artistContact].map(s => s.title))
      .toEqual(["PROMOTER", "HOTEL", "CLUB", "PERFORMANCE", "TRAVEL", "EMERGENCY CONTACTS", "ARTIST CONTACT"])
    expect(rows(sheet, "promoter")).toEqual({ Name: "Promo Srl Contact", Phone: "+39 333 0003" })
    expect(rows(sheet, "hotel")).toEqual({
      Hotel: "Hotel Moon", Address: "Corso Como 2", Nights: "2 (05/12/2026 – 07/12/2026)", "Booking code": "HM-777",
      "Booking name": EMPTY, Phone: EMPTY, Web: EMPTY, "Early check-in": EMPTY, "Late check-out": EMPTY,
      Breakfast: EMPTY, Dinner: EMPTY, "Room credit": EMPTY,
      "Driver airport → hotel": "Marco Driver", "Driver contact": "+39 333 0004",
    })
    expect(rows(sheet, "club")).toEqual({
      Venue: "Club Nova", Address: "Via Roma 1, Milano", "Venue contact": "Luca Main · +39 333 0001",
      "Second contact": EMPTY, Web: EMPTY, "Doors open": EMPTY, "Doors close": EMPTY, Capacity: EMPTY, Stage: EMPTY, "Driver hotel → club": EMPTY,
    })
    expect(rows(sheet, "performance")).toEqual({
      "Set time": "23:30", End: "01:30 (next day)",
      "Tech rider": "DJ equipment: 2x CDJ-3000, DJM-V10\nSound system: Booth monitors L/R",
      Billing: EMPTY, "Opening act": EMPTY, "Other acts": EMPTY, "Closing act": EMPTY, Hospitality: EMPTY, Visuals: EMPTY,
    })
    expect(sheet.travel.legs).toEqual([
      { key: "l1", direction: "Inbound", mode: "Flight", carrier: "ITA", reference: "AZ123",
        depart: "Rome FCO · 05/12/2026 · 10:00", arrive: "Milan LIN · 05/12/2026 · 11:10 CET" },
      { key: "l2", direction: "Outbound", mode: "Train", carrier: EMPTY, reference: EMPTY,
        depart: "Milano Centrale · 06/12/2026 · 12:00", arrive: EMPTY },
    ])
    expect(sheet.travel.rows).toEqual([
      { label: "Touring party", value: "Claude Tester, Tour Buddy" },
      { label: "Distance airport → hotel", value: EMPTY },
      { label: "Distance hotel → club", value: EMPTY },
    ])
    expect(rows(sheet, "emergency")).toEqual({ "Emergency contacts": EMPTY })
    expect(rows(sheet, "artistContact")).toEqual({ Artist: "Claude Tester", Phone: "+39 333 0002", "Tour manager": EMPTY, Manager: EMPTY })
    expect(sheet.footer).toBe("Backbeat Agency • 04/12/2026")
    // Each row is printed once per block (a label/value map above would hide a repeated row).
    for (const section of [sheet.promoter, sheet.hotel, sheet.club, sheet.performance, sheet.emergency, sheet.artistContact]) {
      for (const block of section.blocks) {
        const labels = block.rows.map(row => row.label)
        expect(new Set(labels).size, `${section.title}: ${labels.join(", ")}`).toBe(labels.length)
      }
    }
    expect(sheet.hotel.blocks[0].rows).toHaveLength(14)
  })

  it("uses the linked event title when there is one", () => {
    expect(buildTravelSheet(source({ eventTitle: "Nova Night" }), "2026-12-04").subtitle).toBe("DJ TEST Claude • Nova Night • 05/12/2026")
  })

  it("falls back to the booking main contact when no promoter is set", () => {
    expect(rows(buildTravelSheet(source({ promoter: null }), "2026-12-04"), "promoter")).toEqual({ Name: "Luca Main", Phone: "+39 333 0001" })
  })

  it("shows a visible notice for any booking that is not confirmed or completed", () => {
    for (const [status, label] of [["in_progress", "In progress"], ["hold", "Hold"], ["option", "Option"], ["cancelled", "Cancelled"]] as const) {
      const base = source()
      expect(buildTravelSheet({ ...base, booking: { ...base.booking, status } }, "2026-12-04").statusNotice).toBe(`Not confirmed (${label})`)
    }
  })

  it("treats a completed booking like a confirmed one: no notice", () => {
    for (const status of ["confirmed", "completed"] as const) {
      const base = source()
      expect(buildTravelSheet({ ...base, booking: { ...base.booking, status } }, "2026-12-04").statusNotice).toBeNull()
    }
  })

  it("prints the migration 012 show details, stay details and team contacts", () => {
    const base = source()
    const sheet = buildTravelSheet({
      ...base,
      booking: {
        ...base.booking, contact_name_secondary: "Sara Second", contact_phone_secondary: "+39 333 0009",
        venue_web: "https://club.example.test", doors_open: "23:00:00", doors_close: "05:00", capacity: 800, stage: "Main room",
        billing: "Headliner", lineup_open: "Opener One", other_acts: "Act A\nAct B", lineup_close: "Closer Two",
        hospitality: "Rider as agreed", visuals: "LED wall", distance_airport_hotel: "25 min", distance_hotel_club: "10 min",
        emergency_contacts: "Security desk +39 333 0010",
      },
      artist: base.artist && { ...base.artist, tour_manager_name: "Tina TM", tour_manager_phone: "+39 333 0011", manager_name: "Mario Manager", manager_phone: null },
      stays: [{ ...base.stays[0], phone: "+39 02 0001", web: "hotel.example.test", booking_name: "Tester C.", early_check_in: "11:00:00", late_check_out: "15:00", breakfast_by: "promoter", dinner_by: "not_needed", room_credit: "50 EUR" }],
    }, "2026-12-04")
    expect(rows(sheet, "club")).toMatchObject({
      "Second contact": "Sara Second · +39 333 0009", Web: "https://club.example.test", "Doors open": "23:00", "Doors close": "05:00",
      Capacity: "800", Stage: "Main room",
    })
    expect(rows(sheet, "performance")).toMatchObject({
      Billing: "Headliner", "Opening act": "Opener One", "Other acts": "Act A\nAct B", "Closing act": "Closer Two",
      Hospitality: "Rider as agreed", Visuals: "LED wall",
    })
    expect(rows(sheet, "hotel")).toMatchObject({
      "Booking name": "Tester C.", Phone: "+39 02 0001", Web: "hotel.example.test", "Early check-in": "11:00", "Late check-out": "15:00",
      Breakfast: "Promoter", Dinner: "Not needed", "Room credit": "50 EUR",
    })
    expect(sheet.travel.rows.slice(1)).toEqual([
      { label: "Distance airport → hotel", value: "25 min" }, { label: "Distance hotel → club", value: "10 min" },
    ])
    expect(rows(sheet, "emergency")).toEqual({ "Emergency contacts": "Security desk +39 333 0010" })
    expect(rows(sheet, "artistContact")).toMatchObject({ "Tour manager": "Tina TM · +39 333 0011", Manager: "Mario Manager" })
  })

  it("prints one hotel block per stay", () => {
    const base = source()
    const sheet = buildTravelSheet({ ...base, stays: [...base.stays, { id: "s2", name: "Hotel Sun", address: null, check_in_on: null, check_out_on: null, confirmation_ref: null, ...NO_STAY_DETAILS }] }, "2026-12-04")
    expect(sheet.hotel.blocks.map(block => block.key)).toEqual(["s1", "s2"])
    expect(rows(sheet, "hotel", 1)).toMatchObject({ Hotel: "Hotel Sun", Address: EMPTY, Nights: EMPTY, "Booking code": EMPTY })
  })

  it("prints — everywhere when there is no data", () => {
    const sheet = buildTravelSheet({
      booking: {
        id: "b1", date: "2026-12-05", start_time: null, duration_minutes: null, status: "confirmed",
        venue_name: null, venue_address: null, contact_name_main: null, contact_phone_main: null,
        ...EMPTY_SHEET_BOOKING_DETAILS,
      },
      artist: null, promoter: null, eventTitle: null, workspaceName: null, legs: [], stays: [],
    }, "2026-12-04")
    expect(sheet.subtitle).toBe(`${EMPTY} • Unknown artist • 05/12/2026`)
    expect(sheet.hotel.blocks).toHaveLength(1)
    const values = [sheet.promoter, sheet.hotel, sheet.club, sheet.performance, sheet.emergency, sheet.artistContact]
      .flatMap(section => section.blocks.flatMap(block => block.rows.map(row => row.value)))
    expect(new Set(values)).toEqual(new Set([EMPTY]))
    expect(sheet.travel.legs).toEqual([])
    expect(sheet.travel.rows.map(row => row.value)).toEqual([EMPTY, EMPTY, EMPTY])
    expect(sheet.footer).toBe(`${EMPTY} • 04/12/2026`)
  })

  it("takes the airport driver from the last inbound leg only", () => {
    const base = source()
    const sheet = buildTravelSheet({ ...base, legs: base.legs.filter(leg => leg.direction !== "inbound") }, "2026-12-04")
    expect(rows(sheet, "hotel")).toMatchObject({ "Driver airport → hotel": EMPTY, "Driver contact": EMPTY })
  })

  it("never prints fields outside the sheet map, even if a wider row reaches the mapper", () => {
    const base = source()
    const wide = {
      ...base,
      booking: { ...base.booking, notes: "NOTE-SECRET", fee_amount_minor: "FEE-SECRET", tax_note: "FEE-SECRET", contact_email_main: "NOTE-SECRET" },
      artist: { ...base.artist!, notes: "NOTE-SECRET", allergies: "ALLERGY-SECRET", special_diet: "DIET-SECRET", special_needs: "NEEDS-SECRET", date_of_birth: "1990-01-01", fee: "FEE-SECRET" },
      legs: base.legs.map(leg => ({ ...leg, notes: "NOTE-SECRET" })),
      stays: base.stays.map(stay => ({ ...stay, notes: "NOTE-SECRET" })),
      documents: [{ number: "PASSPORT-SECRET" }],
    } as unknown as TravelSheetSource
    const printed = JSON.stringify(buildTravelSheet(wide, "2026-12-04"))
    for (const secret of FORBIDDEN) expect(printed).not.toContain(secret)
  })
})
