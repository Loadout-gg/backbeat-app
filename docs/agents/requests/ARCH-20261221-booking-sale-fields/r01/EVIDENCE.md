# Evidence for ARCH-20261221-booking-sale-fields / r01

## Source authority

- Observed at: 2026-12-21 (Europe/Rome).
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `039155ec0607e9ad140b85ad140d177ed94aa66c` (Merge PR #93).
- Worktree state: branch `docs/arch-booking-sale-fields` at the baseline, clean before this package. Only documentation is changed by this branch: this r01 package, `docs/BACKLOG.md` (F45 row) and `docs/HANDOVER.md` (Current state bullet, log row).
- Method: static read of repository files at the baseline; schema read only from `migrations/*.sql`; read-only `gh` reads of open PRs #73, #92, #94, #97 and of the PR #53 comments. No SQL and no database, Supabase project, Auth, Vercel or browser access. No test was run for this package.
- Product source: the agency's sale form and sale summary as listed in Simone's task brief of 2026-12-21 (field labels only; no real data copied).
- Applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md); [GOV-20261205-ALBERTO-TELEGRAM-DECISIONS](../../../decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md) points 2 (contracts A + E1), 3 (travel sheet C1), 4 (promoter portal A), 6 (F6) and the cross-cutting vocabulary line. No decision on payment method, payee, promoter legal identity, withholding flag, ticket price, media crew, venue city/country, airport, event name or `start_time` nullability found (`NONE_FOUND`).
- No real personal data appears in this package. Examples are synthetic.

### Pinned source hashes (SHA-256, at the source baseline)

