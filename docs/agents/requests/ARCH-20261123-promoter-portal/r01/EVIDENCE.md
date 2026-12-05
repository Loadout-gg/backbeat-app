# Evidence for ARCH-20261123-promoter-portal / r01

## Source authority

- Observed at: 2026-12-05 (Europe/Rome).
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `aab0740a062a3d9edfd4e54ef196aa10a5e822a8` (Merge PR #50). #33 merged at `196c058` (2026-11-27), #35 at `0384dc0` (2026-11-27), #36 at `b790e4f` (2026-12-02), #50 at `aab0740` (2026-12-04).
- Worktree state: branch `docs/arch-promoter-portal-r01` created from `origin/staging` `aab0740`; only this package, `docs/BACKLOG.md` (F15, F16 rows) and `docs/HANDOVER.md` (one log row) are changed.
- Method: static read of repository files and Git objects at the baseline; reads of owner records on #36 and #50 and of PR merge metadata through the GitHub API; read of the PDR v0.1 Claude Doc. No SQL, migration, database, Supabase project, Auth, Storage, Vercel, Resend or browser access. No test was run.
- Product source: PDR v0.1 (owner Simone, 2026-11-27). The PDR names the promoter portal "as decided on 23 Nov (fees due, receipts, own logistics)" and the deal-term fields; the detailed functional requirements in REQUEST §1 are restated from Simone's task brief of 2026-12-05 and her answers recorded in six private drafts of this request (2026-11-23, outside the repository, not attached; r06 manifest SHA-256 `1bff7b67ecadb0e2f0a9b7bca162f5f2469f5a514ee626602d8609be075428a1`). They are functional needs under r03 point 3, not owner approval.
- Applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md) (a promoter is external, limited to assigned bookings and separately authorized fields, no implied travel-document access; Alberto approves before activation); [ARCH-20261127-TRAVEL-DOCUMENTS D1–D6](../../../decisions/ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6.md) (private Storage, server-only privileged credential, signed links); Alberto's referente decision on #50 (E15). No decision on receipts, promoter accounts, invitations, email provider or promoter writes found (`NONE_FOUND`).

### Pinned source hashes (SHA-256, at the source baseline)

