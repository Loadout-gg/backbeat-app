# Payment receipts, agency side: database (migration 014)

Status: **candidate, database slice only**. Migration 014 and the bucket provisioning file are not applied anywhere; no app code uses them. Alberto approves the exact bytes, the staging target and the order, applies 014, and separately provisions the bucket.

Authority: request [ARCH-20261123-promoter-portal r01](https://github.com/Loadout-gg/backbeat-app/pull/56), phase 1, options **D2-A** (private Storage, server-only) and **D3-A** (derived "paid"), approved by Alberto on Telegram on 2026-12-05, point 4 ([record](agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md)): start from the agency-side receipts; keep payment date and history; a payment without a valid receipt goes back into what is due, with the recorded date and the missing receipt both explicit. Product rules: Simone, request R1.1–R1.5 and his answers on #56 of 2026-12-05 (void by master and admin only).

## What 014 adds

| Object | Purpose |
|---|---|
| `booking_payment_receipts` | One row per uploaded file: `pending → stored → voided`. Key, original name, observed type, size, SHA-256, who uploaded, who voided and why. Never deleted |
| Paid gate on `booking_payments` (`BB050`) | A **first** paid date is refused unless the payment has a stored receipt. A payment cannot be created already paid, except as a correction of a payment that has one |
| Correction hand-over | When a payment is corrected (010), its receipts move to the replacement, so a paid payment stays paid |
| `backbeat_receipt_reserve`, `_pending_path`, `_finalize` | Trusted server path, `service_role` only (as the 009 scans): the server verifies the session user, reads the stored bytes itself, then finalizes |
| `backbeat_receipt_void` | Member entry point for an active **master or admin**, reason required |
| `UNIQUE (workspace_id, booking_id, id)` on `booking_payments` | Lets a receipt name its payment and booking consistently |

Bucket (separate file, `ops/supabase/payment-receipts/storage-provision.sql`): private `payment-receipts`, 10 MB per object, PDF / JPEG / PNG / HEIC / WebP, one restrictive policy denying `anon` and `authenticated` everything. No permissive policy.

## "Paid" after 014 (D3-A)

- **Paid** = paid date set **and** at least one stored receipt.
- **Paid date recorded, receipt missing** = paid date set and no stored receipt. Counted as outstanding. This is the state of every payment marked paid before 014, and of a paid payment whose last receipt is voided.
- No existing row is rewritten. 010's rule holds: a set paid date is never changed or cleared.
- The derivation is the app's job (totals and labels): it lands with the app slice. The preflight counts the legacy rows that will show as "receipt missing".

## Access

| Who | Can |
|---|---|
| Active member | Read receipt rows of the workspace. Upload goes through the server |
| Active master or admin | Also void a stored receipt, with a reason |
| Inactive or pending member, other workspace | Nothing |
| Browser session (any role) | No insert, update or delete on the table; no call to reserve or finalize |
| Server (`service_role`) | Reserve, read the pending key, finalize, each for an actor it verified; no direct write to the table |

`uploader_kind` already admits `promoter` for the later portal phase; nothing in 014 lets a promoter do anything.

## Order of rollout (important)

The gate changes how a payment is marked paid. **Apply 014 together with the app version that uploads receipts.** With the previous app, "mark as paid" and "add a payment already paid" answer an error; nothing is lost. So this PR can be merged for review of the bytes, but the apply waits for the app slice.

## Choices made in this candidate, for Alberto's review

1. **Corrections carry receipts**: all receipts (stored and voided) follow the replacement payment. The alternative is to leave them on the corrected row and look through the chain.
2. **A legacy paid payment cannot be corrected and stay paid** until it has a receipt (`BB050`): the user adds the receipt first.
3. **Only the member who reserved a receipt finalizes it.**
4. **No separate audit table**: the row itself keeps uploader, instants, voider and reason, and is never deleted.
5. **Pending reservations that are never finalized stay as rows** with no file or an unvalidated file; no cleanup job is created.

## Retention (explicit; nothing inherited from another feature)

- Receipt rows and files: **no purge path, kept for the life of the workspace**. No duration is proposed here. The request suggested "show date + accounting period" as a point to discuss.
- Workspace removal cascades the rows. **Files in the bucket are not removed by SQL**; they would remain until an operator clears them through the Storage API.
- **Open for Alberto**: a duration; deletion on request; cleanup of files after workspace removal and of abandoned pending uploads.

## Apply, verify, roll back (Alberto only)

```sh
psql ... -f ops/supabase/payment-receipts/preflight.sql
psql ... -c "SET backbeat.payment_receipts_target = 'hosted:hupkygptbvnzrihrlcxv'" -f migrations/014_payment_receipts.sql
psql ... -f ops/supabase/payment-receipts/postflight.sql
psql ... -c "SET backbeat.payment_receipts_storage_target = 'hosted:hupkygptbvnzrihrlcxv'" -f ops/supabase/payment-receipts/storage-provision.sql
```

Rollback (`rollback.sql`) drops the gate and the hand-over trigger, closes the entry points and the member read, and keeps the table and every row: a payment is paid by its date alone again. It never touches Storage.

## Verification

- `tests/sql/payment-receipts.sql` on a throwaway local cluster: target guards; legacy rows untouched; gate on update and insert; browser session and server role limits; non-member, inactive and cross-workspace actors; reserve, finalize (type, size, wrong actor, twice); member read scope; void (role, reason, kept row, kept paid date); corrections with and without receipts; no delete; bucket provisioning against a stand-in catalog; workspace cascade; rollback. Auth and Storage are stubs: not proof of hosted behaviour.
- `tests/unit/payment-receipts-migration.test.ts`: static source contracts.
- **Not verified**: hosted staging; real Storage behaviour (signed upload with the restrictive policy, HEIC content type, `nosniff`); AC2 upload path and the derived totals (no app code yet).
