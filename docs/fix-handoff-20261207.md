# Fix handoff of 7 December 2026: status

Source: Alberto's fix handoff for Simone (Telegram 2026-12-07 22:10, "fix these before anything else"), reviewed production release `a9d550c5` (PR #80). The package is not in the repository. Simone owns implementation; Alberto's side retests each ID on the returned commit. This file tracks the IDs covered by PRs to `staging`; it is not a retest result.

| ID | Priority | Handoff retest criterion (summary) | PR | Status | What changed |
|---|---|---|---|---|---|
| BF04 | P2 | Untouched amount follows the saved 150 and accepts 125; a real local draft is preserved and identified | #83 | Fixed, awaiting retest | The untouched fee field follows a same-currency saved fee; an edited fee is kept and a notice names the new saved fee. No action or validation change. |
| R07 | P2 | Hotel present after reopening, or the UI identifies the unsaved draft and how to save it | #83 | Fixed, awaiting retest | After Update booking, the status names each open travel-leg or accommodation form, its tab and its own Add/Save button. The draft is not saved by Update booking (separate action). |
| TIME-01 | P3 | 25-hour duration readable, survives an unrelated edit and reload; keep "(next day)" | #83 | Fixed, awaiting retest | A stored duration of 24 h or more shows and edits as `hh:mm` text; an unrelated save does not resend it. "(next day)" unchanged. |
| TRAVEL-03 | P2 | Untouched field follows the new read without writing; draft preserved; uncertain response not called confirmed | #83 | Fixed, awaiting retest | Transport to the city and date of birth follow a re-read when untouched; date of birth locks while saving; a failed or unconfirmed transport save shows the latest read with its error. |
| TRAVEL-02 | P2 | A travel draft does not hide an independent booking save outcome; a later real booking change is not marked saved | #83 | Fixed, awaiting retest | Change events from the Travel and Accommodation panels no longer reset the Update booking indicator; booking fields still do. |
| TRAVEL-01 | P3 | Read back 06:45:30 after a notes-only edit; changing or clearing the time still works | #83 | Fixed, awaiting retest | Stay times with non-zero seconds are edited with seconds (as travel legs), so the untouched value is sent unchanged. |

Known limits (#83): a time control holds at most 23:59, so durations of 24 h or more use `hh:mm` text; an untouched row editor can still be replaced by another row's (nothing to lose). Payment drafts on the Financial tab still reset the Update booking indicator (not in the handoff).

Keep working (checked by existing tests, not changed): DATA-01, BF05, BF08, "(next day)" label, formatted phone search (R06).

Other handoff IDs are not covered by #83. See [review status](review-20261204.md) for the earlier IDs and the ones that need Alberto's decision.
