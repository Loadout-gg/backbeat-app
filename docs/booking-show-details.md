# Booking show details (migration 012)

Status: candidate. Migration 012 is **not applied anywhere**. Alberto approves the exact bytes, the staging target and the order, and applies it. **Do not merge this PR before 012 is applied on staging**: the artist read (`ARTIST_COLUMNS`) already selects the six team-contact columns, as the repository's static contract requires for every artist column, so every artist page would fail on a database without 012. No other app code reads the new columns yet.

Authority: Alberto's Telegram decisions of 2026-12-05, points 3 (travel sheet option A1) and 6 (F6): [record](agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md). Product needs: Simone (BACKLOG F6; travel-sheet answers QS1–QS4, QS8, QS9 of 2026-12-05).

## What 012 adds

All columns are nullable, with no default and no backfill.

| Table | Columns | Rule |
|---|---|---|
| `bookings` (F6) | `contact_name_secondary`, `contact_phone_secondary`, `contact_email_secondary`, `event_type`, `expected_audience` | text with length CHECK (200/100/254/200); audience integer 0–10,000,000 |
| `bookings` (line-up) | `lineup_open`, `other_acts`, `lineup_close`, `billing` | text (200/2000/200/200). `other_acts` is the travel sheet's "Other acts": one place for the line-up, not two. `billing` = position on the line-up/poster |
| `bookings` (venue and show) | `venue_web`, `doors_open`, `doors_close`, `capacity`, `stage`, `visuals`, `hospitality`, `distance_airport_hotel`, `distance_hotel_club`, `emergency_contacts` | doors as local `time` (no zone conversion, 009 convention); capacity integer 0–10,000,000; distances free text; others text with length CHECK |
| `booking_stays` | `phone`, `web`, `booking_name`, `early_check_in`, `late_check_out`, `breakfast_by`, `dinner_by`, `room_credit` | early/late as local `time`; meals in `promoter` / `artist` / `not_needed`; room credit free text |
| `artists` | `tour_manager_name/phone/email`, `manager_name/phone/email` | text with length CHECK (200/100/254) |

`capacity` (the venue) and `expected_audience` (this show) are different facts and are stored separately.

## Access

- No RLS policy, trigger or function changes. Every active workspace member reads and writes these fields exactly as the existing fields of the same row; other workspaces see nothing.
- One grant: column-scoped `UPDATE` on the eight new `booking_stays` columns to `authenticated`, because 009 grants stay updates column by column. Without it the new stay fields could be inserted but not edited.
- `bookings` and `artists` keep their 001 table-level grants; nothing is added there.

## Sensitive data and retention (explicit, open for Alberto)

Third-party personal data: `emergency_contacts`, the secondary contact, `booking_name`, tour manager and manager contacts. App rule for the next slice: booking and stay fields use explicit projections only, never list, selector, dashboard, CSV or log reads, like legs and stays. Artist team contacts are read with the artist profile columns, like the artist's own phone and email, and are not added to the artist CSV export.

Retention proposed by this candidate, none inherited from another feature:

- Booking and stay fields live and are deleted with their booking (stays cascade). They have **no own duration**. When the trash (#49, 30 days) exists they follow the booking.
- Artist team contacts live and are deleted with the artist row. No own duration.
- No copy is kept after deletion; no audit table is added.
- Whether these contacts need a shorter, separate duration is **open for Alberto**.

## Order

After 001–010. Independent of 011 (no shared object); either order works. Apply 012 **before** deploying an app version that reads or writes the columns. Re-running 009 after 012 is refused by 009's own column-count guard; that is expected.

## Apply, verify, roll back

```sh
# Alberto only. Target is explicit; production is not an allowed target.
psql ... -f ops/supabase/booking-show-details/preflight.sql
psql ... -c "SET backbeat.booking_show_details_target = 'hosted:hupkygptbvnzrihrlcxv'" -f migrations/012_booking_show_details.sql
psql ... -f ops/supabase/booking-show-details/postflight.sql
```

Expected values are in the header of each script. Rollback (`ops/supabase/booking-show-details/rollback.sql`) is non-destructive: it revokes the stay column grant and keeps every column and value. Redeploy the app version that does not use the columns first.

## Verification

- `tests/sql/booking-show-details.sql`: guards (no target, wrong marker, repeat), nullable columns, old values kept, policies unchanged, member writes, tenant isolation, CHECKs, rollback. Run on a throwaway local cluster with `tests/sql/run-local.sh booking-show-details`. The auth schema is a stub: a pass is not proof of hosted behaviour.
- `tests/unit/booking-show-details-migration.test.ts`: static source contracts.
- Not verified: hosted staging (not applied), multi-member workspace.

## Not in this candidate

Editor fields, travel-sheet rows, validation and server actions for the new columns; the shareable link (B3); document data on the PDF (C1). They follow after 012 is applied on staging.

## App slice (`feat/booking-show-details-app`, stacked on the candidate)

Merge only after 012 is applied on staging: the artist read, the stay reads and writes and the travel-sheet read name the new columns, so the pages fail closed without them. No migration, grant, policy or role changes in the slice.

- Definitions: `lib/booking-show-details.ts` lists the 19 booking columns once (label, kind, limit); `updateBookingSchema` builds its keys from it, so the schema stays the write allowlist of `updateBooking`.
- Editor (Performance tab): the fields drawn disabled since F6 are now saved, plus venue website, stage, capacity, doors, billing, distances, visuals, hospitality and emergency contacts. Line-up is three fields (opening act, other acts, closing act); the "Add artist" button is gone. A field is sent only when edited; counts must be whole numbers 0 to 10,000,000, times `HH:MM`.
- Accommodation: the stay form and card carry booking name, phone, website, early check-in, late check-out, breakfast, dinner (Promoter / Artist / Not needed) and room credit. Stay writes stay full replacements.
- Artist edit: "Team contacts" (tour manager and manager name, phone, email), update only and sent only when edited. Write contract: `updateArtistSchema` in `lib/artist-validation.ts`.
- Travel sheet: field map in [travel sheet](travel-sheet.md). Same audience as before (active members of the workspace); the pinned bookings read in `tests/unit/bookings-read-projection.test.ts` grew by the printed columns. Emails, event type and expected audience are not printed.
- Tests: `tests/unit/bookings.test.ts`, `tests/component/booking-save.test.tsx`, `tests/unit/booking-travel-validation.test.ts`, `tests/unit/artist-validation.test.ts`, `tests/unit/travel-sheet.test.ts`, `tests/unit/travel-sheet-actions.test.ts`. Not verified: any hosted environment, integration and e2e suites.

## Artist contacts tab (`fix/ux-batch-1`, Simone 2026-12-31)

The booking detail page shows the artist's six team-contact columns read-only (BACKLOG F6). `getBookingArtistContacts` takes the booking id, finds the booking in the selected workspace, then reads those columns of its artist in the same workspace. Audience unchanged: active members of the workspace, who already read them on the artist profile. Not read by lists, selectors, dashboard or CSV; only the SQLSTATE is logged. A failed read is shown as unavailable, never as "none saved". Changes are made on Edit artist. Contacts stored per booking with a role are not included: they need a schema decision from Alberto.
