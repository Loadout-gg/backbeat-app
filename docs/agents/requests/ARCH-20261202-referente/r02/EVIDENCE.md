# Evidence for ARCH-20261202-referente / r02

## Source authority

- Observed at: 2026-12-02 (Europe/Rome), after #51 merged.
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `5cb86d18d2f495e5be19b1d496f86fb1d30bbcdb` (Merge PR #51). #36 merged at `b790e4f252f09051431a2c6b17fd7680bb332310` (tree identical to the reviewed candidate `054696c`). r01 used `87b499833dc1c38586a7090b9e6cb6dc1b200cfc`.
- Worktree state: `docs/arch-referente-r01` with `origin/staging` `5cb86d1` merged in (no rebase); clean apart from this branch's documentation. Only the r02 package, `docs/HANDOVER.md` and `docs/BACKLOG.md` are changed by this refresh; r01 is unchanged.
- Method: static read of repository files and Git objects at the baseline, plus a read of Alberto's #36 staging record through the GitHub API. No SQL, migration, database, Supabase project, Auth, Vercel or browser access. No test was run.
- Product source: PDR v0.1 (owner Simone, 2026-11-27), `https://claude.ai/artifact/P2DHXpZo63obETd3B8MvsF`. The agent did not open it in this session; requirements below are as restated in Simone's task brief. The link may not be accessible to Alberto; the restated requirements are self-contained in REQUEST.md §1.
- Applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md) (roles/membership, RLS/grants and isolation are reserved; approval before activation). No decision on a referente, assignment, notification or audit model found (`NONE_FOUND`).

### Pinned source hashes (SHA-256, at the source baseline)

