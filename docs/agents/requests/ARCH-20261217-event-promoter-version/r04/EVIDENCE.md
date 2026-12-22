# Evidence for ARCH-20261217-event-promoter-version / r04

## Source authority

- Observed at: 2026-12-22, Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `8a0f852702a96730fe2dd0957d8911618b23b16e` (merge of #92), merged into `docs/arch-event-promoter-version-r01` (previous head `f6b16fddbfe68434c03011ccafafab8906fe9b9a`, r03) on 2026-12-22.
- No hosted database was read or written. Schema facts come from repository migration files, the local run in E12 and Alberto's statements (2026-12-18, 2026-12-21, 2026-12-22, relayed by Simone).
- Relevant files (SHA-256 at `8a0f852`, equal to r03):
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/007_booking_finance.sql` `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247`
  - `migrations/008_booking_event.sql` `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467`
  - `lib/actions/events.ts` `a694bf92f51899b3963cf06d703530aa86b7c5e3b5dbe81ce5d8479ca5cc7a2c`
  - `lib/actions/promoters.ts` `3ed418434b7461f2a4daa3303475f332ab181f7f421470a419f18e9633c0e278`
  - `lib/booking-version.ts` `a23ac628093fee7928ee2cb2432a08012b540b226ed3bdf160c37eb39543b952`
  - `docs/agents/architecture-decisions.md` `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c`
  - Changed on `staging` since r03: `lib/actions/bookings.ts` (line references in E2 updated) and the new `migrations/015_booking_payment_correction_version.sql` `5368ed74c76ad64e0f820f95fffffa770d5cec9cce0ea354784563eeb8581f80`, which does not touch `events` or `promoters`.
- Owner input (not in the repository), relayed by Simone on 2026-12-22: r03 forward accepted; the r04 changes listed in REQUEST section 2; migration number 016 proposed, not reserved. The 2026-12-21 input recorded in r03 stays valid except the migration number.

## E1. `events` and `promoters` have no `updated_at` and no trigger that updates it

- `migrations/001_development_schema.sql:82-92`: `CREATE TABLE public.promoters` — no `updated_at`.
- `001:93-110`: `CREATE TABLE public.events` — no `updated_at`; FKs `artist_id`/`promoter_id` `ON DELETE SET NULL (...)` (`:106-109`).
- `008:107-111`: adds to `events` only `booking_id`, `start_time`, `fee_amount_minor`, `fee_currency`.
- `001:174-177`: the touch trigger is attached only to `artists` and `bookings`; `007:208-210` adds `booking_payments`.
- Correction of r01/r02 wording: `events` does have `BEFORE` row triggers (008, E5), but **none of them updates `updated_at`**. `promoters` has no trigger at all.

## E2. The bookings column being copied

- Column: `001:122` `updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),` (same text at `001:79` for `artists`, `007:155` for `booking_payments`). Candidate: identical type, nullability and default.
- Trigger: `001:176-177` `CREATE TRIGGER bookings_updated_at BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at();`. The candidate keeps the name pattern and function but uses `BEFORE INSERT OR UPDATE` (E10).
- App usage: `lib/actions/bookings.ts:591` `.eq("updated_at", expectedVersion)` in the same `UPDATE`; `:595` `.select("id, updated_at")`.

## E3. The reused function and its fingerprint

- `001:165-173`: `backbeat_touch_updated_at()` sets `NEW.updated_at = pg_catalog.now(); RETURN NEW;`, `SET search_path = ''`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`. It reads no `TG_OP`, so the same function serves `INSERT` and `UPDATE`.
- md5 of `prosrc`: `ae8bee386e572d0d47bc511145201666`. Owner, 2026-12-21: matches on staging.
- `pg_catalog.now()` is the transaction start time: two writes to the same row in one transaction get the same token.

## E4. Grants and RLS unaffected

- `001:185-186` RLS on `promoters` and `events`; `001:190-193` `REVOKE ALL` from `PUBLIC, anon, authenticated`; `001:203-204` `GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated` (table-level); `001:248-253` `FOR ALL` active-member policies on `workspace_id`. A new column changes none of them.

## E5. Other triggers and writers on these rows

- `008:205-207`: `events_enforce_booking BEFORE INSERT OR UPDATE OF booking_id, workspace_id ON public.events`.
- `008:270-272`: `events_keep_cancelled BEFORE UPDATE OF status, booking_id ON public.events`.
- Same-timing triggers fire in name order: `events_updated_at` fires after both.
- `008:218-242`: the cancellation cascade `UPDATE public.events SET status = 'cancelled'` fires `events_updated_at`.
- `001:106-109`: `ON DELETE SET NULL` on `events` is a row `UPDATE` and fires it too.

## E6. The app reads both tables by named columns only

- `lib/actions/events.ts` and `promoters.ts` unchanged since r02 E6; `staging` changes since then were re-checked: no `select("*")` on `events` or `promoters`; the migration alone changes no app read or write.
- Inserts today: `createEvent` `events.ts:168` `.insert({ id: operationId, ...submitted, workspace_id })`; `createPromoter` `promoters.ts:79` `.insert({ ...validation.data, workspace_id })`. Neither sends `updated_at`.

