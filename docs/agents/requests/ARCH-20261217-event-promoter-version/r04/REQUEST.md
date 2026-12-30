# Architecture request: ARCH-20261217-event-promoter-version / r04 / version token for events and promoters: candidate migration, rollback and verify (EVENT-01, PROMOTER-01)

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (fix handoff of 7 December 2026)
Supersedes: r03 of this request (manifest sha256 `3b5e7a1a9a42945df5f6902161ff7214befc879d138dbf4a097bcee7356c6bdd`, PR #94). r01, r02 and r03 stay frozen and unchanged; this revision applies Alberto's review of r03.
Task reference: Alberto's review of r03, as relayed by Simone on 2026-12-22 (not in the repository): the r03 forward is accepted; the rollback, and the forward for consistency, lock promoters then events before the checks and hold the locks until commit; the dependency check excludes only the column's own default; the triggers must have no arguments; the verify script must start from a stored token different from `now()` and prove that UPDATE replaces it; checks look up triggers by table, name and definition, not by function; migration number 016 proposed, not reserved. Earlier authority unchanged: his review of r02 (2026-12-21), his proposal of 2026-12-18 on r01 (1a, 2d, 3a, 4a, 5a, 6a), rule A (Telegram 2026-12-08 12:20, 2026-12-09 12:31), decisions 2a and 4b on ARCH-20261211-payment-correction r01 (2026-12-11 12:39).
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `8a0f852702a96730fe2dd0957d8911618b23b16e` (merge of #92; includes #86 and migration 015), merged into this branch without rebase on 2026-12-22. File hashes in EVIDENCE.md
Requested authorization: Alberto's approval of the exact bytes of `candidate-migration.sql`, `candidate-rollback.sql` and `candidate-verify.sql`, their staging target and order. This request runs no SQL on any hosted database, rewrites no data and deploys nothing.

## 1. Decision in one sentence

Approve (or change) the exact r04 candidate migration, rollback and verify script that add a database-maintained `updated_at`, stamped on insert and on update by the existing touch function, to `events` and `promoters`, before any application change is written.

## 2. What changed since r03

1. **Locks before the checks (rollback, and forward for consistency).** Both files now take `ACCESS EXCLUSIVE` on `public.promoters`, then `public.events`, right after the timeouts and before the guard, and hold them until `COMMIT`. In r03 the guard ran unlocked, so another session could add an index or change a trigger between the check and the `DROP`. The locks come before every check, the target check included, so a run with the wrong target takes both locks briefly before it is refused. A missing table now fails at the `LOCK` (`42P01`); the separate "table missing" checks are removed.
2. **Dependency check excludes only the column's own default.** r03 excluded every `pg_attrdef` row, so a generated column built on `updated_at` was not seen by the guard. r04 excludes the one row whose `objid` is that column's own default. Any index (plain, expression or partial), constraint, statistics object, generated column, view, policy or trigger that uses `updated_at` stops the rollback. r03's text called `DROP COLUMN` without `CASCADE` a second barrier; that is wrong for indexes, table constraints and statistics objects, which PostgreSQL drops silently with the column. Corrected.
3. **Triggers must have no arguments.** The rollback guard and the verify shape check require `tgnargs = 0`. The verify shape check now also requires no column list and no `WHEN`, as the rollback does.
4. **Verify script rewritten.** The r03 script passed even if `UPDATE` kept the old token, because insert and update got the same `now()` (reproduced, EVIDENCE E12). r04 puts a token of `2000-01-01` in the row, then proves on both tables that `UPDATE` replaces it with `now()`, that the old token then updates nothing, and that the new token updates one row. Explicit `BEGIN` and `ROLLBACK`; stops at the first error; prints this run's outcome before the `ROLLBACK`; timeouts set before the `DO` block; the test workspace has `created_by` `NULL`.
5. **Trigger lookups in the checks.** B3, A2 and R1 (section 8) find triggers by table, name and definition instead of by function.
6. **Numbering.** 016 proposed, not reserved until the file enters `migrations/`. Whichever of F4 (PR #99, candidate 017) and #94 is applied first takes the lower number. This replaces r03's "016 confirmed".
7. **Execution.** The three files were run on a throwaway local PostgreSQL 17 cluster (EVIDENCE E12). Never on a hosted database.

The forward's statements that change the schema (two `ADD COLUMN`, two `CREATE TRIGGER`) are byte-identical to the r03 forward Alberto accepted; the file's bytes differ (locks, removed table check, comments).

## 3. What follows from the decisions taken together

- **Schema (1a, 3a).** One additive migration: `events.updated_at` and `promoters.updated_at`, `timestamptz NOT NULL DEFAULT pg_catalog.now()`, and two `BEFORE INSERT OR UPDATE` row triggers on the existing `public.backbeat_touch_updated_at()`. Same column definition as `bookings` (001) and `booking_payments` (007); trigger function the same, timing extended to `INSERT`. Existing rows all get the migration's transaction time; no `UPDATE` of existing rows runs.
- **Token semantics (1a with rule A).** The token is the value the database last set, on insert or update. The app reads it, keeps it as the untouched string PostgREST returned, and sends it back; the action adds `.eq("updated_at", <token>)` to the same `UPDATE` that writes. Zero rows at another version → nothing written, distinct conflict. Every writer bumps it: the app, the 008 cascade that cancels the event of a cancelled booking, and the `ON DELETE SET NULL` on `artist_id`/`promoter_id` when an artist or promoter is deleted.
- **Transaction time.** `now()` is the transaction start time: two writes to the same row in one transaction get the same token, so a reader cannot tell them apart. Each app save is one statement in its own request transaction; the 008 cascade writes an event once inside the booking's transaction. Accepted as for `bookings` (r01 risk 2).
- **Deletion (owner).** Unchanged: `deleteEvent` and `deletePromoter` delete by id without a token, as `bookings` do.
- **No other schema change (2d).** `artists`, `bookings` and `booking_payments` already have the column and trigger; their adoption is app-only and separate. The 009 tables stay without a database-maintained token.
- **Fail closed (4a).** After the app PR, `updateEvent` and `updatePromoter` refuse a missing or malformed token with the conflict copy and write nothing. An editor opened before the app deploy has no token and must reload once.
- **Order (5a, 4a).** Migration on staging → verify (`candidate-verify.sql`) and postflight → merge the app PR. The migration alone changes no visible behavior (the app selects named columns, EVIDENCE E6). Rollback is the reverse: redeploy the app without the token, then run the rollback.
- **Migration number.** `migrations/016_event_promoter_version.sql`: 016 proposed, not reserved until the file enters `migrations/`. Whichever of F4 (PR #99, candidate 017) and #94 is applied first takes the lower number.
- **Authority.** Under r03 point 3 the triggers are a reserved change ("a constraint or trigger that changes writes", `architecture-decisions.md:24`): Alberto approves the exact bytes, target and order, applies them and runs the checks. No credentials, runner or generic SQL path is conferred by this request. Production is out of scope.

## 4. Questions of r02 and their answers (Alberto, relayed 2026-12-21; unchanged by the r03 review)

1. **Delete under rule A.** Stays as it is, as for bookings.
2. **Hosted PostgreSQL version.** Staging is PostgreSQL 17.11 (r02 A1 resolved: a non-volatile `ADD COLUMN ... DEFAULT` rewrites no row).
3. **Touch function body.** Keep the exact body check; the hash `ae8bee386e572d0d47bc511145201666` matches on staging.
4. **`bookings_updated_at` requirement.** Removed: not related to these tables.
5. **Verify script.** Yes, inside a rolled-back transaction. Added in r03, corrected in r04 after his review (section 2, point 4).
6. **Who runs the checks.** Alberto runs the staging checks himself.
7. **Conflict copy and recovery (product/UX, Simone).** Not answered by the owner; ordinary product/UX for Simone in the app PR, not decided by the implementer.

## 5. Candidate migration (review only)

File: `candidate-migration.sql`. Header `CANDIDATE - NOT APPLIED - FOR OWNER REVIEW`. Not under `migrations/`; if approved it becomes `migrations/016_event_promoter_version.sql` (016 proposed, not reserved).

- Explicit target `backbeat.event_promoter_version_target` = `development` or `hosted:hupkygptbvnzrihrlcxv` (staging, backbeat-staging), each matched against its single synthetic marker row, as 008 and 015 do. Production has no marker table and is refused.
- Locks `promoters`, then `events` (`ACCESS EXCLUSIVE`, the mode `ALTER TABLE` needs anyway) before the guard, held until `COMMIT`. App reads and writes on the two tables wait meanwhile; each lock wait is bounded by `lock_timeout`.
- Guard refuses unless: `backbeat_touch_updated_at()` returns `trigger` and its body has md5 `ae8bee386e572d0d47bc511145201666`; neither column nor either trigger exists (no partial state).
- Statements: `ALTER TABLE public.promoters ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`; same for `public.events`; `CREATE TRIGGER promoters_updated_at` and `events_updated_at`, `BEFORE INSERT OR UPDATE ... FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at()`; `NOTIFY pgrst, 'reload schema'`. One transaction, `lock_timeout` 3 s, `statement_timeout` 15 s.
- Not changed: no grant, column grant, role, policy or RLS; the touch function is reused, not replaced, so its body and ACL stay; no existing column, constraint, trigger or function altered; no other table.
- Trigger order on `events`: on `INSERT`, `events_enforce_booking` then `events_updated_at`; on `UPDATE`, `events_enforce_booking` (only `OF booking_id, workspace_id`), `events_keep_cancelled` (only `OF status, booking_id`), then `events_updated_at` (same-timing triggers fire by name). A refusal by the 008 guards writes nothing, token included.

## 6. Candidate rollback (review only)

File: `candidate-rollback.sql`, same header. If approved it becomes `ops/supabase/event-promoter-version/rollback.sql`.

- **Precondition stated in the file: run only after the app PR that uses the token has been removed** (an app version without the token redeployed). With the app PR still deployed and the columns gone, the event and promoter pages fail to load. The guard cannot check this; it is the operator's step.
- Locks `promoters`, then `events` (`ACCESS EXCLUSIVE`) before the guard, held until `COMMIT`.
- Same target and marker guard. Then, per table, it aborts unless the exact migration shape is present: column `timestamptz NOT NULL DEFAULT now()`; trigger `<table>_updated_at` enabled, bound to `backbeat_touch_updated_at()`, `BEFORE INSERT OR UPDATE FOR EACH ROW`, no column list, no `WHEN`, no arguments; no `pg_depend` entry on the column except the column's own default. Limit: `pg_depend` does not see function bodies, so a later plpgsql function that names the column would not be detected.
- Order: drop `events_updated_at` and `promoters_updated_at` first, then `ALTER TABLE ... DROP COLUMN updated_at` on both, one transaction. Triggers first, because the touch function assigns `NEW.updated_at`.
- `DROP COLUMN` without `CASCADE` still fails on a view, a policy or a generated column, but silently drops an index, a table constraint or a statistics object: for those the guard is the only barrier.
- Safe after rows were written: only the tokens are discarded; every other column of every row stays; no row deleted; `backbeat_touch_updated_at()` not dropped.

## 7. Candidate verify (review only)

File: `candidate-verify.sql`, same header. If approved it becomes `ops/supabase/event-promoter-version/verify.sql`. One paste in the staging SQL editor, after the migration, same explicit target.

- One transaction from `BEGIN` to `ROLLBACK`, timeouts set before the `DO` block. It writes one synthetic workspace (`created_by` `NULL`), promoter and standalone event. No existing row is read or changed.
- Eleven checks: shape of both triggers; then on each table:
  1. insert sending `infinity` stores `now()`;
  2. the row holds the old token `2000-01-01`, different from `now()`, and the trigger is enabled again;
  3. an `UPDATE` filtered on the old token and not sending `updated_at` (the app's save) matches one row and stores `now()`;
  4. the old token then matches zero rows and the row is unchanged;
  5. the new token matches one row, and `infinity` sent for `updated_at` is overridden.
- Step 2 needs the table's trigger disabled, because the trigger overrides every written value. This happens only inside the rolled-back transaction, under `SHARE ROW EXCLUSIVE` locks on promoters, then events: reads continue, writes to the two tables wait, and no other session writes while a trigger is off.
- Success: the last result set is `SUMMARY | ALL PASS | pass=11 of 11`, plus one row per check. The report is local to the transaction, so it cannot come from an earlier run.
- Failure: the script stops at the first error, `EVENT_PROMOTER_VERSION_VERIFY_FAILED: <check>`, and prints no report. The aborted transaction cannot commit; if the session stays open, send `ROLLBACK;`.
- Not verified: how the hosted SQL editor displays a result set followed by `ROLLBACK`. If it shows neither rows nor an error, treat the outcome as unknown and run the file with `psql -v ON_ERROR_STOP=1`.
- Runs as the owner of the tables. RLS and grants are not exercised (unchanged).

## 8. Verification (run on staging by Alberto; nothing here has been run on staging)

All checks are read-only `SELECT`s, except the apply, the verify script (rolled back) and the rollback.

**Before applying (B):**
- B1. Marker: `SELECT id, environment, synthetic_only FROM public.runtime_environment;` → exactly one row `backbeat-staging | staging | true`.
- B2. Columns absent: `SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('events','promoters') AND column_name='updated_at';` → 0 rows.
- B3. Triggers, by table, name and definition: `SELECT tgrelid::regclass AS tbl, tgname, tgenabled, pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal AND (tgrelid IN ('public.events'::regclass, 'public.promoters'::regclass) OR (tgrelid, tgname) IN (('public.artists'::regclass, 'artists_updated_at'), ('public.bookings'::regclass, 'bookings_updated_at'), ('public.booking_payments'::regclass, 'booking_payments_updated_at'))) ORDER BY 1, 2;` → 5 rows, all `O`: `events_enforce_booking` and `events_keep_cancelled` on `events` (008), and `artists_updated_at`, `bookings_updated_at`, `booking_payments_updated_at`, each `BEFORE UPDATE ON <its table> FOR EACH ROW EXECUTE FUNCTION backbeat_touch_updated_at()`. None on `promoters`; no `events_updated_at` or `promoters_updated_at`. Any other row on `events` or `promoters` is unexpected: stop.
- B4. Function body and ACL: `SELECT md5(prosrc), prorettype::regtype, proacl FROM pg_proc WHERE oid = to_regprocedure('public.backbeat_touch_updated_at()');` → `ae8bee386e572d0d47bc511145201666` (owner: matches), `trigger`, no `EXECUTE` for `PUBLIC`, `anon`, `authenticated`.
- B5. Version: `SHOW server_version;` → 17.11 (owner).
- B6. Baseline: `SELECT count(*) FROM public.events; SELECT count(*) FROM public.promoters;` and `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name IN ('events','promoters') ORDER BY 1,2;` and `SELECT tablename, policyname, cmd, roles FROM pg_policies WHERE tablename IN ('events','promoters');`.

**After applying (A):**
- A1. Columns: `SELECT table_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('events','promoters') AND column_name='updated_at';` → two rows, `timestamp with time zone`, `NO`, `now()`.
- A2. Triggers: the B3 query returns the same 5 rows plus two, both `O`: `CREATE TRIGGER events_updated_at BEFORE INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION backbeat_touch_updated_at()` and `CREATE TRIGGER promoters_updated_at BEFORE INSERT OR UPDATE ON public.promoters FOR EACH ROW EXECUTE FUNCTION backbeat_touch_updated_at()` (the function may print with the `public.` prefix, depending on `search_path`).
- A3. No row rewritten or lost: row counts equal B6; `SELECT count(DISTINCT updated_at) FROM public.events;` and the same for `promoters` → 1 each if no row was written since the migration.
- A4. Grants, policies, RLS and function ACL equal B4/B6; `SELECT relname, relrowsecurity FROM pg_class WHERE oid IN ('public.events'::regclass,'public.promoters'::regclass);` → both `true`.
- A5. `candidate-verify.sql` → `SUMMARY | ALL PASS | pass=11 of 11`, no error. Then the B3 query again: same 7 rows, all `O`.

**After rollback (R):**
- R1. B2 returns 0 rows again; the B3 query returns exactly its 5 rows from before the migration, same definitions, all `O`.
- R2. `backbeat_touch_updated_at()` still present with the B4 body and ACL.
- R3. Row counts equal (or differ only by real app activity since); grants, policies and RLS equal B6/A4.

## 9. Recorded follow-ups, not designed here

- Separate app-only PR, after #93 and #86 (Alberto, 2026-12-18): adopt the existing `updated_at` as the rule A token for `artists`, the `booking_payments` edit and `bookings.transport_to_city`. No migration.
- `bookings` insert-time token gap: `bookings_updated_at` is `BEFORE UPDATE` only (001:176-177), so a client can choose a booking's initial `updated_at` on insert, as `events`/`promoters` could under r02. Recorded in `docs/BACKLOG.md` F46 for the owner to assess later; not changed here.
- EVENT-01/PROMOTER-01 app PR (after this migration is applied): conflict copy and recovery action are Simone's product/UX choice.

## 10. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence reference / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source, `8a0f852`) | `events` and `promoters` have no `updated_at` and no trigger that updates `updated_at`; `events` has the 008 `BEFORE INSERT/UPDATE` guards | EVIDENCE E1, E5 |
| F2 | VERIFIED (source) | The copied column: `bookings.updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`; `bookings_updated_at` is `BEFORE UPDATE` only | EVIDENCE E2, E3 |
| F3 | VERIFIED (source) | Table grants and `FOR ALL` policies on both tables cover a new column without change; `authenticated` can `INSERT` and send `updated_at` | EVIDENCE E4, E10 |
| F4 | VERIFIED (source) | 008 triggers on `events` and the cascade/FK writers that bump the token | EVIDENCE E5 |
| F5 | VERIFIED (source) | The app reads both tables only by named columns; the version pattern rejects `infinity` | EVIDENCE E6, E7, E10 |
| F6 | VERIFIED (repository, 2026-12-22) | F46 is used by no other row on `staging` (which also has F45 and F47) | EVIDENCE E8 |
| F7 | REPORTED (Alberto, relayed by Simone) | 2026-12-18: 1a, 2d, 3a, 4a, 5a, 6a. 2026-12-21: r02 review; staging PostgreSQL 17.11; touch function hash matches on staging. 2026-12-22: r03 forward accepted; r04 changes in section 2 | Owner messages, not in the repository |
| F8 | VERIFIED (throwaway local PostgreSQL 17.12) | The three r04 files run and behave as described; the r03 verify passes when `UPDATE` keeps the old token, the r04 one fails | EVIDENCE E12 |
| U1 | UNKNOWN (to the agent) | Exact staging shape of `events`, `promoters`; no hosted database was read for this request | Checks B1-B6 by Alberto |
| U2 | UNKNOWN | Behavior on hosted staging (17.11, Supabase roles, SQL editor display): the local cluster uses a stub auth schema and a superuser | Section 8, by Alberto |

## 11. Work state and package

Paused: EVENT-01 and PROMOTER-01 implementation, pending Alberto's approval of the r04 bytes, target and order, and the migration being applied on staging.
Independent authorized work: none started here. PRs #88, #91, #97, #98, #99 not touched.
Actions performed: source analysis, this package, three review-only SQL files, a local run on a throwaway cluster deleted afterwards, merge of `origin/staging`, notes in `docs/HANDOVER.md`, `docs/BACKLOG.md` and `docs/fix-handoff-20261207.md`. No app code, test, migration or ops file changed by this request; no hosted database read or written.
Unrun checks: any execution on a hosted database; all of section 8 on staging; real-browser two-tab run.
Attachments: `EVIDENCE.md`, `candidate-migration.sql`, `candidate-rollback.sql`, `candidate-verify.sql`, `package.json`.
Delivery status: this folder is in PR #94 to `staging` on GitHub, readable by Alberto; the ZIP is in Simone's local request folder (`~/Projects/backbeat-requests/`) for attachment.
