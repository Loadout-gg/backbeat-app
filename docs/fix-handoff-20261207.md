# Fix handoff of 7 December 2026: status

Source: the fix handoff package Alberto sent on Telegram on 2026-12-07 (22:10), written against the reviewed production release `a9d550c5` (`a9d550c5e91967bd4031e5a7c6a9815002f25bd6`). The package is not in the repository. IDs, priorities and titles are the handoff's own.

For a retest the handoff asks for the candidate PR or commit, the IDs covered and any intentionally unchanged behavior. This file records that per ID. A row with no status has no candidate recorded here yet; it does not mean the finding was re-verified. Reserved decisions (financial history, concurrent changes, dates, Auth/membership) stay with Alberto.

| ID | Priority | Finding | Status |
|---|---|---|---|
| BF01 | P1 | A note-only correction can remove a paid deposit from the total |  |
| BF02 | P1 | An amount-only change can redenominate a fixed commission |  |
| EVENT-01 | P1 | A title edit can reverse rescheduling or cancellation |  |
| UI-CONTRAST | P1 | The dark-theme email error is hard to read |  |
| BOOK-DATE-03 | P1 | New booking confirms a partially entered duration as empty |  |
| UI-LOGIN | P2 | The visible login title is not a navigable heading |  |
| UX-FOCUS | P2 | Escape loses the confirmation link’s keyboard position |  |
| UI-AUTOFILL | P3 | Three public form fields lack autocomplete hints |  |
| DATE-01 | P2 | Extra year keystrokes can turn 2026 into 2612 |  |
| BOOK-PAY-04 | P2 | “Mark as paid today” can send yesterday |  |
| BOOK-CRE-01 | P2 | Retrying an uncertain create can duplicate a record |  |
| BOOK-STATE-07 | P2 | A completed booking can be moved to tomorrow in the UTC calendar |  |
| BF04 | P2 | The saved fee and the commission form use different amounts |  |
| AGENDA-01 | P2 | An early event follows a late booking |  |
| DASH-01 | P2 | Six past events can hide tomorrow’s event | In review: PR #82 (Overdue and Upcoming blocks; KPI count and reads unchanged) |
| R07 | P2 | “Booking saved.” does not include a new hotel draft |  |
| TRAVEL-02 | P2 | A travel draft can suppress booking-save feedback |  |
| TIME-01 | P3 | A 25-hour duration displays as blank |  |
| PROMOTER-01 | P2 | Editing the name can restore the old phone number |  |
| ROSTER-02 | P2 | The artist wizard accepts edits after submission |  |
| ROSTER-03 | P2 | A hidden assignee filter can empty the artist list |  |
| PROM-SEARCH | P3 | Digits in a name match an unrelated phone number |  |
| ROSTER-04 | P3 | An unchanged artist is announced as updated |  |
| WORKSPACE-01 | P2 | A configured user can be sent back to workspace setup |  |
| WORKSPACE-02 | P2 | The submitted workspace name can still be edited on screen |  |
| SHELL-01 | P2 | A rejected sign-out has no distinct outcome |  |
| BOOK-READ-08 | P2 | An unavailable booking or artist read can look like a missing record |  |
| TRAVEL-03 | P2 | Transport and date-of-birth inputs can disagree with refreshed data |  |
| TRAVEL-01 | P3 | A notes-only stay edit can truncate stored seconds |  |
| TRAVEL-DOC-01 | P3 | Restore copy overstates how long a record is recoverable |  |
| TRAVEL-DOC-04 | P3 | The document notice promises an audit of every view |  |
| BOOK-RCPT-05 | Pre-activation | No recovery for an uploaded receipt after a finalization error |  |
| BOOK-RCPT-10 | Pre-activation | Switching tabs drops a pending receipt-void reason |  |
| TRAVEL-DOC-02 | Pre-activation | Scan recovery starts a new upload |  |
| TRAVEL-DOC-03 | Pre-activation | Download remains available for a known-missing scan |  |
| UX-ORIENT | UX observation | The public copy does not explain entry to an existing agency |  |
| UI-BORDER | UX observation | The resting field border blends into the dark card |  |
| UX-VIEW | UX observation | Recovery links start below the fold on short viewports |  |
