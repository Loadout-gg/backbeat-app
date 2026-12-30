# Architecture request: ARCH-20261217-event-promoter-version / r02 / version token for events and promoters: candidate migration and rollback (EVENT-01, PROMOTER-01)

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (fix handoff of 7 December 2026)
Supersedes: r01 of this request (manifest sha256 `5405ae817093b5d58f6c2427c3142e4d418866a09f49fa393723773f9846c529`, PR #94). r01 stays frozen and unchanged; this revision records Alberto's proposal on it and adds the review-only SQL it asked for.
Task reference: Alberto's owner input of 2026-12-18 on r01, as relayed by Simone (not in the repository): options 1a, 2d, 3a, 4a, 5a, 6a; migration and rollback for review only for `events` and `promoters`; artists, payment edit and transport in a separate app-only PR after #93 and #86; no implementation and no SQL application for now; the `bookings_updated_at` trigger is active on staging. Earlier authority unchanged from r01: rule A (Telegram 2026-12-08 12:20, 2026-12-09 12:31), decisions 2a and 4b on ARCH-20261211-payment-correction r01 (2026-12-11 12:39).
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `039155ec0607e9ad140b85ad140d177ed94aa66c` (merge of #93), merged into `docs/arch-event-promoter-version-r01` without rebase. File hashes in EVIDENCE.md
Requested authorization: Alberto's review of the exact bytes of `candidate-migration.sql` and `candidate-rollback.sql`, their staging target and order, and answers to the open questions in section 6. No SQL is run, no data is rewritten and nothing is deployed by this request.

## 1. Decision in one sentence

Approve (or change) the exact candidate migration and rollback that add a database-maintained `updated_at` with the existing touch trigger to `events` and `promoters`, and answer the questions the six chosen options leave open, before any application change is written.

## 2. The six decisions as proposed by the owner

Each line quotes the r01 option text (r01 section 10). These are Alberto's proposals for r02, recorded as relayed; they are not an approval of bytes or of an implementation.

1. **Token source.** Owner proposal 2026-12-18: **1a**, "database-maintained `updated_at` added by migration with the existing touch trigger (option a)".
2. **Which tables now.** Owner proposal 2026-12-18: **2d**, "a plus the app-only adoption on tables that already have a database version (`artists`, `booking_payments` edit, `bookings.transport_to_city`), as a separate PR". Owner precision of the same date: the migration and rollback cover only `events` and `promoters`; the app-only PR for artists, payment edit and transport comes after #93 and #86 and is not designed here (section 7).
3. **Value for existing rows.** Owner proposal 2026-12-18: **3a**, "`DEFAULT now()` at migration time, no row rewritten".
4. **Fail closed when the token is missing.** Owner proposal 2026-12-18: **4a**, "yes: an update without a token, or with a malformed one, writes nothing and returns the conflict copy (an open page from before the deploy must reload)".
5. **Deploy order.** Owner proposal 2026-12-18: **5a**, "migration on staging first, then merge the app PR (the app reads `updated_at`, so the reverse order breaks the event and promoter pages)".
6. **Next step.** Owner proposal 2026-12-18: **6a**, "a new revision r02 of this request with the exact migration and rollback bytes for review". This document is that revision.

## 3. What follows from the six choices taken together

- **Schema (1a, 3a).** One additive migration: `events.updated_at` and `promoters.updated_at`, `timestamptz NOT NULL DEFAULT pg_catalog.now()`, and two `BEFORE UPDATE` row triggers on the existing `public.backbeat_touch_updated_at()`. Same column definition and same trigger shape as `bookings` (001) and `booking_payments` (007). Existing rows all get the migration's transaction time; no `UPDATE` of existing rows runs (3a excludes a backfill from `created_at`).
- **Token semantics (1a with rule A).** The token is the value the database last set. The app reads it, keeps it as the untouched string PostgREST returned, and sends it back; the action adds `.eq("updated_at", <token>)` to the same `UPDATE` that writes. Zero rows at another version → nothing written, distinct conflict. Every writer bumps it: the app, the 008 cascade that cancels the event of a cancelled booking, and the `ON DELETE SET NULL` on `artist_id`/`promoter_id` when an artist or promoter is deleted. A stale editor therefore conflicts after any of these, as r01 section 5 (a) risk 3 intended.
- **No other schema change (2d).** `artists`, `bookings` and `booking_payments` already have the column and trigger; their adoption is app-only and separate. The 009 tables (`booking_travel_legs`, `booking_stays`, `artist_travel_documents`) are not in 2d: they stay without a database-maintained token and outside rule A until a later decision (r01 options 2b/2c not chosen).
- **Fail closed (4a).** After the app PR, `updateEvent` and `updatePromoter` refuse a missing or malformed token with the conflict copy and write nothing. An editor opened before the app deploy has no token and must reload once.
- **Order (5a, 4a).** Migration on staging → postflight → merge the app PR. Before the app PR the new columns are invisible to the current app (it selects named columns; no `select("*")` on either table, EVIDENCE E6), so the migration alone changes no visible behavior. Rollback is the reverse: redeploy the app without the token, then run the rollback.
- **Migration number.** 016 is the next free number at staging `039155e` (014 is the last on staging; 015 is held by PR #92, open, not applied). This request does not reserve it: if another PR takes 016 first, the file takes the next free number when its bytes are approved. With 5a chosen and 5c not, 016 is kept even if PR #92 is later closed unmerged, unless Alberto says otherwise.
- **Authority.** Under r03 point 3 the triggers are a reserved change ("a constraint or trigger that changes writes", `architecture-decisions.md:24`): Alberto approves the exact bytes, target and order, and applies them. No credentials, runner or generic SQL path is conferred by this request. Production is out of scope.

## 4. Candidate migration (review only)

File: `candidate-migration.sql` in this package. Header `CANDIDATE - NOT APPLIED - FOR OWNER REVIEW`. Not under `migrations/`; if approved it becomes `migrations/016_event_promoter_version.sql` (or the next free number).

- Explicit target `backbeat.event_promoter_version_target` = `development` or `hosted:hupkygptbvnzrihrlcxv` (the staging ref, now displayed as backbeat-staging), each matched against its single synthetic marker row, as 008 and 015 do. Production has no marker table and is refused.
- Guard refuses unless: `events` and `promoters` exist; `backbeat_touch_updated_at()` returns `trigger` and its body has md5 `ae8bee386e572d0d47bc511145201666` (the 001 body, computed from the file, EVIDENCE E3); `bookings_updated_at` is enabled on `bookings` with that function (the pattern being copied; Alberto: active on staging); neither column nor either trigger exists (no partial state).
- Statements: `ALTER TABLE public.promoters ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`; same for `public.events`; `CREATE TRIGGER promoters_updated_at` and `events_updated_at`, `BEFORE UPDATE ... FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at()`; `NOTIFY pgrst, 'reload schema'`. One transaction, `lock_timeout` 3 s, `statement_timeout` 15 s.
- Not changed: no grant, column grant, role, policy or RLS (the 001 table grants and `FOR ALL` active-member policies cover the new columns); the touch function is reused, not replaced, so its body and ACL stay; no existing column, constraint, trigger or function altered; no other table.
- Trigger order on `events`: `events_enforce_booking`, `events_keep_cancelled` (008), then `events_updated_at` (PostgreSQL fires same-timing triggers by name). A refusal by the 008 guards writes nothing, token included.

## 5. Candidate rollback (review only)

File: `candidate-rollback.sql`, same header. If approved it becomes `ops/supabase/event-promoter-version/rollback.sql`.

- Same target and marker guard; refuses unless both columns and both triggers (on the touch function) are present.
- Order: drop `events_updated_at` and `promoters_updated_at` first, then `ALTER TABLE ... DROP COLUMN updated_at` on both tables, in one transaction. Triggers first, because the touch function assigns `NEW.updated_at`: a trigger left without its column would make every update fail.
- Safe after rows were updated: the migration rewrote no data; the rollback discards only the tokens. Every other column of every row, including edits saved while the migration was live, stays. No row deleted. `backbeat_touch_updated_at()` is not dropped (used by `artists`, `bookings`, `booking_payments`).
- `DROP COLUMN` without `CASCADE`: if a later object depends on a column, the rollback fails as a whole instead of removing that object.
- App first: redeploy an app without the token before running it; with the app PR live and the columns gone, the event and promoter pages fail to load.

## 6. Open questions (left undefined by r01 and the six choices; not guessed)

1. **Delete under rule A.** `deleteEvent` (`events.ts:311-345`) and `deletePromoter` (`promoters.ts:117-136`) delete by id with no version. Should a delete from a stale page also require the token (conflict, nothing deleted), or stay as today? r01 covered only updates.
2. **Hosted PostgreSQL version.** No rewrite of existing rows relies on PostgreSQL 11+ (r01 A1, still an assumption). Please confirm the staging major version in the pre-apply readback (section 8, check B5).
3. **Touch function body on staging.** The guard requires the exact 001 body (md5 of `prosrc`). If staging's body differs only in whitespace, the guard refuses. Should the guard keep the exact-body check (as 015 does for 010 functions) or check only existence and return type?
4. **Requirement that `bookings_updated_at` is live.** The guard refuses if that trigger is missing or disabled (you stated it is active). Keep this check, or drop it as unrelated to `events`/`promoters`?
5. **Verify script.** Other migrations ship a `verify.sql` that writes synthetic rows inside a rolled-back transaction (for example `ops/supabase/booking-event/verify.sql`). Do you want one for this migration (update bumps the token; a stale token matches zero rows; FK `SET NULL` and the 008 cascade bump it), or are the read-only checks of section 8 enough?
6. **Who runs the pre/post checks on staging.** Section 8 lists read-only checks. Under r03 point 3 you apply the migration; please say whether you also run the checks or want them as a separate file Simone can hand you.
7. **Conflict copy and recovery for the two editors (product/UX, Simone).** Rule A fixes the behavior; the wording and whether the editors offer a "Load current event/promoter" action like BF02 are ordinary product/UX for Simone, recorded here so they are not decided by the implementer.

## 7. Recorded follow-up, not designed here

Separate app-only PR, after #93 and #86 (Alberto, 2026-12-18): adopt the existing database-maintained `updated_at` as the rule A token for `artists`, the `booking_payments` edit, and `bookings.transport_to_city`. No migration. Its design, scope and order are out of this request; it will be proposed in its own PR.

## 8. Verification (to run on staging by the owner; nothing here has been run)

All checks are read-only `SELECT`s, except the apply and the rollback themselves.

**Before applying (B):**
- B1. Marker: `SELECT id, environment, synthetic_only FROM public.runtime_environment;` → exactly one row `backbeat-staging | staging | true`.
- B2. Columns absent: `SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('events','promoters') AND column_name='updated_at';` → 0 rows.
- B3. Triggers absent and pattern present: `SELECT tgrelid::regclass, tgname, tgfoid::regprocedure, tgenabled FROM pg_trigger WHERE NOT tgisinternal AND tgfoid = to_regprocedure('public.backbeat_touch_updated_at()');` → `artists_updated_at`, `bookings_updated_at`, `booking_payments_updated_at`, all `O`; no `events_updated_at`, `promoters_updated_at`.
- B4. Function body and ACL: `SELECT md5(prosrc), prorettype::regtype, proacl FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_touch_updated_at()');` → `ae8bee386e572d0d47bc511145201666`, `trigger`, no `EXECUTE` for `PUBLIC`, `anon`, `authenticated`.
- B5. Version: `SHOW server_version;` → 11 or later.
- B6. Baseline for comparison: `SELECT count(*) FROM public.events; SELECT count(*) FROM public.promoters;` and the grants/policies: `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name IN ('events','promoters') ORDER BY 1,2;` and `SELECT tablename, policyname, cmd, roles FROM pg_policies WHERE tablename IN ('events','promoters');`.

**After applying (A):**
- A1. Columns: `SELECT table_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('events','promoters') AND column_name='updated_at';` → two rows, `timestamp with time zone`, `NO`, `now()`.
- A2. Triggers: the B3 query also returns `events_updated_at` and `promoters_updated_at`, enabled `O`, on `backbeat_touch_updated_at()`.
- A3. No row rewritten or lost: row counts equal B6; `SELECT count(DISTINCT updated_at) FROM public.events;` and the same for `promoters` → 1 each if no row was updated since the migration (all existing rows share the migration's time).
- A4. Grants, policies, RLS and function ACL equal B4/B6; `SELECT relname, relrowsecurity FROM pg_class WHERE oid IN ('public.events'::regclass,'public.promoters'::regclass);` → both `true`.
- A5. Behavior, only with synthetic data and only if Alberto wants it (question 5): an update of a synthetic event changes its `updated_at`; an update filtered on the old value matches zero rows.

**After rollback (R):**
- R1. B2 returns 0 rows again; B3 shows no `events_updated_at` or `promoters_updated_at`, and `artists_updated_at`, `bookings_updated_at`, `booking_payments_updated_at` unchanged.
- R2. `backbeat_touch_updated_at()` still present with the B4 body and ACL.
- R3. Row counts equal (or differ only by real app activity since); grants, policies and RLS equal B6/A4.

## 9. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence reference / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source, `039155e`) | `events` and `promoters` have no `updated_at` and no update trigger in any repository migration | EVIDENCE E1 |
| F2 | VERIFIED (source) | The copied pattern: `bookings.updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`, trigger `bookings_updated_at` on `backbeat_touch_updated_at()`; same on `booking_payments` in 007 | EVIDENCE E2, E3 |
| F3 | VERIFIED (source) | Table grants and `FOR ALL` policies on both tables are table-level and cover a new column without change | EVIDENCE E4 |
| F4 | VERIFIED (source) | 008 triggers on `events` and the cascade/FK writers that would bump the token | EVIDENCE E5 |
| F5 | VERIFIED (source) | The app reads both tables only by named columns; PR #93's `lib/booking-version.ts` is on staging | EVIDENCE E6, E7 |
| F6 | VERIFIED (source and open PRs, 2026-12-19) | 016 is the next free number; 015 is PR #92's | EVIDENCE E8 |
| F7 | REPORTED (Alberto, 2026-12-18, relayed by Simone) | Proposal 1a, 2d, 3a, 4a, 5a, 6a; scope events and promoters; app-only follow-up after #93 and #86; `bookings_updated_at` active on staging | Owner message, not in the repository |
| A1 | ASSUMPTION | Hosted staging is PostgreSQL 11+ | Question 2, check B5 |
| U1 | UNKNOWN | Whether staging has `events`, `promoters` and `backbeat_touch_updated_at()` exactly as in 001/008 | Checks B1-B4; no hosted database was read for this request |
| U2 | UNKNOWN | Candidate SQL never executed: syntax and guard behavior unproven | Not run, per the task (no SQL applied anywhere, local included); a throwaway local PostgreSQL run is possible if Alberto wants it |

## 10. Work state and package

Paused: EVENT-01 and PROMOTER-01 implementation, pending Alberto's review of the bytes and the answers in section 6.
Independent authorized work: none started here. PRs #86, #88, #91, #92, #97 not touched.
Actions performed: read-only source analysis, this package, two review-only SQL files. No app code, test, migration or ops file changed; no database (hosted or local) read or written.
Unrun checks: any execution of the candidate SQL; all of section 8; real-browser two-tab run.
Attachments: `EVIDENCE.md`, `candidate-migration.sql`, `candidate-rollback.sql`, `package.json`.
Delivery status: this folder is in PR #94 to `staging` on GitHub, readable by Alberto; the ZIP is in Simone's local request folder (`~/Projects/backbeat-requests/`) for attachment.