| Repository-relative path | SHA-256 |
|---|---|
| `AGENTS.md` | `87761d29ee3d59a9cd94d61dffb56add07ce40376e3fcd6c4fe758192bbbe253` |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` |
| `docs/agents/decisions/GOV-20261123-POINT3-R03.md` | `425781c839bdeceb74c9f2938a169d95378b01499e72ae164ecdce278f7d381e` |
| `docs/agents/decisions/ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6.md` | `a7309970601a6192194ae7f947a1badd655fd09a1f4ac2bd40e254cc1440b132` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/003_access_foundation.sql` | `ecf4309da77217ce404bc98dd8c9eb900f93e921ef83280e893ff6a5381fc0b5` |
| `migrations/006_booking_lifecycle.sql` | `d17959550810eda4262bbf866ffa3902209dc922374ad32be856f1ca140f1296` |
| `migrations/007_booking_finance.sql` | `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247` |
| `migrations/008_booking_event.sql` | `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467` |
| `migrations/009_booking_travel_stays.sql` | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` |
| `migrations/010_booking_payment_history.sql` | `45ba16a968095f8c3ae1c4484a212d1b880ef705dc0e3c76c8390928d66536ab` |
| `lib/supabase/proxy.ts` | `ec10568af98d8448b3e00492962f938d708dd5f129a70cc2faba2acd562e6251` |
| `lib/supabase/privileged.ts` | `d8d37b3d5d19f57a66cfc954c328b8a5ea53beb278cc5ae6d966289ca73f7235` |
| `lib/travel-documents/scan-service.ts` | `5332e299c9464a08540ba515aed25633d928cb31fa38a454fc55291ccdbbebee` |
| `ops/supabase/booking-travel/storage-provision.sql` | `fa58f63158e6c25982b44aea7245bc77c81a0d166cbde619aba9bcbb2728cb7a` |
| `lib/booking-finance.ts` | `257a69675727813da79a85364ce2cfa0aff3f0c9103536692ea24f4f5fddb73c` |
| `next.config.mjs` | `cb7cbea91f9b8b9403cc3879e5c0a3beeedc7cf9c0eb09c0924a10997736deac` |
| `docs/BACKLOG.md` (at the baseline, before this branch's edit) | `723cec98e22aecd015e6717d8b629ad572210818f36dc940bfba1db83e9f55b6` |
| `docs/HANDOVER.md` (at the baseline, before this branch's edit) | `aff3b35c5b1631a91b227113583171d255a8e6654cb76dc948a206395389f6d2` |

## Evidence ledger

Static source inspection at the baseline unless stated: not proof of the effective state of any database.

| ID | Exact source/anchor | Observation | Limits |
|---|---|---|---|
| E1 | `migrations/001_development_schema.sql:82` (promoters), `:203-204` (grants), `:208` (`profile_read`), `:233` (`membership_read`), `:248` (`promoter_access`), `:254` (`booking_access`) | `promoters(id, workspace_id, name, company_name, email, phone, notes, created_at)`; business tables have one `FOR ALL TO authenticated` policy on the active-member helper; `authenticated` holds table-wide SELECT/INSERT/UPDATE/DELETE on artists, promoters, events, bookings. Agency and promoter users would share the `authenticated` role, so column grants cannot hide columns from one and not the other. | Effective staging grants not read |
| E2 | `migrations/001_development_schema.sql:128-147` | `backbeat_is_active_member`: SECURITY DEFINER, true for any `workspace_members` row of `auth.uid()` with `status = 'active'`; no role check. | — |
| E3 | `migrations/003_access_foundation.sql:100, 107, 162-168` | Role CHECK `master/admin/member`; `backbeat_bootstrap_workspace(text)` SECURITY DEFINER granted to `authenticated`; direct INSERT on workspaces and memberships revoked. | — |
| E4 | `lib/supabase/proxy.ts:55-96`; `docs/access-foundation.md:7` | Public routes are `/auth/login`, `/auth/signup`, `/auth/signup-success`, `/auth/error`; a signed-in user without completed onboarding is redirected to `/onboarding`. Signup confirmation by six-digit email OTP. | Hosted Auth settings not read (U1) |
| E5 | `migrations/007_booking_finance.sql:140-163, 216-222` | `booking_payments`: "Paid is paid_on being set"; `UNIQUE (workspace_id, id)` commented as "the same-workspace key for the receipt records of the next PR"; FK to bookings `ON DELETE RESTRICT`; `GRANT SELECT, INSERT, UPDATE`, active-member `FOR ALL` policy; SQLSTATEs `BB004`, `BB005`. | — |
| E6 | `migrations/010_booking_payment_history.sql:1-12, 73-84, 90-91, 136, 170` | History columns; `BB006` (history reserved), `BB007` (invalid correction); "The only ordinary change: a first paid date. A paid date is never changed or cleared." Header: "NOT APPLIED ANYWHERE" at authoring time. | Apply state on staging: U3 |
| E7 | `migrations/008_booking_event.sql:125, 162-172` | `bookings.promoter_id`, FK `(workspace_id, promoter_id)` → `promoters(workspace_id, id) ON DELETE SET NULL (promoter_id)`, index `(workspace_id, promoter_id)`. | — |
| E8 | `migrations/009_booking_travel_stays.sql:92-148` (legs), `:151-172` (stays), `:336-340` (`transport_to_city`), `:1136-1144` (grants), `:1165-1172` (policies) | Columns and CHECKs as REQUEST F4; `transport_to_city ∈ promoter/artist/not_needed`, nullable; `GRANT SELECT, INSERT, DELETE` + column-scoped `UPDATE`; active-member `FOR ALL` policies; no attribution or history columns. | — |
| E9 | `lib/supabase/privileged.ts:1-27`; `tests/unit/travel-documents-static.test.ts:20, 117` | Service-role client "for travel-document scans ONLY", server-only, null unless `TRAVEL_DOC_SCANS_ENABLED === "true"` and the key is set; a static test (ACL-04) allows one importer. | Staging env not read |
| E10 | `ops/supabase/booking-travel/storage-provision.sql:1-40`; `lib/travel-documents/scan-service.ts:95, 163, 210` | Bucket provisioning is a separate reserved ops file: private bucket, 10 MB, declared types, one RESTRICTIVE `storage.objects` policy denying `anon` and `authenticated` every operation on that bucket; app uses `createSignedUploadUrl`, `createSignedUrl` and `download` through the privileged client only. | Not provisioned on staging (E16) |
| E11 | `git grep -i -E "resend\|inviteUserByEmail\|signInWithOtp\|promoter_accounts\|/portal" aab0740 -- app lib components next.config.mjs` | Only matches: the Auth "resend code" of signup (`app/auth/signup-success/page.tsx:51-101`) and a code comment. No email provider, invitation, promoter account or portal code. | Grep, not a full audit |
| E12 | `lib/booking-finance.ts:109-123` | `paidTotalMinor` sums current (non-voided) same-currency payments with `paid_on` set; `promoterTotalMinor` = fee + commission when `on_top`; `outstandingMinor` = promoter total − paid. | — |
| E13 | `migrations/006_booking_lifecycle.sql:87-88` | Status CHECK `in_progress, hold, option, confirmed, cancelled, completed`; 006 also uses a `CURRENT_DATE` backstop (precedent for a date lock). | — |
| E14 | `git ls-tree aab0740 migrations/` | 001–010 on the staging tree. `011` is approved for referente candidate preparation (E15); a contracts/email request proposes `012` on a parallel, unpublished branch (Simone's brief). This request states `013`–`018`. | Not reservations |
| E15 | [#50 comment 7418303288](https://github.com/Loadout-gg/backbeat-app/pull/50#issuecomment-7418303288) (DerekLoadout for Alberto, 2026-12-04) | Referente r02 option A approved for candidate preparation, `011` proposed; colleague-name access limited to display names of active co-members. Owner readback: staging role CHECK `master/admin/member`, status `active/inactive/pending`; two workspaces with one active master each, no multi-member workspace. Applying 011 not authorized. | Owner record |
| E16 | [#36 comment 7351250716](https://github.com/Loadout-gg/backbeat-app/pull/36#issuecomment-7351250716); #50 comment by Simone (2026-12-02); `docs/HANDOVER.md` "Open questions for Alberto" | 009 applied on staging for Alberto, scans off, bucket absent. Simone states she applied 008 on staging on 2026-11-27. HANDOVER: 007 objects observed in the staging catalog; 010 recorded as not applied at the time of writing. No later owner apply record for 010 found. | 008 and 010 state not agent-verified |
| E17 | PDR v0.1, sections "Who uses Backbeat", "Money", "Advancing, logistics and artist documents" | Promoter: "Portal as decided on 23 Nov (fees due, receipts, own logistics)"; payment receipts "Promoter and agency upload receipts; paid only with a receipt", status "Planned (promoter portal)"; one "travel to the city" field (promoter · artist · not needed), all-in = artist for travel and hotel. One divergence: the PDR workflow says the promoter books flights "with the agency's approval", while Simone's brief makes promoter changes effective immediately (open question S3). | Product document, not an access grant; contains real names, not copied here |

## Existing versus proposed behavior

| Concern | Today (source) | Required by Simone (not approved) |
|---|---|---|
| Principals with data access | Active members only (E1, E2) | + external promoter, assigned bookings and approved fields only |
| Paid | `paid_on` set, first date only, never cleared (E5, E6) | Paid only with a receipt; legacy paid-without-receipt reverts to due |
| Files | Travel-document scans only, server-only privileged path, not provisioned (E9, E10) | Receipts and logistics files, uploaded by agency and promoter |
| Invitations / email | None (E11) | App-sent through Resend, master/admin only |
| Onboarding | Any confirmed user may create a workspace (E3, E4) | Promoter accounts cannot |
| Legs/stays writes | Active members, no attribution, no history (E8) | + promoter in its categories, attribution, full history, lock |
| Deal conditions | `transport_to_city` only (E8) | + hotel, ground transport |

## Verification records

None executed by the agent. All checks are `NOT_RUN` (documentation task; no authorized environment). Cited verification results are owner records only (E15, E16).

## Unknowns and decision sensitivity

- U1 staging Auth SMTP / confirmation settings: decides whether invited promoters can confirm signup on staging and production.
- U2 Storage `nosniff` header and browser `Content-Type` for HEIC: affects bucket allowed types, not the server byte check.
- U3 010 apply state on staging: Phase 1 adds a trigger beside 010's guard and must be tested on top of it.
- U4 retention for receipts, logistics files and history: no rule exists for 009 legs/stays either (HANDOVER).

## Sanitization and delivery checks

- [x] No credentials, tokens, passwords, environment-file contents or real customer data; PDR personal names not copied.
- [x] No private absolute machine paths, raw logs or repository dump.
- [x] Only REQUEST.md and EVIDENCE.md attached; sources cited by repository path at the recorded commit plus public PR comment links.
- [x] Manifest hashes and ZIP members checked after the last edit (see PR body); manifest does not hash itself.
- [ ] Delivery to Alberto: PR to `staging` on `Loadout-gg/backbeat-app`; Alberto's actual receipt is not verified.
