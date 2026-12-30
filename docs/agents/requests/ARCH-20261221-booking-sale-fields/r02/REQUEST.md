# Architecture request: ARCH-20261221-booking-sale-fields / r02 / Sale data Backbeat cannot record yet

Status: REQUESTED_NOT_APPROVED for this revision's text, which Alberto has not reviewed. The specification answers it carries (QA1–QA9) are Alberto's, given on Telegram on 2026-12-23 at 16:32 and relayed by Simone; they are recorded separately in the [decision record](../../../decisions/ARCH-20261221-BOOKING-SALE-FIELDS-R01.md) (`SPECIFICATION_APPROVED_BY_ALBERTO_TELEGRAM; MIGRATION_BYTES_APPLY_AND_ACTIVATION_RESERVED_ALBERTO`). They approve the specification only: no migration bytes, implementation, apply or release.
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-23 (r02 with Alberto's answers QA1–QA9 and Simone's answers QS1–QS10) and Simone's follow-up brief with QS11 and QS12, answered on 2026-12-23; r01 brief of 2026-12-21. Source of the requirement: the agency's sale form (field labels only; no real data copied) and its sale summary.
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `975afc219c5b92e3b633f42ac79fc32099aa15dd` (Merge PR #94). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Supersedes: [r01](../r01/REQUEST.md) (PR #98 at `01cfafd`, manifest SHA-256 `a9d68a7936159b2bac5b1fa0f8fe227453a8ca00b048b9c544386f0da85358bb`; kept byte-identical). What changed is in §0. Related, not superseded: [ARCH-20261123-contracts-email r01](../../ARCH-20261123-contracts-email/r01/REQUEST.md) (approved A + E1, migration 013), [ARCH-20261123-promoter-portal r01](../../ARCH-20261123-promoter-portal/r01/REQUEST.md) (D5 read projections), ARCH-20261219-workspace-invitations (F4, PRs #97 and #99, merged into staging 2026-12-30), ARCH-20261217-event-promoter-version (r04 approved, PR #94, merged into staging 2026-12-30).
Requested authorization: none new for the answered items. Remaining questions are in §8. Migration bytes, implementation, staging apply and any production step are separate, later gates.

## 0. Changes from r01

### 0.1 Alberto's answers (2026-12-23 16:32, Telegram, relayed by Simone)

| Question | Answer | Where it changes this request |
|---|---|---|
| QA1 (D1, D2) | Yes: `method` (`bank_transfer`, `cash`, `other`) and `payee` (`artist`, `agency`) on `booking_payments`, empty on existing payments. A written value never changes: use a correction. Filling an empty value once is allowed, like the paid date, but not on a voided or corrected payment. **r01's per-payee totals rule is replaced**: per-payee totals are the sum of the payments recorded with that payee; Promoter total, Paid and Outstanding stay as today. `booking_payments` holds only what the promoter pays; the share the agency forwards to the artist is not recorded there; tracking it is a separate request. | D1, D2, slice 1, AC1–AC4, stop conditions |
| QA2 (D3) | Columns on `promoters` (A); the app copies the data into the contract `terms` (i). Legal name in a **new** column; `company_name` unchanged because it may hold the trade name. | D3, slice 3 |
| QA3 (D4) | Company tax data only; no personal fiscal code; `individual` leaves `client_type`; for a sole trader the VAT number is enough. Active members read and edit it like the rest of the promoter. Kept while the promoter exists; a sent contract keeps its copy. Never in the portal, CSV or shareable links. | D3, D4, AC7 |
| QA4 (D5) | E: no document data, not even the check date. | D5 |
| QA5 (D13) | A: `start_time` may be empty, in three steps: app that handles empty, then migration, then allowing it to be saved. Rollback removes the last step without restoring NOT NULL. Two gaps in step 1: the editor shows `10:30` when the time is missing; the duplicate-submit check in `createBooking` compares `start_time` with `.eq`, which fails on null (use `.is`, as for `duration_minutes`). | D13, AC9–AC11 |
| QA6 (D12) | No `agency` value in the deal-condition vocabulary. A separate cost request when needed, as in QS8. | D12 |
| QA7 (D15) | Order 1, 2, 3; one migration and one PR per slice; `start_time` on its own. 015 is applied and #92 merged, so slice 1 starts from the 015 functions. Migration number = first free when the PR opens. | D15, §6 |
| QA8 (portal) | A future portal may show payee, method, city, country, ticket price. Not withholding, tax note, commission, notes, legal data. With commission included and two payees the promoter sees what goes to the agency: accepted. | D1, D2, D6, D7, D9, §5.1 |
| QA9 (U1) | Staging has 011, 012, 015 and 017 applied; not 013, 014 or 016. | F16, U1 closed, slices 1 and 3 |

Simone decides when slice 1 starts. Alberto checks and applies the migration before the app merge.

### 0.2 Simone's answers (product; no access effect)

QS1–QS10: 2026-12-21, [PR #98 comment](https://github.com/Loadout-gg/backbeat-app/pull/98#issuecomment-7918028378). QS11 and QS12: 2026-12-23, given in the task brief.

| Question | Answer |
|---|---|
| QS1 (D1) | `bank_transfer`, `cash`, `other`. No card. |
| QS2 (D2) | Decided per deal: each party collects its own share, or the agency collects the total and forwards the artist's share. |
| QS3 (D3) | The promoter is always a company. Full company legal data on the promoter, entered once and reused. |
| QS4 (D5) | The signer's ID is checked outside Backbeat and not stored. |
| QS5 (D8) | "Yes" = the promoter provides the videomaker/photographer. |
| QS6 (D7) | Ticket price as free text, tiers allowed. |
| QS7 (D13) | A new booking starts with an empty set time ("TBC"), not `10:30`. |
| QS8 (D12) | Agency-borne travel is out of scope for now. |
| QS9 (D14) | "Closed by" = the referente for now. |
| QS10 (F5) | Rename the editor label "Booking fee" to "Artist fee", copy only. |
| QS11 (D3) | Keep `client_type` with `company`, `association`, `other`. A sole trader is recorded as `company`, with the VAT number. |
| QS12 (D6, D9, D10, D11) | All four confirmed: withholding yes/no, venue city and country, nearest airport with its distance, event name. |

### 0.3 Corrections made while rewriting (agent findings, for Alberto's check)

- **Slice 1 rollback.** r01 restored the previous guard body and kept the columns. With 015's body and the columns present, a written method or payee would be editable again, which QA1 forbids. r02 rolls back the app only and keeps the slice 1 guard, which the previous app can use unchanged (D15).
- **015 rollback after slice 1.** `ops/supabase/booking-finance/015-rollback.sql` checks that 015's column is present, not which guard body is installed ([E36](EVIDENCE.md#evidence-ledger)). Run after slice 1 it would silently put back the 010 guard, without method and payee. Slice 1 must state this order in its ops files.
- **Retry check of a payment.** `createBookingPayment` adopts a repeated submit only when the stored row equals the submitted fields, from an explicit column list (E35). Method and payee must join that list, or a retry with another payee would be reported as saved.

## 1. Decision in one sentence

Record in Backbeat the data the agency collects when a sale is closed and cannot record today: (D1) payment method, (D2) payee of each payment, (D3) promoter legal identity, (D4) company tax data, (D6) withholding, (D7) ticket price, (D8) media crew, (D9) venue city and country, (D10) nearest airport and distance, (D11) event name, (D13) a set time still to confirm; use the referente as (D14) "closed by"; keep (D5) the signer's identity document and (D12) agency-borne travel costs out; deliver in the slices of (D15).

**Business reason.** The agency fills a sale form at closing. Today about a third of its fields have no place in Backbeat or survive only inside free text (§3.2), so cash collection on the event night, the contract parties and the sale summary are kept outside the product.

| Priority | Scope | Decisions |
|---|---|---|
| P1 | What contracts and cash collection need | D1, D2, D3, D4, D5 |
| P2 | Deal terms | D6, D7, D8, D9, D10, D11 |
| P3 | Costs | D12 (out of scope) |
| Cross-cutting | | D13 `start_time`, D14 "closed by", D15 migration/rollback/slices |

Simone's answers are functional needs under [r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md), not access grants.

## 2. Why this is an architecture question

- **Field meaning and money semantics.** Method and payee touch the payment guard (E9, E28) and add a per-payee figure next to "Promoter total", "Paid" and "Outstanding" (E18). "Change … field meaning, … money policy" is a contract decision (E2).
- **Data handling.** Company tax data, legal address and signatory name/role are new stored data; sensitive-data handling and retention are reserved to Alberto (E1, E2).
- **Contract snapshot and external disclosure.** 013 takes promoter party data only from the client-supplied `terms` (E12). The promoter portal (requested, not approved) defines what a promoter may read (E16).
- **Vocabulary owned by approved decisions.** `transport_to_city`, `hotel_by`, `ground_transport_by` use `promoter/artist/not_needed` (E31). QA6 keeps it.
- **Nullability of an existing column.** `bookings.start_time` is `NOT NULL` (E3); D13 changes null semantics.

## 3. Facts, assumptions and unknowns

### 3.1 Facts

| ID | Classification | Statement | Evidence |
|---|---|---|---|
| F1 | VERIFIED | `bookings`: `date` and `start_time` NOT NULL; `duration_minutes`, `notes` nullable. No event name, city, country, ticket price, media, airport column. | E3 |
| F2 | VERIFIED | `promoters(name NOT NULL, company_name, email, phone, notes)`; no client type, legal name, legal address, tax id or signatory field. Active members read and write every column (`FOR ALL`). | E3, E24 |
| F3 | VERIFIED | `booking_payments(kind deposit/balance/other, amount_minor, currency, due_on, paid_on, note)` + 010 void/correction + 015 `replaces_version`; no method, no payee. The guard freezes an explicit list of columns; a column not listed stays editable. | E6, E9, E28 |
| F4 | VERIFIED | Totals: `promoterTotalMinor` = fee + commission when `on_top`, else fee; Paid = current same-currency payments that count as paid; Outstanding = promoter total − Paid. Derived, not stored. | E18 |
| F5 | VERIFIED | UI terminology: Backbeat's **"Booking fee"** is the artist fee (`fee_amount_minor`); the sale form's "booking fee" is Backbeat's **"Agency commission"** (`commission_*`). QS10 renames the first to "Artist fee". | E5, E6, E18, E19 |
| F6 | VERIFIED | Withholding exists only as free text `tax_note` ("No tax is calculated from it"). | E6, E19 |
| F7 | VERIFIED | `transport_to_city` (009) has a UI; `hotel_by` and `ground_transport_by` (013) exist only in migration 013 and its SQL test: **no app code reads or writes them**. | E8, E12, E22, E26 |
| F8 | VERIFIED | `contracts.status` `draft/sent/signed/cancelled` (013); "to do" = no contract row. **No app code reads `contracts`**. | E12, E26 |
| F9 | VERIFIED | Contract snapshot (013): `legal_snapshot` from the agency legal profile, `bank_snapshot` from the artist account; promoter party data are not snapshotted by the database; `terms` is client-written while `draft`, frozen after (`BB041`). | E12 |
| F10 | VERIFIED | Contracts r01 S11: event name, city/country, nearest airport, capacity, ticket price, line-up, billing are **per-contract terms**, "TBA" allowed; S14: non-resident paragraph depends on the venue country; promoter legal address, tax ID, signatory have "no source" (Q-S2). | E14 |
| F11 | VERIFIED | Simone on PR #53 (2026-12-05): §15 guarantee = signatory name and role only, no identity-document number; the booking fee on top is paid to the agency's own bank account (legal profile). | E15 |
| F13 | VERIFIED | Referente (011): one active member per booking, mutable, cleared on open bookings when the membership leaves `active`. | E10, E32 |
| F14 | VERIFIED | Booking editor and new-booking modal default the start time to `10:30`; the modal requires it. | E19, E20 |
| F15 | VERIFIED | Event title at booking → event conversion is derived `"<artist> @ <venue>"`; `event_type` (012) is a type, not a name. | E11, E23 |
| F16 | OWNER_RELAYED | Staging: 011, 012, 015 and 017 applied; 013, 014 and 016 not applied (QA9). The repository records the apply of 015 and 017 (E27); the rest is relayed. In the repository tree 001–015 and 017 exist; 016 is reserved for EVENT-01/PROMOTER-01 (request merged with #94, no file yet); 017 is taken (merged with #99) and immutable. | E27, E28, E29 |
| F17 | VERIFIED | Null start time: booking lists and dashboard, travel sheet and event conversion handle it. Two places do not: the editor (`10:30` at lines 82, 340, 471) and the duplicate-submit check (`.eq("start_time", …)`). | E33, E34 |
| F18 | VERIFIED | A paid date can be set once and never changed; a voided or corrected row is final. This is the pattern QA1 applies to an empty method or payee. | E28 |

F12 of r01 (travel-document regime) supported only the rejected D5 options and is not repeated.

### 3.2 Mapping: sale form → Backbeat

Status: **PRESENT** = column and editor UI; **PARTIAL** = column without UI, or only inside free text / another meaning; **MISSING** = no column. Staging apply state: F16.

| # | Sale form field | Backbeat column | UI surface | Status |
|---|---|---|---|---|
| 1 | Artist | `bookings.artist_id` (001) | New booking › Select artist | PRESENT |
| 2 | Day, month, year | `bookings.date` (001) | Editor › Performance › Date | PRESENT |
| 3 | Event name | none on booking; `events.title` derived at conversion (008) | Event page title (after conversion only) | **MISSING** (not in the preliminary list) |
| 4 | Venue | `bookings.venue_name` (002) | Performance › Venue name | PRESENT |
| 5 | Venue address | `bookings.venue_address` (002) | Performance › Venue address | PRESENT |
| 6 | City | inside `venue_address` free text | same | PARTIAL |
| 7 | Country | inside `venue_address` free text | same | PARTIAL |
| 8 | Proposed billing | `bookings.billing` (012) | Performance › Billing | PRESENT |
| 9 | Agreed artist fee | `fee_amount_minor`, `fee_currency` (004) | Financial › "Booking fee amount" / currency (F5) | PRESENT |
| 10 | Booking fee on top / all in | `commission_mode` `on_top/included` (007) | Financial › Commission mode | PRESENT |
| 11 | Booking fee type | `commission_type` `percent/fixed` (007) | Financial › Commission type | PRESENT |
| 12 | Agreed booking fee amount | `commission_value` (007) | Financial › Commission percentage/amount | PRESENT |
| 13 | Withholding / local taxes (yes/no) | `tax_note` free text (007) | Financial › Tax note | PARTIAL |
| 14 | Flights and travel | `transport_to_city` `promoter/artist/not_needed` (009); "included in fee" = `artist` | Travel › Transport to the city | PRESENT |
| 15 | Hotel | `hotel_by` (013) | **none** | **PARTIAL** (preliminary said PRESENT) |
| 16 | Venue capacity | `bookings.capacity` (012) | Performance › Capacity | PRESENT |
| 17 | Ticket price | none | none | MISSING |
| 18 | Doors open and close | `doors_open`, `doors_close` (012) | Performance › Doors | PRESENT |
| 19 | Line-up with set time | artist set: `start_time` + `duration_minutes` (001); others: `lineup_open`, `other_acts`, `lineup_close` text (012) | Performance › Start time, Duration, Opening/Other/Closing acts | PRESENT for the artist; other acts' set times only as free text |
| 20 | Videomaker (yes/no) | none | none | MISSING |
| 21 | Photographer (yes/no) | none | none | MISSING |
| 22 | Nearest airport | none; `booking_travel_legs.arrive_place` is per leg (009) | Travel legs | PARTIAL |
| 23 | Distance airport → venue | `distance_airport_hotel` + `distance_hotel_club` text (012) | Performance › two distances | PARTIAL |
| 24 | Person signing the contract | `promoters.name` is the promoter contact; no signatory or role field | Promoter form › Name | **PARTIAL** (preliminary said PRESENT) |
| 25 | Email | `promoters.email` (001) | Promoter form › Email | PRESENT |
| 26 | Phone | `promoters.phone` (001) | Promoter form › Phone | PRESENT |
| 27 | Legal or company name | `promoters.company_name` (001) | Promoter form › Company | PARTIAL: `company_name` may hold the trade name; the legal name gets its own column (QA2) |
| 28 | Client type | none | none | MISSING |
| 29 | Signer identity document | none | none | MISSING by decision (QA4, QS4: not stored) |
| 30 | Full legal address | none on promoter | none | MISSING |
| 31 | Payment method for the artist fee | none; only `booking_payments.note` free text | Payments › Note | MISSING |
| 32 | Notes | `bookings.notes` (001) | Editor › Note | PRESENT |
| 33 | Agency agent who closed the deal | `bookings.referente_user_id` (011): work owner, mutable | Referente panel | PRESENT for now (QS9: "closed by" = the referente) |
| S1 | Total due by the promoter | derived `promoterTotalMinor` | Financial › Promoter total | PRESENT (derived) |
| S2 | Who receives each payment | none | none | MISSING |
| S3 | When each is due | `booking_payments.due_on` (007) | Payments › Due | PRESENT (method missing, row 31) |
| S4 | Travel and hotel still to arrange | derivable: conditions + absence of legs/stays (009) | Travel, Accommodation tabs | PARTIAL (no "to arrange" flag; `hotel_by` has no UI) |
| S5 | Contract state (to do, sent, signed) | `contracts.status` (013); "to do" = no row | **none** | **PARTIAL** (preliminary said PRESENT) |
| — | Promoter VAT / tax id | none on promoter (agency's own `vat_id` is in 013 legal profile) | none | MISSING |
| — | Travel cost borne by the agency | no `agency` value in the conditions; no cost fields on legs/stays | none | MISSING, out of scope (QA6, QS8) |

### 3.3 Assumptions and unknowns

| ID | Classification | Statement | State |
|---|---|---|---|
| A1 | ASSUMPTION | "Cash on the night" means the promoter pays in person; Backbeat only records it. No payment processing is in scope. | Holds |
| A2 | RESOLVED | Who collects is **not** derivable from the commission mode: it is decided per deal (QS2). | Closed by QS2 |
| A3 | ASSUMPTION | "The sum of the payments recorded with that payee" (QA1) means every current payment (not voided, not corrected) in the fee currency with that payee, **paid or not**. | QA10 |
| U1 | RESOLVED | Staging apply state. | Closed by QA9 (F16) |
| U2 | RESOLVED | No identity-document data of a promoter signer. | Closed by QA4 |
| U3 | RESOLVED | Promoter-level legal identity, entered once. | Closed by QS3, QA2 |

## 4. Decisions

Option letters are r01's. "Decided" cites the answer; the rejected options are listed so that they are not reopened by accident.

### D1. Payment method (P1)

**Decided (QA1, QS1): B.** `booking_payments.method`, nullable, CHECK `bank_transfer`, `cash`, `other`. No `card`.
Rejected: A free text; C reuse `note`; D one booking-level default; E out of scope.

Write rule, shared with D2:

| Case | Rule |
|---|---|
| Existing payments | Stay empty (NULL = "not recorded"). No backfill. |
| New payment | Value optional. |
| Written value | Never changes and is never cleared. A mistake is fixed with a correction, which carries its own values. |
| Empty value on a current payment, paid or unpaid | Can be filled once, like the first paid date. |
| Empty value on a voided or corrected payment | Cannot be filled. |

Method and payee are filled independently. Filling one updates `updated_at`, so a correction already open on that payment is refused as changed elsewhere (`BB060`, 015): intended.
Consequences: **RLS** none (inherits `booking_payments` policies). **Contract** can print the method per instalment; cash wording needs Simone-approved text. **Portal** may show it (QA8).

### D2. Payee of each payment (P1)

**Decided (QA1, QS2): B.** `booking_payments.payee`, nullable, CHECK `artist`, `agency`. Same write rule as D1.
Rejected: A free text; C reuse `kind`; D derive from the commission mode (QS2: decided per deal); E out of scope.

**What the table holds.** Only what the promoter pays. When the agency collects the total and forwards the artist's share, the forwarding is **not** a row of `booking_payments`: it would count twice in Paid. Tracking it is a separate request.

**Totals.** Promoter total, Paid and Outstanding stay exactly as today (F4). Added: for each payee, the sum of the payments recorded with that payee (reading A3). There is no "due to artist", "due to agency", per-payee outstanding or per-payee overpaid: the fee and the commission do not say who collects.

- Payments with an empty payee belong to neither sum. The panel says how much has no payee, so that the two sums are not read as the whole.
- Always true: artist sum + agency sum + sum without payee = sum of the current payments in the fee currency.

Example (synthetic), fee 1000, commission 150:

| Deal | Payments recorded | Artist | Agency | Promoter total | Paid (all dated) | Outstanding |
|---|---|---|---|---|---|---|
| On top, agency collects all | 1150 agency | 0 | 1150 | 1150 | 1150 | 0 |
| On top, each collects its share | 1000 artist, 150 agency | 1000 | 150 | 1150 | 1150 | 0 |
| Included, agency collects all | 1000 agency | 0 | 1000 | 1000 | 1000 | 0 |
| Included, each collects its share | 850 artist, 150 agency | 850 | 150 | 1000 | 1000 | 0 |

r01's rule would have shown the first deal as 1000 still owed to the artist and the agency overpaid by 1000. That is why it is replaced.

Consequences: **RLS** none. **Contract** each instalment can name the artist account (`bank_snapshot`) or the agency account (`legal_snapshot`, F11). **Portal** may show the payee. With commission included and two payees the promoter sees what goes to the agency: accepted (QA8).

### D3. Promoter legal identity (P1)

**Decided (QA2, QA3, QS3, QS11): A + (i).** Nullable columns on `promoters`:

| Column | Meaning |
|---|---|
| `client_type` | CHECK `company`, `association`, `other` (QS11). `individual` is removed (QA3). A sole trader is recorded as `company`, with the VAT number in `tax_id`. |
| `legal_name` | **New** column. `company_name` keeps its value and meaning (it may hold the trade name). No copy from one to the other. |
| `legal_address` | Full registered address. |
| `tax_id` | Company tax data only (D4). |
| `signatory_name`, `signatory_role` | Who signs. No document data (D5). |

Contract: the app copies these values into `terms` when the draft is made; `terms` is frozen on `sent` (`BB041`). 013 does not change.
Rejected: A′ separate table; B columns on `bookings`; C contract `terms` only; E out of scope; redefining `company_name`; snapshot (ii) owned by the database.
Consequences: **RLS** unchanged. **Existing rows** NULL, no backfill. **Portal** never (QA8). **Trash (F30)** legal data go with the promoter row.

### D4. Company tax data (P1)

**Decided (QA3):**

- Company tax data only. **No personal fiscal code**, for anyone. For a sole trader, recorded as `company` (QS11), the VAT number is enough.
- Every active member reads and edits it, like the rest of the promoter. No role rule.
- Kept while the promoter exists. A sent contract keeps its copy (013).
- Never in the portal, a CSV or a shareable link.

Rejected: r01's A as written (it allowed a private person's fiscal code); B master/admin write only; E do not store.
The form label and help must ask for the company VAT number and say that a personal fiscal code is not to be entered. Whether the candidate also refuses the personal-code format is a slice 3 detail for Alberto's review of the candidate; no registry lookup.

### D5. Signer identity document (P1)

**Decided (QA4, QS4): E, out of scope.** Backbeat stores no number, type, expiry, scan **or check date**. The document is checked outside Backbeat.
Rejected: A number/type/expiry; B scan; C "checked on" marker. Conflict K1 of r01 is closed: the sale form field stays outside Backbeat.

### D6. Withholding / local taxes (P2)

**Decided (QS12): A.** `bookings.withholding_applies boolean`, nullable (yes / no / not stated); `tax_note` stays for detail; no tax computation and no effect on totals. It is part of slice 2 (QA7) and hidden from the portal (QA8).
Not chosen: B list of categories; C `tax_note` only; E contract term only.

### D7. Ticket price (P2)

**Decided (QS6): D.** `bookings.ticket_price text` ≤ 200, tiers allowed. Pre-fills the S11 contract term, which stays editable per contract. **Portal** may show it (QA8).
Rejected: A amount + currency; C contract `terms` only.

### D8. Media crew (P2)

**Decided (QS5): A.** `bookings.videomaker boolean`, `bookings.photographer boolean`, nullable. **Yes = the promoter provides** the videomaker/photographer; no = the promoter does not; empty = not stated. It does not say that filming is allowed (contract §14 is separate).
Rejected: B array; C reuse `visuals`; D notes.

### D9. Venue city and country (P2)

**Decided (QS12): A.** `bookings.venue_city text` ≤ 200; `bookings.venue_country char(2)`, ISO 3166-1 alpha-2, CHECK `^[A-Z]{2}$`. No parsing of existing addresses. Pre-fills S11; S14 can compare the country. **Portal** may show both (QA8).
Not chosen: B venue directory; C keep inside `venue_address`.

### D10. Nearest airport and airport → venue distance (P2)

**Decided (QS12): A.** `bookings.nearest_airport text` ≤ 200; `bookings.distance_airport_venue text` ≤ 200. The two 012 distances stay. **Portal** hidden until QA12.
Not chosen: B IATA code + km; C reuse the 012 distances.

### D11. Event name (P2)

**Decided (QS12): A.** `bookings.event_name text` ≤ 200, shown in lists. **Portal** hidden until QA12.
**Open (QA11), title rule only:** conversion would use the event name as `events.title` when set, else today's derived title. That is a small field-meaning change for Alberto. Until he answers, conversion keeps today's derived title; the column, the editor field and the lists do not depend on it.
Not chosen: C reuse `event_type`; E keep the derived title only.

### D12. Travel cost borne by the agency (P3)

**Decided (QA6, QS8): E, out of scope.** No `agency` value in `transport_to_city`, `hotel_by` or `ground_transport_by`; no cost fields. A separate cost request when needed.

### D13. Set time still to confirm (`bookings.start_time`)

**Decided (QA5, QS7): A**, on its own, outside slices 1–3. NULL = "TBC". Three steps, in this order:

| Step | What | Detail |
|---|---|---|
| 1. App handles empty | Every reader accepts a null start time. Nothing can save one yet. | Two gaps: the editor shows `10:30` when the time is missing (`event-booking-client.tsx:82, 340, 471`): show it empty. The duplicate-submit check in `createBooking` (`lib/actions/bookings.ts:281`) uses `.eq`: use `.is` for null, as line 282 does for `duration_minutes`. The `Booking` type (`bookings.ts:29`) becomes nullable. Lists, travel sheet and event conversion already handle empty (E33). |
| 2. Migration | `start_time` drops NOT NULL. | No row rewritten, nothing else changed. Alberto checks and applies it. |
| 3. Saving empty is allowed | A new booking starts with an empty time; the editor can clear it. | Create and update validation accept empty (`booking-validation.ts:21, 68`); the modal drops its `10:30` default and the required check (`new-booking-modal.tsx:77, 153, 239, 689`). |

Rollback: revert step 3 only. NOT NULL is **not** restored, and rows with an empty time stay valid because step 1 stays.
Rejected: B confirmation flag with a placeholder time; C keep.

### D14. "Closed by"

**Decided (QS9): C.** The referente (`bookings.referente_user_id`, 011, applied on staging) for now. No schema. Known limit: the referente is the current work owner and can change; it is not a historical fact.
Not chosen now: A `closed_by_user_id`; D free text. A separate fact would need a new request.

### D15. Slices, migration and rollback (described, no SQL)

**Decided (QA7):** order 1, 2, 3; **one migration and one PR per slice**; `start_time` on its own (D13). Migration number = first free when the PR opens; none is reserved here. 016 (EVENT-01/PROMOTER-01) and 017 (F4) are not available (E29). Simone decides when slice 1 starts. Contract status UI and the `hotel_by` / `ground_transport_by` fields belong to the approved contracts plan (013) and are not in this request.

**Slice 1, cash collection: D1 + D2.**
- Migration: additive nullable `method` and `payee` with CHECKs on `booking_payments`. Starts from the **015** functions, applied on staging and merged with #92: `backbeat_guard_booking_payment_record` is replaced by the 015 body plus the D1 write rule (written value frozen; empty value fillable once on a current payment; not in the statement that voids or corrects; nothing on a voided or corrected row). `backbeat_booking_payment_history_insert` stays at the 015 body. The guard block refuses to run unless both functions are exactly 015's. It must apply with 013, 014 and 016 absent and 011, 012, 017 present (F16). Explicit target marker as 009–015; production refused.
- App: Method and Payee in the payment form and list; "add method/payee" on a current payment where empty; per-payee sums (D2); a correction starts from the original's values; retry check and stored drafts include both fields (E35).
- Rollback: revert the app PR. **The slice 1 guard and the columns stay**: the previous app never sends the two fields and works unchanged. A correction made with the previous app has empty method and payee; the original keeps its values. Putting back the 015 body would reopen written values to edits, so it goes only together with dropping the columns, a destructive operation reserved to Alberto. `015-rollback.sql` must not run while slice 1 is installed (§0.3).

**Slice 2, deal terms: D6–D11.** Nullable `bookings` columns with length/vocabulary CHECKs; editor fields; travel sheet lines. No product question is open (QS12). Only the event title rule of D11 waits for QA11; without an answer the slice ships without that rule. Rollback: app first; columns kept.

**Slice 3, promoter legal identity: D3 + D4.** Nullable `promoters` columns; promoter form. No question is open (QS11). The copy into contract `terms` needs 013 applied and a contract draft in the app; neither exists on staging (F8, F16), so it follows the contracts slices. Rollback: app first; columns kept; the retention rule of D4 stated in the migration header.

Common to all: no existing row rewritten, no backfill, no RLS policy or grant change; postflight proves policies and grants unchanged.

**QS10** (label "Booking fee" → "Artist fee") is copy only, needs no migration and depends on no slice. It is not done in this PR (docs only).

## 5. Impact and compatibility

| Category | Slice 1 | Slices 2–3 | `start_time` (D13) |
|---|---|---|---|
| Files / callers | One migration + ops files; `lib/booking-finance.ts`; `lib/actions/booking-payments.ts`; `app/dashboard/bookings/[id]/booking-payments.tsx`; tests; `docs/booking-finance.md` | `lib/booking-validation.ts`, `lib/booking-show-details.ts`, editor, `lib/travel-sheet.ts`; `lib/promoter-validation.ts`, `components/dashboard/promoter-form.tsx` | `event-booking-client.tsx`, `lib/actions/bookings.ts`, `lib/booking-validation.ts`, `new-booking-modal.tsx`; one migration |
| Schema / data | Two nullable columns; guard replaced | Nullable columns; no backfill | NOT NULL dropped |
| RLS / grants | Unchanged | Unchanged | Unchanged |
| Money semantics | Per-payee sums added; Promoter total, Paid, Outstanding unchanged | None | None |
| Privacy | None | Company tax data, legal address, signatory name/role (D3, D4) | None |
| Dependencies | 015 (applied, merged) | 013 for the contract copy | None |

### 5.1 Future promoter portal (QA8)

A field rule for the portal request, not an approval of the portal.

| May be shown | Never shown | Not answered: hidden until QA12 |
|---|---|---|
| payee, method, venue city, venue country, ticket price | withholding, tax note, commission, notes, legal data (all D3/D4 columns) | event name, nearest airport, distance airport → venue, videomaker, photographer |

## 6. Rollout, rollback and stop conditions

- Order per slice: Simone starts the slice → PR with its migration → Alberto checks the exact bytes and applies them on staging → postflight → app merge to `staging` → synthetic check → production only on Alberto's release decision. D13 follows its own three steps.
- Stop conditions:
  - a written method or payee can be changed or cleared, or an empty one can be filled on a voided or corrected payment;
  - a per-payee sum differs from the sum of the current payments recorded with that payee, or Promoter total, Paid or Outstanding differ from today's for the same payments;
  - the screen states an amount due, outstanding or overpaid per payee;
  - a share forwarded by the agency to the artist is recorded in `booking_payments`;
  - a personal fiscal code or any signer document data (check date included) has a field;
  - legal or tax data of a promoter appear in a portal projection, CSV or shareable link;
  - an empty start time can be saved before the D13 migration is applied, or any screen shows a time for it;
  - any policy or grant diff in postflight.
- Failure copy: honest "could not be saved" / "could not be loaded".

## 7. Acceptance and smallest next step

| Check | Observable outcome | Test | Authority |
|---|---|---|---|
| AC1 | Method and payee accept only the listed values (`card` refused); NULL allowed | SQL | Local |
| AC2 | A written method/payee cannot change or be cleared; an empty one can be filled once on a paid or unpaid current payment; not on a voided or corrected one, nor in the voiding statement; a correction carries its own values | SQL (010/015 suites + cases) | Local |
| AC3 | Each per-payee total equals the sum of the current payments recorded with that payee, for the four deals of D2; no per-payee due, outstanding or overpaid; payments without payee are shown as such | Unit + component | Local |
| AC4 | Existing payments unchanged (NULL); Promoter total, Paid and Outstanding identical to today with and without payees | Unit + SQL | Local |
| AC5 | Policies and grants of `booking_payments` unchanged | Postflight | Local / Alberto |
| AC6 | Slice 2 length/vocabulary CHECKs; editor saves and clears the fields; event conversion keeps today's derived title unless QA11 approves the title rule | SQL + component | Local |
| AC7 | Slice 3: `client_type` accepts only `company`, `association`, `other` (`individual` refused); NULL allowed; `company_name` unchanged on every row; tax and legal data never in a portal projection, CSV export or travel-sheet link | SQL + unit / static | Local |
| AC8 | Synthetic staging bookings: agency collects all; each party collects its share, artist share in cash | Manual, synthetic data | Alberto |
| AC9 | D13 step 1: a booking with no start time opens with an empty field, and saving another field does not write a time | Component | Local |
| AC10 | D13: the duplicate-submit check matches an empty start time (query built with `.is`, step 1); a repeated create with no start time adopts the first booking (through the action, step 3) | Unit | Local |
| AC11 | D13 step 3 reverted: bookings with an empty time still open and list correctly | Component | Local |

Smallest next step: Simone decides when slice 1 starts. Then the slice 1 migration candidate and SQL suite, for Alberto's check.

## 8. Questions

QA1–QA9 and QS1–QS12 are answered (§0). Nothing is open for Simone. Three questions are open for **Alberto**; none blocks merging this docs PR.

| Question | Blocks | Does not block |
|---|---|---|
| QA10 | Slice 1, before it starts | The content of slices 2 and 3 (they still follow slice 1, QA7); D13 |
| QA11 | Only the event title rule of D11 | The rest of slice 2, `event_name` column included |
| QA12 | Only showing those five fields in the future portal | All slices, D13 |

1. **QA10 (D2, A3), before slice 1**: the per-payee sum counts every current payment with that payee, paid or not. Correct, or only the paid ones? And is the rollback of slice 1 as corrected in §0.3 fine?
2. **QA11 (D11), before the title rule is built**: may the event created from a booking take the booking's event name as its title when set?
3. **QA12 (portal), before the portal reads them**: may the promoter see event name, nearest airport, distance airport → venue, videomaker and photographer? Hidden until answered.

## 9. Work state and package

Paused: all implementation. No slice has started; Simone decides when slice 1 does.
Independent authorized work: none in this branch.
Actions already performed: read-only static inspection at `b0a4a6c`, with the cited files compared again at `975afc2`; read-only GitHub reads; two merges of `origin/staging` into the branch (`b0a4a6c`, then `975afc2`); this package, the decision record and its register row; `docs/BACKLOG.md` F51 row (F45 in r01; renumbered because staging uses F45 for BF01) and `docs/HANDOVER.md` entries.
Unrun checks: all SQL, unit, component and staging checks of the proposed slices (nothing implemented). No database, Supabase, Auth, Vercel or browser access was used.
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest).
Delivery status: delivered for review in PR #98 (`docs/arch-booking-sale-fields`).
