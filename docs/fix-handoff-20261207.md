# Fix handoff of 7 December 2026: status

Source: the fix handoff package Alberto sent on Telegram on 2026-12-07 (22:10), written against the reviewed production release `a9d550c5` (`a9d550c5e91967bd4031e5a7c6a9815002f25bd6`). The package is not in the repository. IDs, priorities and titles are the handoff's own.

For a retest the handoff asks for the candidate PR or commit, the IDs covered and any intentionally unchanged behavior. This file records that per ID. A row with no status has no candidate recorded here yet; it does not mean the finding was re-verified. Reserved decisions (financial history, concurrent changes, dates, Auth/membership) stay with Alberto.

| ID | Priority | Finding | Status |
|---|---|---|---|
| BF01 | P1 | A note-only correction can remove a paid deposit from the total | ARCH request: PR #88, awaiting Alberto |
| BF02 | P1 | An amount-only change can redenominate a fixed commission | Waiting for the BF01 decision (PR #88) |
| EVENT-01 | P1 | A title edit can reverse rescheduling or cancellation | Waiting for the BF01 decision (PR #88) |
| UI-CONTRAST | P1 | The dark-theme email error is hard to read | Merged into staging (#85), awaiting Alberto's retest (sign-up field and form errors use `text-destructive-foreground`: 5.18:1 dark, 4.76:1 light on page and card; field association and focus on Email unchanged; `--destructive` token not changed) |
| BOOK-DATE-03 | P1 | New booking confirms a partially entered duration as empty | Merged into staging (#85), awaiting Alberto's retest (a partly typed date, start time or duration names its field and blocks the save; empty on purpose still saves; editor Doors open/close keep the last complete value across a tab switch, so it is not saved as cleared) |
| UI-LOGIN | P2 | The visible login title is not a navigable heading | Merged into staging (#85), awaiting Alberto's retest (login page is a `main` region with an `h1` "Welcome back"; tab order Email, Password, Login, Sign up; `CardTitle` unchanged) |
| UX-FOCUS | P2 | Escape loses the confirmation link’s keyboard position | Merged into staging (#85), awaiting Alberto's retest (Escape or Close returns to sign-up with focus on Continue confirmation, scrolled into view, without a scroll reset; desktop and browser Back not checked in a real browser) |
| UI-AUTOFILL | P3 | Three public form fields lack autocomplete hints | Merged into staging (#85), awaiting Alberto's retest (login Email `username`, login Password `current-password`, sign-up Email `email`) |
| DATE-01 | P2 | Extra year keystrokes can turn 2026 into 2612 | Merged into staging (#89), awaiting Alberto's retest (operational dates accepted only from 2000 to 2100, document dates from 1900 to 2100, on the client and in every server action that writes them; `2612-12-14` and `0026-12-14` are not saved, the field and range are named and the draft stays; empty optional and past in-range dates unchanged; past-date warning kept; no migration or change to stored rows; option B + D2, Alberto 2026-12-09) |
| BOOK-PAY-04 | P2 | “Mark as paid today” can send yesterday | Merged into staging (#87), awaiting Alberto's retest (the server computes today at the click in `BACKBEAT_CALENDAR_TIME_ZONE`, UTC when unset; the client sends no date; the write applies only while the payment is unpaid, so a repeat keeps the recorded date; an explicitly chosen past paid date still uses the existing update path) |
| BOOK-CRE-01 | P2 | Retrying an uncertain create can duplicate a record | Waiting for the BF01 decision (PR #88) |
| BOOK-STATE-07 | P2 | A completed booking can be moved to tomorrow in the UTC calendar | Merged into staging (#87), awaiting Alberto's retest (Update booking refuses a date after today in the configured calendar, UTC when unset, for a completed booking, the same day the completion guard uses; past dates, note-only edits and future dates of non-completed bookings unchanged; status never changes; no database or trigger change) |
| BF04 | P2 | The saved fee and the commission form use different amounts || Merged into staging (#83), awaiting Alberto's retest (untouched fee follows a same-currency saved fee; an edited fee is kept and a notice names the new saved fee) |
| AGENDA-01 | P2 | An early event follows a late booking | Merged into staging (#84), awaiting Alberto's retest (event start time in the list read; a 09:00 event shows its time and precedes a 20:00 booking; an untimed event shows no time and follows the timed entries) |
| DASH-01 | P2 | Six past events can hide tomorrow’s event | Merged into staging (#82), awaiting Alberto's retest (Overdue and Upcoming blocks; KPI count and reads unchanged) |
| R07 | P2 | “Booking saved.” does not include a new hotel draft || Merged into staging (#83), awaiting Alberto's retest (after Update booking, each open travel-leg or accommodation form is named with its tab and its own Add/Save button; Update booking does not save it) |
| TRAVEL-02 | P2 | A travel draft can suppress booking-save feedback || Merged into staging (#83), awaiting Alberto's retest (Travel and Accommodation drafts no longer hide or clear the Update booking outcome; a booking field changed during the save still blocks "Booking saved.") |
| TIME-01 | P3 | A 25-hour duration displays as blank || Merged into staging (#83), awaiting Alberto's retest (24 h or more shows and edits as `hh:mm` text; an unrelated save does not resend it; "(next day)" unchanged). Known-limit follow-up in review: PR #90 (visible `hh:mm` hint; a refused value names Duration) |
| PROMOTER-01 | P2 | Editing the name can restore the old phone number | Waiting for the BF01 decision (PR #88) |
| ROSTER-02 | P2 | The artist wizard accepts edits after submission | Merged into staging (#84), awaiting Alberto's retest (Add/Edit artist fields and Close are locked while saving; a failure unlocks with the draft kept) |
| ROSTER-03 | P2 | A hidden assignee filter can empty the artist list | Merged into staging (#84), awaiting Alberto's retest (without team data the stored filter is ignored, so the list shows every artist matching the search; the choice returns with the controls) |
| PROM-SEARCH | P3 | Digits in a name match an unrelated phone number | Merged into staging (#84), awaiting Alberto's retest (only phone-shaped words match phone digits: "Nothing2026" no longer finds Nord; names and "(055)3202600" still match) |
| ROSTER-04 | P3 | An unchanged artist is announced as updated | Merged into staging (#84), awaiting Alberto's retest (nothing changed: no write, no success dialog, no `?updated=1`; a real change is confirmed as before) |
| WORKSPACE-01 | P2 | A configured user can be sent back to workspace setup | In review: PR #86 (a failed onboarding-status read shows Retry, never "Create your workspace"; once the read recovers Retry opens the existing workspace; no row or `completed = false` is first-time setup as before; proxy routing and the onboarding page only, permissions, membership and RLS unchanged) |
| WORKSPACE-02 | P2 | The submitted workspace name can still be edited on screen | Merged into staging (#84), awaiting Alberto's retest (Full name and Workspace name locked while pending; draft kept after a failure; a changed name before a retry is flagged as not renaming an already-created workspace) |
| SHELL-01 | P2 | A rejected sign-out has no distinct outcome | In review: PR #86 (a returned or thrown sign-out failure shows "Unable to sign out. Please try again." with Try again, on the same page, no navigation to login; "Signing out…" while in flight, Sign out disabled; only a confirmed sign-out reaches login. Payment drafts (Simone, 2026-12-09) are kept while the request is pending and after a failed one; a confirmed sign-out clears them before navigating to login) |
| BOOK-READ-08 | P2 | An unavailable booking or artist read can look like a missing record | In review: PR #86 (`getArtist`/`getBooking` reject a provider error with fixed copy, like `getEvent`/`getPromoter`; booking detail, artist profile and Edit artist show "… unavailable" with Retry on the same ID; "not found" only when no row is returned, and a row of another workspace or hidden by RLS gives exactly that same result; no writes) |
| TRAVEL-03 | P2 | Transport and date-of-birth inputs can disagree with refreshed data || Merged into staging (#83), awaiting Alberto's retest (transport and date of birth follow a re-read when untouched; date of birth locks while saving; a failed or unconfirmed transport save shows the latest read) |
| TRAVEL-01 | P3 | A notes-only stay edit can truncate stored seconds || Merged into staging (#83), awaiting Alberto's retest (stay times with non-zero seconds are edited with seconds, as travel legs, so a notes-only edit sends 06:45:30) |
| TRAVEL-DOC-01 | P3 | Restore copy overstates how long a record is recoverable | Merged into staging (#84), awaiting Alberto's retest (copy names each document's own restore deadline and that Restore needs the relationship resumed) |
| TRAVEL-DOC-04 | P3 | The document notice promises an audit of every view | Merged into staging (#84), awaiting Alberto's retest (notice lists the recorded actions; viewing and file saving are stated as not recorded) |
| BOOK-RCPT-05 | Pre-activation | No recovery for an uploaded receipt after a finalization error |  |
| BOOK-RCPT-10 | Pre-activation | Switching tabs drops a pending receipt-void reason |  |
| TRAVEL-DOC-02 | Pre-activation | Scan recovery starts a new upload |  |
| TRAVEL-DOC-03 | Pre-activation | Download remains available for a known-missing scan |  |
| UX-ORIENT | UX observation | The public copy does not explain entry to an existing agency | BACKLOG F40, low: question for usability testing, not a mandatory fix |
| UI-BORDER | UX observation | The resting field border blends into the dark card | BACKLOG F41, low: question for usability testing, not a mandatory fix |
| UX-VIEW | UX observation | Recovery links start below the fold on short viewports | BACKLOG F42, low: question for usability testing, not a mandatory fix |

## PR #83 notes (merged into staging as `8f8fe93`)

Client/component layer only: no action, read, DTO, validation acceptance, null/omission, date or money policy, schema or SQL change. Every fix test was confirmed to fail without its fix (details in the PR).

Earlier review items also in #83 (not rows of this handoff): BF03 (restore the saved fee currency after a payment locks it; the offered currency is the latest read), R08 (Edit on another leg, stay or document is refused while the open editor has an edited draft), J03 (Create event stays locked after success until navigation), J04 (cancel confirmation no longer promises reopening from a stale no-event read), and the stale status notice. Status per finding: [review status](review-20261204.md).

Intentionally unchanged / known limits (#83): an untouched row editor can still be replaced by another row's (nothing to lose); a time control holds at most 23:59, so durations of 24 h or more use `hh:mm` text; R07 identifies the open draft, it does not save it with Update booking; payment drafts on the Financial tab still reset the Update booking indicator (not in the handoff; BACKLOG F36, in review: PR #90).

Keep working (checked by existing tests, not changed by #83): DATA-01, BF05, BF08, "(next day)" label, formatted phone search (R06).

## PR #86 notes (handoff batch 5, 2026-12-09)

Alberto approved BOOK-READ-08, R09 (option A), WORKSPACE-01 and SHELL-01 on Telegram (2026-12-08 12:20) and reviews what each function returns on error. R09 is a [review finding](review-20261204.md), not a row of this handoff. No migration, SQL, RLS, Auth/session handling beyond sign-out feedback, DTO field, dependency or new feature. Each fix test was confirmed to fail with only that fix reverted (details in the PR).

### Error contract for Alberto's review

| Read | Success | Absent | Inaccessible (other workspace, hidden by RLS) | Provider error |
|---|---|---|---|---|
| `getArtist(id)` | `Artist` | `null` (also a malformed ID, without a request) | `null`, the same answer as absent: the query is scoped to the selected workspace and RLS returns no row | rejects `Error("Unable to load the artist.")`; only the SQLSTATE is logged |
| `getBooking(id)` | `BookingWithArtist` | `null` (also a malformed ID or no session, without a query) | `null`, the same answer as absent | rejects `Error("Unable to load the booking.")`; only the SQLSTATE is logged |
| `getBookingTravel(id)`, legs | `legs: TravelLeg[]` (complete, `[]` = none) | `[]` | `[]` (rows scoped to the selected workspace and booking) | `legs: "unavailable"`; stays and transport still returned |
| `getBookingTravel(id)`, stays | `stays: BookingStay[]` (complete, `[]` = none) | `[]` | `[]` | `stays: "unavailable"`; legs and transport still returned |
| `getBookingTravel(id)`, transport to the city | `transportToCity: value` or `null` (not set) | booking row missing: `"unavailable"` | `"unavailable"` (no booking row returned) | `"unavailable"`; legs and stays still returned |
| `getBookingTravel(id)`, whole request | | | | rejects only when it cannot be scoped: `"Invalid booking ID"`, `"Not authenticated"`; the page then shows each part unavailable |
| Onboarding status (proxy, `onboarding_status` `.single()`) | completed with a selected workspace: workspace routes, `/onboarding` → `/dashboard` | no row (`PGRST116`) or `completed = false`: first-time setup, as before | own row only (RLS) | page requests (GET) → `/onboarding?status=unavailable`, which shows only "We could not check your workspace. Please try again." and Retry; server-action POSTs and public routes pass through; Retry is a new request, so a recovered read opens `/dashboard` (marker dropped) |
| `signOut()` | returns `{ success: true }`; the header then clears payment drafts and navigates to `/auth/login` | n/a | n/a | provider error: returns `{ success: false, error: "Unable to sign out. Please try again." }`, no redirect; thrown failure: rejects, no redirect. The header shows the error with Try again on the same page |

Unchanged on purpose: `getCurrentUser` and `getCurrentWorkspaceId` (its own `redirect("/onboarding")` on a failed read now lands on the proxy, which marks a still-failing read); the travel sheet read (`getBookingTravelSheet`) still rejects as a whole; `getEvent`/`getPromoter` unchanged.

## PR #90 notes (in review)

`fix/known-limits-f36-time01`, client/component only. F36: typing in a payment draft no longer hides or clears the Update booking outcome; an open payment form is named in the R07 status; a booking field changed during the save still blocks "Booking saved.". TIME-01 known limit: a 24 h+ duration shows a visible `hh:mm` hint and a refused value names Duration; the text field itself is unchanged. R08 (row editor replacement in the travel panels) waits for #86.