| Repository-relative path | SHA-256 |
|---|---|
| `AGENTS.md` | `604ae0d25c02276fa733f5ecfb2101752b14307de3f2fdc926fbce70d1a6755e` |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` |
| `docs/agents/decisions/GOV-20261123-POINT3-R03.md` | `425781c839bdeceb74c9f2938a169d95378b01499e72ae164ecdce278f7d381e` |
| `docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md` | `b9f9990586faa699856201085de73813ca0d9c74cb7e366730d86b2ed05fedb3` |
| `docs/agents/requests/ARCH-20261123-contracts-email/r01/REQUEST.md` | `de1b5c19d1e99581f94dc2895a0f4513d949ad25b1c6517748a37e2631b73fbe` |
| `docs/agents/requests/ARCH-20261123-promoter-portal/r01/REQUEST.md` | `5f73639fb4fb82e325d8be5e13f538c3534facd8ef86ef0f5683d9330a827ef5` |
| `docs/booking-contracts.md` | `f6e4d6aa9305190c21fa4816744243f3aefa692690af189494323fbc4d8e5316` |
| `docs/travel-documents.md` | `5ae213d8a0248bf6f339f8057bebdede391a5cb27dd2c68883d2d6d892a20e77` |
| `docs/BACKLOG.md` (before this branch's edit) | `ede5935a5214ebfd40ab54adf507e8c6d19391d74b0061cf141a16bcde5ca869` |
| `docs/HANDOVER.md` (before this branch's edit) | `a06b03837b81983891bb056afc49e2edad97c802ce2a0f0bc6123921c2271138` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/002_booking_venue_primary_contact.sql` | `4d48533c385a76a3ad3a5c71eafc2d9342538ec5080a5c9968891aeabaf24f60` |
| `migrations/004_booking_fee.sql` | `8c50a88b4ecca8b2f2518f776c786a575d89267e19191be35bc4d3c4d296e46a` |
| `migrations/007_booking_finance.sql` | `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247` |
| `migrations/008_booking_event.sql` | `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467` |
| `migrations/009_booking_travel_stays.sql` | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` |
| `migrations/010_booking_payment_history.sql` | `45ba16a968095f8c3ae1c4484a212d1b880ef705dc0e3c76c8390928d66536ab` |
| `migrations/011_referente.sql` | `3bc21d461160ded45579226d6ff8c84bf1e9aab9e720415cce65b77c43a399f7` |
| `migrations/012_booking_show_details.sql` | `0a8a9e417fad8a4e0cb7f1ca87f96b3485ef3850085a32eabb12f21034caf0d6` |
| `migrations/013_booking_contracts.sql` | `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6` |
| `lib/booking-finance.ts` | `2947cbf342a9693988f021c91302778e30fcc506421544b7641bb51158cb862c` |
| `lib/booking-show-details.ts` | `4619685fa16ff2be33a5fa8e9f9b06665bda1897b47dad125ac188b737023044` |
| `lib/booking-travel-validation.ts` | `3b4a22466d574c4af6b1219d790aa8285056068b083185744bc374cb61506aa7` |
| `lib/booking-validation.ts` | `5799b07f3cf19797f262e03ba80c999fc3f84a1f067bcdeb380daae1b65f9248` |
| `lib/booking-event.ts` | `4f1fcd684467f8c3700e31b5506849c7eaa3682dab53806a68febccfeead6429` |
| `lib/promoter-validation.ts` | `065f64fa63261bca65ab55889acafe77cb26cdf4762ea5a5f5101d97d5ba2bac` |
| `app/dashboard/bookings/[id]/event-booking-client.tsx` | `a7dcfb67baccb7b217eca3c36993f377b77e60c5f134e2a114036d75ec277c88` |
| `app/dashboard/bookings/[id]/booking-payments.tsx` | `4b468d2d722a4220b70d280e65311685f9662657bac11e6e982b461a1a3c542f` |
| `components/dashboard/new-booking-modal.tsx` | `741a12b368115c2cae7a0473feb2d75865f06cfd4dc9c569c593a71e44faf4b9` |
| `components/dashboard/promoter-form.tsx` | `10d6b80d1c06c8b8d0a6dc7826c2a42d4032d4ca0010fbbca45cf416810e9a3c` |
| `lib/travel-sheet.ts` | `8a952ceb50b27aa99a42abd995471e385b7a13f47f3ecc155112d8854fe8760c` |
| `docs/referente.md` | `05b2c4f79740c65cc8b814c24035a03767447e8892dc7065b851e0ee2d963cd7` |

## Evidence ledger

All entries are static source inspection at the baseline. They do not prove the effective state of any database or hosted service.

| ID | Exact source/anchor | Observation | Limits |
|---|---|---|---|
| E1 | `AGENTS.md:46-48` (point 3) | Alberto approves before activation "sensitive-data exposure/storage, external disclosure, retention/restore"; travel-document reads preserved; a promoter gets no implied travel-document access. | — |
| E2 | `docs/agents/architecture-decisions.md:24, 26-27` | Additive staging schema within an approved contract: Alberto approves bytes and target. "Change schema outside that allowance … sensitive-data handling … or retention": Alberto. "Change a public action/DTO, field meaning, … null/omission semantics, date/money policy": contract decision. | — |
| E3 | `migrations/001_development_schema.sql:82-91, 93-104, 111-123, 203-204, 248, 254` | `promoters(name NOT NULL, company_name, email, phone, notes)`; `events(title NOT NULL, date, location …)`; `bookings(artist_id, date NOT NULL, start_time time NOT NULL, duration_minutes, notes, status …)`; table-level `SELECT, INSERT, UPDATE, DELETE` on artists, promoters, events, bookings to `authenticated`; `promoter_access` and `booking_access` `FOR ALL` policies on active membership. | Effective staging grants not read. |
| E4 | `migrations/002_booking_venue_primary_contact.sql:32-41` | `venue_name` (≤200), `venue_address` (≤1000), `contact_*_main`. No city or country column. | — |
| E5 | `migrations/004_booking_fee.sql:40-47` | `fee_amount_minor`, `fee_currency` (EUR/USD/GBP/JPY), both or neither. | — |
| E6 | `migrations/007_booking_finance.sql:78-105, 144-160, 218` | `commission_type` percent/fixed, `commission_value`, `commission_mode` on_top/included, `tax_note` ≤2000; `booking_payments(kind deposit/balance/other, amount_minor, currency, due_on, paid_on, note ≤500)`; table-level `SELECT, INSERT, UPDATE` grant. No method or payee column. | — |
| E7 | `migrations/008_booking_event.sql:108-111, 125, 167` | `events.booking_id`, `events.start_time` (nullable), event fee; `bookings.promoter_id` with same-workspace FK `ON DELETE SET NULL`. | — |
| E8 | `migrations/009_booking_travel_stays.sql:92-113, 151-162, 180-233, 336-340` | Travel legs (`arrive_place` free text per leg), stays, artist travel documents; `bookings.transport_to_city` CHECK `promoter/artist/not_needed`. No cost fields on legs or stays. | — |
| E9 | `migrations/010_booking_payment_history.sql:71-78, 132-146, 188` | Void/correction columns; `backbeat_guard_booking_payment_record` freezes an explicit `ROW(id, workspace_id, booking_id, created_at, kind, amount_minor, …)` list of a recorded payment. A new column is mutable unless added to that list. | 010 applied on staging per HANDOVER log (2026-11-27); not re-verified. |
| E10 | `migrations/011_referente.sql:89-95, 315-331, 351`; `docs/referente.md:7, 12` | `bookings.referente_user_id` FK to `workspace_members` `ON DELETE SET NULL`; member names read for **active** members only; trigger `workspace_members_referente_end` clears open bookings when a membership leaves `active`. Referente = "active member responsible", work split only. | Candidate; apply state unknown (U1). |
| E11 | `migrations/012_booking_show_details.sql:77-114`; `lib/booking-show-details.ts:7-27` | `event_type`, `expected_audience`, `lineup_open`, `other_acts`, `lineup_close`, `billing`, `venue_web`, `doors_open`, `doors_close`, `capacity`, `stage`, `visuals`, `hospitality`, `distance_airport_hotel`, `distance_hotel_club`, `emergency_contacts`, secondary contact. No event name, ticket price, media, airport or venue-distance column. | `docs/booking-show-details.md:3` says "not applied anywhere" at its commit; apply state unknown. |
| E12 | `migrations/013_booking_contracts.sql:72-80, 98-140, 225-258, 355-368, 393, 434, 487-535`; `tests/sql/booking-contracts.sql:200` | `hotel_by`, `ground_transport_by` CHECK `promoter/artist/not_needed`; agency legal profile with `vat_id`, `signatory_name`, `signatory_role`, agency bank; `contracts.status` draft/sent/signed/cancelled, `terms jsonb` client-written; snapshot function builds only agency `legal` and artist `bank` objects (no promoter); after draft only the status moves (`BB041`); test B2: `hotel_by = 'agency'` refused (`23514`). | Candidate; apply state unknown (U1). |
| E13 | `docs/booking-contracts.md:3, 11, 52-53` | 013 "candidate, database slice only … no app code uses it"; contracts, accounts and log kept for the life of the workspace; retention duration open for Alberto. | — |
| E14 | `docs/agents/requests/ARCH-20261123-contracts-email/r01/REQUEST.md:45, 48, 68, 69, 78, 82, 217` | S11 event-level details (event name, city/country, nearest airport, capacity, ticket price, line-up, billing) are per-contract terms, "TBA" allowed; S14 non-resident paragraph on venue country; promoter legal address, tax ID, signatory: "no source"; §11 withholding; §15 guarantee needs signatory identity; Q-S2. | — |
| E15 | PR #53 comment https://github.com/Loadout-gg/backbeat-app/pull/53#issuecomment-7438687991 (sdemela, 2026-12-05), items 3 and 5 | "Booking fee on top: the agency's own bank account is part of the workspace legal data … so the promoter pays the fee to it." "§15 personal guarantee: signatory name and role only, no identity-document number." | Relayed by Claude on Simone's request; product answer, not an architecture decision. |
| E16 | `docs/agents/requests/ARCH-20261123-promoter-portal/r01/REQUEST.md:152-163` | D5 portal projections: bookings (venue name/address, fee, `promoterTotalMinor`, three deal conditions; never `notes`, commission, tax note); payments (kind, amount, currency, due date, paid state; never `note`); artists and travel documents: stage name only. | Request, not approved. |
| E17 | `docs/travel-documents.md:31, 40, 45, 59, 64, 147, 172` | Audit retention 24 months; card fields; RLS on active membership; 12-month restore window; no hard delete (`BB018`); flag `TRAVEL_DOC_SCANS_ENABLED`; "archive is retention, not erasure". | — |
| E18 | `lib/booking-finance.ts:15, 46, 84-143`; `app/dashboard/bookings/[id]/booking-payments.tsx:346-357, 411-414` | `PAYMENT_KINDS` deposit/balance/other; `promoterTotalMinor` = fee + commission when `on_top`; outstanding = promoter total − paid; UI "Booking fee", "Agency commission", "Promoter total", "Paid", "Outstanding"; payment rows show due date, paid date, note. | — |
| E19 | `app/dashboard/bookings/[id]/event-booking-client.tsx:82, 113-115, 992, 1020-1035, 1095, 1107, 1138, 1148, 1159, 1179, 1199, 1209, 1219, 1241, 1251, 1261, 1326, 1340, 1420, 1441, 1516, 1537, 1556, 1579-1591` | Editor tabs (Performance, Financial, …); start time defaults to `10:30`; labelled fields for date, start time, duration, venue name/address, capacity, doors, event type, billing, two distances, line-up, promoter select, main contact, note, "Booking fee amount", commission type/value/mode, "Tax note … No tax is calculated from it". No field for hotel_by, ground_transport_by, contract, city, country, ticket price, media, airport, event name, method or payee. | — |
| E20 | `components/dashboard/new-booking-modal.tsx:77, 239, 616` | New booking: start time initialised to `10:30`; submit blocked without a start time. | — |
| E21 | `lib/booking-validation.ts:61-68` | Booking patch schema: `tax_note`, `venue_name`, `venue_address`, contacts, `date`, `start_time` (optional in a patch, never null), duration, notes. | — |
| E22 | `lib/booking-travel-validation.ts:160-170`; `components/dashboard/booking-travel/booking-travel-panel.tsx:267, 278` | `TRANSPORT_TO_CITY_VALUES` promoter/artist/not_needed ("Landed deal = artist … all-in = artist"); "Transport to the city" section writes it. | — |
| E23 | `lib/booking-event.ts:116-117`; `lib/actions/booking-events.ts:101` | Event title at conversion = "<stage name, else name> @ <venue>". | — |
| E24 | `lib/promoter-validation.ts:22-45`; `components/dashboard/promoter-form.tsx:71-88` | Promoter schema and form: Name *, Company, Email, Phone, Notes. Nothing else. | — |
| E25 | `lib/travel-sheet.ts:243-287` | Travel sheet shows venue, doors, capacity, set time, billing, line-up, the two 012 distances. | — |
| E26 | Command at baseline: `grep -rlnE 'from\(\"contracts\"\)\|hotel_by\|contract_templates\|\"contracts\"' app lib components` → no match; `gh pr view 73 --json files` at head `52d056455c75001c5d9971efc59c1cffd15e0f6c` | No app code reads `contracts`, `hotel_by` or `ground_transport_by`. PR #73 changes only legal-profile and bank-account settings (`components/settings/legal-profile-section.tsx`, `components/dashboard/artist-bank-accounts-section.tsx`, `lib/actions/contract-settings.ts`, …). | #73 head may move. |
| E27 | `docs/HANDOVER.md:21` | "whether 011, 013 and 014 are applied on staging is not known here". | — |
| E28 | Branch `fix/bf01-atomic-payment-correction` (PR #92) `migrations/015_booking_payment_correction_version.sql:146-155`; branch `docs/arch-event-promoter-version-r01` (PR #94) r02 `REQUEST.md` §3 | 015 redefines `backbeat_guard_booking_payment_record` with an explicit column list; #94 proposes 016 for `events`/`promoters` `updated_at`, "does not reserve it". | Open PRs; bytes may change. |
| E29 | `docs/BACKLOG.md:61` (last row F43); `docs/BACKLOG.md` on the heads of PRs #86, #91, #92 | Each of the three open PRs adds its own F44 row. This request uses **F45**. | — |
| E30 | Searches at baseline: `git grep -liE "public booking request\|booking-request\|public-booking"` over every `origin/*` branch (docs); `grep -rliE "public booking\|booking request" ~/Projects/backbeat-requests`; `gh pr list --state all --search "public booking"` | No public-booking-request package or decision found (`NONE_FOUND`). | Local folder and GitHub only. |
| E31 | `docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md:15, 17, 19, 23, 25, 27, 40` | Point 2 contracts A + E1; point 3 C1 (document data only on a member-generated PDF); point 4 promoter portal A; point 6 F6; hotel and ground-transport conditions aligned to `promoter/artist/not_needed`; retention durations explicit per candidate. | — |
| E32 | `components/dashboard/referente-control.tsx:107`; ARCH-20261219-workspace-invitations r01 (PR #97, branch `docs/arch-f4-workspace-invitations`) F12, D9 | Referente panel; F4 request: no staging workspace with more than one active member; names of inactive members (D9) undecided. | PR #97 open. |

## Commands run

- `git fetch origin`; `git status --short` (clean); `git rev-parse HEAD` = `039155ec0607e9ad140b85ad140d177ed94aa66c`.
- `grep`/`sed` reads of the files above; `gh pr view` / `gh pr list` reads of #53, #73, #86, #91, #92, #94, #97.
- `shasum -a 256` for the pinned hashes.
