# Decision record: ARCH-20261221-booking-sale-fields / r01 (answers QA1–QA9)

Status: SPECIFICATION_APPROVED_BY_ALBERTO_TELEGRAM; MIGRATION_BYTES_APPLY_AND_ACTIVATION_RESERVED_ALBERTO. Implementation, migration bytes, apply, reserved merges and release are NOT approved here.

Request: [ARCH-20261221-booking-sale-fields r01](../requests/ARCH-20261221-booking-sale-fields/r01/REQUEST.md) at `01cfafdd442a1891dd4d46fb32ce60a8a29e405c` (PR #98), manifest SHA-256 `a9d68a7936159b2bac5b1fa0f8fe227453a8ca00b048b9c544386f0da85358bb`. The request stays as delivered. Alberto asked for an r02 with his answers and Simone's: [r02](../requests/ARCH-20261221-booking-sale-fields/r02/REQUEST.md). This record does not approve the text of r02.

Decision owner: Alberto (`DerekLoadout`). Channel: Telegram, 2026-12-23 16:32. Authority for the channel: `AGENTS.md` "Alberto's decisions on Telegram".

How it reached the repository: Simone relayed the answers in the agent's task brief of 2026-12-23. The agent did not see the Telegram message or a screenshot, and the brief is not marked as a verbatim quote. The text below is therefore a record of the relayed answers, not a quotation. If it differs from Alberto's message, his message wins. Recorded by Claude Code on Simone's instruction; a recording is not an approval.

## Relayed answers

| Question | Answer |
|---|---|
| QA1 (D1, D2) | Yes to two columns on `booking_payments`: `method` (`bank_transfer`, `cash`, `other`) and `payee` (`artist`, `agency`), empty on existing payments. A written value never changes: use a correction. Filling an empty value once is allowed, like the paid date, but not on a voided or corrected payment. The D2 totals rule changes, because it breaks with QS2 (fee 1000 + commission 150, the promoter pays 1150 to the agency: D2 would show the artist still owed 1000 and the agency overpaid by 1000): per-payee totals are the sum of the payments recorded with that payee; Promoter total, Paid and Outstanding stay as today. AC3 and the totals stop condition are adapted. `booking_payments` holds only what the promoter pays; the share the agency forwards to the artist is not recorded there, since it would count twice in Paid. Tracking it is a separate request. |
| QA2 (D3) | Columns on `promoters` (A); data copied by the app into `terms` (i). Legal name in a new column; `company_name` unchanged because it may hold the trade name. |
| QA3 (D4) | Company tax data only; no personal fiscal code; `individual` leaves `client_type`; for a sole trader the VAT number is enough. Active members read and edit it like the rest of the promoter. Kept while the promoter exists; a sent contract keeps its copy. Never in portal, CSV or shareable links. |
| QA4 (D5) | E: no document data, not even the check date. |
| QA5 (D13) | A: `start_time` may be empty. Three steps: app that handles empty, then migration, then allowing it to be saved. Rollback removes the last step without restoring NOT NULL. Lists, travel sheet and event conversion already handle empty. Step 1 has two gaps: the editor shows `10:30` when the time is missing (`event-booking-client.tsx` lines 82, 340, 471); the duplicate-submit check in `createBooking` compares `start_time` with `.eq`, which fails on null: use `.is` as for `duration_minutes`. |
| QA6 (D12) | No `agency` value in that vocabulary; a separate cost request when needed, as in QS8. |
| QA7 (D15) | Order 1, 2, 3 with one migration and one PR per slice; `start_time` on its own. 015 is applied and #92 merged, so slice 1 starts from the 015 functions. Migration number = first free when the PR opens. |
| QA8 (portal) | Future portal: the promoter may see payee, method, city, country, ticket price; not withholding, tax note, commission, notes, legal data. With commission included and two payees they see what goes to the agency: accepted. |
| QA9 (U1) | Staging has 011, 012, 015, 017 applied; not 013, 014, 016. |

Simone decides when slice 1 starts. Alberto checks and applies the migration before the app merge.

## Not authorized by this decision

Any migration bytes or SQL; applying anything; starting a slice without Simone's decision; the promoter portal; a request for agency-to-artist forwarding or agency-borne travel costs; merging a slice before its migration is checked and applied; any `main` or production step.

## Simone's product answers (QS1–QS12)

QS1–QS10: 2026-12-21, [PR #98 comment](https://github.com/Loadout-gg/backbeat-app/pull/98#issuecomment-7918028378). QS11 (`client_type` = `company`, `association`, `other`; a sole trader is `company` with the VAT number) and QS12 (withholding yes/no, venue city and country, nearest airport with distance, event name: all confirmed): 2026-12-23, in the task brief. All restated in r02 §0.2. Product decisions under r03 point 3, not Alberto's approval and not an access grant.

## Open after this decision

r02 §8, all for Alberto: QA10 blocks slice 1; QA11 blocks only the event title rule; QA12 blocks only showing five fields in the future portal. None blocks merging the docs PR. Nothing is open for Simone.
