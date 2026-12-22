# Architecture request: ARCH-20261217-event-promoter-version / r03 / version token for events and promoters: candidate migration, rollback and verify (EVENT-01, PROMOTER-01)

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (fix handoff of 7 December 2026)
Supersedes: r02 of this request (manifest sha256 `a5170cb9cdd5194b2e730f87ebe2173c52683477fc04cee6dd67c89287ec7a84`, PR #94). r01 and r02 stay frozen and unchanged; this revision applies Alberto's review of r02.
Task reference: Alberto's review of r02, as relayed by Simone on 2026-12-21 (not in the repository): both triggers `BEFORE INSERT OR UPDATE`; rollback checks the exact shape and aborts otherwise, and runs only after the app PR that uses the token has been removed; deletion stays as it is, as for bookings; staging is PostgreSQL 17.11; keep the exact function-body check (the hash matches on staging); remove the `bookings_updated_at` check; add a rolled-back verify script; Alberto runs the staging checks himself; migration number 016 confirmed for #94; bookings' insert-time token gap recorded in the backlog for later assessment. Earlier authority unchanged: Alberto's proposal of 2026-12-18 on r01 (1a, 2d, 3a, 4a, 5a, 6a), rule A (Telegram 2026-12-08 12:20, 2026-12-09 12:31), decisions 2a and 4b on ARCH-20261211-payment-correction r01 (2026-12-11 12:39).
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `039155ec0607e9ad140b85ad140d177ed94aa66c` (unchanged since r02; re-fetched 2026-12-21). File hashes in EVIDENCE.md
Requested authorization: Alberto's approval of the exact bytes of `candidate-migration.sql`, `candidate-rollback.sql` and `candidate-verify.sql`, their staging target and order. No SQL is run, no data is rewritten and nothing is deployed by this request.

## 1. Decision in one sentence

Approve (or change) the exact r03 candidate migration, rollback and verify script that add a database-maintained `updated_at`, stamped on insert and on update by the existing touch function, to `events` and `promoters`, before any application change is written.

## 2. What changed since r02

1. **Triggers stamp INSERT too.** `events_updated_at` and `promoters_updated_at` are now `BEFORE INSERT OR UPDATE ... FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at()` (same function for both events). In r02 they were `BEFORE UPDATE` only, so a client with the table `INSERT` grant chose the initial token; a value such as `infinity` is a valid `timestamptz` but not a token the app accepts (`lib/booking-version.ts:10`), so with fail-closed (4a) that row could never be saved from the editor. Now any value sent on insert is replaced by `now()` (EVIDENCE E10).
2. **Rollback checks the exact shape and aborts otherwise.** On each table the guard requires: column `updated_at` `timestamptz`, `NOT NULL`, `DEFAULT now()`; exactly one trigger `<table>_updated_at`, enabled (`O`), `BEFORE INSERT OR UPDATE FOR EACH ROW` (`tgtype` 23), no column list, no `WHEN`, bound to `backbeat_touch_updated_at()`; no other object depending on the column in `pg_depend` (the column default excepted). Any difference raises and nothing is dropped. The file now states that it runs only after the app PR that uses the token has been removed from the deployed app (the guard cannot see the app).
3. **Owner answers recorded** (section 4): deletion unchanged; PostgreSQL 17.11; exact body check kept; `bookings_updated_at` check removed from the migration guard; verify script added; Alberto runs the staging checks.
4. **Verify script added.** `candidate-verify.sql`: inside a block that always rolls back, proves on both tables the stamp on insert, the stamp on update, that an old token updates nothing, and that the current token updates (section 7).
5. **Wording.** Where r01/r02 said `events` has no update trigger: `events` has `BEFORE UPDATE` triggers from 008 (`events_enforce_booking`, `events_keep_cancelled`); it has **no trigger that updates `updated_at`**. Added: `now()` is the transaction time, so two writes in the same transaction get the same token (section 3).
6. **Numbering.** Migration number 016 confirmed for #94. Backlog item moved from F43 (which belongs to #93) to F46, the next free id across `staging` and open PR heads (EVIDENCE E8).
7. **Backlog.** Recorded: `bookings` has the same insert-time token gap (`bookings_updated_at` is `BEFORE UPDATE` only); the owner will assess it later. Not changed here.

## 3. What follows from the decisions taken together

- **Schema (1a, 3a).** One additive migration: `events.updated_at` and `promoters.updated_at`, `timestamptz NOT NULL DEFAULT pg_catalog.now()`, and two `BEFORE INSERT OR UPDATE` row triggers on the existing `public.backbeat_touch_updated_at()`. Same column definition as `bookings` (001) and `booking_payments` (007); trigger function the same, timing extended to `INSERT`. Existing rows all get the migration's transaction time; no `UPDATE` of existing rows runs.
- **Token semantics (1a with rule A).** The token is the value the database last set, on insert or update. The app reads it, keeps it as the untouched string PostgREST returned, and sends it back; the action adds `.eq("updated_at", <token>)` to the same `UPDATE` that writes. Zero rows at another version → nothing written, distinct conflict. Every writer bumps it: the app, the 008 cascade that cancels the event of a cancelled booking, and the `ON DELETE SET NULL` on `artist_id`/`promoter_id` when an artist or promoter is deleted.
- **Transaction time.** `now()` is the transaction start time: two writes to the same row in one transaction get the same token, so a reader cannot tell them apart. Each app save is one statement in its own request transaction; the 008 cascade writes an event once inside the booking's transaction. Accepted as for `bookings` (r01 risk 2).
- **Deletion (owner).** Unchanged: `deleteEvent` and `deletePromoter` delete by id without a token, as `bookings` do.
- **No other schema change (2d).** `artists`, `bookings` and `booking_payments` already have the column and trigger; their adoption is app-only and separate. The 009 tables stay without a database-maintained token.
- **Fail closed (4a).** After the app PR, `updateEvent` and `updatePromoter` refuse a missing or malformed token with the conflict copy and write nothing. An editor opened before the app deploy has no token and must reload once.
- **Order (5a, 4a).** Migration on staging → verify (`candidate-verify.sql`) and postflight → merge the app PR. The migration alone changes no visible behavior (the app selects named columns, EVIDENCE E6). Rollback is the reverse: redeploy the app without the token, then run the rollback.
- **Migration number.** `migrations/016_event_promoter_version.sql`, confirmed for #94.
- **Authority.** Under r03 point 3 the triggers are a reserved change ("a constraint or trigger that changes writes", `architecture-decisions.md:24`): Alberto approves the exact bytes, target and order, applies them and runs the checks. No credentials, runner or generic SQL path is conferred by this request. Production is out of scope.

## 4. Questions of r02 and their answers (Alberto, relayed 2026-12-21)

1. **Delete under rule A.** Stays as it is, as for bookings.
2. **Hosted PostgreSQL version.** Staging is PostgreSQL 17.11 (r02 A1 resolved: a non-volatile `ADD COLUMN ... DEFAULT` rewrites no row).
3. **Touch function body.** Keep the exact body check; the hash `ae8bee386e572d0d47bc511145201666` matches on staging.
4. **`bookings_updated_at` requirement.** Removed: not related to these tables.
5. **Verify script.** Yes: inside a rolled-back transaction, proving the stamp on insert, the stamp on update, and that an old token updates nothing. Added as `candidate-verify.sql`.
6. **Who runs the checks.** Alberto runs the staging checks himself.
7. **Conflict copy and recovery (product/UX, Simone).** Not answered by the owner; ordinary product/UX for Simone in the app PR, not decided by the implementer.

## 5. Candidate migration (review only)

File: `candidate-migration.sql`. Header `CANDIDATE - NOT APPLIED - FOR OWNER REVIEW`. Not under `migrations/`; if approved it becomes `migrations/016_event_promoter_version.sql`.

- Explicit target `backbeat.event_promoter_version_target` = `development` or `hosted:hupkygptbvnzrihrlcxv` (staging, backbeat-staging), each matched against its single synthetic marker row, as 008 and 015 do. Production has no marker table and is refused.
- Guard refuses unless: `events` and `promoters` exist; `backbeat_touch_updated_at()` returns `trigger` and its body has md5 `ae8bee386e572d0d47bc511145201666`; neither column nor either trigger exists (no partial state). The r02 check on `bookings_updated_at` is removed.
- Statements: `ALTER TABLE public.promoters ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`; same for `public.events`; `CREATE TRIGGER promoters_updated_at` and `events_updated_at`, `BEFORE INSERT OR UPDATE ... FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at()`; `NOTIFY pgrst, 'reload schema'`. One transaction, `lock_timeout` 3 s, `statement_timeout` 15 s.
- Not changed: no grant, column grant, role, policy or RLS; the touch function is reused, not replaced, so its body and ACL stay; no existing column, constraint, trigger or function altered; no other table.
- Trigger order on `events`: on `INSERT`, `events_enforce_booking` then `events_updated_at`; on `UPDATE`, `events_enforce_booking` (only `OF booking_id, workspace_id`), `events_keep_cancelled` (only `OF status, booking_id`), then `events_updated_at` (same-timing triggers fire by name). A refusal by the 008 guards writes nothing, token included.

## 6. Candidate rollback (review only)

File: `candidate-rollback.sql`, same header. If approved it becomes `ops/supabase/event-promoter-version/rollback.sql`.

- **Precondition stated in the file: run only after the app PR that uses the token has been removed** (an app version without the token redeployed). With the app PR still deployed and the columns gone, the event and promoter pages fail to load. The guard cannot check this; it is the operator's step.
- Same target and marker guard. Then, per table, it aborts unless the exact migration shape is present: column `timestamptz NOT NULL DEFAULT now()`; trigger enabled and bound to `backbeat_touch_updated_at()`, `BEFORE INSERT OR UPDATE FOR EACH ROW`, no column list, no `WHEN`; no `pg_depend` entry on the column except its default. Limit: `pg_depend` does not see function bodies, so a later plpgsql function that names the column would not be detected.
- Order: drop `events_updated_at` and `promoters_updated_at` first, then `ALTER TABLE ... DROP COLUMN updated_at` on both, one transaction. Triggers first, because the touch function assigns `NEW.updated_at`.
- `DROP COLUMN` without `CASCADE` remains a second barrier.
- Safe after rows were written: only the tokens are discarded; every other column of every row stays; no row deleted; `backbeat_touch_updated_at()` not dropped.

## 7. Candidate verify (review only)

File: `candidate-verify.sql`, same header. If approved it becomes `ops/supabase/event-promoter-version/verify.sql`. One paste in the staging SQL editor, after the migration, same explicit target.

- All writes happen inside a block that always ends with an exception, so they are rolled back (also in autocommit): one synthetic workspace, promoter and standalone event. No existing row is read or changed.
- Nine checks, report as the last result (`SUMMARY | ALL PASS | pass=9 fail=0 skip=0`): shape of both triggers; per table, stamp on insert (sent `infinity`, stored `now()`), stamp on update (sent `2000-01-01`, stored `now()`), old token updates nothing (filter on a token one microsecond earlier than the stored one → 0 rows, value unchanged), current token updates (1 row).
- Limit, stated in the file: inside one transaction `now()` does not move, so the script proves the trigger overrides every written value; that two transactions get different values follows from `now()`.
- Runs as the database owner; the triggers fire for every role. RLS and grants are not exercised (unchanged).

## 8. Verification (run on staging by Alberto; nothing here has been run)

All checks are read-only `SELECT`s, except the apply, the verify script (rolled back) and the rollback.

**Before applying (B):**
- B1. Marker: `SELECT id, environment, synthetic_only FROM public.runtime_environment;` → exactly one row `backbeat-staging | staging | true`.
- B2. Columns absent: `SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('events','promoters') AND column_name='updated_at';` → 0 rows.
- B3. Touch triggers: `SELECT tgrelid::regclass, tgname, tgtype, tgenabled FROM pg_trigger WHERE NOT tgisinternal AND tgfoid = to_regprocedure('public.backbeat_touch_updated_at()');` → `artists_updated_at`, `bookings_updated_at`, `booking_payments_updated_at`, all `O`; no `events_updated_at`, `promoters_updated_at`.
- B4. Function body and ACL: `SELECT md5(prosrc), prorettype::regtype, proacl FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_touch_updated_at()');` → `ae8bee386e572d0d47bc511145201666` (owner: matches), `trigger`, no `EXECUTE` for `PUBLIC`, `anon`, `authenticated`.
- B5. Version: `SHOW server_version;` → 17.11 (owner).
- B6. Baseline: `SELECT count(*) FROM public.events; SELECT count(*) FROM public.promoters;` and `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name IN ('events','promoters') ORDER BY 1,2;` and `SELECT tablename, policyname, cmd, roles FROM pg_policies WHERE tablename IN ('events','promoters');`.

**After applying (A):**
- A1. Columns: `SELECT table_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('events','promoters') AND column_name='updated_at';` → two rows, `timestamp with time zone`, `NO`, `now()`.
- A2. Triggers: the B3 query also returns `events_updated_at` and `promoters_updated_at`, `tgtype` 23, enabled `O`.
- A3. No row rewritten or lost: row counts equal B6; `SELECT count(DISTINCT updated_at) FROM public.events;` and the same for `promoters` → 1 each if no row was written since the migration.
- A4. Grants, policies, RLS and function ACL equal B4/B6; `SELECT relname, relrowsecurity FROM pg_class WHERE oid IN ('public.events'::regclass,'public.promoters'::regclass);` → both `true`.
- A5. `candidate-verify.sql` → `SUMMARY | ALL PASS | pass=9 fail=0 skip=0`.

**After rollback (R):**
- R1. B2 returns 0 rows again; B3 shows no `events_updated_at` or `promoters_updated_at`, and the three other triggers unchanged.
- R2. `backbeat_touch_updated_at()` still present with the B4 body and ACL.
- R3. Row counts equal (or differ only by real app activity since); grants, policies and RLS equal B6/A4.

## 9. Recorded follow-ups, not designed here

- Separate app-only PR, after #93 and #86 (Alberto, 2026-12-18): adopt the existing `updated_at` as the rule A token for `artists`, the `booking_payments` edit and `bookings.transport_to_city`. No migration.
- `bookings` insert-time token gap: `bookings_updated_at` is `BEFORE UPDATE` only (001:176-177), so a client can choose a booking's initial `updated_at` on insert, as `events`/`promoters` could under r02. Recorded in `docs/BACKLOG.md` F46 for the owner to assess later; not changed here.
- EVENT-01/PROMOTER-01 app PR (after this migration is applied): conflict copy and recovery action are Simone's product/UX choice.

## 10. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence reference / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source, `039155e`) | `events` and `promoters` have no `updated_at` and no trigger that updates `updated_at`; `events` has the 008 `BEFORE INSERT/UPDATE` guards | EVIDENCE E1, E5 |
| F2 | VERIFIED (source) | The copied column: `bookings.updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`; `bookings_updated_at` is `BEFORE UPDATE` only | EVIDENCE E2, E3 |
| F3 | VERIFIED (source) | Table grants and `FOR ALL` policies on both tables cover a new column without change; `authenticated` can `INSERT` and send `updated_at` | EVIDENCE E4, E10 |
| F4 | VERIFIED (source) | 008 triggers on `events` and the cascade/FK writers that bump the token | EVIDENCE E5 |
| F5 | VERIFIED (source) | The app reads both tables only by named columns; the version pattern rejects `infinity` | EVIDENCE E6, E7, E10 |
| F6 | VERIFIED (source and open PR heads, 2026-12-21) | Highest backlog id in use is F45 (#98); F46 is next free | EVIDENCE E8 |
| F7 | REPORTED (Alberto, relayed by Simone) | 2026-12-18: 1a, 2d, 3a, 4a, 5a, 6a. 2026-12-21: r03 changes and answers in sections 2 and 4; 016 confirmed; staging PostgreSQL 17.11; touch function hash matches on staging | Owner messages, not in the repository |
| U1 | UNKNOWN (to the agent) | Exact staging shape of `events`, `promoters`; no hosted database was read for this request | Checks B1-B6 by Alberto |
| U2 | UNKNOWN | Candidate SQL never executed: syntax and guard behavior unproven | Not run, per the task (nothing applied anywhere, local included); `candidate-verify.sql` and the rollback guard are the first execution |

## 11. Work state and package

Paused: EVENT-01 and PROMOTER-01 implementation, pending Alberto's approval of the r03 bytes, target and order, and the migration being applied on staging.
Independent authorized work: none started here. PRs #86, #88, #91, #92, #97, #98 not touched.
Actions performed: read-only source analysis, this package, three review-only SQL files, `docs/HANDOVER.md` and `docs/BACKLOG.md` notes. No app code, test, migration or ops file changed; no database (hosted or local) read or written.
Unrun checks: any execution of the candidate SQL; all of section 8; real-browser two-tab run.
Attachments: `EVIDENCE.md`, `candidate-migration.sql`, `candidate-rollback.sql`, `candidate-verify.sql`, `package.json`.
Delivery status: this folder is in PR #94 to `staging` on GitHub, readable by Alberto; the ZIP is in Simone's local request folder (`~/Projects/backbeat-requests/`) for attachment.
