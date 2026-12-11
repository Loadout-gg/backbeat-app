# Evidence for ARCH-20261211-payment-correction / r01

## Source authority

- Observed at: 2026-12-11, about 07:50 Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `a4ad1047069685c51e9f28ee714e46897c88ffd7` (merge of #87; includes #83; #86 open, not included).
- Worktree state: branch `docs/arch-payment-correction-r01` from that HEAD; only this package and status notes in `docs/` added.
- Relevant current files (SHA-256 at that HEAD):
  - `lib/actions/booking-payments.ts` `4046e9cd55a9f5af4444d1bf6f846019314401cbbdb010b0377ff8a3d7f6f580`
  - `lib/booking-finance.ts` `d9bb690c25c1159d072ff5d9214ec33b3cbfd598d9ab43911f8729eca950ac25`
  - `app/dashboard/bookings/[id]/booking-payments.tsx` `e946b01afa8b5aa213e1022780e85004b163369a630586a5c62cce88ec2ba362`
  - `lib/payment-draft-storage.ts` `713d96096331c2b5061eff519ec953fb07007482ae15a223cbb6c64d31113f87`
  - `lib/supabase/privileged.ts` `b220c9c814d5eb29cd194fa85a6f862693d9583a99b727f81e8a8b5f4062cde4`
  - `lib/actions/bookings.ts` `f287bf22f368f4ecc5ff78dcbc1953b8b9f815f29a040e6eb4066110142508af`
  - `lib/actions/events.ts` `1070b4cb6674fb401a87a587048466ce94958e3cd336966d4652bb0db3e46209`
  - `lib/actions/promoters.ts` `3ed418434b7461f2a4daa3303475f332ab181f7f421470a419f18e9633c0e278`
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/007_booking_finance.sql` `0f467096ba0fe98d4325a8887c5a5b0d19666c76c604db1e45bce08541973247`
  - `migrations/010_booking_payment_history.sql` `45ba16a968095f8c3ae1c4484a212d1b880ef705dc0e3c76c8390928d66536ab`
  - `migrations/014_payment_receipts.sql` `0489c15c0ce581431f091fb5f56f131bb3421776d81fe3fb6d7599baab3065ec`
  - `docs/agents/architecture-decisions.md` `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c`
- Applicable Alberto decisions: rule A and the same-operation requirement for BF01 (Telegram 2026-12-08 12:20 and 2026-12-09 12:31, as relayed by Simone; the messages are not in the repository); the payment history model of migration 010; receipts stay disabled in this release. NONE_FOUND for a concurrency token mechanism.

## Call path of a correction

```
BookingPayments (client)
  startCorrection(payment)            booking-payments.tsx:304-312   draft.paidOn = payment.paid_on ?? ""
  submitDraft()                       booking-payments.tsx:278-302   fields.paid_on = draft.paidOn || null
    createBookingPayment(bookingId, fields, operationId, replaces)
                                      lib/actions/booking-payments.ts:69-142
      createPaymentSchema             lib/booking-finance.ts:343-355
      bookings currency check         booking-payments.ts:82-101
      insert booking_payments         booking-payments.ts:103-114
        BEFORE INSERT history_insert  010:92-116, 181-182   lock original FOR UPDATE; refuse other booking / closed
        BEFORE INSERT receipt_gate    014:129-153           (only if 014 applied) paid_on on insert needs original's receipt
        AFTER INSERT mark_corrected   010:118-130, 183-185  original.void_kind = 'corrected'
          BEFORE UPDATE touch         007:208-210           original.updated_at = now()
          BEFORE UPDATE zz_guard      010:132-176, 187-188  allows corrected while paid_on unchanged
        AFTER INSERT receipts_follow  014:156-172           (only if 014 applied) receipts move to replacement
  totals                              lib/booking-finance.ts:124-144
```

## Evidence ledger

| ID | Kind | Exact source/anchor | Observation | Limits |
|---|---|---|---|---|
| E1 | Source inspection | `app/dashboard/bookings/[id]/booking-payments.tsx:304-312`, `:292-300`; `lib/payment-draft-storage.ts:17-26` | `startCorrection` copies `paidOn: payment.paid_on ?? ""`; `submitDraft` sends `paid_on: receiptsOn && !draft.replaces ? null : draft.paidOn \|\| null`; draft stored in `sessionStorage` per booking | Not runtime proof |
| E2 | Source inspection | `lib/actions/booking-payments.ts:103-114` | `const payment = { ...validation.data, due_on: ... ?? null, paid_on: validation.data.paid_on ?? null, note: ..., replaces_payment_id }` then `.insert({ ...payment, id: operationId, workspace_id, booking_id })`. No read or condition on the original | Not runtime proof |
| E3 | Source inspection | `migrations/010_booking_payment_history.sql:102-113`, `:118-130`, `:152-166` | Insert trigger: `SELECT p.booking_id, p.void_kind ... WHERE p.id = NEW.replaces_payment_id FOR UPDATE`; refuses only `original_booking IS DISTINCT FROM NEW.booking_id OR original_void IS NOT NULL` (BB007). After insert: `UPDATE ... SET void_kind = 'corrected' WHERE ... AND void_kind IS NULL`. Guard allows `corrected` when `NEW.paid_on` equals `OLD.paid_on` | Repository text, not the hosted catalog (U1) |
| E4 | Source inspection | `migrations/007_booking_finance.sql:155`, `:208-210`; `migrations/001_development_schema.sql:165-172`; `010:163-164` | `booking_payments.updated_at timestamptz NOT NULL DEFAULT now()`; `BEFORE UPDATE` touch trigger sets `NEW.updated_at = now()`; the 010 guard sets `voided_at` and `updated_at` to `now()` on void or correction | Same |
| E5 | Source inspection | `lib/booking-finance.ts:115-121`, `:128-130` | `paymentCountsAsPaid`: false without `paid_on`; totals keep only `void_kind == null` rows. Original corrected + replacement unpaid = not counted | Pure function, unit-tested elsewhere |
| E6 | Source inspection | `migrations/001_development_schema.sql:82-110`, `:122`, `:176-177`; no later migration adds `updated_at` to `events` or `promoters` (search of `migrations/`) | `bookings` has `updated_at` and `bookings_updated_at` trigger; `promoters` and `events` have only `created_at` | Same |
| E7 | Source inspection | `lib/actions/booking-payments.ts:63-73`, `:117-128`; `lib/actions/bookings.ts:185-254` (insert at `:227-242`); `migrations/001_development_schema.sql:111-112`, `:203-204`, `:254-256` | Payments: client `operationId` is the row id and idempotency key; replay on 23505/BB007 adopts only an identical row. Bookings: `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `createBooking` sends no id; `GRANT SELECT, INSERT, UPDATE, DELETE ON ... public.bookings TO authenticated`; policy `booking_access` checks only active membership of `workspace_id` | Same |
| E8 | Source inspection | `lib/actions/bookings.ts:280-288`, `:312-315` | `updateBookingStatus` is compare-and-set: `.eq("status", expectedStatus)`; zero rows → re-read → `BOOKING_CHANGED_ELSEWHERE` | Precedent for the update form of the rule |
| E9 | Source inspection | `lib/actions/events.ts:242-273`; `lib/actions/promoters.ts:90-111` | `updateEvent` and `updatePromoter` update by id and workspace only; no version or expected-value condition | EVENT-01 / PROMOTER-01 context only |
| E10 | Source inspection | `lib/supabase/privileged.ts:37-39`; `booking-payments.tsx:265`, `:272` | Receipts on only when `PAYMENT_RECEIPTS_ENABLED === "true"`; component default `{ enabled: false }` | Hosted env values not read |
| E11 | Source inspection | `migrations/014_payment_receipts.sql:129-153`, `:156-172` | Receipt gate on insert checks the original's stored receipt; receipts follow the replacement. Does not look at the replacement's `paid_on` being dropped | Applied state unknown (A1) |
| E12 | Source inspection | `lib/actions/booking-payments.ts:195-202` | `markBookingPaymentPaidToday` writes `paid_on` only where `paid_on IS NULL` (#87) | Tab 2 step of the reproduction |
| E13 | Third-party report | Alberto's review of release `a9d550c5`, finding BF01, via the fix handoff of 2026-12-07 | Two tabs, note-only correction, Paid EUR 150 → EUR 0 | Not re-run here; package not in the repository |
| E14 | Search | `grep -rhoE "BB0[0-9]{2}" migrations lib` | Used codes: BB001-BB026, BB040-BB044, BB050-BB053. `BB060` is free | Proposed code only |

## Existing versus proposed behavior (option A)

| Situation | Today | Option A |
|---|---|---|
| Note-only correction, original paid in another tab meanwhile | Inserted; original corrected; Paid EUR 150 → EUR 0 | `BB060`: nothing written; Paid EUR 150; draft kept with conflict message |
| Note-only correction, nobody else changed the payment | Inserted | Inserted (same) |
| Correction of a paid payment to unpaid, nobody else changed it | Inserted | Inserted (same) |
| Second correction or void of an already corrected payment | BB007 refused | BB007 refused (same) |
| Retry after a lost response, same draft | Identical row adopted | Identical row adopted (token compared too) |
| Correction from the previous app version (no token) | Inserted | Refused (decision 3 a) or inserted until a second migration (3 b) |

## Verification records

None executed for this request: read-only source analysis only. No unit, SQL or browser run; no hosted read.

## Unknowns and decision sensitivity

- U1 (staging catalog equals 010/007 files) decides whether the migration can replace the 010 insert function as written; Alberto's read-only readback resolves it.
- A1 (014 on staging) does not change the defect or the recommendation; it changes only how step 2 of the reproduction is performed (receipt first).
- U2 (browser run) is the retest itself (REQUEST section 8, AC1).

## Sanitization and delivery checks

- [x] No credentials, session tokens, passwords, OTPs, private keys, environment-file contents or real customer data.
- [x] No private absolute machine paths, unrelated research, raw production logs or repository dump.
- [x] Every attached file is necessary and within authorized source scope.
- [x] Relative package links resolve; referenced repository sources are identified at the recorded revision.
- [x] Manifest file hashes and ZIP members were checked after the last edit; manifest does not hash itself.
- [x] Delivery: pull request on GitHub and ZIP attached in Simone's chat.
