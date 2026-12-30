# Decision record: ARCH-20261221-booking-sale-fields / r02 (answers to §8, slice 1 rollback, independence from 016)

Status: R02_SPECIFICATION_APPROVED_BY_ALBERTO, with the points below; MIGRATION_BYTES_APPLY_AND_ACTIVATION_RESERVED_ALBERTO. Implementation, migration bytes, apply and release are NOT approved here.

Request: [ARCH-20261221-booking-sale-fields r02](../requests/ARCH-20261221-booking-sale-fields/r02/REQUEST.md) at `39bceccf59b01be2960de6e35da1647f013b5faa`, merged into staging with PR #98 (`36955609d42ddeb8e91ad572b4ae30a8d7759bcf`, 2026-12-30), manifest SHA-256 `0880b2495481085047c75521f1c4dca0b4a8bc6bc5fc9972d4adcb9c704c6073`. The request stays as delivered: its status line and its §8 still read as open, and this record answers them. No r03 is needed.

Decision owner: Alberto (`DerekLoadout`). Source: he approved these answers on 2026-12-30 in the working session with his own agent, which wrote this record on his instruction and from his account. The same answers go to Simone on Telegram.

## Answers

| Point of r02 | Answer |
|---|---|
| QA10 (D2, A3) | Yes. Each per-payee total counts every current payment with that payee, paid or not; voided and corrected payments never count. The label must read as payments recorded, not as money already received. Whether to show also how much of each total is already paid: Simone decides. |
| Slice 1 rollback (§0.3, D15) | Yes: the app only. The columns and the slice 1 guard stay. With the 015 guard back, a written method or payee could be changed again, also on a voided or corrected payment and without moving `updated_at`. |
| 015 rollback after slice 1 (§0.3, D15) | An order note does not stop a file run by mistake. `ops/supabase/booking-finance/015-rollback.sql` now refuses with `PAYMENT_CORRECTION_015_FUNCTIONS_NOT_015`, under the table lock and before any change, unless both installed functions are exactly 015's. Done together with this record: slice 1 has nothing to add there. |
| 016 (D15, F16) | Slice 1 applies with `016` absent or present; this replaces "016 absent" in D15. Its guard checks only what it depends on: `booking_payments` with its triggers and the two 015 functions. Its SQL is tested in both shapes. `016` changes only `events` and `promoters` and replaces no function. |
| QA11 (D11) | A product choice: Simone decides. No architecture objection: the app writes the title (`bookingEventTitle`), with no migration. One limit: the titles of existing events are not rewritten. |
| QA12 (§5.1) | Yes, all five: event name, nearest airport, distance airport → venue, videomaker, photographer. The promoter provides them or has to arrange them. The "never shown" column of §5.1 is unchanged. The portal itself still needs its own approval. |

## Rule for slice 1: filling an empty value

r02 (F18, E35) takes "Mark as paid today" as the pattern for filling an empty method or payee once. When no row changes because a colleague already set the date, `markBookingPaymentPaidToday` answers success. For method and payee the stored value can differ from the requested one: success is reported only when the two are equal. Otherwise the app says that the payment already has another value, and shows it.

## Not authorized by this decision

Any migration bytes or SQL on a hosted database; starting slice 1 without Simone's decision; the promoter portal; any `main` or production step. Slice 1 keeps its gates: current-head `Quality`, clean Codex review, Alberto's check of the exact bytes and his apply on staging before the merge.

## Change control

Adds to the [r01 record](ARCH-20261221-BOOKING-SALE-FIELDS-R01.md), which stays valid; its section "Open after this decision" is closed here.
