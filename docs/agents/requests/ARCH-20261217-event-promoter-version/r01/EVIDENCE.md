# Evidence for ARCH-20261217-event-promoter-version / r01

## Source authority

- Observed at: 2026-12-17, about 15:50 Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `9c4214e4fd0bbe51f8940cb7223dff7aa9a41842` (merge of #90). Open, not included: #86, #88, #91, #92 (head `0235c83f397b1083399073e4f79dd4e2e173b769`, migration 015), #93 (head `e69c9486f4e6f7a3f5a788983cfeb6c5f8f91872`).
- Worktree state: branch `docs/arch-event-promoter-version-r01` from that HEAD; only this package and status notes in `docs/` added.
- Relevant current files (SHA-256 at that HEAD):
  - `lib/actions/events.ts` `680bf28ea14b883d329ba53659d73305e1bd76d27d81f0763257821e3954aff8`
  - `lib/actions/promoters.ts` `3ed418434b7461f2a4daa3303475f332ab181f7f421470a419f18e9633c0e278`
  - `app/dashboard/events/[id]/event-edit-client.tsx` `0ec90b1a8b512b8dd96ed542f7346603b2b48b33b9f88714b83cb30f30572270`
  - `components/dashboard/promoter-form.tsx` `10d6b80d1c06c8b8d0a6dc7826c2a42d4032d4ca0010fbbca45cf416810e9a3c`
  - `lib/promoter-validation.ts` `065f64fa63261bca65ab55889acafe77cb26cdf4762ea5a5f5101d97d5ba2bac`
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/007_booking_finance.sql` `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247`
  - `migrations/008_booking_event.sql` `d58582e646ea4642cfef7258eba64be6b7678153c776ca003e4db3f621fe6467`
  - `migrations/009_booking_travel_stays.sql` `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93`
  - `migrations/013_booking_contracts.sql` `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6`
  - `lib/actions/bookings.ts` `f287bf22f368f4ecc5ff78dcbc1953b8b9f815f29a040e6eb4066110142508af`
  - `lib/actions/booking-travel.ts` `140cceb2d04edfa97d66fa55358eab49d33ee8c0213ae152f96342057690d16b`
  - `lib/actions/artist-travel-documents.ts` `c049d8cb9b2ccef6282fd34a723c460ab4a82977087839951bece447cf101b95`
  - `lib/actions/artists.ts` `510cc2a39044f2d517a49430549cc62ca7612d6225d4659649eed51729ac47d3`
  - `lib/actions/booking-payments.ts` `4046e9cd55a9f5af4444d1bf6f846019314401cbbdb010b0377ff8a3d7f6f580`
  - `docs/agents/architecture-decisions.md` `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c`
- Applicable Alberto decisions: rule A (Telegram 2026-12-08 12:20 and 2026-12-09 12:31); on ARCH-20261211-payment-correction r01, decisions 1A, 2a (token = database-maintained `updated_at`), 3a, 4b (EVENT-01 and PROMOTER-01 later, own migration), 6a (Telegram 2026-12-11 12:39). All as relayed by Simone; the messages are not in the repository. 4b is recorded in `docs/fix-handoff-20261207.md` on `fix/bf01-atomic-payment-correction` (PR #92), not yet on `staging`. NONE_FOUND for a decision on how `events` and `promoters` obtain the token.

## Call paths

```
EventEditClient (client)                  app/dashboard/events/[id]/event-edit-client.tsx
  state seeded from getEvent copy         :73-84
  handleSubmit                            :92-126
    updateEvent(id, {title, date, location, status, artist_id, promoter_id,
                     start_time?, fee pair?})          :109-116
      updateEventSchema                   lib/actions/events.ts:206-220
      patch = non-undefined keys          :255
      UPDATE events ... WHERE workspace_id, id   :256-261   (no version condition)
        BEFORE UPDATE OF booking_id, workspace_id  events_enforce_booking   008:206
        BEFORE UPDATE OF status, booking_id        events_keep_cancelled    008:247-272
                                          (returns early when OLD.booking_id IS NULL, :252-254)

PromoterForm (client)                     components/dashboard/promoter-form.tsx
  values seeded from PromoterDetail       :26-32
  updatePromoter(id, values)              :53
    promoterSchema (omitted optional -> null)  lib/promoter-validation.ts:12-20, :22-45
    UPDATE promoters ... WHERE workspace_id, id   lib/actions/promoters.ts:97-102  (no version condition)
```

## Evidence ledger

| ID | Kind | Exact source/anchor | Observation | Limits |
|---|---|---|---|---|
| E1 | Source inspection + search | `migrations/001_development_schema.sql:82-92` (promoters), `:93-110` (events); `migrations/008_booking_event.sql:107-111`; `grep -n "updated_at" migrations/*.sql` | `promoters` and `events` have `created_at` only; 008 adds `booking_id`, `start_time`, `fee_amount_minor`, `fee_currency` to events; no migration 002-014 adds `updated_at` or an update trigger to either table | Repository text, not the hosted catalog (U1) |
| E2 | Source inspection | `001:165-177`; `007:155`, `:208-210`; `010:163-164` | `backbeat_touch_updated_at()` defined once, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`; triggers `artists_updated_at`, `bookings_updated_at`, `booking_payments_updated_at`. No other table uses it | Same |
| E3 | Source inspection | `013:121`, `:162`, `:207`, `:241`, `:297-311`, `:333-350`, `:465-471`; `009:113`, `:162`, `:199`, `:1137-1144`, `:1159-1160`; `lib/actions/booking-travel.ts:230`, `:288`; `lib/actions/artist-travel-documents.ts:251` | 013 tables stamp `updated_at` with their own functions (`backbeat_bank_account_stamp`, `backbeat_contract_settings_stamp`, `backbeat_contract_lifecycle`). 009 legs, stays and travel documents have `updated_at` without a trigger; the app writes `new Date().toISOString()` from the server and `authenticated` holds a column `UPDATE` grant on `updated_at` | Same |
| E4 | Source inspection | `app/dashboard/events/[id]/event-edit-client.tsx:73-84`, `:109-116` | Title, date, location, status, artist, promoter are always sent; start time only when changed (`startTime !== savedStartTime`); fee only when `feeDirty` | Not runtime proof |
| E5 | Source inspection | `lib/actions/events.ts:184-196`, `:201`, `:206-220`, `:223-242`, `:244-274` | `EVENT_DETAIL_FIELDS` has no version; `location`, `artist_id`, `promoter_id` become null when omitted; one `UPDATE` by workspace and id; exactly one row required back | Same |
| E6 | Source inspection | `components/dashboard/promoter-form.tsx:26-32`, `:53`; `lib/promoter-validation.ts:12-20`, `:22-45`; `lib/actions/promoters.ts:53-69`, `:90-110` | Form sends all five fields; schema turns missing optional fields into null; `getPromoter` has no version; `updatePromoter` writes all five fields by workspace and id | Same |
| E7 | Source inspection | `migrations/008_booking_event.sql:241-242`, `:247-272` | `bookings_cancel_event` cancels the linked event on booking cancellation. `backbeat_keep_cancelled_event` returns NEW when `OLD.booking_id IS NULL OR OLD.status IS DISTINCT FROM 'cancelled'`; BB010 only for an event of a cancelled booking | Same |
| E8 | Source inspection | PR #92 file list (`gh pr view 92`); `git show origin/fix/bf01-atomic-payment-correction:migrations/015_booking_payment_correction_version.sql` header lines 1-40; `ls migrations/` on `staging` (001-014) | 015 touches `booking_payments.replaces_version` and two 010 functions only; header: "NOT APPLIED ANYWHERE"; staging target marker `hosted:hupkygptbvnzrihrlcxv`. 015 not on `staging`; next free number 016 | Open PR, may change |
| E9 | Search | `grep -rn "\.update(\|\.upsert(\|\.rpc(" lib app components` (tests excluded) | App table writes: promoters, artists (3 paths), referente (artists/bookings), booking_payments (update, paid today, void), profiles, artist_travel_documents, artists.date_of_birth, booking_travel_legs, booking_stays, bookings.transport_to_city, events, bookings (status, update). No `.update` on workspaces, onboarding_status or 013 tables | Static search; dynamic table names only in `referente.ts` (`subject.table`) |
| E10 | Source inspection | `001:201`, `:203-204`, `:248-253`; `001:106-109` | Table-level `SELECT, INSERT, UPDATE, DELETE` to `authenticated` on artists, promoters, events, bookings; `FOR ALL` active-member policy on promoters and events; events FKs `ON DELETE SET NULL (artist_id)` / `(promoter_id)` | Same |
| E11 | Source inspection | `lib/actions/bookings.ts:280-288`, `:312-315`; `git show origin/fix/bf02-book-cre-01:lib/booking-version.ts` | Compare-and-set precedent (`.eq("status", expectedStatus)`, `BOOKING_CHANGED_ELSEWHERE`); PR #93 carries `updated_at` as the exact PostgREST string and checks it in the same UPDATE | #93 open |
| E12 | Third-party report | Alberto's review of release `a9d550c5`, findings EVENT-01 and PROMOTER-01, via the fix handoff of 2026-12-07 | Two tabs: date reverted, cancelled status reverted, phone reverted | Not re-run here |

## Existing versus proposed behavior (option a)

| Situation | Today | Option (a) |
|---|---|---|
| Tab B title-only save after tab A moved the date | Saved; date reverted to tab B's copy | Nothing written; conflict; date stays as tab A saved it; tab B keeps its draft |
| Tab B title-only save after tab A cancelled a standalone event | Saved; status back to Confirmed | Nothing written; conflict; stays Cancelled |
| Tab B name-only save after tab A changed the phone | Saved; old phone restored | Nothing written; conflict; new phone kept |
| Single tab, nobody else changed the row | Saved | Saved (same) |
| Booking cancelled while the event editor is open, then the event is saved | BB010 for a status change; other fields saved | Conflict (the cascade bumped the token); nothing written |
| Update from a page opened before the deploy (no token) | Saved | Refused with the conflict copy (decision 4 a) |

## Verification records

None executed for this request: read-only source analysis only. No unit, SQL or browser run; no hosted read.

## Unknowns and decision sensitivity

- U1 (staging catalog equals 001/008 for events, promoters and the touch function) decides whether the 016 guard can require the 001 function body; Alberto's read-only readback resolves it.
- U2 (Supabase project rename) decides the target marker string in the migration guard; confirmed when exact bytes are prepared.
