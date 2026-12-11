# Architecture request: ARCH-20261211-payment-correction / r01 / atomic check and correction for deposits (BF01)

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (fix handoff of 7 December 2026)
Task reference: fix handoff package sent by Alberto on Telegram 2026-12-07 22:10 against release `a9d550c5`, finding BF01 (P1); Alberto's constraints on Telegram 2026-12-08 12:20 and 2026-12-09 12:31 (rule A); `docs/fix-handoff-20261207.md`
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `a4ad1047069685c51e9f28ee714e46897c88ffd7` (includes #83 and #87; #86 is open and not included). This branch (`docs/arch-payment-correction-r01`) adds only this package and status notes in `docs/`. File hashes in EVIDENCE.md
Requested authorization: a mechanism decision, then a bounded implementation: one reserved migration on `booking_payments` (Alberto applies it on staging) and the matching action, DTO and editor change. No SQL is run, no data is rewritten and nothing is deployed by this request

## 1. Decision in one sentence

Choose how a payment correction checks, in the same database operation that writes it, that the original payment has not changed since the correction was opened, and whether the same mechanism becomes the rule for BF02, EVENT-01, PROMOTER-01 (and the create retry of BOOK-CRE-01).

## 2. Why this is an architecture question

- Alberto's rule A (2026-12-08 12:20, 2026-12-09 12:31) for BF01, BF02, EVENT-01 and PROMOTER-01: if the data changed in the meantime, report a conflict and do not write; sending only the changed fields is not enough when two people touch the same value. For BF01 he added that the check and the correction must happen in the same database operation.
- A correction is one `INSERT` into `booking_payments` whose triggers (migration 010) mark the original as corrected. The app has no way to make that insert conditional on the original's state from the client side: PostgREST has no conditional insert, and a read followed by an insert is two operations. Every option that meets the constraint therefore changes a trigger, a function or a column on `booking_payments`.
- `docs/agents/architecture-decisions.md:26-27` classifies a change of schema outside the ordinary allowance, of a constraint or trigger that changes writes, and of a public action/DTO or money policy as reserved. Migration 010 itself is marked RESERVED (`migrations/010_booking_payment_history.sql:7-8`).

## 3. The defect against current code (staging `a4ad104`)

Precondition: a booking with a EUR fee and one current, unpaid deposit of EUR 150 (`paid_on` null). Receipts are off (`PAYMENT_RECEIPTS_ENABLED` unset, `lib/supabase/privileged.ts:37-39`), as in the reviewed release.

1. Tab 1, Financial tab, **Correct** on the deposit. `startCorrection` copies the row into a draft with a new `operationId`, `replaces: payment.id` and `paidOn: payment.paid_on ?? ""`, so `""` (`app/dashboard/bookings/[id]/booking-payments.tsx:304-312`). The draft is kept in `sessionStorage` and survives a reload of that tab (`lib/payment-draft-storage.ts:17-26`), so the window can be minutes or hours.
2. Tab 2, same booking, **Mark as paid today**. `markBookingPaymentPaidToday` (since #87) writes `paid_on = configuredCalendarDay()` only while `paid_on` is null (`lib/actions/booking-payments.ts:195-202`). The deposit is now paid; Paid shows EUR 150.
3. Tab 1 still shows its draft from step 1. Change only the note and **Save**. `submitDraft` builds `paid_on: receiptsOn && !draft.replaces ? null : draft.paidOn || null`, which is `null` (`booking-payments.tsx:292-296`), and calls `createBookingPayment(bookingId, fields, operationId, replaces)` (`:298-299`).
4. `createBookingPayment` validates, checks the currency, builds `paid_on: validation.data.paid_on ?? null` and inserts the replacement with `replaces_payment_id` (`lib/actions/booking-payments.ts:103-114`). No check on the original's current state is made or possible in this path.
5. In the database the `BEFORE INSERT` trigger locks the original `FOR UPDATE` and refuses only another booking or an already voided/corrected original (`migrations/010_booking_payment_history.sql:102-113`). The original is paid but `void_kind` is null, so the insert passes; the `AFTER INSERT` trigger sets the original to `corrected` in the same statement (`:118-130`); the guard allows that because the original's `paid_on` is unchanged (`:152-166`).
6. Result: the original (paid, EUR 150) is `corrected` and no longer counts (`lib/booking-finance.ts:128`); the replacement has `paid_on` null and does not count as paid (`:116-121`, `:130`). **Paid goes from EUR 150 to EUR 0**, Outstanding rises by EUR 150. Tab 1 says "Payment corrected." with no warning. The paid date is kept only on the history row.

With migration 014 applied and receipts on, step 2 needs a stored receipt first; the receipt then follows the replacement (`migrations/014_payment_receipts.sql:156-172`), but the replacement still has no paid date, so the same loss happens. The defect does not depend on receipts.

What already holds today: a second correction or a void of the same original is refused (BB007, `010:110-111`, `:123-126`); a lost response is retried under the same `operationId` and adopts only the identical row (`booking-payments.ts:117-128`).

## 4. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence reference / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source) | The correction path sends the paid date the draft had when it was opened, and the server inserts it without comparing to the original's current state | EVIDENCE E1, E2 |
| F2 | VERIFIED (source) | The database insert trigger already locks the original row `FOR UPDATE` in the same statement; it is the natural place for the check | EVIDENCE E3 |
| F3 | VERIFIED (source) | `booking_payments.updated_at` exists and is set by the database on every update (touch trigger, and `now()` in the 010 guard when a row is voided or corrected) | EVIDENCE E4 |
| F4 | VERIFIED (source) | `bookings.updated_at` is set by a database trigger on every update; `events` and `promoters` have no `updated_at` column | EVIDENCE E6 |
| F5 | VERIFIED (source) | `booking_payments.id` is chosen by the client (`operationId`) and is the idempotency key of payment creation; `bookings.id` has a database default and `createBooking` does not send one, but the table-level `INSERT` grant and the `booking_access` policy do not restrict `id` | EVIDENCE E7 |
| F6 | REPORTED (Alberto's review of `a9d550c5`, not re-run here) | The two-tab sequence above produced Paid EUR 0 | Handoff package (not in the repository) |
| A1 | ASSUMPTION | Migration 014 is not applied on staging, or receipts are off there; either way the defect holds (section 3) | Alberto's readback of the staging target |
| U1 | UNKNOWN | Whether the staging database has the 010 triggers and the `booking_payments_updated_at` trigger exactly as in the repository files | Owner: Alberto. Read-only catalog readback on staging before the migration is prepared for it |
| U2 | UNKNOWN | Real-browser two-tab run on current staging | Not run for this request; part of the retest (section 8) |

## 5. Options for "check and correct" in one operation

All three need a migration on `booking_payments`; none changes RLS, policies, roles, membership, tenancy or Auth.

### Option A: version token carried by the correction (recommended)

- **Mechanism.** The editor keeps the original's `updated_at` when **Correct** is opened and sends it with the correction. A new nullable column `booking_payments.replaces_version timestamptz` stores it on the replacement. The existing `BEFORE INSERT` trigger, which already holds the original `FOR UPDATE`, compares it with the original's `updated_at`; if they differ, or if a correction carries no token, it raises a new SQLSTATE (proposed `BB060`, unused today) and nothing is written. Same statement, same lock.
- **Action input.** `createBookingPayment(bookingId, input, operationId, replacesPaymentId?, expectedVersion?)`: `expectedVersion` required with `replacesPaymentId`, refused without it. `BB060` maps to a fixed conflict message; the replay path (`booking-payments.ts:117-128`) also compares `replaces_version`, so a retry after a lost response is still adopted only when identical.
- **DTO.** `PAYMENT_COLUMNS` and `BookingPayment` gain `updated_at` (a database timestamp, no personal data). The draft gains `replacesVersion`; a stored draft without it (from before the change) is shown as a conflict, not sent.
- **Schema.** One column, one CHECK (`replaces_version IS NULL OR replaces_payment_id IS NOT NULL`), the insert trigger function replaced. No backfill: existing corrections keep null. No grant change (the table-level `INSERT` grant to `authenticated` covers the column).
- **Migration.** Yes, reserved (a trigger that changes which writes are accepted). Rollback: restore the 010 function and drop the column; no history is lost because the column only records tokens.
- **Failure modes.** (1) Old app after the migration: its corrections carry no token and are refused with the conflict message (fail closed; see decision 3). (2) Token precision: PostgREST returns `timestamptz` with microseconds and the comparison is exact; two different transactions writing the same row within the same microsecond would give the same token (theoretical; decision 2 offers an integer counter instead). (3) A receipt uploaded or voided in between does not change the payment row and is not a conflict; receipts are off in this release and their own follow rule (`014:156-172`) is unchanged.
- **What the user sees.** Note-only correction after the payment was paid elsewhere: nothing saved, the draft stays open with its note, and a message such as "This payment changed after you opened the correction (for example, it was marked as paid). Nothing was saved. Your draft is kept: review the current payment, then save again." Wording, and how the draft is rebased on the current payment, are Simone's call (Alberto, 2026-12-09).

### Option B: one database function that checks and corrects

- **Mechanism.** A new `SECURITY INVOKER` function, e.g. `backbeat_correct_booking_payment(p_original_id, p_expected_version, p_operation_id, p_kind, p_amount_minor, p_due_on, p_paid_on, p_note)`, locks the original, compares the version, inserts the replacement and returns its id, in one call. The action calls `supabase.rpc(...)` instead of `.insert(...)`.
- **Action input / DTO.** As option A for the token; the action's insert path for corrections is replaced by the call; new payments keep the insert.
- **Schema / grants.** New function plus `GRANT EXECUTE ... TO authenticated`, which is a new member entry point (reserved). RLS still applies because the function is invoker. No new column needed (the token is a parameter).
- **Migration.** Yes, reserved (function and grant).
- **Failure modes.** Validation duplicated between Zod and SQL parameters; PostgREST schema reload needed after apply; the function signature becomes a contract that every later field change must follow; the generalization to BF02, EVENT-01 and PROMOTER-01 means one function per write, which moves ordinary writes from table access to RPC (a new cross-layer pattern, `architecture-decisions.md:28`).
- **What the user sees.** Same as A.

### Option C: carry the paid state forward on the server, no token

- **Mechanism.** The insert trigger compares only the paid date: when the original has a paid date and the replacement has none, either C1 copies the original's paid date into the replacement, or C2 refuses with a conflict.
- **Action input / DTO.** None for C1 except the error mapping; C2 adds the conflict message. No token, no new column.
- **Schema.** Trigger function replaced only. Migration yes, reserved.
- **Failure modes.** Covers the paid date and nothing else, so it does not implement rule A ("data changed in the meantime") and gives nothing to reuse for BF02, EVENT-01 or PROMOTER-01. C1 overrides a value the user sent and cannot tell "the payment was paid meanwhile" from "I am correcting a paid payment back to unpaid" (today a correction may clear the paid date of the replacement; `booking-payments.ts:25` tells users to do so in one receipt case). C1 with 014 applied: the copied date triggers the receipt gate (`014:129-153`), which refuses the correction unless the original has a stored receipt. C2 forbids every correction from paid to unpaid, including deliberate ones.
- **What the user sees.** C1: "Payment corrected." and the deposit stays paid with the date set in the other tab, even if the user had cleared it on purpose. C2: a conflict whenever the replacement drops a paid date.

### Rejected without an option row

- Read the original in the action, then insert: two operations; the other tab can still write in between. Fails the 2026-12-09 constraint.
- Send only changed fields: Alberto already ruled it insufficient when two people touch the same value; a correction is a full new row anyway.

## 6. Recommendation: option A, with the token as the common rule

Option A meets both constraints with the smallest change: the check runs inside the statement that writes, under the lock the trigger already takes; a note-only correction of a payment that was paid elsewhere is refused instead of dropping EUR 150; deliberate corrections (including to unpaid) still work when nobody else changed the payment. It adds one column and keeps the app on table writes.

The same rule extends without a new pattern: **every edit sends the version it was loaded at, and the database write applies only if the version is unchanged, in the same statement; zero rows means re-read and report "changed elsewhere" (or "not found"), never write.** This is the compare-and-set already used by `updateBookingStatus` (`.eq("status", expectedStatus)`, `lib/actions/bookings.ts:283-287`, with `BOOKING_CHANGED_ELSEWHERE` at `:315`).

- **BF02** (an amount-only change can redenominate a fixed commission): `updateBooking` adds `.eq("updated_at", expectedVersion)`; `bookings.updated_at` is already set by a trigger (`migrations/001_development_schema.sql:165-177`). No migration. It supersedes the narrower `expected_fee_currency` check (`bookings.ts:458-468`).
- **EVENT-01 / PROMOTER-01**: `updateEvent` and `updatePromoter` add the same condition; `events` and `promoters` first need `updated_at` plus the existing touch trigger (one migration, reserved because a trigger is added; no RLS change).
- **BOOK-CRE-01** (retry must find the same booking): no version applies to a create; the idempotency key is the row id, exactly as payments do it. The booking UUID can be reused: the client generates it once per draft, `createBooking` inserts it as `id`, and on `23505` reads that id in the current workspace and adopts it only if the stored fields equal the draft (otherwise "Unable to confirm"). No new column is needed (F5). Residual: a `23505` on an id that exists in another workspace returns "Unable to confirm" without revealing anything else; with random v4 UUIDs this is not reachable in practice.

Not an approval. BF02, EVENT-01, PROMOTER-01 and BOOK-CRE-01 are named here so the mechanism is chosen once; their implementation is decision 4 and 5.

## 7. Impact, rollout and rollback (option A)

- Files: `lib/actions/booking-payments.ts` (correction input, error mapping, replay comparison), `lib/booking-finance.ts` (DTO type), `app/dashboard/bookings/[id]/booking-payments.tsx` (draft token, conflict state), `lib/payment-draft-storage.ts` consumers (stored draft shape), one new migration `015_booking_payment_correction_version.sql` with guard, target marker and rollback file under `ops/supabase/booking-finance/`, unit and component tests, and SQL tests for the trigger.
- Data: no existing row is rewritten. Totals, history, currency rules, receipts and the 010 no-delete rule are unchanged.
- Tenancy, Auth, roles, membership, RLS, grants, secrets, dependencies: no change.
- Order: Alberto applies the migration on staging; then the app PR is merged. Between the two, the old app's corrections are refused (decision 3 a) or accepted as today (decision 3 b). Production only with a release Alberto authorizes.
- Rollback: revert the app commit; Alberto runs the rollback file (restores the 010 trigger function, drops the CHECK and column). Corrections written with a token stay valid rows.

## 8. Acceptance and retest

| Check | Observable outcome | Test or readback | Environment/authority required |
|---|---|---|---|
| AC1 (handoff retest) | Two tabs as in section 3: after the note-only correction, **either** the deposit is still paid with the date set in tab 2 and Paid is EUR 150, **or** the correction reports a conflict and writes nothing (no new row, original not corrected, Paid EUR 150). With option A the second outcome is expected | Real browser on staging, synthetic booking | Staging, after Alberto's apply and the merge |
| AC2 | Same sequence without tab 2: the note-only correction succeeds, the deposit stays unpaid, history shows original corrected | SQL test on the trigger plus component test | Local |
| AC3 | A deliberate correction of a paid payment to unpaid, with no change elsewhere, still succeeds | SQL test | Local |
| AC4 | A correction without a token, or with a stale token, raises `BB060`; no row inserted, original unchanged | SQL test | Local |
| AC5 | A retry of a committed correction after a lost response is adopted (same `operationId`, same token); a retry with an edited draft is "Unable to confirm" | Unit test on the action | Local |
| AC6 | The conflict keeps the draft (note text still in the form) and shows the message Simone chooses | Component test | Local |
| AC7 | Void, mark as paid today, new payment: unchanged | Existing tests stay green | Local |

## 9. Explicit questions for Alberto

1. Mechanism for BF01: **A** (version token on the correction, checked by the insert trigger), **B** (database function that checks and corrects), **C1** (trigger carries the paid date forward), or **C2** (trigger refuses a correction that drops a paid date)?
2. Version token (A or B): **a** the database-maintained `updated_at`, or **b** a new integer `row_version` column incremented by a trigger?
3. A correction without a token after the migration: **a** refused from the start (fail closed; the old app cannot correct until the new app is live), or **b** accepted as today until a second migration makes the token mandatory?
4. Same rule for the other rule-A findings: **a** yes, as one follow-up request revision with exact migration bytes for `updated_at` on `events` and `promoters` (BF02 needs none), **b** yes, implement BF02 now without a migration and the rest later, or **c** no, decide each finding separately?
5. BOOK-CRE-01 retry: **a** reuse the booking UUID as the idempotency key (client-generated once per draft, no new column), **b** a dedicated idempotency-key column, or **c** decide later?
6. Next step: **a** authorize a bounded implementation of the chosen option on a branch from `staging` (migration file for you to apply on staging, app change, tests, PR with normal Quality and Codex review), or **b** first a new revision of this request with the exact migration bytes for review?

## 10. Work state and package

Paused: BF01 (all of it); BF02, EVENT-01 (promoter and event editors), PROMOTER-01 and BOOK-CRE-01 pending decisions 4 and 5.
Independent authorized work: other handoff rows already in review or merged; PR #86 (open, not touched here).
Actions already performed: read-only source analysis and this package. No code, test, migration or SQL file changed; no hosted database read or written.
Unrun checks: real-browser two-tab run on current staging; any hosted readback (U1); SQL suites.
Attachments: `EVIDENCE.md`, `package.json`.
Delivery status: this folder is in a pull request to `staging` on GitHub, readable by Alberto; the ZIP is attached in Simone's chat.
