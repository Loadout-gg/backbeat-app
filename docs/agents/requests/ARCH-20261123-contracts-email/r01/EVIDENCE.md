# Evidence for ARCH-20261123-contracts-email / r01

## Source authority

- Observed at: 2026-12-05 (Europe/Rome).
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `aab0740a062a3d9edfd4e54ef196aa10a5e822a8` (Merge PR #50).
- Worktree state: branch `docs/arch-contracts-email-r01` created from that commit; only this package, `docs/BACKLOG.md` and `docs/HANDOVER.md` are changed by the branch.
- Method: static read of repository files and Git objects at the baseline, plus reads of PR states and owner comments through the GitHub REST API. No SQL, migration, database, Supabase project, Auth, Vercel, email provider or browser access. No test was run.
- Product sources: Simone's decisions of 2026-11-23 as recorded in a local draft series (r01–r07) outside the repository, read-only; Simone's brief of 2026-12-05. PDR v0.1 (2026-11-27, `https://claude.ai/artifact/P2DHXpZo63obETd3B8MvsF`) was not opened by the agent. The agency's source agreement and its local copies were **not opened in this session** and nothing from them is copied; the clause map in REQUEST.md §1.4 is taken from the already privacy-scrubbed local draft, with numeric defaults removed.
- Applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md); F24 referente decision on #50 (E15). No decision on contracts, bank data, legal profile, templates or contract retention found (`NONE_FOUND`).

### Pinned source hashes (SHA-256, at the source baseline)

