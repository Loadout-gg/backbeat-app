# Evidence for ARCH-20261217-event-promoter-version / r03

## Source authority

- Observed at: 2026-12-21, Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `039155ec0607e9ad140b85ad140d177ed94aa66c` (merge of #93), unchanged since r02 (`git fetch origin` on 2026-12-21). Branch `docs/arch-event-promoter-version-r01` at `ba88d74ce5ea36e4416c6c42a1842fee7e2be857` (r02), which already contains it; no merge needed.
- No hosted or local database was read or written. Schema facts come only from repository migration files and from Alberto's statements (2026-12-18 and 2026-12-21, relayed by Simone).
- Relevant files (SHA-256 at `039155e`, re-hashed 2026-12-21, equal to r02):
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/007_booking_finance.sql` `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247`
  - `migrations/008_booking_event.sql` `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467`
  - `lib/actions/events.ts` `a694bf92f51899b3963cf06d703530aa86b7c5e3b5dbe81ce5d8479ca5cc7a2c`
  - `lib/actions/promoters.ts` `3ed418434b7461f2a4daa3303475f332ab181f7f421470a419f18e9633c0e278`
  - `lib/booking-version.ts` `a23ac628093fee7928ee2cb2432a08012b540b226ed3bdf160c37eb39543b952`
  - `docs/agents/architecture-decisions.md` `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c`
  - Other files cited in r02 EVIDENCE (`bookings.ts`, `booking-events.ts`, `travel-sheet.ts`, `dashboard.ts`, the two editors) are unchanged at the same HEAD.
- Owner input (not in the repository), relayed by Simone on 2026-12-21: both triggers `BEFORE INSERT OR UPDATE` with the same function; rollback checks the exact shape (column `timestamptz NOT NULL DEFAULT now()`, triggers enabled and bound to `backbeat_touch_updated_at`, nothing else depending on the columns) and runs only after the app PR is removed; deletion unchanged as for bookings; staging PostgreSQL 17.11; exact body check kept (hash matches on staging); `bookings_updated_at` check removed; rolled-back verify script; Alberto runs the staging checks; migration 016 confirmed for #94; F43 belongs to #93; bookings' insert-time gap to the backlog.

## E1. `events` and `promoters` have no `updated_at` and no trigger that updates it

- `migrations/001_development_schema.sql:82-92`: `CREATE TABLE public.promoters` — no `updated_at`.
- `001:93-110`: `CREATE TABLE public.events` — no `updated_at`; FKs `artist_id`/`promoter_id` `ON DELETE SET NULL (...)` (`:106-109`).
- `008:107-111`: adds to `events` only `booking_id`, `start_time`, `fee_amount_minor`, `fee_currency`.
- `001:174-177`: the touch trigger is attached only to `artists` and `bookings`; `007:208-210` adds `booking_payments`.
- Correction of r01/r02 wording: `events` does have `BEFORE` row triggers (008, E5), but **none of them updates `updated_at`**. `promoters` has no trigger at all.

## E2. The bookings column being copied

- Column: `001:122` `updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),` (same text at `001:79` for `artists`, `007:155` for `booking_payments`). Candidate: identical type, nullability and default.
- Trigger: `001:176-177` `CREATE TRIGGER bookings_updated_at BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at();`. The candidate keeps the name pattern and function but uses `BEFORE INSERT OR UPDATE` (E10).
- App usage: `lib/actions/bookings.ts:565` `.eq("updated_at", expectedVersion)` in the same `UPDATE`; `:569` `.select("id, updated_at")`.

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

- Unchanged from r02 E6 (same file hashes): no `select("*")` on `events` or `promoters`; the migration alone changes no app read or write.
- Inserts today: `createEvent` `events.ts:168` `.insert({ id: operationId, ...submitted, workspace_id })`; `createPromoter` `promoters.ts:79` `.insert({ ...validation.data, workspace_id })`. Neither sends `updated_at`.

## E7. Reuse of `lib/booking-version.ts` (later app PR, not here)

- `lib/booking-version.ts:10` `BOOKING_VERSION_PATTERN` accepts only a PostgREST timestamp string (`YYYY-MM-DD[T ]HH:MM:SS[.ffffff]` plus offset); `:12-14` `isBookingVersion`.

## E8. Numbering

- Migration: 016, confirmed for #94 by Alberto (2026-12-21). `migrations/` on `039155e` ends at `014`; 015 is PR #92's.
- Backlog id: F43 on `staging` belongs to #93 (BF02, BOOK-CRE-01). Highest `| F<n> |` row in `docs/BACKLOG.md` on each open PR head (2026-12-21): #98 F45, #92 F44, #91 F44, #86 F44, #94 F43, #97 F42, #88 F38, #75 F32, #73 F32. F44 is already used by three PRs and F45 by #98; **F46** is the next free id.

## E9. Classification

- `docs/agents/architecture-decisions.md:24`: "a constraint or trigger that changes writes" is outside the ordinary additive allowance; `:26`: other schema changes need Alberto's exact authorization. Reserved, owner-applied (AGENTS.md r03 point 3).

## E10. The insert-time token gap

- With a `BEFORE UPDATE`-only trigger, an `INSERT` stores whatever `updated_at` the writer sends; the default applies only when the column is omitted. `authenticated` holds table-level `INSERT` (E4), so any active member can insert through PostgREST with a chosen value.
- `infinity` is a valid `timestamptz`. PostgREST returns it as `"infinity"`, which `BOOKING_VERSION_PATTERN` (E7) rejects; under 4a (fail closed) every save of that row would be refused. A finite chosen value would also be accepted as-is until the first update.
- With `BEFORE INSERT OR UPDATE`, the function overwrites `NEW.updated_at` on insert too; `candidate-verify.sql` checks it on both tables.
- `bookings` has the same gap today (`001:176-177`, `BEFORE UPDATE` only). Recorded in `docs/BACKLOG.md` F46 for the owner; not changed by this request.

## E11. Rollback shape check

- Column: `pg_attribute` (`atttypid = timestamptz`, `atttypmod = -1`, `attnotnull`), default from `pg_attrdef` via `pg_get_expr` = `now()` (how PostgreSQL prints `pg_catalog.now()`; the same text r02 check A1 expects from `information_schema.columns.column_default`).
- Trigger: `pg_trigger.tgtype` bits ROW 1, BEFORE 2, INSERT 4, DELETE 8, UPDATE 16, TRUNCATE 32; `BEFORE INSERT OR UPDATE FOR EACH ROW` = 23. `tgattr` empty (no `UPDATE OF` list), `tgqual` null (no `WHEN`), `tgenabled = 'O'`, `tgfoid` = the touch function.
- Dependents: `pg_depend` rows with `refobjid` = table and `refobjsubid` = the column's `attnum`, other than the column default (`classid = pg_attrdef`). Views, indexes, constraints, policies, statistics and `UPDATE OF` triggers record such a row; plpgsql function bodies do not.
