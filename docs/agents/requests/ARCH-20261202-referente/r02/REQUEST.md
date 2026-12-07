# Architecture request: ARCH-20261202-referente / r02 / Referente (work owner) for artists and bookings

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-02; product source PDR v0.1 (2026-11-27), `https://claude.ai/artifact/P2DHXpZo63obETd3B8MvsF` (not opened by the agent; requirements restated in §1)
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `5cb86d18d2f495e5be19b1d496f86fb1d30bbcdb` (Merge PR #51; includes #36 merged at `b790e4f`). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Supersedes: [r01](../r01/REQUEST.md) (delivered in PR #50 on baseline `87b4998`, not answered; kept unchanged). What changed is listed in §0.
Requested authorization: architecture/specification decision only. Implementation, migration bytes, staging apply and any production step are separate, later gates.

## 0. Changes from r01

r01 was delivered as frozen bytes in PR #50 and has no decision from Alberto. r02 refreshes the evidence only; requirements (§1), options, recommendation and the question set are unchanged in substance.

- Baseline moved from `87b4998` to `5cb86d1`. #36 is merged (`b790e4f`); migration 009 was applied on staging `hupkygptbvnzrihrlcxv` by Hermes for Alberto, with scans off (F8, E19). #51 (dependency overrides) explains the red `Quality` on #50; it does not touch this package.
- The 009 audit pattern (E14) is now merged and applied on staging, not a candidate. Its bytes are unchanged (`c84d736a…`), so the anchors are the same; E15's range is corrected to `:329-340`.
- The staging tree and, as stated, the staging database hold 001–010. `011` is still the next unused number; the "after 009 on #36" ordering condition is gone (§6, Q5). The next unused SQLSTATE after 009's `BB012-BB021` is `BB022` (stated, not reserved).
- 009's staging guard (`hosted:hupkygptbvnzrihrlcxv` → marker `backbeat-staging`) is the current target-binding precedent for a referente migration (E20). U1 stays UNKNOWN: 003's guard refuses the staging marker.
- Wording: inside §1 (kept verbatim) "r01" means the first implementation slice, not a request revision; elsewhere r02 now says "first slice".
- Line anchors re-verified at `5cb86d1`; `updateArtist` moved to `lib/actions/artists.ts:235-266` (E12). Pinned hashes regenerated.

## 1. Decision in one sentence

Choose how Backbeat stores and enforces an optional **referente** (the agency member responsible for an artist or a booking): where the assignment lives (columns or assignment table), which layer enforces the self-assign rule and membership-end reset, and whether change history ships in r01, so that agencies can split work ("my artists", "my bookings", "to assign") without changing who can see or edit anything.

Product requirements (Simone, PDR v0.1; decided as product need, **not** an access grant):

1. Referente = work split, not visibility. Every active member still sees and works on everything (PDR principle 3; r03 point 3 unchanged).
2. At most one referente per artist and per booking; optional (null = "to assign").
3. A new booking inherits the artist's referente at creation; afterwards the booking's referente is edited independently.
4. Filters: my artists, my bookings, to assign.
5. Assignment rule: a member may assign **themselves** only into an empty slot; master/admin may assign, reassign or clear anyone. A non-admin cannot take over or clear another member's slot.
6. A member who becomes inactive or is removed: their artists and bookings return to "to assign"; history is kept.
7. Notifications go to opted-in members and always to the referente. Delivery infrastructure is undecided: out of scope for r01.
8. Never lose history: changes should be traceable (who, when, from, to). Timing (r01 or later) is Q3.

## 2. Why this is an architecture question

- It adds an actor-dependent write rule keyed on **role**, which no layer enforces today: business RLS is "active member, all operations" ([E6](EVIDENCE.md#evidence-ledger)); no app code reads a role ([E4](EVIDENCE.md#evidence-ledger)); the architecture contract forbids inventing role permissions from role names (E5). Roles/membership, RLS/grants and isolation are reserved under [r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md).
- It references `workspace_members`, a reserved table, and requires behavior on membership end, for which **no path exists** (no UPDATE/DELETE grant or action; E3, E4). Member management is backlog F4, `Needs decision`.
- The DB role set differs by environment: `master` comes from 003, whose guard accepts only the development marker (E2). Staging is UNKNOWN (U1).
- Showing a referente's name to colleagues would need a cross-member profile read; today each user reads only their own profile (E7). That is a new sensitive read.
- It adds public action/DTO fields (`createBooking`, `updateBooking`, `updateArtist`, list projections) and an audit table following the 009 pattern (E14), merged in #36 and applied on staging.

## 3. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence / how to resolve |
|---|---|---|---|
| F1 | VERIFIED | Membership key is `(workspace_id, user_id)`; status `active/inactive/pending`; FKs cascade on workspace or auth-user delete. | E1 |
| F2 | VERIFIED | Active members can already read co-members' `user_id`, `role`, `status`; not their names. | E3, E7 |
| F3 | VERIFIED | Any active member can UPDATE any artist/booking column through the Data API (table grants + active-member RLS). | E6 |
| F4 | VERIFIED | No invite, deactivate or remove path exists in source or grants. | E3, E4 |
| F5 | VERIFIED | Same-workspace composite FK with column-list `ON DELETE SET NULL (col)` is an established pattern. | E8 |
| F6 | VERIFIED | Staging migrations tree: 001–010 (009 merged with #36); next unused number is `011`. The staging database holds 001–010 as stated in Simone's task brief; 009 is confirmed by Alberto's record. | E16, E19 |
| F7 | VERIFIED | A local two-session `dblink` race test pattern exists (not in CI). | E17 |
| F8 | VERIFIED (owner record) | 009 applied on staging only, preflight READY, postflight OK (100 checks), reviewed file sha256 `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93`; scans off (no bucket, `TRAVEL_DOC_SCANS_ENABLED` unset). Its audit table, append-only guard and transaction-local marker are live on staging. | E19 |
| A1 | ASSUMPTION | The referente column stores the member's `user_id` (no membership surrogate id exists); "referente_member_id" in the brief = `referente_user_id` FK to `(workspace_id, user_id)`. | E1; Alberto confirms naming |
| A2 | ASSUMPTION | Only `active` members are assignable; `pending` is not. | PDR rule 6; confirm |
| A3 | ASSUMPTION | Role is read from `workspace_members.role` of the actor in the row's workspace at write time. | E1 |
| U1 | UNKNOWN | Whether staging's role CHECK includes `master`. 003's guard accepts only the development marker (E2), yet staging is stated to hold 001–010, so 003 reached staging by an unrecorded path or not as written (same pattern as the open 004 question in HANDOVER). | Read-only catalog check by an authorized owner; decides the role predicate |
| U2 | UNKNOWN | Whether any staging workspace has more than one active member. Without F4 the feature cannot be exercised end-to-end. | Owner readback; decides sequencing vs F4 (Q7) |
| U3 | UNKNOWN | Whether colleagues must see the referente's display name (product says yes implicitly). | Simone (need) + Alberto (exposure, Q6) |
| U4 | UNKNOWN | Notification infrastructure and opt-in storage. | Later slice; no design here |

## 4. Options and recommendation

Common to A and B: `artists.referente_user_id uuid NULL` and `bookings.referente_user_id uuid NULL`, each with `FOREIGN KEY (workspace_id, referente_user_id) REFERENCES workspace_members(workspace_id, user_id) ON DELETE SET NULL (referente_user_id)` (E8 pattern; guarantees same workspace and that the user is a member); partial indexes `(workspace_id, referente_user_id)` and `(workspace_id) WHERE referente_user_id IS NULL` for the filters.

| Option | What changes / stays | Benefit | Tradeoffs and risk | Evidence / unknowns |
|---|---|---|---|---|
| **A** Columns + DB enforcement | Columns above. `BEFORE INSERT OR UPDATE OF referente_user_id` trigger on artists and bookings: assignee must be an `active` member; non-admin actor may only set self when `OLD` is null, may not change or clear a non-null value; INSERT on bookings also allows the artist's current referente (inheritance). Actor role from a narrow `STABLE SECURITY DEFINER` helper (actor's role in that workspace). `AFTER UPDATE OF status ON workspace_members` trigger nulls the member's referente slots when status leaves `active` (bypassing the assignment rule through a transaction-local marker, as 009 does for retention). Server actions add compare-and-set (`.is('referente_user_id', null)` for self-assign) and fixed error copy. | Rule holds for every client, including direct Data API writes (F3). Race-safe: row lock + trigger re-reads `OLD`. Deactivation handled whenever and however status changes, including a future F4 action or an operator. | Triggers on a reserved table (`workspace_members`) and role-aware DB logic: largest reserved surface. Rule must work with and without `master` (U1). Trigger interplay with 006/007/008/010 booking triggers must be tested. | E1–E8, E14; U1 |
| **B** Columns + server-action enforcement | Same columns and FK. Rule implemented only in `updateArtist` / `updateBooking` / a new `assignReferente` action using the ordinary session: read actor role, compare-and-set update. Deactivation reset in "the membership-removal action". | Smallest DB change: no trigger, no `workspace_members` change. Easier to iterate on staging. | **Bypassable**: any active member can set or clear any referente directly via the Data API (F3), so rule 5 is advisory. **Deactivation unimplementable today**: no removal action exists (F4); operator/SQL status changes would leave stale referenti. The FK still handles hard delete. Role read in app is new app-side role logic (E5). | E3–E6, E11, E12 |
| **C** Assignment table | `referente_assignments(id, workspace_id, subject_kind 'artist'/'booking', subject_id, user_id, assigned_by, assigned_at, ended_at, ended_by, end_reason)`; partial UNIQUE `(workspace_id, subject_kind, subject_id) WHERE ended_at IS NULL`; composite FK to membership; history is the table itself. Enforcement via RLS/trigger (as A) or actions (as B). | History built in; concurrency via unique violation; no change to artists/bookings rows. | New exposed table with RLS/grants (reserved). Polymorphic subject has no FK to artists/bookings: needs two tables or triggers for integrity and for subject delete. Every list/filter needs a join; booking inheritance reads another table. Ended rows on membership delete conflict with "history kept" if FK cascades. Most code and test surface. | E8, E13, E14 |

Recommendation (**recommendation only, not approval**): **Option A**, with the enforcement in the database and the action as UX layer, membership end via the status trigger plus `ON DELETE SET NULL (referente_user_id)`, and a small append-only `referente_audit` table in the first slice (009 audit pattern: no FKs, DB timestamp, `actor_id`, `subject_kind`, `subject_id`, `from_user_id`, `to_user_id`, fixed `reason` code such as `assign/reassign/clear/inherit/membership_end`, written by the same trigger). Reasons: only A makes rule 5 true for every writer (F3); only a DB trigger catches membership end regardless of which future path changes status (F4); history added later cannot recover earlier changes. C's history benefit is achieved more cheaply by the audit table.

Rejected alternatives examined: RLS `WITH CHECK` alone (cannot compare `OLD` with `NEW`, so cannot express "only into an empty slot"); application-side history only (lost on direct writes).

## 5. Impact and compatibility

| Category | A | B | C |
|---|---|---|---|
| Files / callers | New `migrations/011_*.sql` + ops preflight/verify/rollback; `lib/actions/bookings.ts` (`createBooking` copies artist referente, `updateBooking` allowlist, list projection), `lib/actions/artists.ts`, new assign action; booking/artist editors and list pages | Same app files, migration without triggers | New table, RLS, grants; all list reads gain a join |
| Data flow | Server action → ordinary session → trigger validates | Server action only | Server action → table |
| Schema / existing data | Additive nullable columns, all existing rows null ("to assign"); idempotent `IF NOT EXISTS` + guard | Same, no triggers | Additive table |
| Tenancy / RLS / roles | No visibility change; DB reads role (reserved); trigger on `workspace_members` (reserved) | No RLS change; role read in app; rule bypassable | New RLS + grants (reserved) |
| API / DTO / validation | New optional `referente_user_id` in action inputs and list/detail DTOs; error copy for `slot taken` / `not allowed` (new SQLSTATE after 009's `BB012-BB021`; `BB022` is next unused, not reserved) | Same, no DB error codes | New DTO shape |
| Privacy | User UUID already readable by members (F2). Names need a reserved read decision (Q6). Not added to artist CSV export unless decided | Same | Same plus assignment history visible to members |
| Runtime / dependencies | None new | None | None |
| Operations | Migration apply by Alberto on staging; production later | Same | Same |
| Performance | Two partial indexes per table; trigger per write of that column only | Indexes only | Join per list read |
| UI / accessibility | Referente select (self-assign button for members, full list for admins), "to assign" badge, three filters | Same | Same |
| Testing | SQL suite: rule matrix per role, two-session self-assign race via `dblink` (E17), deactivation reset, hard delete SET NULL, inheritance, audit rows, cross-workspace FK refusal; unit tests for actions and filters | Unit tests only for rule; SQL for FK | SQL + unit, larger |
| Concurrency (two members self-assign same empty slot) | Second UPDATE waits on row lock, trigger sees non-null `OLD` → refused | CAS `WHERE referente_user_id IS NULL` → 0 rows for the second; but a direct API write ignores CAS | Unique violation for the second |
| Docs | Contract doc + register entry after decision | Same | Same |

## 6. Rollout, rollback and failure states

- Order: next migration number **`011`**, after 009 and 010, both already on the staging database (stated, not reserved). 011 does not depend on 009 objects; both alter `artists` and `bookings` with distinct columns (E15). Migration before app deploy (app reads the column).
- Guard: explicit target bound to its marker as 009 and 010 do (`development` → `backbeat-dev`, `hosted:hupkygptbvnzrihrlcxv` → `backbeat-staging`; production not an allowed target, E20), plus `workspace_members` PK shape, RLS on, and expected role CHECK (branching on U1).
- Rollback: drop triggers, functions, indexes, FKs and columns; the audit table is renamed to a `_rollback_backup` (009 precedent), never dropped implicitly. Losing assignments on rollback is data loss of the referente only; Alberto decides whether rollback must preserve them first.
- Stop conditions: guard failure, unexpected role set, any existing booking trigger conflict in tests.

## 7. Acceptance and smallest next step

| Check | Observable outcome | Test | Authority |
|---|---|---|---|
| AC1 | Visibility unchanged for every active member | SQL: member B reads/writes A's artist and booking | Local throwaway cluster |
| AC2 | Member self-assigns only into empty slot; cannot reassign or clear another's | SQL role matrix | Local |
| AC3 | Admin (and master if present) assign/reassign/clear any active member | SQL | Local |
| AC4 | Two-session race: exactly one self-assign wins | SQL `dblink` (E17 pattern) | Local |
| AC5 | Status → inactive or membership delete: slots null, audit row `membership_end`, booking/artist rows kept | SQL | Local |
| AC6 | New booking inherits artist referente; later independent | SQL + unit (`createBooking`) | Local |
| AC7 | Cross-workspace or non-member referente refused | SQL FK | Local |
| AC8 | Filters my artists / my bookings / to assign | Unit + component | Local / CI |
| AC9 | Staging catalog readback after apply | Owner postflight | Alberto, staging target |

Smallest sequence after approval: (1) resolve U1/U2 by owner readback; (2) migration 011 (on top of 001–010) + ops scripts + SQL tests on a branch to `staging`; (3) actions and DTO; (4) UI and filters; (5) Alberto applies 011 on staging, then merge/deploy. Notifications: separate later request.

## 8. Explicit questions for Alberto

1. **Option**: A, B, C, or a different plan?
2. **Enforcement layer**: rule 5 in the database (trigger + role helper), in server actions only, or both?
3. **History**: append-only `referente_audit` in the first slice, or deferred (accepting that changes before it are untraceable)?
4. **FK on membership delete**: `ON DELETE SET NULL (referente_user_id)` (recommended), `RESTRICT`/`NO ACTION` (would block auth-user and membership deletion), or other?
5. **Migration number and order**: confirm `011`, applied after 009 and 010 (both on staging), with the 009/010 target-marker guard.
6. **Referente display name**: may colleagues read each other's display name (new cross-member profile read, e.g. a narrow function returning names of active co-members), or show only "Me / Another member / To assign"?
7. **Sequencing vs F4**: proceed before member management exists (feature testable only by SQL/fixtures), or wait for F4?
8. **Roles**: confirm the rule for `master` where it exists and the treatment of `pending` members.
9. **Authorized scope after decision**: specification only, or bounded local implementation of the chosen option (branch + PR to `staging`, no apply)?

## 9. Work state and package

Paused: all referente implementation (schema, actions, UI, filters).
Independent authorized work: none in this branch.
Actions already performed: read-only source and Git-object inspection at `5cb86d1`; read of Alberto's #36 staging record; this r02 package; `docs/HANDOVER.md` and `docs/BACKLOG.md` row updates. r01 left unchanged.
Unrun checks: all SQL, unit and runtime tests (nothing implemented); U1/U2 readbacks (need an authorized owner).
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest).
Delivery status: delivered as files in PR #50 to `staging` on `Loadout-gg/backbeat-app`, with manifest and ZIP hashes in the PR body; ZIP not attached to the PR. Alberto's receipt not verified.
