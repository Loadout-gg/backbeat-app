# Rollback of migration 018 (payment method and payee)

Decided by Alberto on 2026-12-30 ([record](../../../docs/agents/decisions/ARCH-20261221-BOOKING-SALE-FIELDS-R02.md)): **the app only**. There is no SQL rollback file, on purpose.

1. Revert the app PR and redeploy. Nothing is run on the database.
2. `method`, `payee`, their CHECKs and the 018 guard stay installed. The previous app never reads or sends the two fields and works unchanged: add, mark as paid, correct and void.
3. Known effect: a correction made with the previous app has an empty method and payee. The original keeps its values in the history, and the correction can be filled once the new app is back.

Do not put the 015 guard back over 018. A written method or payee could then be changed again, also on a voided or corrected payment and without moving `updated_at`.

- `015-rollback.sql` refuses while the 018 guard is installed (`PAYMENT_CORRECTION_015_FUNCTIONS_NOT_015`) and changes nothing. Do not work around the refusal.
- `010-rollback.sql` and `rollback.sql` do not know 018. Do not run them while it is installed.
- Dropping the two columns destroys recorded data. It is a separate destructive operation reserved to Alberto; no file for it exists here.
- If 018 fails while it is being applied, its transaction leaves nothing behind. Fix the cause named by the `PAYMENT_METHOD_PAYEE_018_*` error and run it again.
