# Architecture request: ARCH-20261205-travel-sheet / r01 / Travel sheet per booking: missing fields, shareable link, travel-document data

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-05 ("Travel sheet ARCH"); `docs/BACKLOG.md` F22 (requested 2026-11-25). No ticket ID.
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `aab0740a062a3d9edfd4e54ef196aa10a5e822a8` (Merge PR #50). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Requested authorization: architecture/specification decision only. Migration bytes, implementation, staging apply, any public route activation and any production step are separate, later gates.

## 1. Decision in one sentence

Decide (A) where the travel sheet's missing fields live, (B) how a sheet reaches recipients outside the agency workspace (unauthenticated capability link, promoter-portal account, or printed PDF only), and (C) whether, which and under what controls artist travel-document data may appear on a sheet sent to the artist and the promoter. The outcome is one per-booking "travel sheet" (show day logistics: travel, hotel, venue, contacts) that the agency can send to the artist and to the promoter.

### Product decisions by Simone (2026-12-05)

Recorded as `DECIDED_BY_SIMONE` under [r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md): Simone decides functional read needs by role inside an approved scope. They are a product need, **not** an access grant and not an activation.

| ID | Decision |
|---|---|
| PS1 | Audience: the **artist** and the **promoter** of the booking. |
| PS2 | Output: **both** a printable PDF and a **shareable link**. |
| PS3 | Travel-document data are **included** on the sheet: name as on the document, document number, as needed for hotel and flight. |
| PS4 | Fields to add (scope A): see §4.A. Promoter fills its own categories once the promoter portal exists (overlap §2). |

PS2 (link) and PS3 (travel-document data to external recipients) are new external disclosure of sensitive data and go beyond Alberto's current decision D1 (§2, K1). They are reserved to Alberto in full.

## 2. Why this is an architecture question

- **External disclosure (B, C).** No route serves data without login: the proxy's public list is only the four `/auth/*` pages ([E9](EVIDENCE.md#evidence-ledger)). A shareable link is a new unauthenticated principal or a new account type. External disclosure, sensitive-data exposure, Auth, RLS/grants and retention are reserved under [r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md) (E3).
- **K1, conflict with an existing owner decision.** [ARCH-20261127 D1](../../../decisions/ARCH-20261127-TRAVEL-DOCUMENTS-D1-D6.md) (E4): travel documents are for active members, "Nothing extra for promoters, anonymous users, inactive members or other workspaces", and the record says it approves "No automatic sending of documents with a booking, email, PDF or promoter portal". AGENTS.md point 3 (E2): a promoter gets no implied travel-document access. PS3 needs Alberto to **extend or supersede** D1 explicitly. This request does not reopen D2–D6.
- **Audit gap.** Reading a card (number, holder name) writes no audit row today. Only scan transitions and downloads are audited. The audit `action` CHECK has no disclosure value, and the only writer is a definer function no API role may execute (E6, E7). Reusing that table means changing 009's reserved audit contract.
- **Schema (A).** Additive columns on `booking_stays`, `bookings` and `artists`. 009 grants UPDATE on stays and legs **column by column** (E5), so every new stay column also needs a grant extension. Grants are reserved. The new fields carry third-party personal data (emergency contacts, tour manager and manager contacts, the name a room is booked under).
- **Overlaps that must not fork.** Promoter portal r06 D9 (promoter writes stays and legs in its charge, PR-L0 condition columns, PR-F "travel sheet … not designed here") (E12); contracts-email r07 D3 print path (E13); BACKLOG F6 (P3 fields: secondary contact, driver, lineup, event type, expected audience) and F8 (dormant `events.public_token`) (E10, E11).

## 3. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence / how to resolve |
|---|---|---|---|
| F1 | VERIFIED | Sheet source data already exist: legs (carrier, reference, places, dates, times, zones, travellers, driver), stays (name, address, check-in/out, confirmation ref, notes), `bookings.transport_to_city`, venue name/address and one main contact per booking (002), artist profile (riders, diet, allergies, phone, email). | E5, E8, E14 |
| F2 | VERIFIED | Travel-document cards hold `doc_type`, `number`, `issuing_country`, `nationality`, `issued_on`, `expires_on`, `holder_name`. Session reads are allowed for active members on `active`/`archived` cards only. | E5 |
| F3 | VERIFIED | Audit table: append-only (BB012), no FKs, fixed action/detail codes, `booking_id` column present, writer `backbeat_travel_document_audit_write` not executable by API roles. No action code for card reads or disclosure. | E6, E7 |
| F4 | VERIFIED | 009 applied on staging only (owner record), scans off. | E15 |
| F5 | VERIFIED | Every app route except `/`, `/auth/login`, `/auth/signup`, `/auth/signup-success` and `/auth/error` requires a session. | E9 |
| F6 | VERIFIED | `events.public_token text UNIQUE` exists since 001, is unused, and the app keeps it on the server. Public event sharing (F8) is `Proposed`, "Request package: security". | E10 |
| F7 | VERIFIED | Promoter is linked per booking by `bookings.promoter_id` (008). Promoter accounts and portal are not approved (r06 `REQUESTED_NOT_APPROVED`). Artists have no Backbeat account. | E8, E12 |
| F8 | VERIFIED | Staging tree holds migrations 001–010. Proposed and unreserved: 011 referente (#50), 012 contracts-email, 013+ promoter portal. | E16 |
| A1 | ASSUMPTION | The printable PDF is browser print of an app page (`window.print()`, no new dependency), as decided for contracts in contracts-email r07 D3.1. A server-side PDF renderer would be a new dependency and a separate decision. | E13; confirm |
| A2 | ASSUMPTION | The parallel slice 1 (`feat/travel-sheet-print`, app-only, existing data, member session) renders **no** travel-document fields. Any rendering of those fields to be printed for external recipients falls under C. | Simone to confirm (QS7) |
| A3 | ASSUMPTION | "Distances" are free text entered by a member (e.g. "35 min / 28 km"). No maps or geocoding service. A computed distance would need a new external service, which is a separate architecture decision. | Simone (QS8) |
| A4 | ASSUMPTION | "Billing" means line-up billing (headliner, support, order on the poster), not invoicing. | Simone (QS3) |
| U1 | UNKNOWN | Exact travel-document fields a hotel or airline needs: holder name and number per PS3. Expiry, nationality, issuing country and `artists.date_of_birth` (APIS-type data) are not stated. | Simone (QS5); Alberto bounds the set (QA5) |
| U2 | UNKNOWN | Link lifetime Simone wants, and the maximum Alberto accepts. | QS6, QA3 |
| U3 | UNKNOWN | Hosting/CDN behaviour for a dynamic public route on the current Vercel plan (cache headers honoured, no edge caching of a `no-store` response). | Staging check with synthetic data after approval |
| U4 | UNKNOWN | Whether link unfurlers (WhatsApp, Slack, email scanners) fetching the URL is acceptable. They count as views and may show the page title. | QA4 |

## 4. Options and recommendation

### A. Missing fields (additive, staging-first)

Fields requested by Simone:

- **Stay** (`booking_stays`): hotel phone, web, booking name (name the room is under), early check-in, late check-out, breakfast by, dinner by (`promoter`/`artist`/none), room credit.
- **Booking** (`bookings`): venue web, doors open, doors close, capacity, stage, billing, other acts, visuals, hospitality summary, distance airport→hotel, distance hotel→club, emergency contacts.
- **Artist** (`artists`): tour manager and manager contacts (name, phone, email each).

| Option | What changes | Benefit | Tradeoffs and risk |
|---|---|---|---|
| **A1** Columns on existing tables | Nullable columns on `booking_stays`, `bookings` and `artists`. Length CHECKs plus Zod, as in 002/009. `breakfast_by`/`dinner_by` CHECK in a fixed set. `doors_open`/`doors_close` as local `time` (009 convention: no zone conversion). `capacity` as `integer >= 0`. Others as text. **Grant extension**: `GRANT UPDATE (<new stay columns>) ON booking_stays TO authenticated` (009 is column-scoped). No RLS change. | Smallest change. Same access as today for every active member. Fits the existing editors and explicit projections. | Grant change on a 009 table (reserved, small). `bookings` keeps growing. Values sit on the shared booking row, so a future promoter write to them needs portal RPCs anyway (r06 D9.3). |
| **A2** 1:1 child table `booking_show_details` (+ stay columns as A1) | New table keyed `(workspace_id, booking_id)`, cascade, RLS "active member", grants as 009 | Separates show-day data from deal data. One place for a future promoter-write RPC. | New exposed table: RLS and grants (reserved). Extra join on every editor and sheet read. Two shapes for the same booking. |
| **A3** One `jsonb` per table | `bookings.sheet_details jsonb`, etc. | No schema churn per field | No CHECKs and no column grants. Validation lives only in the app. Weak against direct Data API writes. Contradicts the explicit-projection rule (E14). Not recommended. |

Contacts: TM and manager as six artist columns (A1), **or** an `artist_team_contacts` child table aligned with F6 ("per-booking artist-team contacts with role", E11). Recommendation: **six artist columns now**. F6's per-booking team contacts stay a separate later slice and may migrate them.

Vocabulary: 009 already uses `promoter`/`artist`/`not_needed` for `transport_to_city`. Promoter portal r06 PR-L0 proposes further "… by" condition columns. Recommendation: reuse **`promoter`/`artist`/`not_needed`** for breakfast/dinner (product label "None" in the UI) so that r06 D9.2 scope rules stay uniform (QS4).

**Recommendation A (not approval): A1**, with the stay grant extension, artist columns for TM and manager, and free-text distances and emergency contacts. Emergency contacts and booking name are third-party personal data: list them in the sensitive-data rule of `docs/agents/architecture.md` (explicit projections, never in list/export/log reads), like legs and stays (E14).

### B. Shareable link

| Option | Mechanism | Benefit | Tradeoffs and risk |
|---|---|---|---|
| **B0** No link, PDF only | A member opens the sheet page and prints or saves it as PDF. The member sends the file through their own channel. | No new principal, route or table. Works today for non-sensitive fields. | Fails PS2. Disclosure happens outside the app and leaves no trace beyond an optional "generated" event. A sent PDF cannot be revoked. |
| **B1** Unauthenticated capability link | New table `travel_sheet_shares` (workspace, booking, `recipient_kind` artist/promoter, recipient label, `include_travel_document` flag, `token_sha256`, created_by/at, `expires_at` NOT NULL, revoked_by/at). Raw 256-bit token shown once to the member and never stored or logged. Public route `/s/<token>` added to the proxy's public list. The server hashes the token and calls one `SECURITY DEFINER` read function (`search_path=''`, executable only by the server's privileged path, as the 009 scan service does) that checks not expired, not revoked, booking still exists and member scope. It returns a fixed sheet DTO rendered **live** (current data, not a snapshot). Headers: `Cache-Control: no-store, private`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, generic page title with no names (unfurl previews). Route rendered dynamically and never statically cached. Uniform "not available" for unknown, expired or revoked tokens. View audit per access (time, share id; no IP unless QA7 allows). | Meets PS1/PS2 for artists, who have no account. Revocation and expiry take effect on the next view (no cached copy server-side). Booking-bound, so a link cannot drift to other bookings. | **Anyone holding the URL reads the sheet**: forwarding, mailbox or chat compromise, and unfurl bots. First anonymous data path in Backbeat: proxy change, privileged read, new table with RLS/grants. Abuse handling (rate limit) is UNKNOWN on the current plan (U3). A copy saved by the recipient outlives revocation. |
| **B2** Promoter-portal account (r06 PR-B/PR-C) | Promoter signs in. Sheet as a portal page scoped by `bookings.promoter_id` and portal RPCs. | Identity-bound and revocable per promoter, no bearer token. Reuses the r06 principal and projections. | Not available: r06 is unapproved and PR-B waits on Resend and custom SMTP (E12). **Does not serve artists**: an artist account would be a new principal. |
| **B3** Hybrid (recommended path) | Promoter gets B2 when the portal exists. Artist (and promoter until then) gets B1. PDF (B0) always available to members. | Uses the strongest available identity per recipient. Does not block on the portal. | Two external paths to keep consistent: same DTO builder and one projection per recipient kind. |

Expiry, revocation, audit and cache for B1 (proposals for Alberto to bound):

- **Expiry**: set at creation, required. Proposed default: show date + 2 days, maximum 30 days from creation (QS6, QA3). No extension in place: issue a new link.
- **Revocation**: member action. Revoking one link does not affect the others for the same booking. Booking cancelled or deleted: all its links stop working (the read function checks the booking; FK cascade on delete).
- **Audit**: `share_created`, `share_revoked`, `share_viewed` (first view always, then at most one row per share per hour, so bots cannot flood it). Readable by active members. Append-only, 009 pattern (BB012-style guard, own SQLSTATE).
- **Cache**: as above. No ISR, no `unstable_cache`, no CDN cache. Verify on staging with synthetic data (U3).

**Recommendation B (not approval): B3.** Build B1 first, without travel-document fields unless C is approved for links. Move promoter recipients to B2 when r06 PR-C ships. B0 stays as the member's print path. F8 (`events.public_token`) is **not** reused: it is unhashed, event-scoped and has no expiry or revocation.

### C. Travel-document fields on the sheet

All options: **never scans**. No file, signed URL, object key or digest on any sheet (D2 path untouched). Only `active` cards. An expired card is shown with an explicit "expired" marker or omitted (QS5). Archived or purged cards are never shown. On a live link (B1), archiving a card removes it from the next view.

| Option | What | Benefit | Tradeoffs and risk |
|---|---|---|---|
| **C0** Never on the sheet (current D1) | Sheet shows "Travel document: on file with the agency" | No new disclosure | Fails PS3. Agency keeps sending numbers by hand, outside any audit. |
| **C1** PDF only, member-generated | Print view renders the selected fields only after an explicit per-sheet choice by the member. The server writes an audit row **before** returning the data (009's `download_authorized` order). | Disclosure only by an identified member, recorded with `booking_id`. No anonymous path. | The record proves rendering, not sending (as D3 says). The PDF cannot be revoked. Fails the "link" half of PS2 for these fields. |
| **C2** PDF and link, opt-in per share | C1, plus `include_travel_document` on a B1 share: off by default, chosen per recipient (e.g. promoter: holder name + number; artist: own data). Every view of a share with the flag writes a disclosure audit row. Optional masking (last 4 characters of the number) as a per-share choice. | Meets PS2 + PS3 fully. Per-recipient minimisation. Revocable on the next view. | Bearer-token exposure of identity-document numbers to anyone holding the URL: the highest-risk path in this request. Needs D1 superseded for promoters and anonymous holders. |

Fields: Simone states holder name and number (PS3). Recommendation: the minimum set **`doc_type`, `holder_name`, `number`**. Add `expires_on`/`nationality`/`issuing_country` only if Simone names a concrete hotel or airline need (QS5). **`artists.date_of_birth` stays off** unless separately approved.

Audit reuse: reuse `artist_travel_document_audit` for disclosure (same readers as D3, already keyed by artist/document/booking) by **adding** action codes (e.g. `sheet_rendered`, `sheet_link_viewed`). That needs (i) the action CHECK extended, (ii) a new narrow `SECURITY DEFINER` writer callable only by the sheet's server path, and (iii) 24-month audit retention applying to these rows too. Alternative: a separate `travel_sheet_disclosure_audit` table, which leaves 009 bytes untouched but splits the document's history across two tables.

**Recommendation C (not approval): C1 now, C2 only for promoter recipients after B2 (identity-bound), and C2 on B1 links only if Alberto explicitly accepts bearer-token exposure.** Masking defaults to on for B1 links. Disclosure audit extends `artist_travel_document_audit`, so each document keeps a single history.

Rejected alternatives examined: emailing the sheet from Backbeat (needs contracts-email r07 Resend, out of scope); a snapshot copy of document data inside the share row (would duplicate sensitive data outside D5 recovery and purge); a server-side PDF renderer (new dependency).

## 5. Impact and compatibility

| Category | A1 | B1 / B3 | C1 / C2 |
|---|---|---|---|
| Files / callers | New migration + `ops/supabase/<name>/{preflight,postflight,verify,rollback}.sql`; `lib/booking-travel-validation.ts`, `lib/actions/booking-travel.ts` (`STAY_COLUMNS`), `lib/actions/bookings.ts`, `lib/actions/artists.ts` (`ARTIST_COLUMNS`), editors | Migration (shares table, read function, audit); `lib/supabase/proxy.ts` public list; new `app/s/[token]` route; server sheet DTO builder shared with print view; share UI in booking editor | Sheet DTO builder; disclosure writer; 009 audit CHECK change (if reused) |
| Data flow | Member session → server action → RLS | Anonymous → route → hash → definer read (server privileged path) → DTO | Member or link → server → audit row → DTO |
| Schema / existing data | Additive nullable columns; existing rows NULL | Additive table; nothing rewritten | Audit CHECK widened; no rewrite |
| Tenancy / RLS / grants | Column UPDATE grant on stays (reserved); RLS unchanged | New table RLS/grants; new definer function; **first anonymous read path** (reserved) | Extends D1 audience (reserved) |
| API / DTO | New optional fields in editors and detail DTOs | New public DTO, one projection per recipient kind; no `notes` fields on external DTOs unless Simone decides | Travel-document fields on external DTO only when flagged |
| Privacy | Third-party contact data added (sensitive-data rule) | Sheet content to bearer | Identity-document numbers to bearer (C2) |
| Runtime / dependencies | None | None new | None |
| Operations | Alberto applies migration on staging | Same, plus staging cache-header check | Same |
| Rollback | Drop columns (data loss of the new fields only) | Revoke all shares, drop route from proxy list (code revert), table renamed `_rollback_backup` (009 precedent) | Code revert stops rendering. Audit rows kept (append-only) |

## 6. Rollout, rollback and failure states

- Migration numbers: **not reserved**. Next unused at the time of implementation, after 011 (referente, #50), 012 (contracts-email) and 013+ (promoter portal). Provisional labels: A = `014`, B/C = `015`, renumbered if the chain changes. SQLSTATEs: next unused after 009's `BB012–BB021` and those claimed by 011–013+.
- Guard: the 009/010 target-marker pattern (`development` → `backbeat-dev`; `hosted:hupkygptbvnzrihrlcxv` → `backbeat-staging`; production not an allowed target).
- Order: A independent of B/C and of the portal. B1 after A. C after B and after the decision on K1. B2 part after r06 PR-C.
- Kill switch for B1: server env flag (default off), like `TRAVEL_DOC_SCANS_ENABLED`. Off returns "not available" for every token without dropping data.
- Stop conditions: guard failure; any cached response observed on staging; any external DTO key outside the approved projection (snapshot test).

## 7. Acceptance and smallest next step

| Check | Observable outcome | Test | Authority |
|---|---|---|---|
| AC1 | New fields saved and cleared by any active member; length/enum/time CHECKs refuse bad values | SQL + Zod unit | Local |
| AC2 | Stay column grants: new columns updatable, `id`/`workspace_id`/`booking_id` still not | SQL | Local |
| AC3 | Link: valid token → sheet; unknown, expired or revoked token → identical "not available" page | SQL + route test | Local |
| AC4 | Link of workspace W never returns data of another booking or workspace | SQL | Local |
| AC5 | Response headers `no-store`, `noindex`, `no-referrer`; generic title | Route test; staging check with synthetic data | Local / Alberto |
| AC6 | Raw token never stored or logged; only `sha256` in DB | SQL + unit | Local |
| AC7 | External DTO keys equal the approved projection; no scans, keys, digests or `notes` | Snapshot unit | CI |
| AC8 | Travel-document fields absent unless flagged; masked when masking on; archived/purged card never shown | SQL + unit | Local |
| AC9 | Each render/view with document fields writes exactly one audit row, before data are returned; audit stays append-only | SQL | Local |
| AC10 | Kill switch off → every link "not available" | Unit | Local |

Smallest sequence after approval: (1) A1 migration + editors (independent); (2) B1 with document fields off; (3) C1 in the print view; (4) C2 per QA5; (5) B2 promoter path when r06 PR-C ships. Each is a PR to `staging`, and Alberto applies each migration.

## 8. Questions

For **Alberto**:

1. **QA1, fields (A)**: A1 (columns + stay grant extension), A2, or A3? TM/manager as artist columns or wait for F6's contacts table?
2. **QA2, link model (B)**: B0, B1, B2 or B3? May Backbeat have its first unauthenticated data route?
3. **QA3, link lifetime**: maximum expiry; default (proposed show date + 2 days, max 30 days); revocation semantics as stated.
4. **QA4, cache and unfurl**: accept the header set and live rendering; accept unfurl bots counting as views?
5. **QA5, K1 (C)**: extend D1 so travel-document data may be disclosed on a travel sheet: to the promoter (portal, link, PDF?), to the artist (link, PDF?), to a bearer link? Which fields (minimum `doc_type`, `holder_name`, `number`)? Masking default?
6. **QA6, audit**: extend `artist_travel_document_audit` (CHECK + narrow writer) or a separate disclosure table? View-audit rate limit (first view + hourly)?
7. **QA7, retention**: retention of share rows and view audit; may the view audit store IP or user agent (personal data), or time and share id only?
8. **QA8, promoter path**: once r06 PR-C exists, must promoter links (B1) stop in favour of the portal?
9. **QA9, numbering**: confirm "next unused after 011/012/013+", not reserved now.
10. **QA10, authorized scope** after the decision: specification only, or bounded local implementation of A only, or A + B1 (no document fields)?

For **Simone** (product, no access effect):

1. **QS1**: "Room credit": an amount (money: needs currency and minor units, a contract decision) or text such as "incidentals on artist"?
2. **QS2**: Early check-in / late check-out: yes/no, a time, or free text?
3. **QS3**: "Billing" = line-up billing (A4)?
4. **QS4**: "None" stored as `not_needed` (009 vocabulary) for breakfast/dinner?
5. **QS5**: Exact document fields needed for hotel and flight beyond holder name and number; expired cards shown with a marker or omitted?
6. **QS6**: Default link lifetime.
7. **QS7**: Confirm slice 1 print (`feat/travel-sheet-print`) shows no travel-document fields (A2).
8. **QS8**: Distances free text (A3)?
9. **QS9**: "Emergency contacts" = local show-day contacts (promoter side) or the artist's personal emergency contact (more sensitive)?

## 9. Work state and package

Paused: B and C entirely; A until QA1.
Independent authorized work (other branches, not this one): F22 slice 1 `feat/travel-sheet-print` (app-only print of existing non-document data, member session).
Actions already performed: read-only source and Git-object inspection at `aab0740`; read of the frozen promoter-portal r06 and contracts-email r07 packages (outside the repository); this r01 package; `docs/BACKLOG.md` new F22 slice-2 row and `docs/HANDOVER.md` log row.
Unrun checks: all SQL, unit, route and staging checks (nothing implemented).
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest).
Delivery status: files in a PR to `staging` on `Loadout-gg/backbeat-app`, with manifest and ZIP hashes in the PR body. ZIP built locally, not committed. Alberto's receipt not verified.