| Repository-relative path | SHA-256 |
|---|---|
| `AGENTS.md` | `87761d29ee3d59a9cd94d61dffb56add07ce40376e3fcd6c4fe758192bbbe253` |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/003_access_foundation.sql` | `ecf4309da77217ce404bc98dd8c9eb900f93e921ef83280e893ff6a5381fc0b5` |
| `migrations/008_booking_event.sql` | `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467` |
| `migrations/009_booking_travel_stays.sql` (identical at `054696c`; equals the applied file hash in E19) | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` |
| `migrations/010_booking_payment_history.sql` | `45ba16a968095f8c3ae1c4484a212d1b880ef705dc0e3c76c8390928d66536ab` |
| `lib/actions/bookings.ts` | `757c4cb433138d7801856da5cc09be2e8ebfcbc9daa885961e5c7b4c9fe6548d` |
| `lib/actions/artists.ts` | `f161b6c60ee1733104bd03256f9ca5996fca4609044a2f60463f0fa9f5afe83c` |
| `lib/actions/workspace.ts` | `857fefc5a77efb63fc88ec8065f9f1c9f2e92844bc2826b2119d644017215e2d` |
| `app/dashboard/bookings/page.tsx` | `52a5bba09274323af2399d1affde08a726e6916957136ad8653246af5d158a76` |
| `app/dashboard/artists/artists-list-client.tsx` | `be01f32fd9f08da71c1573d69b5ff5e8adc17e4a4b59c8a979aaa8f1642e7683` |
| `docs/agents/architecture.md` | `1156cc6250b926a3501e996d8dd97db9bba601251f0127804b15e1705de4b899` |
| `tests/sql/run-local.sh` | `b6b4db8df45ea0d961f84c55bc14d66d0efac7af5642bbc516e07933816797df` |
| `docs/BACKLOG.md` (at the baseline, before this branch's edit) | `409fe224b675ef0bbca6920e700fea29613c9e11cf63eb5da8560b72c8b4baba` |

## Evidence ledger

All entries are static source inspection at the baseline above: not proof of the effective state of any database.

| ID | Exact source/anchor | Observation | Limits |
|---|---|---|---|
| E1 | `migrations/001_development_schema.sql:41-47` | `workspace_members`: PK `(workspace_id, user_id)`, no surrogate id; `role` CHECK `('admin','member')`; `status` CHECK `('active','inactive','pending')`, default `active`. FKs to `workspaces` and `auth.users`, both `ON DELETE CASCADE`. | — |
| E2 | `migrations/003_access_foundation.sql:98-105`, guard `:7-16` | Role CHECK widened to `('master','admin','member')`; creator admins promoted to `master`. Guard refuses any target except the `backbeat-dev` / `development` synthetic marker. | Whether staging has `master` is UNKNOWN (U1): staging marker is `backbeat-staging` (`docs/HANDOVER.md`, "Supabase projects"), which this guard refuses, although staging is stated to hold 001–010. |
| E3 | `migrations/001_development_schema.sql:233-244`; `003:166-173` | `membership_read`: an active member can read every membership row of the workspace (user_id, role, status). No membership UPDATE/DELETE grant or policy ("FK cascades still clean up"); 003 also revokes INSERT and drops the bootstrap policy. | — |
| E4 | `lib/actions/*` (grep for `workspace_members`, `master`, `role`, `inactive`) | Only `lib/actions/workspace.ts:120-125` reads membership (active check in `getCurrentWorkspaceId`). No app code reads or enforces a role. No action invites, deactivates or removes a member. | Grep scope: `app/`, `lib/`, `components/` excluding tests. |
| E5 | `docs/BACKLOG.md` F4; `docs/agents/architecture.md` "Session, tenant and role semantics" | F4 (team, invitations, member management, role matrix + RLS, "data on removal") is `Needs decision`. Architecture contract: policies use active membership only and do not define a `master/admin/member` CRUD hierarchy; "do not invent role-specific permissions from role names". | — |
| E6 | `migrations/001_development_schema.sql:245-256`, `:202-203` | `artist_access`, `booking_access`: `FOR ALL` with `backbeat_is_active_member(workspace_id)`; `authenticated` has table-wide SELECT/INSERT/UPDATE/DELETE on artists and bookings. Any active member can write any column directly through the Data API. | Effective staging grants not read. |
| E7 | `migrations/001_development_schema.sql:208-209` | `profile_read`: a user reads only their own profile. A member cannot read another member's name. | — |
| E8 | `migrations/001_development_schema.sql:106-107`; `008_booking_event.sql:159-160, 166-167` | Same-workspace composite FK pattern: `(workspace_id, x_id) REFERENCES t(workspace_id, id)`. Column-list `ON DELETE SET NULL (artist_id)` / `(promoter_id)` already used; `events.booking_id` uses `ON DELETE NO ACTION`. | — |
| E9 | `migrations/001_development_schema.sql:80`, `:123-124` | `artists` has `UNIQUE (workspace_id, id)`; bookings reference artists by composite FK. | — |
| E10 | `lib/actions/bookings.ts:181-249` | `createBooking`: reads the artist in the current workspace, copies a percent commission default once at creation (precedent for creation-time inheritance), inserts with `status 'in_progress'`. | — |
| E11 | `lib/actions/bookings.ts:400-498` | `updateBooking`: zod allowlist (`updateBookingSchema`) → `dbPatch`, workspace-scoped `.update(dbPatch)` at `:496-498`. No referente field. | — |
| E12 | `lib/actions/artists.ts:235-266` | `updateArtist`: workspace-scoped read then field-by-field update. No owner/assignee field. | — |
| E13 | `lib/actions/bookings.ts:80`, `:128-163`; `app/dashboard/bookings/page.tsx:25-70`; `app/dashboard/artists/artists-list-client.tsx:54` | Bookings list: server projection `BOOKING_LIST_COLUMNS`, optional `artistId` filter, status filter from `?status=` applied in the page. Artists list: client-side text filter. No per-member filter. | — |
| E14 | `migrations/009_booking_travel_stays.sql:288-315, 418-431, 481-499, 1118-1121` | Audit precedent: append-only `artist_travel_document_audit`, no FKs (never rewritten by cascade), `actor_id` (NULL = operator), fixed-code `detail`, DB timestamp/sequence, single SECURITY DEFINER writer, BB012 trigger refusing UPDATE/TRUNCATE and DELETE except inside the retention purge (transaction-local marker `backbeat.travel_audit_retention` set at `:1118`). Rollback renames tables to `*_rollback_backup` (`ops/supabase/booking-travel/rollback.sql:2, 103`). | Merged (#36) and applied on staging (E19); not re-reviewed here. |
| E15 | `migrations/009_booking_travel_stays.sql:12, 329-340` | 009 adds columns to `artists` (`date_of_birth`) and `bookings` (`transport_to_city`): same tables a referente migration would alter. SQLSTATE map at `:12`: 006 BB001–BB003, 007 BB004–BB005, 010 BB006–BB007, 008 BB008–BB011, 009 BB012–BB021. Next unused: `BB022`. | Not a reservation. |
| E16 | `git ls-tree 5cb86d1 migrations/` | Staging tree: 001–010. Next unused number: `011`. | Not a reservation. Database contents 001–010 as stated by Simone (task brief, 2026-12-02); only 009 is confirmed by an owner record (E19). |
| E17 | `tests/sql/booking-event.sql:367-396`; `tests/sql/run-local.sh:1-17` | Two-session race pattern via `dblink` on a throwaway local PostgreSQL 17 cluster with an auth stub; suite is not part of CI. | Local PASS is not hosted proof. |
| E18 | `docs/HANDOVER.md` "Supabase projects" | Staging ref `hupkygptbvnzrihrlcxv`; production ref forbidden to agents. | Stated by Simone, not agent-verified. |
| E19 | [#36 comment 7351250716](https://github.com/Loadout-gg/backbeat-app/pull/36#issuecomment-7351250716) (DerekLoadout, 2026-12-02) | Merge of `054696c` authorized for staging only; 009 applied by Hermes for Alberto to `hupkygptbvnzrihrlcxv` only: PREFLIGHT READY, POSTFLIGHT OK (100 checks), reviewed file sha256 `c84d736a…9f93`; six new tables with RLS, empty; scans bucket absent, `TRAVEL_DOC_SCANS_ENABLED` unset (default off). Merge `b790e4f`; post-merge CI red only on the `ws` advisory, fixed by #51 (`5cb86d1`). | Owner record; not agent-verified against the database. |
| E20 | `migrations/009_booking_travel_stays.sql:13-17, 30-44`; `migrations/010_booking_payment_history.sql:9-12, 19-25` | Target-binding guard: explicit `SET backbeat.<name>_target` to `development` (marker `backbeat-dev`) or `hosted:hupkygptbvnzrihrlcxv` (marker `backbeat-staging`); production has no marker table and is not an allowed target. | Pattern for a future 011 guard; not a decision. |

## Existing versus proposed behavior

| Concern | Today (source) | Required by PDR (not approved) |
|---|---|---|
| Visibility | Every active member reads/writes every artist and booking (E6) | Unchanged |
| Ownership / assignee | None (E10–E12) | One optional referente per artist and per booking |
| Roles | No app enforcement; DB role set differs by environment (E2–E5) | master/admin may assign anyone; member may self-assign only into an empty slot |
| Membership end | No path exists (E3, E4) | Referente reverts to "to assign", history kept |
| Member names | Own profile only (E7) | Referente name presumably shown to colleagues (U3) |
| Filters | Status / artist / text (E13) | My artists, my bookings, to assign |
| History | Only the 009 travel-document audit, live on staging (E14, E19) | Who/when/from/to, in the first slice or later (Q3) |

## Verification records

None executed by the agent. All checks are `NOT_RUN` (read-only documentation task; no authorized environment). The only verification result cited is Alberto's 009 staging record (E19).

## Unknowns and decision sensitivity

- U1: staging role CHECK values (003's guard refuses the staging marker; E2, E16). If `master` is absent, a rule naming master/admin reduces to admin, and any option must not assume 003. Resolve: read-only catalog query by an authorized owner, e.g. `pg_get_constraintdef` of `workspace_members_role_check` on staging.
- U2: number of active members per staging workspace and whether any non-creator membership exists. Without F4 there is no supported way to add one; the feature cannot be exercised end-to-end.
- U3: whether colleagues must see the referente's name (needs a new cross-member profile read, reserved).
- U4: notification channel/infrastructure: none in source; out of the first slice.

## Sanitization and delivery checks

- [x] No credentials, tokens, passwords, environment-file contents or real customer data.
- [x] No private absolute machine paths, raw logs or repository dump.
- [x] Only REQUEST.md and EVIDENCE.md attached; sources cited by repository path at the recorded commit, plus one public PR comment link (E19).
- [x] Manifest hashes and ZIP members checked after the last edit (see PR body); manifest does not hash itself.
- [ ] Delivery to Alberto: PR #50 on `Loadout-gg/backbeat-app` carries r01 and r02; Alberto's actual receipt is not verified.
