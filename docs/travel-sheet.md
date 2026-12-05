# Travel sheet (F22 slice 1)

Printable travel sheet per booking, from the RADAR travel sheet template (Simone, 2026-12-05). App only: no migration, SQL, RLS, grant, dependency or storage.

## Authority

- Product scope: Simone, 2026-12-05.
- Data exposure: decision register `BOOKING-P4-TRAVEL-SHEET`. Simone amended the staging decision `BOOKING-P4-TRAVEL` point (4) for this one surface (option B of request `ARCH-20261205-travel-sheet-print` r01). Alberto approved the slice for staging by Telegram on 2026-12-05 10:51 ("approva per staging, in caso rivede lui dopo"), as relayed by Simone. Production review remains his.
- Allowed: legs, stays, travellers and driver contact on an in-app sheet that active members print from the browser.
- Not allowed: storage, a link or email of the sheet; notes of any kind, fee, commission, payments, allergies, special diet, special needs, travel documents or document data, date of birth.

## Surface

- "Travel sheet" link in the booking editor header opens `/dashboard/bookings/[id]/travel-sheet`.
- "Print / Save as PDF" calls `window.print()`. There is no server PDF and nothing is stored. Print CSS: A4 page, 12 mm margins; the dashboard sidebar, header, back link and button are hidden in print.
- Same audience as the booking detail: session user, selected workspace, active membership (`getCurrentWorkspaceId`), RLS unchanged.
- Server-side read `getTravelSheetSource` (`lib/actions/travel-sheet.ts`), explicit columns per table:
  - `bookings`: `id,artist_id,promoter_id,date,start_time,duration_minutes,status,venue_name,venue_address,contact_name_main,contact_phone_main`
  - `artists`: `id,stage_name,name,surname,phone,dj_equipment,sound_system`
  - `promoters`: `id,name,phone`; `events`: `id,title`; `workspaces`: `id,name`
  - legs and stays through `getBookingTravelSheet` in `lib/actions/booking-travel.ts` (the only module that reads those tables), without `notes`.
- The page renders on the server; only the print button is a client component, so no sheet data is sent as client props.
- Errors: booking not in the workspace → 404. Any failed read → "The travel sheet could not be loaded. Reload to try again." and no print button, never a partial sheet. Logs carry the SQLSTATE only.

## Field map

Dates `DD/MM/YYYY`, times 24h `HH:MM`. "—" means no data. **Slice 2** rows always print "—" until the request "ARCH travel sheet" (slice 2) decides where that data lives.

Header: `TRAVEL SHEET`, then `<stage name> • <linked event title, else "artist @ venue"> • <show date>`. A booking with any status other than `confirmed` shows `Not confirmed (<status label>)`, including `completed` (literal rule; see open questions).

| Section | Row | Source |
|---|---|---|
| PROMOTER | Name, Phone | Booking directory promoter `name`, `phone`; without a promoter: booking `contact_name_main`, `contact_phone_main` |
| HOTEL (one block per stay; one empty block when none) | Hotel | stay `name` |
| | Address | stay `address` |
| | Nights | `check_out_on − check_in_on` with both dates, e.g. `2 (05/12/2026 – 07/12/2026)` |
| | Booking code | stay `confirmation_ref` |
| | Phone, Web, Booking name, Early check-in, Late check-out, Breakfast, Dinner, Room credit | Slice 2 |
| | Driver airport → hotel, Driver contact | `driver_name`, `driver_phone` of the arrival leg (last `inbound` leg in schedule order) |
| CLUB | Venue, Address | booking `venue_name`, `venue_address` |
| | Venue contact | booking `contact_name_main` · `contact_phone_main` |
| | Web, Doors open, Doors close, Capacity, Stage, Driver hotel → club | Slice 2 |
| PERFORMANCE | Set time | booking `start_time` |
| | End | `start_time + duration_minutes`, `(next day)` past midnight |
| | Tech rider | artist `dj_equipment`, `sound_system` |
| | Billing, Other acts, Hospitality, Visuals | Slice 2 |
| TRAVEL | One row per leg | direction, mode, carrier, reference, depart place · date · time [zone label], arrive place · date · time [zone label] |
| | Touring party | distinct `travellers` texts of all legs |
| | Distances | Slice 2 |
| EMERGENCY CONTACTS | Emergency contacts | Slice 2 |
| ARTIST CONTACT | Artist | artist `name surname` (stage name when no name) |
| | Phone | artist `phone` |
| | Tour manager, Manager | Slice 2 |

Footer: `<workspace name> • <print date>` (server day in the configured calendar zone).

## Tests

- `tests/unit/travel-sheet.test.ts`: field map, "—" rows, next-day end, nights, date format, promoter fallback, status notice, one block per stay, arrival driver, exclusions even if a wider row reaches the mapper.
- `tests/unit/travel-sheet-actions.test.ts`: exact columns per table, workspace scoping, no forbidden columns, extra provider columns dropped, null when not found, fixed-copy rejection per failed read without logging row values, session required.
- `tests/component/travel-sheet.test.tsx`: section order, notice, print button calls `window.print`, error state without print button, 404.
- `tests/unit/bookings-read-projection.test.ts`: the sheet's bookings read is pinned to its exact columns (it names the main contact, like the detail read).

## Open questions

- `completed` bookings show "Not confirmed (Completed)" under the literal rule; should they count as confirmed?
- Slice 2 rows: source and exposure go to the separate ARCH travel sheet request.