| Repository-relative path | SHA-256 |
|---|---|
| `AGENTS.md` | `87761d29ee3d59a9cd94d61dffb56add07ce40376e3fcd6c4fe758192bbbe253` |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` |
| `docs/agents/architecture.md` | `1156cc6250b926a3501e996d8dd97db9bba601251f0127804b15e1705de4b899` |
| `docs/agents/decisions/GOV-20261123-POINT3-R03.md` | `425781c839bdeceb74c9f2938a169d95378b01499e72ae164ecdce278f7d381e` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/003_access_foundation.sql` | `ecf4309da77217ce404bc98dd8c9eb900f93e921ef83280e893ff6a5381fc0b5` |
| `migrations/004_booking_fee.sql` | `8c50a88b4ecca8b2f2518f776c786a575d89267e19191be35bc4d3c4d296e46a` |
| `migrations/007_booking_finance.sql` | `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247` |
| `migrations/008_booking_event.sql` | `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467` |
| `migrations/009_booking_travel_stays.sql` | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` |
| `migrations/010_booking_payment_history.sql` | `45ba16a968095f8c3ae1c4484a212d1b880ef705dc0e3c76c8390928d66536ab` |
| `lib/actions/booking-travel.ts` | `e53923b9bfc6982c782c0d310e7eea8b0a8f0a44d3af2df63ddd080ec5a6b9d0` |
| `lib/booking-travel-validation.ts` | `019ac59061be8c99cc4b9128bbda120d1dc204b82386a3c4f98dbd44bff57006` |
| `lib/actions/bookings.ts` | `757c4cb433138d7801856da5cc09be2e8ebfcbc9daa885961e5c7b4c9fe6548d` |
| `package.json` | `f75cc6e47142de4e1f6baefae5b0c5965f71f847fc0978e7df6d6bc30bb9e449` |
| `docs/BACKLOG.md` (at the baseline, before this branch's edit) | `723cec98e22aecd015e6717d8b629ad572210818f36dc940bfba1db83e9f55b6` |
| `docs/HANDOVER.md` (at the baseline, before this branch's edit) | `aff3b35c5b1631a91b227113583171d255a8e6654cb76dc948a206395389f6d2` |

Local draft (outside the repository, not attached): r07 `package.json` `f23cc62c47b8c5a34225de4cac51361630061d8d0f2ea7a3eab431656602aaa4`, r07 ZIP `0eabd8938922c841ac99adff9a4ef30635a3b56d565ed0205e4bde0e750e53f3`.

## Evidence ledger

Static source inspection at the baseline unless stated: not proof of the effective state of any database.

| ID | Exact source/anchor | Observation | Limits |
|---|---|---|---|
| E1 | `AGENTS.md` "Point 3"; `docs/agents/architecture-decisions.md` table | Simone decides functional read/write needs; Alberto approves new sensitive access, role/RLS/grant changes and retention before activation. | — |
| E2 | `docs/agents/architecture-decisions.md:24` | "A new exposed table that requires RLS or grants, or a constraint or trigger that changes writes, is not in this class" (ordinary staging schema). | — |
| E3 | `docs/agents/decisions/GOV-20261123-POINT3-R03.md:11` | Point 3 r03: approval before activation for new or expanded sensitive access and reserved security changes. | — |
| E4 | `migrations/001_development_schema.sql:35-40, 200-201, 227-229` | `workspaces(id, name, created_by, created_at)`; `GRANT UPDATE (name)`; `workspace_update` policy only for `created_by = auth.uid()`. | Effective staging grants not read. |
| E5 | `migrations/001_development_schema.sql:203-204, 245-256` | `authenticated` has SELECT/INSERT/UPDATE/DELETE on artists, promoters, events, bookings; `artist_access` / `booking_access` are `FOR ALL` with `backbeat_is_active_member(workspace_id)`. Any active member writes any column via the Data API. | Effective staging grants not read. |
| E6 | `docs/agents/architecture.md:40` | Business policies use active membership and do not define a `master/admin/member` CRUD hierarchy; "Do not invent role-specific permissions from role names". | — |
| E7 | `git ls-tree aab0740 migrations/` | Staging tree: 001–010. | `011` is the F24 number (E15), not in the tree. |
| E8 | GitHub REST `pulls/{33,35,36,48,50,51,52}` | All merged into `staging`: #33 `196c058` (2026-11-27), #35 `0384dc0` (2026-11-27), #48 `87b4998` (2026-11-27), #36 `b790e4f` (2026-12-02), #51 `5cb86d1` (2026-12-02), #52 `7f96b13` (2026-12-03), #50 `aab0740` (2026-12-04). | — |
| E9 | `migrations/001_development_schema.sql:54-92` | `artists`: no bank fields; `currency text DEFAULT 'USD'` without CHECK; `dj_equipment`, `sound_system`; `allergies`, `special_diet`, `special_needs`. `promoters(name, company_name, email, phone, notes)`. | — |
| E10 | `migrations/004_booking_fee.sql:40-47`; `007_booking_finance.sql:74-100, 144-163`; `010_booking_payment_history.sql:90-91` | Fee in minor units, `fee_currency ∈ EUR/USD/GBP/JPY`; commission `percent/fixed`, `on_top/included`; `tax_note`; `booking_payments` kinds deposit/balance/other, FK to bookings `ON DELETE RESTRICT`; void/correction history (BB006/BB007). | — |
| E11 | `migrations/009_booking_travel_stays.sql:335-340`; `lib/booking-travel-validation.ts:130-141`; `lib/actions/booking-travel.ts:261-276` | `bookings.transport_to_city ∈ {promoter, artist, not_needed}` (D6); single-column, workspace-scoped write action with fixed error copy. `booking_stays` (`:151-173`) has no "paid by" field. No hotel or ground-transport condition. | — |
| E12 | `migrations/009_booking_travel_stays.sql:288-318, 418-431, 481-499, 1118-1121`; `ops/supabase/booking-travel/rollback.sql` | Append-only audit precedent (no FKs, `actor_id`, fixed codes, single SECURITY DEFINER writer, trigger refusing UPDATE/TRUNCATE/DELETE outside the retention purge); rollback renames to `*_rollback_backup`. SQLSTATE map at `:12`: last used `BB021`. | Bytes equal the applied file (E16). |
| E13 | `migrations/008_booking_event.sql:125, 162-167` | `bookings.promoter_id`, same-workspace composite FK `ON DELETE SET NULL (promoter_id)`. | — |
| E14 | `package.json`; `grep -rln "@media print\|window.print" app components lib` (no match); `find app -name route.ts` | No PDF, print or email dependency or code. One Route Handler: `app/api/travel-documents/files/[fileId]/download/route.ts` (009). | Grep scope: `app/`, `components/`, `lib/`. |
| E15 | [#50 comment 7418303288](https://github.com/Loadout-gg/backbeat-app/pull/50#issuecomment-7418303288) (DerekLoadout, 2026-12-04, "Posted by Hermes on Alberto's explicit instruction") | F24 referente r02 approved: option A, DB enforcement with server-action checks for UX, append-only audit in the first slice, `011` as proposed number (recheck), active `master`/`admin` use the administrative path. Owner readback on staging: role CHECK admits `master/admin/member`; status `active/inactive/pending`; no workspace with multiple active members. Apply, activation and merge not authorized by that comment. | Owner record; not agent-verified against the database. |
| E16 | [#36 comment 7351250716](https://github.com/Loadout-gg/backbeat-app/pull/36#issuecomment-7351250716); `docs/BACKLOG.md` "Booking domain" notes (P2, P5) at the baseline | 009 applied on staging only by Hermes for Alberto (file sha256 `c84d736a…9f93`, scans off). 007 and 010 applied on staging (010 by the owner on 2026-11-27); 008 (`d58582e6…6467`) applied on staging 2026-11-27, postflight `ALL PASS 20/20`. | Records, not database readbacks by the agent. |

## Existing versus proposed behavior

| Concern | Today (source) | Required by phase 1 (not approved) |
|---|---|---|
| Agency legal identity | Workspace name only; creator-only update (E4) | Legal profile, master/admin writes |
| Bank accounts | None (E9) | Per artist, several currencies; all active members read; master/admin write; every change logged; archive only |
| Deal conditions | `transport_to_city` only (E11) | Plus hotel and ground transport; derived deal name |
| Template | None | Workspace defaults for clause parameters; per-contract overrides |
| Contract | None | Row per contract: number, status, terms, overrides, frozen account and legal snapshot |
| Output | No print path (E14) | Browser print, A4 |
| Roles | No role-specific rule on business data (E5, E6); F24 approved, not implemented (E15) | master/admin rules on legal profile, bank accounts, template |
| Audit | 009 travel-document audit only (E12) | Bank account change log |

## Verification records

None executed by the agent. All checks are `NOT_RUN` (read-only documentation task; no authorized environment). Owner records cited: E15, E16.

## Unknowns and decision sensitivity

- U1: final shape of the 011 referente candidate (number, role helper, SQLSTATE range). Decides 012's prerequisites and whether the role predicate reuses a helper.
- U2: no staging workspace with multiple active members (E15); role tests rely on SQL fixtures until member management exists.
- U3: whether the agency agreement text may be stored in the repository.

## Sanitization and delivery checks

- [x] No credentials, tokens, environment-file contents or real customer data.
- [x] Nothing from the source agreement or its local copies: no names, addresses, tax/ID numbers, emails, bank details, monetary amounts or numeric defaults.
- [x] No private absolute machine paths, raw logs or repository dump.
- [x] Only REQUEST.md and EVIDENCE.md attached; sources cited by repository path at the recorded commit, plus public PR comment links (E15, E16).
- [x] Manifest hashes and ZIP members checked after the last edit (see PR body); manifest does not hash itself.
- [ ] Delivery to Alberto: PR to `staging` on `Loadout-gg/backbeat-app`; receipt not verified.
