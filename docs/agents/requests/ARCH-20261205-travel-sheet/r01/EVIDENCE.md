# Evidence for ARCH-20261205-travel-sheet / r01

## Source authority

- Observed at: 2026-12-05 (Europe/Rome).
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `aab0740a062a3d9edfd4e54ef196aa10a5e822a8` (Merge PR #50).
- Worktree state: branch `docs/arch-travel-sheet-r01` created from that commit. This branch changes only this package, `docs/BACKLOG.md` (one new F22 slice-2 row) and `docs/HANDOVER.md` (one log row).
- Method: static read of repository files and Git objects at the baseline. Read of the frozen request packages `ARCH-20261123-promoter-portal` r06 and `ARCH-20261123-contracts-email` r07, delivered outside the repository (hashes below). No SQL and no database, Supabase project, Auth, Vercel or browser access. No test was run.
- Product source: Simone's task brief of 2026-12-05 (decisions PS1–PS4 in REQUEST.md §1). `docs/BACKLOG.md` F22 (2026-11-25).
- Applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md); [ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6](../../../decisions/ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6.md). No decision on a travel sheet, external link or disclosure of travel-document data found (`NONE_FOUND`).
- No real personal data appears in this package. Examples are synthetic.

### Pinned source hashes (SHA-256, at the source baseline)