## E7. Reuse of `lib/booking-version.ts` (later app PR, not here)

- `lib/booking-version.ts:10` `BOOKING_VERSION_PATTERN` accepts only a PostgREST timestamp string (`YYYY-MM-DD[T ]HH:MM:SS[.ffffff]` plus offset); `:12-14` `isBookingVersion`.

## E8. Numbering

- Migration: 016 proposed, not reserved until the file enters `migrations/`; whichever of F4 (PR #99) and #94 is applied first takes the lower number (relayed 2026-12-22). `migrations/` on `8a0f852` ends at `015`; PR #99 head `2d6ce83` carries `017_workspace_invitations.sql`.
- Backlog id: F46. `docs/BACKLOG.md` on `8a0f852` has F43 (#93), F44 (#86), F45 (#92) and F47; F46 is used only by this request.

## E9. Classification

- `docs/agents/architecture-decisions.md:24`: "a constraint or trigger that changes writes" is outside the ordinary additive allowance; `:26`: other schema changes need Alberto's exact authorization. Reserved, owner-applied (AGENTS.md r03 point 3).

## E10. The insert-time token gap

- With a `BEFORE UPDATE`-only trigger, an `INSERT` stores whatever `updated_at` the writer sends; the default applies only when the column is omitted. `authenticated` holds table-level `INSERT` (E4), so any active member can insert through PostgREST with a chosen value.
- `infinity` is a valid `timestamptz`. PostgREST returns it as `"infinity"`, which `BOOKING_VERSION_PATTERN` (E7) rejects; under 4a (fail closed) every save of that row would be refused. A finite chosen value would also be accepted as-is until the first update.
- With `BEFORE INSERT OR UPDATE`, the function overwrites `NEW.updated_at` on insert too; `candidate-verify.sql` checks it on both tables.
- `bookings` has the same gap today (`001:176-177`, `BEFORE UPDATE` only). Recorded in `docs/BACKLOG.md` F46 for the owner; not changed by this request.

## E11. Rollback shape check

- Column: `pg_attribute` (`atttypid = timestamptz`, `atttypmod = -1`, `attnotnull`), default from `pg_attrdef` via `pg_get_expr` = `now()` (how PostgreSQL prints `pg_catalog.now()`).
- Trigger: `pg_trigger.tgtype` bits ROW 1, BEFORE 2, INSERT 4, DELETE 8, UPDATE 16, TRUNCATE 32; `BEFORE INSERT OR UPDATE FOR EACH ROW` = 23. `tgattr` empty (no `UPDATE OF` list), `tgqual` null (no `WHEN`), `tgnargs` 0 (no arguments), `tgenabled = 'O'`, `tgfoid` = the touch function.
- Dependents: `pg_depend` rows with `refobjid` = table and `refobjsubid` = the column's `attnum`, except the one with `classid = pg_attrdef` and `objid` = the oid of the column's own default. A generated column's expression is also a `pg_attrdef` row, with another oid, so it is no longer excluded. plpgsql function bodies record no such row.
- On PostgreSQL 18 a `NOT NULL` is a `pg_constraint` row that depends on the column, so this guard would refuse there. Staging is 17.11.

## E12. Local run (2026-12-22)

Throwaway PostgreSQL 17.12 cluster on a private unix socket, deleted at the end; `tests/sql/local-stub.sql`, migrations 001-011, synthetic marker `backbeat-dev`, target `development`. The driver script is not in the repository.

| Case | Result |
|---|---|
| Forward | Applies; a second run is refused (`ALREADY_PRESENT`) |
| r04 verify, as separate statements and as one multi-statement string | `ALL PASS`, 11 of 11; afterwards row counts unchanged and both triggers `O`, `tgtype` 23 |
| Touch function changed so that `UPDATE` keeps the old token | r03 verify: `ALL PASS` (the defect). r04 verify: stops at `promoters: update replaces the token` |
| Rollback, clean shape | Applies; columns, triggers and indexes equal the state before the forward; the forward applies again |
| Rollback with a plain, expression or partial index, `CHECK`, statistics object, view, policy, `UPDATE OF` trigger or `WHEN` trigger on `updated_at` | Refused (`COLUMN_HAS_DEPENDENTS`), shape unchanged. The r03 guard also refused these |
| Rollback with a generated column on `updated_at` | r04: refused by the guard. r03: missed by the guard, stopped only by `DROP COLUMN` |
| Rollback with a trigger argument | r04: refused (`TRIGGER_SHAPE_MISMATCH`). r03: applied |
| Rollback with a disabled trigger | Refused by both |
| Another session holds a lock on `events` | Rollback holds `promoters`, waits on `events`, stops at `lock_timeout`; nothing changed |
| Plain `DROP COLUMN updated_at` without the guard | Silently drops an index, a `CHECK` and a statistics object |
| Rollback and verify without a target | Refused (`TARGET_NOT_EXPLICIT`) |

Not proof of hosted behavior: stub auth schema, superuser, migrations 013-015 not loaded.
