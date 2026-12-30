# Evidence for ARCH-20261221-booking-sale-fields / r02

## Source authority

- Observed at: 2026-12-23 (Europe/Rome); refreshed at the new baseline on 2026-12-30.
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `975afc219c5b92e3b633f42ac79fc32099aa15dd` (Merge PR #94). First r02 baseline: `b0a4a6c159b3339fcbea8a81b3e3271e68ab0cee` (Merge PR #104). r01 baseline: `039155ec0607e9ad140b85ad140d177ed94aa66c`.
- Worktree state: branch `docs/arch-booking-sale-fields` at r01 (`01cfafd`), clean; `origin/staging` merged in with merge commit `75e1d3a` (conflicts only in `docs/BACKLOG.md` and `docs/HANDOVER.md`, both sides kept). On 2026-12-30 `origin/staging` `975afc2` was merged in the same way, same two conflicts. Only documentation is changed by this branch. r01 files unchanged.
- Method: static read of repository files at the baseline; schema read only from `migrations/*.sql`; read-only `gh` reads. No SQL and no database, Supabase project, Auth, Vercel or browser access. No test was run for the proposed slices.
- Owner answers QA1–QA9: Alberto, Telegram, 2026-12-23 16:32, relayed by Simone in the task brief of the same day. The agent did not see the message or a screenshot. Record: [ARCH-20261221-BOOKING-SALE-FIELDS-R01](../../../decisions/ARCH-20261221-BOOKING-SALE-FIELDS-R01.md).
- Product answers QS1–QS10: Simone, 2026-12-21, [PR #98 comment](https://github.com/Loadout-gg/backbeat-app/pull/98#issuecomment-7918028378), read on 2026-12-23; they match the task brief.
- Product answers QS11–QS12: Simone, 2026-12-23, given in the task brief that followed local commit `877ad33`; no PR comment. Same source baseline; no source file was read again for them.
- Other applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md); [GOV-20261205-ALBERTO-TELEGRAM-DECISIONS](../../../decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md) points 2, 3, 4, 6 and the vocabulary line.
- No real personal data appears in this package. Examples are synthetic.

### Pinned source hashes (SHA-256, at the source baseline)

Last column: compared with the r01 baseline. Between `b0a4a6c` and `975afc2` only four files of this table changed: `docs/BACKLOG.md`, `docs/HANDOVER.md`, `docs/referente.md` and `docs/agents/decision-register.md`. Every pinned code, migration and ops file is identical, so its line references still hold.

| Repository-relative path | SHA-256 | Since r01 |
|---|---|---|
| `AGENTS.md` | `604ae0d25c02276fa733f5ecfb2101752b14307de3f2fdc926fbce70d1a6755e` | same |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` | same |
| `docs/agents/decisions/GOV-20261123-POINT3-R03.md` | `425781c839bdeceb74c9f2938a169d95378b01499e72ae164ecdce278f7d381e` | same |
| `docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md` | `b9f9990586faa699856201085de73813ca0d9c74cb7e366730d86b2ed05fedb3` | same |
| `docs/agents/requests/ARCH-20261123-contracts-email/r01/REQUEST.md` | `de1b5c19d1e99581f94dc2895a0f4513d949ad25b1c6517748a37e2631b73fbe` | same |
| `docs/agents/requests/ARCH-20261123-promoter-portal/r01/REQUEST.md` | `5f73639fb4fb82e325d8be5e13f538c3534facd8ef86ef0f5683d9330a827ef5` | same |
| `docs/booking-contracts.md` | `f6e4d6aa9305190c21fa4816744243f3aefa692690af189494323fbc4d8e5316` | same |
| `docs/travel-documents.md` | `5ae213d8a0248bf6f339f8057bebdede391a5cb27dd2c68883d2d6d892a20e77` | same |
| `docs/BACKLOG.md` (before this branch’s edit) | `93f00af6a559b082814045c556cf96c70fab42f21c898192f5a0f411ab008650` | changed |
| `docs/HANDOVER.md` (before this branch’s edit) | `ac0cf8202b213a11db7ceb1792a4c89124a0e7ac32cc3d43b478a9728f5f971b` | changed |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` | same |
| `migrations/002_booking_venue_primary_contact.sql` | `4d48533c385a76a3ad3a5c71eafc2d9342538ec5080a5c9968891aeabaf24f60` | same |
| `migrations/004_booking_fee.sql` | `8c50a88b4ecca8b2f2518f776c786a575d89267e19191be35bc4d3c4d296e46a` | same |
| `migrations/007_booking_finance.sql` | `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247` | same |
| `migrations/008_booking_event.sql` | `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467` | same |
| `migrations/009_booking_travel_stays.sql` | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` | same |
| `migrations/010_booking_payment_history.sql` | `45ba16a968095f8c3ae1c4484a212d1b880ef705dc0e3c76c8390928d66536ab` | same |
| `migrations/011_referente.sql` | `3bc21d461160ded45579226d6ff8c84bf1e9aab9e720415cce65b77c43a399f7` | same |
| `migrations/012_booking_show_details.sql` | `0a8a9e417fad8a4e0cb7f1ca87f96b3485ef3850085a32eabb12f21034caf0d6` | same |
| `migrations/013_booking_contracts.sql` | `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6` | same |
| `lib/booking-finance.ts` | `b62d12b3103b21f030d3670d67470b2ef926fb068f436c4f217eb0da4a067557` | changed |
| `lib/booking-show-details.ts` | `4619685fa16ff2be33a5fa8e9f9b06665bda1897b47dad125ac188b737023044` | same |
| `lib/booking-travel-validation.ts` | `3b4a22466d574c4af6b1219d790aa8285056068b083185744bc374cb61506aa7` | same |
| `lib/booking-validation.ts` | `5799b07f3cf19797f262e03ba80c999fc3f84a1f067bcdeb380daae1b65f9248` | same |
| `lib/booking-event.ts` | `4f1fcd684467f8c3700e31b5506849c7eaa3682dab53806a68febccfeead6429` | same |
| `lib/promoter-validation.ts` | `065f64fa63261bca65ab55889acafe77cb26cdf4762ea5a5f5101d97d5ba2bac` | same |
| `app/dashboard/bookings/[id]/event-booking-client.tsx` | `a7dcfb67baccb7b217eca3c36993f377b77e60c5f134e2a114036d75ec277c88` | same |
| `app/dashboard/bookings/[id]/booking-payments.tsx` | `a109deb09b6a3a2d7af223efb76d7003d3c0eb04b4c9e0c9fa07b1a90a76c8c4` | changed |
| `components/dashboard/new-booking-modal.tsx` | `741a12b368115c2cae7a0473feb2d75865f06cfd4dc9c569c593a71e44faf4b9` | same |
| `components/dashboard/promoter-form.tsx` | `10d6b80d1c06c8b8d0a6dc7826c2a42d4032d4ca0010fbbca45cf416810e9a3c` | same |
| `lib/travel-sheet.ts` | `8a952ceb50b27aa99a42abd995471e385b7a13f47f3ecc155112d8854fe8760c` | same |
| `docs/referente.md` | `6206068fcdd4bc49ae1e1dc436dff7e62b5e66fdd990ad686c4d1a2ec406a775` | changed |
| `docs/agents/decision-register.md` (before this branch’s edit) | `eec78994f9b4eee48589ed0164055b26f25e5701b8fe1bea650e979d577aa115` | changed |
| `migrations/015_booking_payment_correction_version.sql` | `5368ed74c76ad64e0f820f95fffffa770d5cec9cce0ea354784563eeb8581f80` | new |
| `ops/supabase/booking-finance/015-rollback.sql` | `f3bd7a86ad481e9585f0368f998ce95a748270e8c076df28252759bbc6705262` | new |
| `lib/actions/booking-payments.ts` | `f6f5103cdafa0aad612f0bdcb8494a9db1ca2e7a7ccfeec550d72c2815c41dbd` | changed |
| `lib/actions/bookings.ts` | `89aa5ccaaf616a699463c19b23cabd3778bfa00aa25f19186947a85bde6034ef` | changed |
| `lib/actions/booking-events.ts` | `05e179849274da322ec0f248def7482b6e3ccf76d06853371c037cde302b9ef5` | same |
| `lib/booking-display.ts` | `8348d341f28411a5211860581ce565fa2fb20daaf90a48130ccef73546a30da2` | same |

## Evidence ledger

E1–E32 keep r01's numbers; E9–E12, E18, E26–E30 and E32 are updated to this baseline, E33–E36 are new. On 2026-12-30 E26, E27, E29 and E32 were refreshed at `975afc2`. All entries are static source inspection at the baseline. They do not prove the effective state of any database or hosted service.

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
| E9 | `migrations/010_booking_payment_history.sql:71-78, 132-146, 188` | Void/correction columns; `backbeat_guard_booking_payment_record` freezes an explicit `ROW(id, workspace_id, booking_id, created_at, kind, amount_minor, …)` list of a recorded payment. A new column is mutable unless added to that list. 015 replaces both 010 functions (E28). | 010 applied on staging per HANDOVER log (2026-11-27); not re-verified. |
| E10 | `migrations/011_referente.sql:89-95, 315-331, 351`; `docs/referente.md:7, 12` | `bookings.referente_user_id` FK to `workspace_members` `ON DELETE SET NULL`; member names read for **active** members only; trigger `workspace_members_referente_end` clears open bookings when a membership leaves `active`. Referente = "active member responsible", work split only. | Applied on staging per QA9 (relayed). |
| E11 | `migrations/012_booking_show_details.sql:77-114`; `lib/booking-show-details.ts:7-27` | `event_type`, `expected_audience`, `lineup_open`, `other_acts`, `lineup_close`, `billing`, `venue_web`, `doors_open`, `doors_close`, `capacity`, `stage`, `visuals`, `hospitality`, `distance_airport_hotel`, `distance_hotel_club`, `emergency_contacts`, secondary contact. No event name, ticket price, media, airport or venue-distance column. | Applied on staging per QA9 (relayed); `docs/booking-show-details.md:3` still says "not applied anywhere". |
| E12 | `migrations/013_booking_contracts.sql:72-80, 98-140, 225-258, 355-368, 393, 434, 487-535`; `tests/sql/booking-contracts.sql:200` | `hotel_by`, `ground_transport_by` CHECK `promoter/artist/not_needed`; agency legal profile with `vat_id`, `signatory_name`, `signatory_role`, agency bank; `contracts.status` draft/sent/signed/cancelled, `terms jsonb` client-written; snapshot function builds only agency `legal` and artist `bank` objects (no promoter); after draft only the status moves (`BB041`); test B2: `hotel_by = 'agency'` refused (`23514`). | Not applied on staging per QA9 (relayed). |
| E13 | `docs/booking-contracts.md:3, 11, 52-53` | 013 "candidate, database slice only … no app code uses it"; contracts, accounts and log kept for the life of the workspace; retention duration open for Alberto. | — |
| E14 | `docs/agents/requests/ARCH-20261123-contracts-email/r01/REQUEST.md:45, 48, 68, 69, 78, 82, 217` | S11 event-level details (event name, city/country, nearest airport, capacity, ticket price, line-up, billing) are per-contract terms, "TBA" allowed; S14 non-resident paragraph on venue country; promoter legal address, tax ID, signatory: "no source"; §11 withholding; §15 guarantee needs signatory identity; Q-S2. | — |
| E15 | PR #53 comment https://github.com/Loadout-gg/backbeat-app/pull/53#issuecomment-7438687991 (sdemela, 2026-12-05), items 3 and 5 | "Booking fee on top: the agency's own bank account is part of the workspace legal data … so the promoter pays the fee to it." "§15 personal guarantee: signatory name and role only, no identity-document number." | Relayed by Claude on Simone's request; product answer, not an architecture decision. |
| E16 | `docs/agents/requests/ARCH-20261123-promoter-portal/r01/REQUEST.md:152-163` | D5 portal projections: bookings (venue name/address, fee, `promoterTotalMinor`, three deal conditions; never `notes`, commission, tax note); payments (kind, amount, currency, due date, paid state; never `note`); artists and travel documents: stage name only. | Request, not approved. |
| E17 | `docs/travel-documents.md:31, 40, 45, 59, 64, 147, 172` | Audit retention 24 months; card fields; RLS on active membership; 12-month restore window; no hard delete (`BB018`); flag `TRAVEL_DOC_SCANS_ENABLED`; "archive is retention, not erasure". | — |
| E18 | `lib/booking-finance.ts:15, 52, 99-159`; `app/dashboard/bookings/[id]/booking-payments.tsx:487-508, 556` | `PAYMENT_KINDS` deposit/balance/other; `promoterTotalMinor` = fee + commission when `on_top`; outstanding = promoter total − paid; voided and corrected payments never count (`:143`); UI "Booking fee", "Agency commission", "Promoter total", "Paid", "Outstanding"; payment rows show due date, paid date, note. | — |
| E19 | `app/dashboard/bookings/[id]/event-booking-client.tsx:82, 113-115, 992, 1020-1035, 1095, 1107, 1138, 1148, 1159, 1179, 1199, 1209, 1219, 1241, 1251, 1261, 1326, 1340, 1420, 1441, 1516, 1537, 1556, 1579-1591` | Editor tabs (Performance, Financial, …); start time defaults to `10:30`; labelled fields for date, start time, duration, venue name/address, capacity, doors, event type, billing, two distances, line-up, promoter select, main contact, note, "Booking fee amount", commission type/value/mode, "Tax note … No tax is calculated from it". No field for hotel_by, ground_transport_by, contract, city, country, ticket price, media, airport, event name, method or payee. | — |
| E20 | `components/dashboard/new-booking-modal.tsx:77, 239, 616` | New booking: start time initialised to `10:30`; submit blocked without a start time. | — |
| E21 | `lib/booking-validation.ts:61-68` | Booking patch schema: `tax_note`, `venue_name`, `venue_address`, contacts, `date`, `start_time` (optional in a patch, never null), duration, notes. | — |
| E22 | `lib/booking-travel-validation.ts:160-170`; `components/dashboard/booking-travel/booking-travel-panel.tsx:267, 278` | `TRANSPORT_TO_CITY_VALUES` promoter/artist/not_needed ("Landed deal = artist … all-in = artist"); "Transport to the city" section writes it. | — |
| E23 | `lib/booking-event.ts:116-117`; `lib/actions/booking-events.ts:101` | Event title at conversion = "<stage name, else name> @ <venue>". | — |
| E24 | `lib/promoter-validation.ts:22-45`; `components/dashboard/promoter-form.tsx:71-88` | Promoter schema and form: Name *, Company, Email, Phone, Notes. Nothing else. | — |
| E25 | `lib/travel-sheet.ts:243-287` | Travel sheet shows venue, doors, capacity, set time, billing, line-up, the two 012 distances. | — |
| E26 | `grep -rlnE 'from\("contracts"\)\|hotel_by\|contract_templates\|"contracts"' app lib components` at the baseline → no match; `gh pr view 73` head `52d056455c75001c5d9971efc59c1cffd15e0f6c` (open, same head as in r01) | No app code reads `contracts`, `hotel_by` or `ground_transport_by`. PR #73 changes only legal-profile and bank-account settings. | #73 head may move. |
| E27 | `docs/HANDOVER.md` 2026-12-21 merge note of PR #92; the note of 2026-12-07 | Alberto applied 015 on staging on 2026-12-21 at 17:53, file sha256 `5368ed74…1f80`, equal to the pinned file. The older note says "whether 011, 013 and 014 are applied on staging is not known here": answered by QA9 (011, 012, 015, 017 applied; 013, 014, 016 not). 017: HANDOVER notes of 2026-12-23 and BACKLOG F4 record the apply on staging on 2026-12-22 (sha256 `3be170ec…a485`, postflight `ALL PASS 13/13`). | 015 and 017 have a repository record; the rest is relayed. |
| E28 | `migrations/015_booking_payment_correction_version.sql:112-144, 146-191` (merged with #92, `8a0f852`) | Insert function: a correction is checked against the original's `updated_at` (`BB060`). Guard: explicit frozen column list (`:152-157`); a voided or corrected row is final (`:158-166`); the voiding statement cannot change the paid date (`:167-170`); a first paid date is the only ordinary change (`:185-188`). | Static read. |
| E29 | BACKLOG rows and `migrations/` on `origin/staging` `975afc2`; [ARCH-20261217-EVENT-PROMOTER-VERSION-R04](../../../decisions/ARCH-20261217-EVENT-PROMOTER-VERSION-R04.md); HANDOVER notes of 2026-12-23 and 2026-12-30 | Staging uses F43–F50 and F52; **F51 is this request** and replaces its F45 (staging's F45 is BF01). Migrations: 001–015 and 017 on staging. 016 is reserved for EVENT-01/PROMOTER-01 (no file yet); 017 is taken and immutable. #91 takes the first free number when it restarts. | Open branches may move. |
| E30 | r01 search of 2026-12-21 | No public-booking-request package or decision found. | Not repeated for r02. |
| E31 | `docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md:15, 17, 19, 23, 25, 27, 40` | Point 2 contracts A + E1; point 3 C1 (document data only on a member-generated PDF); point 4 promoter portal A; point 6 F6; hotel and ground-transport conditions aligned to `promoter/artist/not_needed`; retention durations explicit per candidate. | — |
| E32 | `components/dashboard/referente-control.tsx:111, 115`; [ARCH-20261219-workspace-invitations r01](../../ARCH-20261219-workspace-invitations/r01/REQUEST.md) F12, [r02](../../ARCH-20261219-workspace-invitations/r02/REQUEST.md) D9, K1 | Referente panel; F4 r01: no staging workspace with more than one active member. F4 r02 decided D9: inactive members show name only in the new F4 lists; an open booking that lost its referente to a deactivation shows "Previously: <name>". 011 is unchanged. | PRs #97 and #99 merged into staging 2026-12-30. |
| E33 | `lib/booking-display.ts:8, 21, 34, 44`; `lib/travel-sheet.ts:134-146, 261-262`; `lib/actions/booking-events.ts:27, 107` | A null start time shows as empty (lists, dashboard, artist agenda) or "—" (travel sheet), sorts after timed bookings, and is copied as null to the event. | Confirms QA5. |
| E34 | `app/dashboard/bookings/[id]/event-booking-client.tsx:82, 340, 471`; `lib/actions/bookings.ts:29, 281-282`; `lib/booking-validation.ts:21, 68`; `components/dashboard/new-booking-modal.tsx:77, 153, 239, 689` | The two QA5 gaps are at the lines Alberto cites. `createBooking` uses `.eq("start_time", …)` where line 282 uses `.is` for a null duration. Also required today: the non-null type, both schemas, and the modal's `10:30` default and required check (step 3). | — |
| E35 | `lib/actions/booking-payments.ts:21, 149-153, 243`; `app/dashboard/bookings/[id]/booking-payments.tsx:55, 73-81` | Payment reads, the retry check and the stored draft use explicit field lists without method or payee. "Mark as paid today" writes only while `paid_on` is null: the pattern for filling an empty value once. | — |
| E36 | `ops/supabase/booking-finance/015-rollback.sql:40` and its two function bodies | The rollback refuses only when 015's column is missing; it does not check which guard body is installed, then restores the 010 bodies. | Not executed. |

## Line check of the sources cited in Alberto's answers

| Cited | At `b0a4a6c`; same files at `975afc2` |
|---|---|
| `event-booking-client.tsx` lines 82, 340, 471 | Match; file unchanged since r01. |
| `createBooking` compares `start_time` with `.eq`, `duration_minutes` with `.is` | Match: `lib/actions/bookings.ts:281` and `:282`. |
| Lists, travel sheet and event conversion handle empty | Match (E33). |
| 015 functions are the starting point | Match: 015 is the last file that defines them (E28). |

## Commands run

- `git fetch origin`; `git status --short` (clean); `git rev-parse HEAD` = `01cfafdd442a1891dd4d46fb32ce60a8a29e405c`; `git merge --no-ff origin/staging`.
- `git show` / `git grep` / `grep` / `sed` reads of the files above; `gh pr view` reads of #73, #86, #88, #91, #92, #94, #97–#105.
- `shasum -a 256` for the pinned hashes and the r01 files.
- 2026-12-30: `git fetch origin`; `git merge --no-ff --no-commit origin/staging` (`975afc2`); SHA-256 of every pinned file recomputed at `975afc2`; `git diff b0a4a6c 975afc2` of the cited files; `gh pr view` reads of #57, #73, #94, #95, #97, #99, #105–#107. The E26 search was repeated at `975afc2`: no match; #73 still open at the same head.
