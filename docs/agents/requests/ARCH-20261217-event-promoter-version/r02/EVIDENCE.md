# Evidence for ARCH-20261217-event-promoter-version / r02

## Source authority

- Observed at: 2026-12-19, Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `039155ec0607e9ad140b85ad140d177ed94aa66c` (merge of #93). Merged into `docs/arch-event-promoter-version-r01` (previous head `3592a3547e7a9b20b1e80f2d81db5b1cf89f49aa`) by merge commit, no rebase. Open PRs read for migration numbers on 2026-12-19: #73, #75, #86, #88, #91, #92 (head `0235c83f397b1083399073e4f79dd4e2e173b769`), #97.
- No hosted or local database was read or written. Schema facts below come only from repository migration files and from Alberto's statements of 2026-12-18 (relayed by Simone).
- Relevant files (SHA-256 at `039155e`):
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/007_booking_finance.sql` `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247`
  - `migrations/008_booking_event.sql` `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467`
  - `lib/actions/events.ts` `a694bf92f51899b3963cf06d703530aa86b7c5e3b5dbe81ce5d8479ca5cc7a2c`
  - `lib/actions/promoters.ts` `3ed418434b7461f2a4daa3303475f332ab181f7f421470a419f18e9633c0e278`
  - `lib/actions/bookings.ts` `09ef2b37a742404334f8e04e59a06d9a535b98edda39978ecaf0b0da70b570c4`
  - `lib/booking-version.ts` `a23ac628093fee7928ee2cb2432a08012b540b226ed3bdf160c37eb39543b952`
  - `lib/actions/booking-events.ts` `05e179849274da322ec0f248def7482b6e3ccf76d06853371c037cde302b9ef5`
  - `lib/actions/travel-sheet.ts` `2af8e378b18a9459188dc3a1c3c488643faa7608f06313325dbb7a3db1dbad87`
  - `lib/actions/dashboard.ts` `67ff04977629467a302ba5d16d5c980d61032a370e735818cce810e974753366`
  - `app/dashboard/events/[id]/event-edit-client.tsx` `0ec90b1a8b512b8dd96ed542f7346603b2b48b33b9f88714b83cb30f30572270`
  - `components/dashboard/promoter-form.tsx` `10d6b80d1c06c8b8d0a6dc7826c2a42d4032d4ca0010fbbca45cf416810e9a3c`
  - `docs/agents/architecture-decisions.md` `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c`
- Owner input (not in the repository): Alberto, 2026-12-18, relayed by Simone: proposal 1a, 2d, 3a, 4a, 5a, 6a on r01; migration and rollback for review only for `events` and `promoters`; separate app-only PR for artists, payment edit and transport after #93 and #86; no implementation and no SQL application; `bookings_updated_at` trigger active on staging.

## E1. `events` and `promoters` have no `updated_at` and no update trigger

- `migrations/001_development_schema.sql:82-92`: `CREATE TABLE public.promoters` — columns `id, workspace_id, name, company_name, email, phone, notes, created_at`; no `updated_at`.
- `001:93-110`: `CREATE TABLE public.events` — `id, workspace_id, title, date, location, status, artist_id, promoter_id, public_token, created_at`, FKs `artist_id`/`promoter_id` `ON DELETE SET NULL (...)` (`:106-109`); no `updated_at`.
- `008:107-111`: adds to `events` only `booking_id`, `start_time`, `fee_amount_minor`, `fee_currency`.
- `grep -n -E 'public\.events|public\.promoters' migrations/*.sql` outside 001 returns only 008 (and one read in `009:859`); no migration adds a column or a trigger named `*_updated_at` on either table.
- `001:174-177`: the touch trigger is attached only to `artists` and `bookings`; `007:208-210` adds `booking_payments`. No other `backbeat_touch_updated_at` reference in `migrations/` (`grep -rn backbeat_touch_updated_at migrations`).

## E2. The bookings pattern being copied

- Column: `001:122` `updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),` (same text for `artists` at `001:79` and for `booking_payments` at `007:155`). Candidate: identical type, nullability and default.
- Trigger: `001:176-177`
  ```
  CREATE TRIGGER bookings_updated_at BEFORE UPDATE ON public.bookings
    FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at();
  ```
  Naming `<table>_updated_at`, timing `BEFORE UPDATE`, `FOR EACH ROW`, same function. Reuse on a later migration: `007:208-210` (`booking_payments_updated_at`). Candidate: `events_updated_at`, `promoters_updated_at`, same shape.
- Backfill: `bookings` got the column at table creation (no existing rows). The candidate adds it to populated tables; the default fills existing rows with the transaction's `now()` without an `UPDATE` (decision 3a). No backfill from `created_at`.
- Live on staging: Alberto stated on 2026-12-18 that `bookings_updated_at` is active on staging (not read by an agent). The candidate guard checks it (REQUEST section 6, question 4).
- How the app uses it today: `lib/actions/bookings.ts:565` `.eq("updated_at", expectedVersion)` in the same `UPDATE` (`:560-570`), `.select("id, updated_at")` (`:569`); zero rows → visibility read (`:585-592`) then a version read (`:600-605`) → `SAVE_CONFLICT` (`:115`, `:610`); success returns the new version (`:624-626`). The action also sends `updated_at: new Date().toISOString()` in its patch (`:509`), which the trigger overrides.

## E3. The reused function and its fingerprint

- `001:165-173`:
  ```
  CREATE FUNCTION public.backbeat_touch_updated_at()
  RETURNS trigger LANGUAGE plpgsql SET search_path = ''
  AS $$
  BEGIN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
  END;
  $$;
  REVOKE ALL ON FUNCTION public.backbeat_touch_updated_at() FROM PUBLIC, anon, authenticated;
  ```
- md5 of the body between `$$` (what PostgreSQL stores in `pg_proc.prosrc`), computed from the file: `ae8bee386e572d0d47bc511145201666` (body `"\nBEGIN\n  NEW.updated_at = pg_catalog.now();\n  RETURN NEW;\nEND;\n"`, LF line endings). Same technique as PR #92's 015 guard (md5 of `prosrc` for the 010 functions). Not compared with staging (U1, check B4).
- `pg_catalog.now()` is the transaction start time: two writes in one transaction share it (r01 risk 2, accepted for BF01).

## E4. Grants and RLS unaffected

- `001:185-186`: RLS enabled on `promoters` and `events`.
- `001:190-193`: `REVOKE ALL` on both tables from `PUBLIC, anon, authenticated`.
- `001:203-204`: `GRANT SELECT, INSERT, UPDATE, DELETE ON public.artists, public.promoters, public.events, public.bookings TO authenticated` — table-level, so it covers a new column; no column-level grant exists on these tables to extend.
- `001:248-253`: `promoter_access` and `event_access`, `FOR ALL TO authenticated USING/WITH CHECK (public.backbeat_is_active_member(workspace_id))` — row predicates on `workspace_id` only; a new column changes nothing.
- `008:297-298`: "RLS, grants and policies on events, bookings and promoters are unchanged ... The new columns inherit them" — the precedent of adding columns to `events` without grant changes.
- A client could send `updated_at` in an `UPDATE` (table grant), but the `BEFORE UPDATE` trigger overwrites it, as on `bookings`.

## E5. Other triggers and writers on these rows

- `008:205-207`: `events_enforce_booking BEFORE INSERT OR UPDATE OF booking_id, workspace_id ON public.events`.
- `008:270-272`: `events_keep_cancelled BEFORE UPDATE OF status, booking_id ON public.events`. With `events_updated_at`, the three `BEFORE UPDATE` triggers fire in name order, `events_updated_at` last.
- `008:218-237`: `backbeat_cancel_booking_event()` (AFTER UPDATE OF status on `bookings`, `008:240-242`) runs `UPDATE public.events SET status = 'cancelled'` (`:231-233`): fires `events_updated_at`, so the token moves.
- `001:106-109`: `ON DELETE SET NULL (artist_id)` / `(promoter_id)` on `events`: the referential action is an `UPDATE` of the event row and fires its row triggers, so the token moves.
- No trigger exists on `promoters` (E1); `bookings_promoter_id_fkey` (`008:162-167`) changes `bookings`, not `promoters`.

## E6. The app reads both tables by named columns only

- `lib/actions/events.ts:227` `EVENT_DETAIL_FIELDS` (named list, no `updated_at`); `:41` `EVENT_LIST_SELECT` (named columns and embeds); `:177`, `:329`, `:359`, `:378` named.
- `lib/actions/promoters.ts:40`, `:59`, `:80`, `:102`, `:127` named.
- `lib/actions/travel-sheet.ts:18-19` (`PROMOTER_COLUMNS = "id,name,phone"`, `EVENT_COLUMNS = "id,title"`); `lib/actions/dashboard.ts:35-44` `select("id", { head: true })`; `lib/actions/booking-events.ts:40`, `:97` named / insert.
- No `select("*")` on `events` or `promoters` (`grep` for `select("*` returns only `profiles`/`workspaces` in `lib/actions/workspace.ts:76`, `:81`). The migration alone therefore changes no app read or write.
- Writes today, with no version: `updateEvent` `events.ts:270-300` (`.update(patch).eq("workspace_id").eq("id").select("id")` at `:282-287`); `updatePromoter` `promoters.ts:90-110` (`:97-102`); `deleteEvent` `events.ts:311-345`; `deletePromoter` `promoters.ts:117-136`. Editors: `event-edit-client.tsx:92-109` (`updateEvent` at `:109`), `promoter-form.tsx:39-53`.

## E7. How PR #93's `lib/booking-version.ts` would be reused (in the later app PR, not here)

- `lib/booking-version.ts:10` `BOOKING_VERSION_PATTERN` (a PostgREST `timestamptz` string, up to microseconds, with offset) and `:12-14` `isBookingVersion(value)`; `:16-20` booking-specific conflict copy. On staging since #93 (`039155e`).
- The pattern and the guard are table-independent: the app PR would reuse them for `updateEvent(id, input, expectedVersion)` and `updatePromoter(id, input, expectedVersion)` exactly as `updateBooking` does (`bookings.ts:493` refuses a malformed or missing token before any write → decision 4a), keep the token as the untouched string from `getEvent`/`getPromoter` (never a JS `Date`, which drops microseconds), add `.eq("updated_at", expectedVersion)` to the same `UPDATE`, and return the new `updated_at` from `.select(...)`.
- Expected shape of that change (implementation detail, not designed here): either import `isBookingVersion` as is, or rename it to a neutral name (for example `isRowVersion`) with a re-export; the booking copy stays booking-specific and events/promoters get their own copy (REQUEST question 7).

## E8. Migration numbering

- `migrations/` on `039155e`: `001`-`014`; last is `014_payment_receipts.sql`.
- PR #92 (open, `fix/bf01-atomic-payment-correction`, head `0235c83f`) adds `migrations/015_booking_payment_correction_version.sql` and `ops/supabase/booking-finance/015-rollback.sql`.
- Other open PRs (#73, #75, #86, #88, #91, #97): no file under `migrations/` beyond 014 and no claim on 015-019 in their request packages (`git ls-tree` / `git grep` on each head, 2026-12-19).
- Next free: **016**, not reserved.

## E9. Classification

- `docs/agents/architecture-decisions.md:24`: "a constraint or trigger that changes writes" is outside the ordinary additive allowance; `:26`: other schema changes need Alberto's exact authorization. The candidate adds triggers that change writes: reserved, owner-applied (AGENTS.md r03 point 3).