| Repository-relative path | SHA-256 |
|---|---|
| `AGENTS.md` | `87761d29ee3d59a9cd94d61dffb56add07ce40376e3fcd6c4fe758192bbbe253` |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` |
| `docs/agents/architecture.md` | `1156cc6250b926a3501e996d8dd97db9bba601251f0127804b15e1705de4b899` |
| `docs/agents/decisions/ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6.md` | `a7309970601a6192194ae7f947a1badd655fd09a1f4ac2bd40e254cc1440b132` |
| `docs/agents/decisions/GOV-20261123-POINT3-R03.md` | `425781c839bdeceb74c9f2938a169d95378b01499e72ae164ecdce278f7d381e` |
| `docs/travel-documents.md` | `1b4f47ae14a17f336e2fe5ff8055d7fcce1538f97e2838d7132649a287e98b3d` |
| `docs/booking-travel.md` | `9595cece9217c677365a1d94d53b902d348222b7fb6bb273359b35899f3ba3c5` |
| `docs/BACKLOG.md` (at the baseline, before this branch's edit) | `723cec98e22aecd015e6717d8b629ad572210818f36dc940bfba1db83e9f55b6` |
| `docs/HANDOVER.md` (at the baseline, before this branch's edit) | `aff3b35c5b1631a91b227113583171d255a8e6654cb76dc948a206395389f6d2` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/002_booking_venue_primary_contact.sql` | `4d48533c385a76a3ad3a5c71eafc2d9342538ec5080a5c9968891aeabaf24f60` |
| `migrations/008_booking_event.sql` | `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467` |
| `migrations/009_booking_travel_stays.sql` (equals the applied file hash in E15) | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` |
| `proxy.ts` | `a9b9da02c4ab144db8ce3182b41aec887d60b70e66864677b8369a0bbc510a7f` |
| `lib/supabase/proxy.ts` | `ec10568af98d8448b3e00492962f938d708dd5f129a70cc2faba2acd562e6251` |
| `lib/actions/booking-travel.ts` | `e53923b9bfc6982c782c0d310e7eea8b0a8f0a44d3af2df63ddd080ec5a6b9d0` |
| `lib/actions/artist-travel-documents.ts` | `c049d8cb9b2ccef6282fd34a723c460ab4a82977087839951bece447cf101b95` |
| `lib/actions/artists.ts` | `f161b6c60ee1733104bd03256f9ca5996fca4609044a2f60463f0fa9f5afe83c` |
| `lib/actions/events.ts` | `f7f240674323c5c56894a41220c303c4d40a2d27858e5c0b59d0be9296527139` |

Out-of-repository packages read (frozen, delivered by Simone's earlier sessions; not attached here):

| Package | `package.json` SHA-256 | ZIP SHA-256 |
|---|---|---|
| `ARCH-20261123-promoter-portal` r06 | `1bff7b67ecadb0e2f0a9b7bca162f5f2469f5a514ee626602d8609be075428a1` | `7fd0664202030fd7438bb8653785f43f3a1d9aa8cac20ea609929005155054e2` |
| `ARCH-20261123-contracts-email` r07 | `f23cc62c47b8c5a34225de4cac51361630061d8d0f2ea7a3eab431656602aaa4` | — (not read) |

## Evidence ledger

All entries are static source inspection at the baseline. They do not prove the effective state of any database.

| ID | Exact source/anchor | Observation | Limits |
|---|---|---|---|
| E1 | `docs/agents/architecture-decisions.md` classification table | External disclosure, sensitive-data handling, RLS/grants and retention are Alberto's. Additive schema with no access change: Alberto approves exact bytes and target. "A new exposed table that requires RLS or grants … is not in this class". | — |
| E2 | `AGENTS.md:44` (point 3, last bullet) | "A promoter is external, not an agency member: any separately approved access is limited to the specifically assigned booking(s) and approved fields/operations, without implied travel-document access." No new disclosure approved. | — |
| E3 | `docs/agents/decisions/GOV-20261123-POINT3-R03.md:17` | In-workspace travel-document reading scope unchanged. A promoter is external and limited to assigned bookings and separately authorized fields. A boundary change needs its own owner decision. | — |
| E4 | `docs/agents/decisions/ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6.md:15, 16, 17, 30` | D1: active members only; "Nothing extra for promoters, anonymous users, inactive members or other workspaces". D2: scans via private Storage and 60 s signed links; issued links can be forwarded (accepted limit). D3: audit readable by members, no mandatory reason, "does not prove saving or forwarding". Line 30: "No automatic sending of documents with a booking, email, PDF or promoter portal." | Summary record; Alberto's PR #36 comment is the authority. |
| E5 | `migrations/009_booking_travel_stays.sql:92-149` (legs), `:151-172` (stays), `:180-226` (cards), `:1138-1143` (leg/stay grants), `:1152-1163` (document grants), `:1166-1196` (policies) | Legs and stays: RLS "active member, all operations"; UPDATE granted **per column** (stays: `name, address, check_in_on, check_out_on, confirmation_ref, notes, updated_at`). Cards: `doc_type, number, issuing_country, nationality, issued_on, expires_on, holder_name`; session SELECT only on `state IN ('active','archived')`; nothing for `anon`. | Effective staging grants not read. |
| E6 | `migrations/009_booking_travel_stays.sql:291-315` | `artist_travel_document_audit`: no FKs; `booking_id`, `event_id`, `actor_id`, `request_id` columns; `action` CHECK fixed list (`card_created` … `download_issued` … `quarantine_cleaned`); no read or disclosure action. | — |
| E7 | `migrations/009_booking_travel_stays.sql:419-429, 483-494`; `docs/travel-documents.md:31, 93` | Single writer `backbeat_travel_document_audit_write` (definer; not executable by API roles); append-only guard raises `BB012` except inside the retention purge; audit retention 24 calendar months by a separately authorized purge. | — |
| E8 | `migrations/002_booking_venue_primary_contact.sql:34-44`; `migrations/008_booking_event.sql:124-125`; `migrations/009_booking_travel_stays.sql:329-340` | Bookings have `venue_name`, `venue_address`, `contact_name_main`, `contact_phone_main`, `contact_email_main` (one contact). No venue entity. `bookings.promoter_id` optional (008). `artists.date_of_birth` and `bookings.transport_to_city` (`promoter`/`artist`/`not_needed`) from 009. | — |
| E9 | `proxy.ts:8-18`; `lib/supabase/proxy.ts:54-64` | Proxy runs on every non-static path; public routes are only `/auth/login`, `/auth/signup`, `/auth/signup-success`, `/auth/error` and `/`; anything else without a session redirects to login. | — |
| E10 | `migrations/001_development_schema.sql:102`; `lib/actions/events.ts:37`; `docs/BACKLOG.md:21` (F8) | `events.public_token text UNIQUE` (plaintext, no expiry/revocation columns) exists and never leaves the server. F8 "Public event sharing" is `Proposed`, gated on a security request package. | — |
| E11 | `docs/BACKLOG.md:19` (F6), `:34` (F22) | F6: secondary contact, driver, lineup, event type, expected audience; "Artist contacts tab = per-booking artist-team contacts with role", `Proposed`. F22: travel sheet, content and audience not described then; "any document, export or promoter/artist disclosure is a reserved access decision". | — |
| E12 | promoter-portal r06 `REQUEST.md` D9.2 (lines 200-208), D9.3.1, D9.11 rows PR-L0/PR-D/PR-E/PR-F (lines 285-289), PK5 (line 466) | Promoter writes stays (`hotel_by = promoter`), legs (`transport_to_city_by = promoter`) and local transfers (`ground_transport = provided`) through definer portal RPCs; PR-L0 adds condition columns on `bookings`; PR-F "generated travel sheet … not designed here"; PR-B invitations wait on Resend/custom SMTP. Status `REQUESTED_NOT_APPROVED`. | Out-of-repo frozen package; Simone's brief calls the promoter data-entry part "phase 4". This package maps it to r06 PR-D (D9). |
| E13 | contracts-email r07 `REQUEST.md` D3.1–D3.3 (lines 208-216) | PDF path: print route + `window.print()`, server-side PDF out (new dependency); browser print limits accepted. | Out-of-repo frozen package. |
| E14 | `docs/agents/architecture.md:55` ("Client privacy"); `lib/actions/booking-travel.ts:57-58`; `lib/actions/artist-travel-documents.ts:93`; `lib/actions/artists.ts:67` | Travel documents, `date_of_birth`, legs and stays are sensitive personal data: explicit projections only, never in list/selector/dashboard/export reads, never logged. Explicit column lists `LEG_COLUMNS`, `STAY_COLUMNS`, `DOCUMENT_COLUMNS`, `ARTIST_COLUMNS`. | — |
| E15 | [#36 comment 7351250716](https://github.com/Loadout-gg/backbeat-app/pull/36#issuecomment-7351250716) (as cited in `ARCH-20261202-referente` r02 E19) | 009 applied on staging `hupkygptbvnzrihrlcxv` only; file sha256 `c84d736a…9f93`; scans off (`TRAVEL_DOC_SCANS_ENABLED` unset). | Owner record; not re-read or agent-verified here. |
| E16 | `git ls-tree aab0740 migrations/`; PR #50 (`docs/agents/requests/ARCH-20261202-referente/r02/REQUEST.md` §6) | Tree 001–010. 011 proposed by referente (not reserved). 012 (contracts-email) and 013+ (promoter portal) per Simone's brief of 2026-12-05. | Numbers are not reservations. |

## Existing versus proposed behavior

| Area | Today (baseline) | Proposed (recommendation, not approved) |
|---|---|---|
| Sheet fields | Legs, stays, venue name/address, one main contact, artist profile | A1: added stay, booking and artist columns; stay UPDATE grant extended |
| Who sees the sheet | Active members (in-app pages) | Members (print, slice 1); artist and promoter via B1 link; promoter via portal (B2) later |
| Unauthenticated data routes | None (E9) | `/s/<token>`: hashed, expiring, revocable, `no-store` |
| Travel-document data outside the workspace | Not allowed (D1) | C1: member-rendered print with audit; C2 per QA5 |
| Audit of card data reads | None (E6) | Disclosure rows on render and link view |

## Unknowns and smallest investigation

| ID | Unknown | Smallest authorized investigation |
|---|---|---|
| U1 | Exact travel-document fields for hotel and flight | Simone (QS5) |
| U2 | Link lifetime | Simone (QS6) + Alberto bound (QA3) |
| U3 | CDN/caching of a dynamic `no-store` route on the current plan; rate limiting available | Staging check with synthetic data and headers after approval |
| U4 | Acceptability of unfurl bots as viewers | Alberto (QA4) |
