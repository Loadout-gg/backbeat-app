# Architecture request: ARCH-20261123-promoter-portal / r01 / Payment receipts, promoter accounts, promoter portal and promoter logistics

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the functional requirements)
Task reference: Simone's task brief of 2026-12-05; product source PDR v0.1 (2026-11-27), `https://claude.ai/artifact/P2DHXpZo63obETd3B8MvsF` (read by the agent on 2026-12-05; requirements restated in §1, self-contained); `docs/BACKLOG.md` F15, F16 (and F4, F7, F22).
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `aab0740a062a3d9edfd4e54ef196aa10a5e822a8` (Merge PR #50). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Requested authorization: architecture/specification decision only, per phase. Implementation, migration bytes, Storage provisioning, credentials, email provider, staging apply, merge and any production step are separate, later gates.

## 0. Relation to earlier drafts

This is the first revision **delivered in the repository**. It condenses six private drafts of the same request ID (r01–r06, 2026-11-23, outside the repository, never delivered to Alberto; r06 manifest SHA-256 `1bff7b67ecadb0e2f0a9b7bca162f5f2469f5a514ee626602d8609be075428a1`, ZIP `7fd0664202030fd7438bb8653785f43f3a1d9aa8cac20ea609929005155054e2`; not attached). Those drafts were written on staging `b0c33f9`, before #33, #35 and #36 merged and before the current authority ([r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md)). This r01 re-derives every fact from `aab0740`. Material differences from the drafts:

- **Storage precedent now exists.** Alberto's travel-document decision D2 (#36) chose private Storage with a **server-only privileged credential** and signed links; the drafts recommended browser uploads with `storage.objects` RLS policies and "no service role". Both are offered again (§4 D2); the recommendation now follows the precedent.
- **010 payment history is merged** (E6): "a paid date is never changed or cleared". The drafts' "clear `paid_on` of legacy paid rows" and "`BB006/BB007` paid-requires-receipt" collide with 010 (it already uses `BB006/BB007`) and its history rule. §4 D3 proposes a derived "paid" that needs no rewrite.
- **`bookings.promoter_id` (008) and travel legs/stays plus `bookings.transport_to_city` (009) are merged** (E7, E8): no longer assumptions.
- Ownership marks follow r03 point 3: functional needs **decided by Simone**; every external-access, storage, upload, retention and email item **reserved for Alberto** (§1, §8).

## 1. Decision in one sentence

Decide how Backbeat (1) stores payment receipts in private Storage so a payment counts as paid only with a receipt, (2) gives an external **promoter** principal an invited, portal-only account, (3) lets that promoter read only its assigned bookings and approved fields, and (4) lets it write the logistics items at its charge with immediate effect and full history, without widening what any agency member, other promoter or other tenant can reach.

### Functional requirements decided by Simone (r03 point 3: need, not an access grant)

Simone decides functional read/write needs by role within approved scope; none of the lines below is an activation. Items marked **[A]** are reserved for Alberto's approval before activation (external access, storage, uploads, retention, email, roles/Auth, destructive operations).

**Phase 1: payment receipts (F15)**

| ID | Requirement | Reserved |
|---|---|---|
| R1.1 | A payment counts as paid only with a receipt. | [A] business rule enforcement in DB |
| R1.2 | Accepted files: PDF, JPEG, PNG, HEIC, WebP. | [A] upload types, size, bucket |
| R1.3 | Promoter and agency upload receipts. | [A] external upload |
| R1.4 | A wrong receipt is voided by the agency (master/admin, per Simone's earlier draft answer) and kept in the archive; no deletion from the app. | [A] retention |
| R1.5 | Existing payments marked paid without a receipt revert to due. | [A] existing-data effect |
| R1.6 | New receipt → email to master/admin, on by default, each can switch it off; plus in-app badge on booking and payment. | [A] email |

**Phase 2: promoter accounts and invitations (F16)**

| ID | Requirement | Reserved |
|---|---|---|
| R2.1 | The promoter is external: portal-only, no own workspace, not an agency member. | [A] new principal, Auth/onboarding |
| R2.2 | One account per person with an agency selector when several agencies invited it. | [A] identity model |
| R2.3 | Only master/admin invite and revoke. | [A] role-gated operation |
| R2.4 | Invitations are sent by the app through Resend; no copied-link fallback. | [A] provider, secrets, domain |
| R2.5 | Depends on F4 (team management) and a Resend account provided by Alberto. | — |

**Phase 3: portal read**

| ID | Requirement | Reserved |
|---|---|---|
| R3.1 | The promoter sees its bookings (`bookings.promoter_id` = its directory row) in every status except `in_progress`. | [A] external read |
| R3.2 | Money: fee, amount due and deadlines; no commission (no breakdown, no artist net). | [A] |
| R3.3 | Booking base data, travel and stays, agency contacts. Never agency notes. | [A] |
| R3.4 | Artist-paid travel: only place, date and time of arrival/departure. Artist-paid hotel: name, address, dates; no confirmation number. | [A] |
| R3.5 | No travel-document access of any kind (AGENTS.md point 3). | — (fixed) |

**Phase 4: promoter data entry**

| ID | Requirement | Reserved |
|---|---|---|
| R4.1 | Deal conditions saved on the booking by the agency decide which logistics categories the promoter writes: transport to the city (reuse `bookings.transport_to_city`, 009), hotel, ground transport (two proposed columns). | [A] schema |
| R4.2 | The promoter writes only on `confirmed` bookings. | [A] external write |
| R4.3 | It adds and edits items in its categories, including agency-entered ones, with full history. | [A] |
| R4.4 | It uploads related files (tickets, hotel vouchers). Changes and files are effective immediately (no approval step). | [A] upload, storage |
| R4.5 | It voids an item with a reason (kept in history); the agency may delete. | [A] |
| R4.6 | It may add notes on its own items; it never sees agency notes. | [A] |
| R4.7 | Edits lock from the day before the show and on `cancelled`/`completed` bookings; the agency can unlock. | — |
| R4.8 | Agency notified immediately, grouped per booking within 15 minutes, plus badge. | [A] email |
| R4.9 | Promoter-entered fields feed the travel sheet (F22, separate request). | [A] at F22 |
| R4.10 | Notifications to promoters: only "booking confirmed" and "receipt received". | [A] email to external principal |

## 2. Why this is an architecture question

- **New principal type.** Every principal that reads business data today is an active `workspace_members` row; every business table has one `FOR ALL` policy on `backbeat_is_active_member(workspace_id)` with no role check (E1, E2). A promoter is a second kind of principal with partial, column-restricted access. Column grants cannot separate two users who both connect as `authenticated` (E1 grants). This is tenancy, RLS/grants and isolation: reserved.
- **Auth/onboarding.** No invitation path exists (E11). Any confirmed user is routed to `/onboarding` and may bootstrap a workspace (E3, E4). R2.1 changes routing and an existing SECURITY DEFINER Auth function.
- **Storage and privileged credentials.** The only Storage use is travel-document scans through a server-only service-role client whose import boundary is enforced by a static test (E9, E10). Receipts and logistics files would extend that use or add a client-side policy surface.
- **Money semantics.** 007 defines "paid = `paid_on` set"; 010 makes a paid date immutable (E5, E6). R1.1 and R1.5 change the meaning of a business metric (`paidTotalMinor`, `outstandingMinor`, E12) and touch history-protected rows.
- **External writes to agency data.** R4 lets a non-member write `booking_travel_legs` / `booking_stays` (009), whose grants and policy are active-member only (E8).
- **New external service.** Resend (email) is a new provider with secrets, a sending domain and personal data in transit (R2.4, R1.6, R4.8, R4.10).

## 3. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence / how to resolve |
|---|---|---|---|
| F1 | VERIFIED | `promoters(id, workspace_id, name, company_name, email, phone, notes, created_at)`, `UNIQUE (workspace_id, id)`; `notes` internal; active-member `FOR ALL` policy. | E1 |
| F2 | VERIFIED | `bookings.promoter_id` with composite FK `ON DELETE SET NULL (promoter_id)` and index (008, merged in #35). | E7 |
| F3 | VERIFIED | `booking_payments` (007) + history columns `voided_at, void_kind, void_reason, replaces_payment_id` (010): no hard delete from the app, void/correction keep the original, only a **first** paid date may be set; a set paid date is never changed or cleared (`BB006`). `UNIQUE (workspace_id, id)` prepared for receipts. | E5, E6 |
| F4 | VERIFIED | `booking_travel_legs` (`direction ∈ inbound/outbound/other`, carrier, reference, places/dates/times/zones, travellers, driver name/phone, notes) and `booking_stays` (name, address, check-in/out, `confirmation_ref`, notes); `GRANT SELECT, INSERT, DELETE` + column-scoped `UPDATE` to `authenticated`; active-member policies; no attribution or history. `bookings.transport_to_city ∈ promoter/artist/not_needed`, nullable. | E8 |
| F5 | VERIFIED | Storage precedent: private bucket provisioned by a separate reserved ops file with a RESTRICTIVE policy denying `anon` and `authenticated` everything; uploads through a one-time signed upload URL; downloads through 60 s signed links; service-role client server-only, flag default off, one importer enforced by a static test. | E9, E10; decision ARCH-20261127-TRAVEL-DOCUMENTS D2 |
| F6 | VERIFIED | Totals: `paidTotalMinor` sums non-voided payments with `paid_on` set; `promoterTotalMinor` = fee (+ commission when `on_top`). | E12 |
| F7 | VERIFIED | Booking statuses `in_progress, hold, option, confirmed, cancelled, completed` (006). | E13 |
| F8 | VERIFIED | No invite, Resend, `inviteUserByEmail` or email-sending code; signup is open with email OTP confirmation. | E11, E4 |
| F9 | VERIFIED | Migrations on staging tree: 001–010. In flight: `011` (referente, F24, approved by Alberto for candidate preparation on 2026-12-04) and a proposed `012` (contracts/email request, parallel branch). Next number for this request: **013 or later**, stated, not reserved. SQLSTATEs: 009 ends at `BB021`; 011 is expected to take the next ones. | E14, E15 |
| F10 | VERIFIED (owner record) | 009 applied on staging by Hermes for Alberto (scans off, no bucket). 008 applied on staging by Simone on 2026-11-27 (her own statement on #50). 007 objects observed in the staging catalog. 010: staging holds 001–010 as stated by Simone; no owner apply record found. | E16 |
| F11 | VERIFIED (owner readback on #50) | Staging role CHECK admits `master/admin/member`; status `active/inactive/pending`; two workspaces each with one active master; no multi-member workspace. | E15 |
| A1 | ASSUMPTION | The same human may be a promoter for several agencies, each through that agency's own `promoters` row. | Simone confirmed in the drafts (one login, agency selector) |
| A2 | ASSUMPTION | "Agency contacts" (R3.3) means agency-side people selected for the booking (name, role, email, phone). No such model exists today; the contracts/email request proposes one. | Simone + Alberto (Q12) |
| A3 | ASSUMPTION | "Receipt received" (R4.10) is sent to the promoter when its uploaded receipt is stored, not when the agency confirms the payment. | Simone (open question S1) |
| U1 | UNKNOWN | Staging Auth SMTP and email-confirmation settings; default Supabase SMTP delivers only to project-team addresses. | Alberto readback; decides whether real promoters can confirm signup |
| U2 | UNKNOWN | Whether Supabase Storage sets `X-Content-Type-Options: nosniff`; which `Content-Type` browsers send for HEIC. | Staging test with synthetic files after provisioning |
| U3 | UNKNOWN | 010 apply evidence on staging. | Owner readback; Phase 1 depends on it |
| U4 | UNKNOWN | Retention for receipts, logistics files and history (accounting vs GDPR). | Alberto (Q10) |

## 4. Options and recommendation

Recommendations only, **not approval**. Effort: S ≤ 1 day, M 2–4 days, L ≥ 1 week of agent work with tests.

### D1. Promoter principal and read path (Phases 2–3)

| Option | What changes / stays | Benefit | Tradeoffs and risk |
|---|---|---|---|
| **A** Separate link table + SECURITY DEFINER portal RPCs | `promoter_accounts(workspace_id, promoter_id, user_id, status active/revoked, invited_by, activated_at, revoked_at, revoked_by)`, PK `(workspace_id, promoter_id)`, `UNIQUE (workspace_id, user_id)`, FK to `promoters(workspace_id, id) ON DELETE CASCADE`. Helper `backbeat_promoter_scope(workspace_id)`. Reads only through `STABLE`, `search_path=''` RPCs with explicit column lists (`portal_list_workspaces`, `portal_list_bookings`, `portal_get_booking`, `portal_list_payments`). **No policy or grant change on any existing table**; promoters keep 0 rows by direct PostgREST. A user cannot be an active member and an active promoter of the same workspace (trigger). | Existing policies and `backbeat_is_active_member` stay byte-identical (provable by a catalog snapshot); explicit DTO per function; revoke is immediate. | First role-gated RPCs (invite/revoke). Every portal field needs RPC code and tests. M / low. |
| B | Add role `promoter` to `workspace_members` and rewrite every policy and the helper | One membership table | Any missed policy opens a whole workspace; `backbeat_is_active_member` returns true for any active row. High risk. |
| C | Owner-defined views filtered on `auth.uid()` | Fewer functions | Views bypass RLS; joins easy to get wrong; exposed through PostgREST. Medium-high risk. |

Recommendation: **A**.

### D2. Storage for receipts and logistics files (Phases 1, 3, 4)

| Option | What | Benefit | Tradeoffs and risk |
|---|---|---|---|
| **A** Reuse the 009 precedent | Two private buckets `payment-receipts` and `booking-logistics`, provisioned by separate reserved ops files, each with a RESTRICTIVE deny policy for `anon`/`authenticated`. Server action verifies the session user and scope through an RPC, reserves a `pending` row, issues a one-time signed upload URL; finalize reads the stored bytes (type from content, size, sha256) through the privileged client, then marks `stored`. Downloads: 60 s signed link with forced download. One privileged module per feature (or one shared, import-bounded), behind a default-off flag. | Same model Alberto approved for scans; no `storage.objects` permissive policy; browser never holds Storage rights; content check by the server. | Extends service-role use beyond travel documents: the static import boundary and `privileged.ts` scope must change (reserved). Signed upload URLs cannot be revoked (2 h validity, Supabase docs, not re-verified here). M / medium. |
| B | Browser upload with the user's JWT and permissive `storage.objects` policies (INSERT only onto an own `pending` reservation, SELECT for scoped readers) | No service-role use | New policy surface on `storage.objects` with a second principal; behaviour of storage policies on staging not tested; diverges from the D2 precedent. M / medium-high. |
| C | Bytes through a server action | Simple | Vercel 4.5 MB request body limit; doubles bandwidth. Rejected. |

Recommendation: **A**, two buckets (different audiences and retention), 10 MB per file. Types: receipts PDF/JPEG/PNG/HEIC/WebP (R1.2); logistics PDF/JPEG/PNG/HEIC/WebP plus Apple Wallet `.pkpass` as decided by Simone in the drafts (a ZIP container, accepted by signature and extension, never unzipped; Alberto may refuse it, Q9). Detection from bytes, never from the client type or name; no inline rendering or preview of any type.

### D3. "Paid only with a receipt" and legacy paid rows (Phase 1)

Common: `booking_payment_receipts(id, workspace_id, booking_id, payment_id, object_path UNIQUE, original_name ≤ 200, mime, size_bytes, sha256, state pending/stored/voided, uploaded_by, uploader_kind agency/promoter, created_at, stored_at, voided_at, voided_by, void_reason)`; composite FK `(workspace_id, payment_id)` → `booking_payments(workspace_id, id) ON DELETE RESTRICT`; booking consistency via a new `UNIQUE (workspace_id, booking_id, id)` on `booking_payments`. Agency SELECT by active-member policy; writes only through reserve/finalize/void RPCs. A new trigger refuses setting a **first** `paid_on` unless the payment has ≥ 1 `stored` receipt (new SQLSTATE after 011's, stated at PR time).

| Option | Legacy rows (`paid_on` set, no receipt) and later voids | Benefit | Tradeoffs and risk |
|---|---|---|---|
| **A** Derived "paid" | Effective paid = `paid_on IS NOT NULL` **and** ≥ 1 stored receipt. Legacy rows show "Due — paid date recorded, receipt missing" and count as outstanding; a later receipt makes them paid with the recorded date. Voiding the last receipt of a paid payment reverts it to due the same way. No row is rewritten; 010's history rule holds. | R1.5 met without touching history; voids need no paid-date clearing (impossible under 010); fully reversible (drop the rule). | Changes the business metric in `bookingFinanceTotals` and every money DTO (contract change); `paid_on` alone no longer means paid, which must be explicit in code and docs. S / low. |
| B | 010 correction | Migration voids each legacy row as `corrected` and inserts an unpaid replacement (010 mechanism). | Uses the existing history mechanism; `paid_on` keeps its meaning. | Bulk data rewrite on staging and later production (reserved); later voids of the last receipt still cannot clear a paid date, so B needs A's rule for voids anyway. M / medium. |
| C | Clear `paid_on` | Backup table, then `UPDATE … SET paid_on = NULL` with the 010 guard bypassed. | Simplest reading of R1.5. | Breaks 010's "never changed or cleared" guarantee; destructive; needs a guard bypass marker. Not recommended. |

Recommendation: **A**.

### D4. Invitations and onboarding (Phase 2)

| ID | Proposal |
|---|---|
| D4.1 | `promoter_invites(id, workspace_id, promoter_id, email lower-cased from the promoter row, token_hash sha256, expires_at = now() + 7 days, created_by, used_at, used_by, revoked_at)`. 256-bit token returned once to the server action, sent by email through Resend, never stored or logged raw. Re-issue revokes older open invites. Only active master/admin (RPC checks role). |
| D4.2 | Claim RPC: token hash matches, unexpired, unused, unrevoked; caller's confirmed email equals the invite email (case-insensitive); caller not an active member of that workspace; activates `promoter_accounts`; uniform error copy. |
| D4.3 | Routing: a user with an active promoter account and no active membership goes to `/portal`; `/portal/*` requires an active promoter account; `/dashboard/*` unchanged. The URL workspace is a selector, never authority. |
| D4.4 | R2.1 "no own workspace": the proxy alone can be bypassed, so `backbeat_bootstrap_workspace` (003) gains a guard refusing callers with an active promoter account. This **modifies an existing SECURITY DEFINER onboarding function** (reserved, Q7). |
| D4.5 | Email provider: one Backbeat module for Resend shared with the contracts/email request; From "<workspace name> via Backbeat"; Supabase Auth custom SMTP needed so real promoters can confirm signup (U1). Alberto provides the account, domain and key (R2.5). |
| D4.6 | Revoke: `status = revoked` stops every RPC immediately; issued signed links die within 60 s; the Auth user is not deleted. |

### D5. Portal read projections (Phase 3)

| Source | Shown to the promoter | Never shown |
|---|---|---|
| bookings (scope: `promoter_id` = caller's row, status ≠ `in_progress`) | id, date, start time, duration, status, venue name/address, artist stage name, fee and currency, amount due (`promoterTotalMinor`), the three deal conditions | `notes`, `contact_*_main`, commission type/value/mode, tax note, hold expiry, artist id, timestamps |
| booking_payments | kind, amount, currency, due date, effective paid state (D3) | `note`, void reasons of agency corrections (shown only as "replaced") |
| receipts | own booking's receipts: name, type, size, state, stored date, uploader kind | object path, sha256, uploader identity |
| legs / stays in the promoter's categories | 009 columns except agency `notes`; `promoter_notes` | agency `notes` |
| legs at the artist's charge | place, date, time of departure and arrival | carrier, reference, travellers, driver, notes |
| stays at the artist's charge | name, address, check-in, check-out | `confirmation_ref`, notes |
| agency contacts | per Q12 | member accounts, roles, other contacts |
| artists, travel documents | stage name only | everything else, including all travel-document data and scans |

### D6. Promoter logistics writes (Phase 4)

| ID | Proposal |
|---|---|
| D6.1 | Deal conditions: reuse `bookings.transport_to_city` (009); add `hotel_by` and `ground_transport_by`, both nullable with values `promoter/artist/not_needed` (mirroring 009; Simone confirms values, S2). Set by agency members in the booking editor. Null = nothing at the promoter's charge. |
| D6.2 | Categories: `transport_to_city = promoter` → legs with new column `leg_scope = to_city`; `hotel_by = promoter` → stays; `ground_transport_by = promoter` → legs with `leg_scope = local` (airport/station ↔ hotel, hotel ↔ venue) with driver contact. `leg_scope` additive, NOT NULL with a default derived from `direction` (`other` → `local`, else `to_city`) and existing rows classified the same way. |
| D6.3 | Writes only through SECURITY DEFINER portal RPCs (`portal_save_travel_leg`, `portal_save_stay`, `portal_void_logistics_item`): active promoter account, booking in scope, status `confirmed`, not locked, category in charge, 009 column whitelist minus `notes`, plus `promoter_notes`. Same CHECKs as 009; zod in the action. **No new policy on 009 tables.** Compare-and-set on `updated_at`. |
| D6.4 | Attribution columns on legs/stays (`created_by`, `created_by_kind`, `updated_by`, `updated_by_kind`, `voided_at`, `void_reason`, `promoter_notes ≤ 2000`), set by a trigger from `auth.uid()` and the caller's principal; not added to the 009 column UPDATE grants. `promoter_notes` writable only on rows the same promoter user created. |
| D6.5 | Void with reason by the promoter (kept); agency may delete (existing grant). If the agency changes a condition later, existing promoter rows stay, become read-only to the promoter and are flagged to the agency. |
| D6.6 | Lock: `CURRENT_DATE >= bookings.date - 1` or status `cancelled`/`completed`; agency unlock per booking (`logistics_unlocked_until`). Evaluated in the database (006 precedent). |
| D6.7 | History: `booking_logistics_history(id, workspace_id, booking_id, entity, entity_id, action, actor_user_id, actor_kind, before jsonb, after jsonb, changed_at)`, written by AFTER triggers for **every** writer (agency too), append-only (009 audit pattern: no FKs, guard trigger, no UPDATE/DELETE grant). Agency SELECT; promoter reads entries of items in its charge through an RPC, actor shown as "Agency" or "You". |
| D6.8 | Logistics files: `booking_logistics_documents` (item kind/id, doc kind ticket/hotel_voucher/booking_confirmation/other, path, name, mime, size, sha256, state, uploader, void fields), D2 flow and bucket; void by uploader before lock or by master/admin; file kept. Never auto-attached to email. |
| D6.9 | Notifications: in-app badge "Updated by promoter" per booking (no email dependency); agency email coalesced per booking within 15 minutes through the email module (Phase 2 dependency). Promoter emails: only booking confirmed and receipt received (R4.10). |

## 5. Impact and compatibility

| Category | Impact of the recommended options |
|---|---|
| Files / callers | New: `lib/actions/{portal,promoter-accounts,booking-receipts,portal-logistics}.ts`, `app/portal/**`, receipt UI in the booking Financial tab, promoter directory account column, logistics badge/history in the booking. Changed: `lib/supabase/proxy.ts`, `lib/booking-finance.ts` (effective paid), `lib/actions/booking-payments.ts` (paid gate), booking editor (deal conditions), privileged-client boundary and its static test |
| Data flow | Server actions with the session client; privileged client only after scope is verified by an RPC; the browser only PUTs to a signed upload URL |
| Schema / existing data | Additive tables, columns, triggers; no row rewritten under D3-A; legacy legs get `leg_scope` by rule |
| Tenancy / Auth / RLS | New principal outside `workspace_members`; no policy or grant change on existing tables (catalog snapshot proof), except the 003 bootstrap guard (Q7); first master/admin-gated RPCs |
| API / DTO | New portal DTOs; money DTOs gain effective paid; `paid_on` meaning changes (contract) |
| Privacy | Promoter reads venue, logistics, travellers' names and drivers' contacts of its bookings; agency contact data (Q12); receipts contain bank data and names; logistics files contain third-party personal data |
| Dependencies / external services | No new npm library assumed for Storage; Resend (Phase 2+) is a new provider; Supabase Auth custom SMTP |
| Operations | Two bucket provisioning files, flags default off, cleanup runbook for stale `pending` and voided objects (Storage API only), quota monitoring |
| Performance / cost | Uploads bypass Vercel; downloads are Supabase egress; Free-plan limits apply on staging (not measured) |
| UI | Mobile-first portal, English copy, visible failure states, agency badges |
| Testing | Per §7 |

## 6. Rollout, rollback and failure states

Proposed order (each phase its own PR to `staging`, migration before dependent app, explicit target guard as 009/010, production not an allowed target):

| Phase / PR | Content | Migration (stated, not reserved) | Depends on |
|---|---|---|---|
| 1 `feat/payment-receipts` | receipts table, paid gate, effective paid, agency upload/download/void, badge; bucket ops file | `013` | Q1–Q4, 010 on staging (U3), 011/012 numbering |
| 2 `feat/promoter-accounts` | accounts, invites, claim, revoke, proxy, bootstrap guard, email module | `014` | Phase 1 not required; F4, Resend (Alberto), U1, Q5–Q8 |
| 3 `feat/promoter-portal` | portal RPCs, routes, promoter receipt upload, receipt emails | `015` | Phases 1–2, Q12 for contacts |
| 4a `feat/booking-deal-conditions` | `hotel_by`, `ground_transport_by`, editor fields | `016` | Q11 (could precede Phase 1: no access change) |
| 4b `feat/promoter-logistics` | `leg_scope`, attribution, history, portal write RPCs, lock, badges | `017` | Phases 2–3, 4a, Q10 |
| 4c `feat/promoter-logistics-documents` | documents table, bucket, upload/void | `018` | 4b, Q9, Q10 |

Rollback: app first (revert PR to `staging`; schema-first order keeps the old app working); schema rollback copies new tables to `*_rollback_backup` (009 precedent) and drops new functions/triggers/policies; under D3-A dropping the paid gate restores 010 semantics with no data change. Storage objects are never deleted by rollback; buckets stay private with the deny policy. Stop conditions: guard or preflight failure, any change in the catalog snapshot of existing policies/grants, failing staging verify.

## 7. Acceptance and smallest next step

| Check | Observable outcome | Test | Environment |
|---|---|---|---|
| AC1 | A first paid date is refused without a stored receipt; legacy paid rows count as due until a receipt exists; voiding the last receipt reverts to due | SQL + unit (totals) | local, staging verify |
| AC2 | Receipt upload: type from bytes, 10 MB cap, no overwrite, no delete from the app | unit + staging with synthetic files | local, staging |
| AC3 | Promoter A sees only bookings with its `promoter_id`, never `in_progress`, only §5 columns; promoter B and other tenants see nothing | SQL matrix + DTO key snapshot | local, staging verify |
| AC4 | Existing policies, grants and `backbeat_is_active_member` unchanged (except the 003 guard) | postflight catalog hash | staging |
| AC5 | Invite bound to email, single use, 7 days; only master/admin; revoked promoter gets an empty portal | SQL + e2e | local, staging (needs U1) |
| AC6 | Promoter writes only its categories, only on `confirmed`, before lock; agency unlock works | SQL matrix | local |
| AC7 | Every logistics write by agency or promoter yields one history row with correct actor kind; history append-only | SQL | local |
| AC8 | No travel-document table, function or bucket reachable by a promoter | SQL + static | local |
| AC9 | Multi-member and multi-promoter cases (staging has no multi-member workspace, F11) | fixtures | local |

Smallest next step after a decision: Phase 1 only (agency-side receipts), which needs no promoter principal and no email.

## 8. Explicit questions for Alberto

1. **Storage model (D2)**: reuse the 009 server-only privileged pattern (A, recommended), or permissive `storage.objects` policies (B)? Two buckets `payment-receipts` and `booking-logistics`?
2. **Privileged credential scope**: may the service-role client serve receipts and logistics files (new import-bounded module per feature, flag default off), and who provisions buckets and sets flags on staging?
3. **Paid semantics (D3)**: derived effective paid (A, recommended), 010 correction (B), or clearing (C)? Confirm that A satisfies R1.5 ("revert to due") as a functional matter.
4. **Receipt void**: master/admin only, reason required, file kept.
5. **Principal model (D1)**: `promoter_accounts` + SECURITY DEFINER portal RPCs with no change to existing policies (A, recommended)?
6. **Email provider**: Resend for invitations and notifications (shared with the contracts/email request), account, domain, keys, and Supabase Auth custom SMTP for promoter signup confirmation (U1).
7. **Onboarding guard**: change `backbeat_bootstrap_workspace` (003) and proxy routing so promoter accounts cannot create a workspace?
8. **Sequencing vs F4**: Phase 2 before or after team management (F4)? Simone lists F4 as a dependency.
9. **File types**: accept HEIC/WebP for receipts; accept `.pkpass` for logistics without server-side extraction and without malware scanning, or refuse it? Scanning policy (none / provider / manual) for both buckets.
10. **Retention**: receipts, logistics files and logistics history (proposal to discuss: show date + accounting period for receipts; show date + 24 months for logistics, aligned with the 009 audit retention); deletion on request; survival on workspace deletion.
11. **Deal conditions**: two new booking columns `hotel_by`, `ground_transport_by` (values as 009), plus `leg_scope` on legs.
12. **Agency contacts in the portal (R3.3)**: which agency data may an external promoter read (per-booking selected contacts vs workspace name only until the contacts model exists)?
13. **External writes (D6)**: accept that the promoter writes 009 rows through RPCs with attribution, history and lock, with no direct table policy.
14. **Migration numbers**: `013`–`018` after 011 (referente) and 012 (contracts/email), rechecked at PR time; SQLSTATEs after 011's.
15. **Authorized scope after decision**: specification only, or bounded local implementation of Phase 1 (branch + PR to `staging`, no apply, no provisioning)?

### Open functional points for Simone (do not block Alberto's architecture choice)

- S1: "Receipt received" email to the promoter: sent when its upload is stored (A3), or when the agency marks the payment paid?
- S2: Values of `hotel_by` and `ground_transport_by` (proposed `promoter/artist/not_needed`, as 009).
- S3: The PDR says the promoter books flights "with the agency's approval"; the brief makes promoter changes effective immediately. Confirm immediate effect for flights too.

## 9. Work state and package

Paused: all promoter-portal and receipt implementation (schema, Storage, actions, UI, email).
Independent authorized work: none in this branch.
Actions performed: read-only Git, GitHub and source inspection at `aab0740`; read of Alberto's #36 and #50 records; read of the PDR; this r01 package; `docs/BACKLOG.md` F15/F16 rows and a `docs/HANDOVER.md` log entry.
Unrun checks: every test in §7 (nothing implemented); U1–U4 readbacks need an authorized owner.
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest).
Delivery status: files in a PR to `staging` on `Loadout-gg/backbeat-app` with manifest and ZIP hashes in the PR body; ZIP not attached to the PR. Alberto's receipt not verified.
