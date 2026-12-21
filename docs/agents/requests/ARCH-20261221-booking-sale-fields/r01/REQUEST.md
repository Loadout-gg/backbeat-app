# Architecture request: ARCH-20261221-booking-sale-fields / r01 / Sale data Backbeat cannot record yet

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-21 ("PR98 Backbeat": request package, docs only). Source of the requirement: the agency's sale form (field labels only; no real data copied) and its sale summary. No ticket ID.
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `039155ec0607e9ad140b85ad140d177ed94aa66c` (Merge PR #93). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Supersedes: none. Related, not superseded: [ARCH-20261123-contracts-email r01](../../ARCH-20261123-contracts-email/r01/REQUEST.md) (S11, S14, Q-S2; approved A + E1, migration 013), [ARCH-20261123-promoter-portal r01](../../ARCH-20261123-promoter-portal/r01/REQUEST.md) (D5 read projections, D6 deal conditions), ARCH-20261219-workspace-invitations r01 (F4, PR #97, open), ARCH-20261217-event-promoter-version r02 (PR #94, open). A "public booking request" package was searched for and **not found** in the repository, its open branches or the local request folder (E30).
Requested authorization: architecture/specification decision only. Migration bytes, implementation, staging apply and any production step are separate, later gates.

## 1. Decision in one sentence

Decide where and how Backbeat records the data the agency collects when a sale is closed and cannot record today: (D1) payment method, (D2) payee of each payment, (D3) promoter legal identity, (D4) tax ids, (D5) the signer's identity document, (D6) withholding, (D7) ticket price, (D8) media crew, (D9) venue city and country, (D10) nearest airport and distance, (D11) event name, (D12) travel costs borne by the agency, (D13) a set time still to confirm, (D14) "closed by", and (D15) the migration, rollback and smallest first slice.

**Business reason.** The agency fills a sale form at closing. Today about a third of its fields have no place in Backbeat or survive only inside free text (mapping in §3.2), so cash collection on the event night, the contract parties and the sale summary are kept outside the product.

### Priorities (Simone's brief)

| Priority | Scope | Decisions |
|---|---|---|
| P1 | What contracts and cash collection need | D1 payment method, D2 payee, D3 promoter legal identity (client type, legal address, tax id, signatory), D4 tax-id rule, D5 signer document |
| P2 | Deal terms | D6 withholding, D7 ticket price, D8 media crew, D9 venue city/country, D10 nearest airport/distance, D11 event name (added by recon) |
| P3 | Costs | D12 travel cost borne by the agency |
| Cross-cutting | | D13 `start_time`, D14 "closed by" and F4, D15 migration/rollback/first slice |

Every product line below reads **"Simone product preference: TO BE CONFIRMED"**: no preference was recorded for this request before delivery. Simone's preferences are functional needs under [r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md), not access grants. Lines marked **"Owner decision"** are data, security or architecture and are Alberto's.

## 2. Why this is an architecture question

- **Field meaning and money semantics.** Payee per payment changes what "Promoter total", "Paid" and "Outstanding" mean (E18); payment method and payee on `booking_payments` touch the 010 immutability guard (E9), which the open 015 candidate also redefines (E28). "Change … field meaning, … money policy" is a contract decision (E2).
- **Sensitive personal data.** A promoter's tax id (for a private person, a personal fiscal code), legal address and a signer's identity document are new personal data. "Sensitive-data handling … or retention" is reserved to Alberto (E1, E2). Simone already answered on PR #53 that the §15 guarantee carries the signatory's **name and role only, no identity-document number** (E15): D5 conflicts with the sale form.
- **Contract snapshot and external disclosure.** 013 freezes agency and bank data into a sent contract but takes promoter party data only from the client-supplied `terms` (E12). New promoter fields decide whether that stays so. The promoter portal (requested, not approved) defines what a promoter may read (E16): any new booking or payment field needs a stated portal rule.
- **Vocabulary constraints owned by approved decisions.** `transport_to_city`, `hotel_by`, `ground_transport_by` use `promoter/artist/not_needed`, aligned by Alberto across #53 and #56 (E31); an `agency` value is refused today (E12, test B2). D12 would change that vocabulary.
- **Nullability of an existing column.** `bookings.start_time` is `NOT NULL` (E3); D13 relaxes it or adds a flag. Either changes null/omission semantics read by the calendar, the travel sheet, the event conversion and the contract.
- **Membership dependency.** "Closed by" can only point at an active member (011), so it depends on F4 (E10, E32).

## 3. Facts, assumptions and unknowns

### 3.1 Facts

| ID | Classification | Statement | Evidence |
|---|---|---|---|
| F1 | VERIFIED | `bookings`: `date` and `start_time` NOT NULL; `duration_minutes`, `notes` nullable. No event name, city, country, ticket price, media, airport column. | E3 |
| F2 | VERIFIED | `promoters(name NOT NULL, company_name, email, phone, notes)`; no client type, legal address, tax id or signatory field. Active members read and write every column (`FOR ALL`). | E3, E24 |
| F3 | VERIFIED | `booking_payments(kind deposit/balance/other, amount_minor, currency, due_on, paid_on, note)` + 010 void/correction; no method, no payee. A guard freezes an explicit list of columns of a recorded payment. | E6, E9 |
| F4 | VERIFIED | Totals: `promoterTotalMinor` = fee + commission when `on_top`, else fee; every current same-currency payment counts against that one total. UI "Promoter total / Paid / Outstanding". Derived, not stored. | E18 |
| F5 | VERIFIED | UI terminology: Backbeat's **"Booking fee"** is the artist fee (`fee_amount_minor`); the sale form's "booking fee" is Backbeat's **"Agency commission"** (`commission_*`). | E5, E6, E18, E19 |
| F6 | VERIFIED | Withholding exists only as free text `tax_note` ("No tax is calculated from it"). | E6, E19 |
| F7 | VERIFIED | `transport_to_city` (009) has a UI; `hotel_by` and `ground_transport_by` (013) exist only in migration 013 and its SQL test: **no app code reads or writes them**. | E8, E12, E22, E26 |
| F8 | VERIFIED | `contracts.status` `draft/sent/signed/cancelled` (013); "to do" = no contract row. **No app code reads `contracts`**; PR #73 (open) adds only legal-profile and bank-account settings. | E12, E26 |
| F9 | VERIFIED | Contract snapshot (013) builds `legal_snapshot` from the agency legal profile and `bank_snapshot` from the artist account; promoter party data are not snapshotted by the database; `terms` is client-written while `draft`, frozen after (`BB041`). | E12 |
| F10 | VERIFIED | Contracts r01 S11: event name, city/country, nearest airport, capacity, ticket price, line-up, billing are **per-contract terms**, "TBA" allowed; S14: non-resident paragraph depends on the venue country; promoter legal address, tax ID, signatory have "no source" (Q-S2). | E14 |
| F11 | VERIFIED | Simone on PR #53 (2026-12-05): §15 guarantee = signatory name and role only, no identity-document number; the booking fee on top is paid to the agency's own bank account (legal profile). | E15 |
| F12 | VERIFIED | Artist travel documents: card readable by active members, scans in private Storage behind a server-only path and a flag, 12-month restore window after archive, purge by operator, 24-month audit, no hard delete; Alberto C1: document data leave Backbeat only on a member-generated PDF. | E17, E31 |
| F13 | VERIFIED | Referente (011): one active member per booking, mutable, cleared on open bookings when the membership leaves `active`. | E10, E32 |
| F14 | VERIFIED | Booking editor and new-booking modal default the start time to `10:30` and require it. | E19, E20 |
| F15 | VERIFIED | Event title at booking → event conversion is derived `"<artist> @ <venue>"`; `event_type` (012) is a type, not a name. | E11, E23 |
| F16 | VERIFIED | Migration numbers: 015 held by #92 (open, not applied); 016 proposed by #94 (not reserved). BACKLOG F44 is used by three open PRs (#86, #91, #92). | E28, E29 |

### 3.2 Mapping: sale form → Backbeat

Status: **PRESENT** = column and editor UI; **PARTIAL** = column without UI, or only inside free text / another meaning; **MISSING** = no column. "Apply state" of 011–014 on staging is unknown (U1).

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
| 27 | Legal or company name | `promoters.company_name` (001) | Promoter form › Company | PRESENT (meaning: trading vs legal name not distinguished) |
| 28 | Client type | none | none | MISSING |
| 29 | Signer identity document | none | none | MISSING (and see F11) |
| 30 | Full legal address | none on promoter | none | MISSING |
| 31 | Payment method for the artist fee | none; only `booking_payments.note` free text | Payments › Note | MISSING |
| 32 | Notes | `bookings.notes` (001) | Editor › Note | PRESENT |
| 33 | Agency agent who closed the deal | `bookings.referente_user_id` (011): work owner, mutable | Referente panel | PARTIAL (other meaning; F4 dependency) |
| S1 | Total due by the promoter | derived `promoterTotalMinor` | Financial › Promoter total | PRESENT (derived) |
| S2 | Who receives each payment | none | none | MISSING |
| S3 | When each is due | `booking_payments.due_on` (007) | Payments › Due | PRESENT (method missing, row 31) |
| S4 | Travel and hotel still to arrange | derivable: conditions + absence of legs/stays (009) | Travel, Accommodation tabs | PARTIAL (no "to arrange" flag; `hotel_by` has no UI) |
| S5 | Contract state (to do, sent, signed) | `contracts.status` (013); "to do" = no row | **none** | **PARTIAL** (preliminary said PRESENT) |
| — | Promoter VAT / tax id | none on promoter (agency's own `vat_id` is in 013 legal profile) | none | MISSING |
| — | Travel cost borne by the agency | no `agency` value in the conditions; no cost fields on legs/stays | none | MISSING |

### 3.3 Corrections to the preliminary findings

| Preliminary finding | Verified result |
|---|---|
| `hotel_by`, `ground_transport_by` PRESENT | Columns only (013 candidate, apply state unknown); **no UI and no app read/write** (F7). PARTIAL. |
| Contract status in 013 PRESENT | Column only; **no UI**; #73 does not add one (F8). PARTIAL. "To do" is not a status value: it is "no contract row". |
| Promoter name … PRESENT (implies the signer) | `promoters.name` is the contact, not a signatory; no role. PARTIAL for "person signing". |
| Event name not listed | **MISSING**: bookings have no event name; the event title is derived only at conversion (F15). Added as D11. |
| Travel and hotel still to arrange not listed | PARTIAL: derivable, no flag (row S4). |
| Line-up with set time PRESENT | True for the artist's own set; other acts' set times only in free text. |
| Total due by promoter "derived, not stored" | Confirmed (F4). It also assumes every payment goes against one promoter total, which D2 changes. |
| `start_time` NOT NULL | Confirmed; additionally both editors default it to `10:30` and require it (F14). |
| All other MISSING/PARTIAL items | Confirmed. |

### 3.4 Assumptions and unknowns

| ID | Classification | Statement | How to resolve |
|---|---|---|---|
| A1 | ASSUMPTION | "Cash on the night" means the promoter pays the artist (or the tour manager) in person; Backbeat only records it. No payment processing is in scope. | Simone |
| A2 | ASSUMPTION | With commission `on_top`, the promoter pays the artist fee to the artist and the commission to the agency (consistent with F11). With `included`, the flow is not recorded anywhere. | Simone (QS2) |
| U1 | UNKNOWN | Which of 011–014 are applied on staging (HANDOVER: unknown). | Alberto readback |
| U2 | UNKNOWN | Whether the agency's legal/tax obligations require it to keep a promoter's identity-document data at all. | Alberto (data protection), Simone (business practice) |
| U3 | UNKNOWN | Whether promoters sign through different legal entities per deal (decides promoter-level vs booking-level legal identity). | Simone |

## 4. Options and recommendation

Option letters follow one scheme where they apply: **A** dedicated column · **B** constrained list of values · **C** reuse of an existing field · **D** free text · **E** out of scope. Consequences are given for RLS, existing rows, the contract snapshot and the promoter portal. Recommendations are not approval.

### D1. Payment method (P1)

| Option | Shape | Consequences |
|---|---|---|
| A | `booking_payments.method text` free | Unreliable for filters and the contract wording. |
| **B** | `booking_payments.method` nullable, CHECK `bank_transfer`, `cash`, `other` (Simone confirms values; card?) | Filterable ("cash due tonight"). Must be added to the 010 guard's frozen column list (a recorded payment's method cannot change; correction creates a new row) and to 015 if #92 lands first. |
| C | Reuse `booking_payments.note` | No schema; no structure. Today's state. |
| D | Booking-level default method | One method per booking cannot express "fee in cash, commission by transfer". |
| E | Out of scope | Cash collection stays outside Backbeat. |

Consequences of B: **RLS** none (inherits `booking_payments` policies). **Existing rows** NULL = "not recorded", no backfill. **Contract** §2 can print the method per instalment; wording for cash needs Simone-approved text (as S9). **Portal** D5 lists payment fields shown to the promoter; `method` should be added (the promoter is the payer): owner decision.
Recommendation: **B**.
Simone product preference: TO BE CONFIRMED (values; whether "card" is needed).
Owner decision: column on a guarded table, guard change, portal projection.

### D2. Payee of each payment (P1)

| Option | Shape | Consequences |
|---|---|---|
| A | `booking_payments.payee_text` | No totals per payee. |
| **B** | `booking_payments.payee` nullable, CHECK `artist`, `agency` | Totals can split: "due to artist" and "due to agency". Frozen by the 010 guard like D1. |
| C | Reuse `kind` (e.g. `other` = agency) | Overloads `kind`; breaks the deposit/balance meaning. Not recommended. |
| D | Derive from commission mode | Works only for the clean `on_top` case (A2); cannot record deviations. |
| E | Out of scope | Sale summary stays outside. |

Totals with B (field meaning, owner decision): `promoterTotalMinor` unchanged. Added, only when every current payment has a payee: due to artist = fee (when `on_top`), due to agency = commission (when `on_top`); paid/outstanding per payee. With `included`, Simone states who collects (QS2). Payments with NULL payee keep today's single-total behaviour.
Consequences of B: **RLS** none. **Existing rows** NULL, no backfill. **Contract** §2 can direct each instalment to the artist account (frozen `bank_snapshot`) or the agency account (`legal_snapshot`, F11) — this is what makes the booking-fee-on-top line printable. **Portal** a promoter needs to know whom to pay: add `payee` to D5 (owner decision).
Recommendation: **B**, with the per-payee totals rule above.
Simone product preference: TO BE CONFIRMED (who collects under `included`; labels "Artist" / "Agency").
Owner decision: new field meaning for totals; guard change; portal projection.

### D3. Promoter legal identity: placement and fields (P1)

Fields from the form: client type, legal name, full legal address, tax id (VAT or personal fiscal code), signatory name and role (F11: no document number).

| Option | Placement | Consequences |
|---|---|---|
| **A** | Columns on `promoters`: `client_type` (B-list, below), `legal_name` (or redefine `company_name`), `legal_address`, `tax_id`, `signatory_name`, `signatory_role` | Typed once, reused across deals. Readable/editable by every active member (existing `FOR ALL` policy) unless D4 restricts `tax_id`. |
| A′ | Separate `promoter_legal_profiles` 1:1 table | Own RLS/grants possible (e.g. tax id readable by all, written by master/admin as 013). More surface. |
| B | Same columns on `bookings` (per-deal counterparty) | Handles a promoter signing through different entities (U3); retyped per deal. |
| C | Contract `terms` only (013, S11-style) | No schema; typed per contract; nothing reusable; nothing for the sale summary before a contract exists. |
| E | Out of scope | Contract parties block stays incomplete (Q-S2). |

`client_type` values (B-list): `individual` (private, no VAT number), `company`, `association`, `other`; Simone confirms.
Contract snapshot: **(i)** keep 013 as is: the app copies promoter legal data into `terms` at draft time; frozen on `sent` (`BB041`). Client-supplied, no DB guarantee. **(ii)** extend the 013 snapshot function with a database-owned `promoter_snapshot` taken like `legal_snapshot`. Stronger; changes approved 013 (reserved).
Consequences of A + (i): **RLS** unchanged (or D4). **Existing rows** NULL; no backfill from `company_name`. **Portal** D5 shows no promoter-row field today; a promoter seeing/correcting its own legal data is a new projection (owner decision, later). **Trash (F30)**: a deleted promoter's legal data go with the row after 30 days; a sent contract keeps its copy for the life of the workspace (013 retention).
Recommendation: **A** with snapshot **(i)** in the first contract slices, **(ii)** if Alberto wants database-owned party data like the agency's. B only if U3 shows per-deal entities are common.
Simone product preference: TO BE CONFIRMED (U3; client types; legal name vs company name).
Owner decision: placement, snapshot rule, retention.

### D4. Rule for tax ids (P1, personal data)

| Option | Rule | Consequences |
|---|---|---|
| **A** | Store `tax_id` as plain text on the promoter; same read/write as the promoter row (all active members); never in the portal, CSV exports or shareable links unless separately approved; retained with the promoter row, and in sent contracts for the life of the workspace | Simple. For `individual` the value is a personal fiscal code: personal data stored for contract and invoicing purposes. |
| B | As A, written only by master/admin (013 pattern) | First role rule on `promoters`; needs F4-era roles to matter. |
| C | Store only for `company` (VAT number); refuse for `individual` | Less personal data; contracts with private persons lack a tax id. |
| E | Do not store; type it on the printed contract | No retention question; retyped each time. |

Recommendation: **A**, format check only (no validation against registries), with an explicit retention line set by Alberto.
Simone product preference: TO BE CONFIRMED (is a private person's fiscal code needed on the contract?).
Owner decision: storage of personal tax ids, readers, retention, exclusion from portal/exports.

### D5. Signer identity document (P1, personal data)

Comparison: artist travel documents needed a full regime (private Storage, server-only path, flag, archive + 12-month restore, operator purge, 24-month append-only audit, no hard delete, C1 PDF-only disclosure) because travel requires them (F12). A promoter signer's document is not needed to travel, and Simone ruled it off the contract (F11).

| Option | Shape | Consequences |
|---|---|---|
| A | Number + type + expiry on the promoter/booking | Personal data with no use inside Backbeat after F11; needs its own retention and audit. Not recommended. |
| B | Scan in private Storage (travel-document regime) | Same machinery as 009 for low value. Not recommended. |
| C | Verification marker only: `signatory_id_checked_on date` (+ member id) — "identity checked", no number, no image | Records the agency's check without holding the document. |
| **E** | Out of scope: the document is checked outside Backbeat and not stored | Consistent with F11 and data minimisation. |

Recommendation: **E**; **C** if the agency must evidence that the check happened.
Conflict **K1**: the sale form collects the document; Simone's 2026-12-05 answer excludes the number from the contract. Simone confirms whether the form field should be dropped from the process or only kept outside Backbeat.
Simone product preference: TO BE CONFIRMED (K1).
Owner decision: whether any identity-document data of a promoter signer may be stored in Backbeat at all (U2).

### D6. Withholding / local taxes (P2)

| Option | Shape | Consequences |
|---|---|---|
| A | `bookings.withholding_applies boolean` nullable (yes / no / not stated) | Structured; contract §11 and S14 can read it. |
| B | Constrained list `none`, `withholding`, `local_tax`, `both` | Finer; Simone defines the categories. |
| C | Keep `tax_note` only | Today's state; nothing filterable. |
| E | Contract term only (S14) | Per contract, not visible in the sale summary. |

Consequences of A: **RLS** none. **Existing rows** NULL. **Contract** a parameter for §11 / S14; no amount computed (no tax calculation, as today). **Portal** `tax_note` is "never shown" in D5; the flag stays hidden unless approved.
Recommendation: **A**, keeping `tax_note` for detail. No tax computation.
Simone product preference: TO BE CONFIRMED.
Owner decision: none beyond the ordinary migration, unless the flag is later used in totals (then money policy).

### D7. Ticket price (P2)

| Option | Shape | Consequences |
|---|---|---|
| A | `ticket_price_minor` + currency | Arithmetic possible; cannot express tiers ("early / door"). |
| **D** | `bookings.ticket_price text` ≤ 200 | Tiers and ranges; matches S11 "TBA allowed". |
| C | Contract `terms` only (S11) | Not available before a contract; retyped. |

Consequences of D: **RLS** none. **Existing rows** NULL. **Contract** pre-fills the S11 term; the term stays editable per contract (no duplication of authority: booking = default, contract = what was signed). **Portal** may be shown (the promoter set it); owner decision.
Recommendation: **D**.
Simone product preference: TO BE CONFIRMED.
Owner decision: ordinary additive column; portal projection.

### D8. Media crew: videomaker, photographer (P2)

| Option | Shape | Consequences |
|---|---|---|
| **A** | `bookings.videomaker boolean`, `bookings.photographer boolean`, nullable | Simple yes/no/not stated. |
| B | `media_crew text[]` CHECK subset of `video`, `photo` | Extensible; array CHECK. |
| C | Reuse `visuals` (012) | `visuals` is the visual show, another meaning. Not recommended. |
| D | Free text in notes | Today's state. |

Meaning to confirm (QS5): "yes" = the promoter provides a crew, the artist brings one, or filming is allowed? This interacts with the contract §14 recording clause (CP parameters).
Recommendation: **A**, once the meaning is confirmed.
Simone product preference: TO BE CONFIRMED (meaning).
Owner decision: ordinary additive columns.

### D9. Venue city and country (P2)

| Option | Shape | Consequences |
|---|---|---|
| **A** | `bookings.venue_city text` ≤ 200; `bookings.venue_country char(2)` ISO 3166-1 alpha-2, CHECK `^[A-Z]{2}$` | Filters by city/country; S14 can compare the venue country with the artist tax residence. |
| B | Venue directory table | Larger redesign (venues as entities); not requested. |
| C | Keep inside `venue_address` | Today's state; S14 cannot be automated. |

Consequences of A: **RLS** none. **Existing rows** NULL; no parsing backfill of free-text addresses. **Contract** pre-fills S11 city/country. **Portal** D5 shows venue name/address; city/country follow. **Travel sheet** may show them.
Recommendation: **A**.
Simone product preference: TO BE CONFIRMED (country picker list).
Owner decision: ordinary additive columns.

### D10. Nearest airport and airport → venue distance (P2)

| Option | Shape | Consequences |
|---|---|---|
| **A** | `bookings.nearest_airport text` ≤ 200; `bookings.distance_airport_venue text` ≤ 200 (same pattern as 012 distances) | Matches existing free-text distances. |
| B | IATA code `char(3)` + numeric km | Validated; loses "45 min by car". |
| C | Reuse `distance_airport_hotel` + `distance_hotel_club` | No venue distance when there is no hotel. |

Recommendation: **A**; keep the two 012 distances.
Simone product preference: TO BE CONFIRMED.
Owner decision: ordinary additive columns.

### D11. Event name (P2, added by recon)

| Option | Shape | Consequences |
|---|---|---|
| **A** | `bookings.event_name text` ≤ 200 | Shown in lists; conversion uses it as `events.title` when set, else today's derived title (app change). |
| C | Reuse `event_type` | Different meaning. Not recommended. |
| E | Keep the derived title | Today's state. |

Recommendation: **A**.
Simone product preference: TO BE CONFIRMED.
Owner decision: ordinary additive column; conversion title rule is a field-meaning change (small).

### D12. Travel cost borne by the agency (P3)

| Option | Shape | Consequences |
|---|---|---|
| A | Add `agency` to `transport_to_city` / `hotel_by` / `ground_transport_by` | Changes Alberto's aligned vocabulary (E31), the contract deal derivation (S8/S9 — no approved text for an agency-paid deal), the portal categories (D6.2) and the travel sheet. |
| B | Cost fields on legs/stays (`cost_minor`, currency, `paid_by`) | Opens cost accounting (finance scope, money policy). |
| D | Free text in notes | Today's state. |
| **E** | Out of scope until the business case is stated | — |

Recommendation: **E** for now. Simone states the case (QS8): does the agency advance travel and recover it from the fee, or absorb it? Then A or B in a separate request.
Simone product preference: TO BE CONFIRMED.
Owner decision: vocabulary change or finance scope.

### D13. Set time still to confirm (`bookings.start_time` NOT NULL)

| Option | Shape | Consequences |
|---|---|---|
| A | Drop NOT NULL on `start_time`; editors allow "TBC" | Honest data. Every reader must handle null: calendar, dashboard, list sort, travel sheet, conversion (copies to `events.start_time`, already nullable), contract (S11 allows TBA), portal. Rollback is not clean: re-adding NOT NULL needs a value for every null row (destructive choice). |
| B | Add `start_time_confirmed boolean NOT NULL DEFAULT true`; the stored time is a placeholder when false | Additive; no reader breaks; readers must show "TBC" when false, or print a fake time. |
| C | Keep; document in notes | Today's state; the default `10:30` looks like real data. |

Recommendation: **A**, with a reader audit and tests, not in the first slice; **B** if Alberto prefers additive-only. Either way the `10:30` default should become empty in the new-booking modal (app change after the decision).
Simone product preference: TO BE CONFIRMED.
Owner decision: null semantics of an existing NOT NULL column; rollback rule.

### D14. "Closed by" and F4

| Option | Shape | Consequences |
|---|---|---|
| **C** | Reuse `bookings.referente_user_id` (011) | No schema. Meaning differs: the referente is the current work owner, can change and is cleared on membership end (011). With one-member workspaces it is always the Master until F4 ships. |
| A | `bookings.closed_by_user_id` set once at confirmation, membership FK, never cleared | Historical fact. Shares F4 D9 (names of inactive members); FK `ON DELETE` choice. |
| D | Free text agent name | Works before F4; no link to members. |

Dependency: any member-linked option needs a second active member, i.e. F4 (ARCH-20261219-workspace-invitations, PR #97, open).
Recommendation: **C** now; revisit **A** after F4 D9 is decided.
Simone product preference: TO BE CONFIRMED (is the work owner enough, or is the closer a separate fact, e.g. for agent commissions?).
Owner decision: only if A (new membership-linked column).

### D15. Migration, rollback and smallest first slice (described, no SQL)

Contract status UI and `hotel_by` / `ground_transport_by` editor fields are **not new decisions**: they belong to the approved contracts plan (013, A + E1) and its app slices after the 013 apply. This request references them and does not duplicate them.

**Slice 1 (recommended first, cash collection, no personal data):** D1-B + D2-B.
- Migration: one additive file, number = next unused at implementation time (after 015 held by #92 and the 016 proposal of #94), **not reserved**. Adds nullable `method` and `payee` with CHECK vocabularies to `booking_payments`; redefines `backbeat_guard_booking_payment_record` so both are frozen on a recorded payment (same body as the version live on staging plus the two columns; if 015 is applied first, based on 015's body). Explicit target marker guard as 009–015 (`development` or `hosted:hupkygptbvnzrihrlcxv`); production refused. `ops/supabase/booking-sale-fields/{preflight,postflight,rollback}.sql`.
- App: payment form gets Method and Payee selects; list shows them; totals split per payee when every current payment has one; correction copies both.
- Rollback: app first (revert PR); then restore the previous guard body. Columns **kept** (they hold entered data, inert to the old app). Dropping them is a separate destructive operation for Alberto.

**Slice 2 (deal terms, ordinary additive):** D6-A, D7-D, D8-A, D9-A, D10-A, D11-A as nullable `bookings` columns with length/vocabulary CHECKs; editor fields; travel sheet lines. Rollback: app first; columns kept.

**Slice 3 (promoter legal identity, after D3–D5 decisions):** D3-A (+ D4 rule) columns on `promoters`; promoter form; contract draft pre-fill (snapshot (i)). Rollback: app first; columns kept; retention rule stated in the migration header.

**Later:** D13, D14-A, D12 per their decisions.

Common to all slices: no existing row rewritten, no backfill, no RLS policy or grant change (the three tables have table-level grants: `bookings`, `promoters` in 001, `booking_payments` in 007); `postflight` proves existing policies and grants unchanged.
Recommendation: slices in this order; slice 2 may be batched into slice 1's migration if Alberto prefers one apply.
Owner decision: all of D15.

## 5. Impact and compatibility

| Category | Slice 1 | Slices 2–3 |
|---|---|---|
| Files / callers | New migration + `ops/supabase/booking-sale-fields/*`; `lib/booking-finance.ts` (per-payee totals, method/payee types); `lib/actions/booking-payments.ts`; `app/dashboard/bookings/[id]/booking-payments.tsx`; tests; `docs/booking-finance.md` | `lib/booking-validation.ts`, `lib/booking-show-details.ts`, editor, `lib/travel-sheet.ts`; `lib/promoter-validation.ts`, `components/dashboard/promoter-form.tsx`; contract renderer when it exists |
| Schema / data | Two nullable columns; guard redefined | Nullable columns; no backfill |
| RLS / grants | Unchanged (table-level grants on `booking_payments` since 007) | Unchanged (table-level grants on `bookings`, `promoters` since 001) unless D4-B or D3-A′ |
| Money semantics | Per-payee totals (D2) | None |
| Privacy | None | Promoter tax id, legal address, signatory (D3, D4) |
| Portal | Payee/method in D5 projection (if approved) | City/country/ticket price (if approved) |
| Dependencies | Order vs #92 (015 guard) | 013 for contract pre-fill |

## 6. Rollout, rollback and failure states

- Order per slice: migration applied on staging by Alberto → postflight → app PR merged to `staging` → synthetic check → production only on Alberto's release decision.
- Stop conditions: a recorded payment's method or payee changeable after insert; per-payee totals that do not sum to the promoter total; any policy diff in postflight; a tax id appearing in a portal projection, CSV or shareable link without approval.
- Failure copy: honest "could not be saved" / "could not be loaded"; totals show the single total when payees are incomplete.

## 7. Acceptance and smallest next step

| Check | Observable outcome | Test | Authority |
|---|---|---|---|
| AC1 | Method and payee accept only the listed values; NULL allowed | SQL | Local |
| AC2 | A recorded payment's method/payee cannot change; a correction carries new values | SQL (010/015 suite + cases) | Local |
| AC3 | Per-payee totals shown only when every current payment has a payee; sum equals promoter total under `on_top` | Unit | Local |
| AC4 | Existing payments unchanged (NULL), totals identical to today | Unit + SQL | Local |
| AC5 | Policies and grants of `booking_payments` unchanged | Postflight | Local / Alberto |
| AC6 | Slice 2 columns length/vocabulary CHECKs; editor saves and clears them | SQL + component | Local |
| AC7 | Slice 3: tax id never in portal projection, CSV export or travel-sheet link | Unit / static | Local |
| AC8 | Synthetic booking on staging with a cash artist-fee instalment and a transfer booking-fee instalment | Manual, synthetic data | Alberto |

Smallest next step after approval: slice 1 migration candidate + SQL suite (local), then the app slice.

## 8. Questions

For **Alberto** (owner decisions):

1. **QA1 (D1, D2)**: Method and payee as constrained columns on `booking_payments`, frozen by the payment guard; per-payee totals rule as in D2?
2. **QA2 (D3)**: Promoter legal identity on `promoters` (A) or a separate table (A′); contract party data copied by the app into `terms` (i) or a database-owned promoter snapshot in 013 (ii)?
3. **QA3 (D4)**: May Backbeat store a private person's fiscal code; who reads it; retention; excluded from portal, exports and links?
4. **QA4 (D5, U2)**: Confirm that no identity-document data of a promoter signer is stored (E), or allow only a "checked on" marker (C)?
5. **QA5 (D13)**: Drop NOT NULL on `start_time` (A, non-clean rollback) or add a confirmation flag (B)?
6. **QA6 (D12)**: Is an `agency` value in the deal-condition vocabulary acceptable in principle, or does agency-borne travel belong to a finance request?
7. **QA7 (D15)**: Slice order; one migration for slices 1+2 or separate; order relative to #92 (015)?
8. **QA8 (D1, D2, D7, D9)**: Which new fields may the promoter portal show?
9. **QA9 (U1)**: Which of 011–014 are applied on staging?

For **Simone** (product, no access effect):

1. **QS1 (D1)**: Payment methods: bank transfer, cash, other — card too?
2. **QS2 (D2, A2)**: With commission `included`, who collects from the promoter: the artist (who then pays the agency) or the agency (which pays the artist net)?
3. **QS3 (D3, U3)**: Does a promoter always sign with the same legal entity, or can it change per deal? Client types: individual, company, association, other?
4. **QS4 (D5, K1)**: The sale form asks for the signer's ID; on 2026-12-05 you excluded the document number from the contract. Drop the field from the process, or check it outside Backbeat?
5. **QS5 (D8)**: Videomaker/photographer "yes" means: the promoter provides one, the artist brings one, or filming is allowed?
6. **QS6 (D7)**: Ticket price as free text (tiers allowed)?
7. **QS7 (D13)**: Should a new booking start with an empty set time ("TBC") instead of `10:30`?
8. **QS8 (D12)**: When the agency bears travel costs, does it recover them from the fee or absorb them?
9. **QS9 (D14)**: Is "closed by" the same as the referente, or a separate fact (e.g. for agent commissions)?
10. **QS10 (F5)**: The editor calls the artist fee "Booking fee" while the sale form calls the agency's commission "booking fee". Rename the editor labels (copy only)?

## 9. Work state and package

Paused: every item of this request (no migration, app code, SQL or UI change).
Independent authorized work: none in this branch.
Actions already performed: read-only static inspection of repository files at `039155e` and of open PRs #73, #92, #94, #97 and the PR #53 comments; this package; `docs/BACKLOG.md` F45 row and `docs/HANDOVER.md` entries.
Unrun checks: all SQL, unit, component and staging checks of the proposed slices (nothing implemented). No database, Supabase, Auth, Vercel or browser access was used.
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest).
Delivery status: committed on `docs/arch-booking-sale-fields`, pushed once, PR to `staging` (docs only, not for merge before Alberto's decision). ZIP built outside the repository in `~/Projects/backbeat-requests/ARCH-20261221-booking-sale-fields/`.
