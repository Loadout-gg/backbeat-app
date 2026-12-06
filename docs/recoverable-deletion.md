# Recoverable deletion: trash for promoters, bookings and standalone events

Status: **technical candidate (phase B of the plan in [#49](https://github.com/Loadout-gg/backbeat-app/issues/49))**. Nothing is applied and no app code uses it yet. Alberto verifies the exact bytes, assigns the migration name and order, and applies it (plan B09). Phase C (app code) starts after that.

Authority: Alberto, Telegram 2026-12-05 point 5 ([record](agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md)): 30 days per PDR for promoters, bookings and standalone events; blocks stay on completed bookings, events created from a booking and records with payments; the 90-day proposal is dropped; the 12 months of travel documents stay separate. Product rules: Simone, PDR v0.1 and his comment on #49 of 2026-12-02.

## Decided matrix

| Record | Trash allowed when | Never in the trash | Window |
|---|---|---|---|
| Promoter | No booking and no event references it (any status, trashed ones included) | Promoter with links: archive is a later, separate phase | 30 days |
| Booking | Status `in_progress`, `hold`, `option`, `confirmed` or `cancelled`, no event, no payment row of any kind | `completed`; has an event; has any payment (voided and corrected included) | 30 days |
| Event | Standalone (`booking_id` is null) | Created from a booking | 30 days |

Not in scope: artists, travel documents (their own 12 months), payments (`Void` / `Correct` stay), members, workspaces, archive of artists and promoters with history.

## Model (SQL: `ops/supabase/recoverable-deletion/proposal.sql`)

The row stays in its own table with the same id and relations. Retention state is separate from the commercial status: there is no `trashed` value in `bookings.status` or `events.status`.

| Column (on `promoters`, `bookings`, `events`) | Meaning |
|---|---|
| `trashed_at timestamptz` | Database instant of the move. NULL = operational row |
| `trashed_by uuid` | `auth.uid()` of the member who moved it. No foreign key: removing a user neither fails nor erases the actor |
| `restore_until timestamptz` | Cutoff, stored once per episode: `trashed_at` + 720 hours (30 periods of 24 h, UTC database clock) |
| `trash_generation bigint` | +1 on every move and restore |

`recoverable_deletion_log` (append-only for members: `SELECT` only, active members of the workspace): `kind`, `record_id`, `action` (`trashed` / `restored` / `purged`), `actor_id`, `generation`, `restore_until`, `at`. It holds ids and instants, never the record's content.

### Operations

| Function | Who | Answers |
|---|---|---|
| `backbeat_trash_move(workspace, kind, id)` | Active member (`authenticated`) | `trashed`; `already_trashed` (nothing changes, same cutoff); `blocked_linked`, `blocked_completed`, `blocked_status`, `blocked_event`, `blocked_payments`, `blocked_from_booking`; error `BB030` for unknown record, other workspace, non-member or unknown kind |
| `backbeat_trash_restore(workspace, kind, id)` | Active member | `restored`; `already_active`; error `BB032` at or after the cutoff; `BB030` as above |
| `backbeat_trash_purge(limit)` | **No API role.** Operator only | Per kind: rows purged and rows skipped |

`kind` is `promoter`, `booking` or `event`. The actor is always `auth.uid()`, never a parameter. Restore returns the same row: same id, no status change, no notification, no conversion, no payment.

### Protection in the database

- **No hard delete for members**: `DELETE` on `promoters`, `bookings`, `events` is revoked from `authenticated`. The missing button is not the control.
- **`BB031`**: a row in the trash cannot be written by anyone at statement level (including existing SECURITY DEFINER paths such as the booking status transition), and an API role can never write the four retention columns.
- **Artist cascade**: deleting an artist is refused (`BB031`) while one of its bookings is in the trash, so the 001 cascade cannot remove a trashed booking before its cutoff. Removing the whole workspace still cascades.
- **Deadline clock**: restore compares the stored cutoff with the database clock read after the row lock, so a restore that waited past the cutoff is refused.
- **`BB033`**: nothing is attached to, changed under or removed from a row in the trash: promoter on a booking or event, event created from a booking, payment, travel leg, stay.
- **Races**: move takes the row lock; a link in flight takes a key-share lock on the same row, so either the move sees the link (blocked) or the link sees the trash (refused). Restore and purge take the same row lock and compare the same stored cutoff: exactly one wins.
- **RLS policies are unchanged.** A row in the trash stays readable by the active members of its workspace (the trash view needs it). Hiding it from operational screens is the app's job, reader by reader (below), not a blanket `trashed_at IS NULL` in RLS, which would break history and detail pages (plan, section 3 point 5).
- SECURITY DEFINER is used for the two member entry points and the purge only, each with a narrow job and a membership check, as the 009 archive / restore functions do. For Alberto's review.

## Reader inventory (phase C must handle each one)

| Reader | Purpose | In phase C |
|---|---|---|
| `listPromoterDirectory`, `listPromoters` (pickers) | Operational | Exclude trashed |
| `getPromoter` | Detail | Show, read-only, with "Recoverable until" and Restore |
| `getDashboardStats` (events and promoters counts) | Operational counts | Exclude trashed |
| `getBookings` (lists, calendar, hold rank, same-day counts) | Operational | Exclude trashed |
| `getBooking`, `getBookingTravel`, `getTravelSheetSource` | Detail of one booking | Show read-only in the trash view; no travel sheet for a trashed booking |
| `updateBooking`, `updateBookingStatus`, `updateBookingTransportToCity`, `createBookingPayment`, `createEventFromBooking` | Writes | Refused by the database (`BB031` / `BB033`); map to fixed copy |
| `listEvents`, `listEventsInProgress` | Operational | Exclude trashed |
| `getEvent`, `readLinkedEvent`, `getEventBookingStatus` | Detail / link | Show read-only when trashed; a linked event is never trashed |
| `deletePromoter`, `deleteBooking`, `deleteEvent` | Delete | Replaced by `backbeat_trash_move`; block answers map to copy |
| New: trash list per entity | Recovery | `trashed_at IS NOT NULL`, ordered by `restore_until` |

Artist CSV export and artist directory do not read these tables.

## UX copy for phase C (from the plan)

`Move to trash` · `Restore` · `Recoverable until {date}` (shown in the user's time zone from the stored cutoff, never recomputed) · `This record is linked to existing activity. Archive it instead.` · `This booking has an event or payment history and cannot be moved to trash.` · existing `A completed booking is kept as history and cannot be deleted.` One `Trash` view inside each entity area. No `Delete permanently` for members. No reason prompt.

## Open for Alberto

1. **How and when the purge runs** (plan B10). `backbeat_trash_purge` exists and is tested, but nothing calls it and no cron or runner is created. Options: (a) Alberto runs it by hand on a schedule he chooses; (b) a scheduled job with a scoped credential, to be authorized separately. Until one is chosen, expired rows stay in the database, unrecoverable by members (`BB032`) but not yet removed. The plan's release gate applies: the trash is not complete without a defined purge path.
2. **Retention of `recoverable_deletion_log`**. Proposed here, inherited from nothing: kept for the life of the workspace (it holds ids and instants only), no automatic purge. A duration is his to set.
3. **Skipped rows**: a row past its cutoff that has a blocker at purge time is left in place and reported as skipped. The guards make this unreachable through the app; an operator would have to look at it.
4. **Booking children**: purging a booking removes its own travel legs and stays through the existing 009 `ON DELETE CASCADE`. Nothing else is cascaded or nulled.
5. **Backups**: a restore from backup can bring back purged rows. No backup policy is defined here.
6. **Between apply and app deploy** the old app's delete buttons answer "unable to delete" (privilege refused). Nothing is lost; the window should be short.

## Apply, verify, roll back (Alberto only)

```sh
psql ... -f ops/supabase/recoverable-deletion/preflight.sql
psql ... -c "SET backbeat.recoverable_deletion_target = 'hosted:hupkygptbvnzrihrlcxv'" -f ops/supabase/recoverable-deletion/proposal.sql
psql ... -f ops/supabase/recoverable-deletion/postflight.sql
```

Expected values are in the header of each script. Production is not an allowed target. Rollback (`rollback.sql`) loses nothing: every row in the trash becomes an ordinary row again, members get `DELETE` back and lose the two entry points; columns, log, guards and functions stay. Redeploy the app version that deletes directly first.

## Verification

- `tests/sql/recoverable-deletion.sql` on a throwaway local cluster (`tests/sql/run-local.sh recoverable-deletion`): target guards, access, tenant isolation, inactive member, eligibility, move, repeat, protection of trashed rows, restore, new episode, cutoff, purge, two-session races (link against move in both orders, restore against purge), rollback. The auth schema is a stub: a pass is not proof of hosted behaviour.
- `tests/unit/recoverable-deletion-proposal.test.ts`: static source contracts.
- **Not verified**: hosted staging (not applied); the existing SQL suites (lifecycle, finance, payment history, event, travel) re-run with the proposal applied on top; multi-member workspace; any app behaviour (no app code yet).
