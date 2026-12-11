# Architecture request: ARCH-20261207-date-acceptance / r01 / which calendar dates the app accepts

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (work on the functional review of 4 December 2026)
Task reference: review package `Backbeat-review-e-prove-aab0740a.zip` sent by Alberto on Telegram on 2026-12-06 with "dalla a claude, così mette mano"; findings DATE-01 (P1) and DOC-01 (P2); `docs/BACKLOG.md` F33; Codex review comment on PR #74 (`lib/calendar-date.ts:10`)
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `4e47083bafc167a4cf67f0770a22727c16ced24f`; this branch (`docs/arch-date-acceptance-r01`) adds only this package. File hashes in EVIDENCE.md
Requested authorization: specification decision, plus a bounded application-level implementation (validation schemas and their tests only). No SQL, migration, data rewrite or deployment is requested

## 1. Decision in one sentence

Decide whether the app should refuse calendar dates in implausible years (today a year typed as `26` is saved as year 0026) and, if so, with which bounds; and whether a travel document whose expiry is before its issue date should be refused.

## 2. Why this is an architecture question

`docs/agents/architecture-decisions.md` (line 27) classifies a change to "validation acceptance, null/omission semantics, date/money policy" as a contract decision that must not be chosen silently. Both points change what the server accepts:

- **Year range.** Every date schema is `z.string().date(...)`: any real four-digit-year day from 0001 to 9999 is accepted. The only extra rule is the event schema's refusal of year 0000. A lower or upper bound is a new date policy.
- **Document order.** `docs/travel-documents.md` (line 47) states: "no order rule ties issue date and expiry", and `tests/unit/booking-travel-validation.test.ts` asserts that a document issued 2030 and expiring 2029 is accepted, with the comment "the document's business, not a validation rule here". That contract was set under ARCH-20261127-TRAVEL-DOCUMENTS.

A first version of PR #74 added a 2000 to 2100 range to the schemas; Codex flagged it as an unapproved policy and it was removed. PR #74 now changes no acceptance rule.

## 3. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence reference / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source) | Booking date, hold expiry, event date, travel-leg dates, stay dates, document dates and payment due/paid dates accept any valid four-digit-year day | EVIDENCE E1 to E4 |
| F2 | VERIFIED (source) | Date of birth is the only date with a lower bound: 1900-01-01 in the schema and as a CHECK in migration 009, and "not in the future" in the schema | EVIDENCE E3, E5 |
| F3 | REPORTED (review, not re-run here) | In Chromium, typing `26` in the year of New booking shows `0026`, and the app confirms "Booking saved ... December 14, 26" and writes `0026-12-14`. Reproduced by the review also on New event | EVIDENCE E6 |
| F4 | REPORTED (review, not re-run here) | The same control accepted five and six year digits on screen; the save then answered "Enter a valid booking date" | EVIDENCE E6. Addressed without a policy change by PR #74 (`max` 9999-12-31 on date controls) |
| F5 | VERIFIED (source) | No table has a CHECK on the year of `bookings.date`, `events.date` or the travel, stay and payment date columns | EVIDENCE E5 |
| F6 | VERIFIED (source) | The document order rule is explicitly excluded by a documented contract and by a test | EVIDENCE E7 |
| A1 | ASSUMPTION | No booking, event, hold, leg, stay or payment of the agency legitimately falls before 2000 or after 2100 | Simone's product judgment; see U1 |
| A2 | ASSUMPTION | A passport or identity card relevant today can have been issued before 2000 (long-validity documents) and expires before 2100 | Basis: general knowledge, not measured |
| U1 | UNKNOWN | Whether any stored row on staging or production already has a date outside a proposed range | Owner: Alberto. Smallest probe: a read-only count per table and column on each database. Impact: with option B such a row cannot be saved again from its form until the date is corrected (see section 5) |
| U2 | UNKNOWN | Behaviour of Safari and Firefox date controls for short years | Not tested. The schema bound in option B does not depend on it |

## 4. Options and recommendation

**Year range**

| Option | What changes / stays | Benefit | Tradeoffs and risk | Evidence / unknowns |
|---|---|---|---|---|
| A | Keep acceptance as it is. PR #74 only stops the control at four digits | No contract change, nothing can be blocked | Year `26` keeps creating records in year 0026 (review P1) | F3 |
| B | Application-level bounds in the schemas: operational dates (booking, hold expiry, event, travel leg, stay, payment due/paid) accepted from 2000-01-01 to 2100-12-31; document issue and expiry from 1900-01-01 to 2100-12-31; date of birth unchanged | Closes the P1 where the mistake is made, with a clear message ("Enter a booking date between 2000 and 2100"). No SQL | New policy. A stored row outside the range blocks its own form until corrected: the booking editor validates the date on every save, the event editor always sends the date | A1, A2, U1 |
| C | Option B plus CHECK constraints in a new migration | The database also refuses the value, whatever the client | Needs a migration, a preflight for existing rows and Alberto's apply on each target; more to roll back | U1 becomes a prerequisite |

Recommendation: **B**, with the bounds above. It is the smallest change that stops the P1, it is reversible by reverting one commit, and it leaves the database decision (C) available later. Not an approval.

Rejected alternative: bounds on the control only (`min` attribute). The forms use `noValidate`, so a `min` would mark the field without stopping the save.

**Document order (DOC-01)**

| Option | What changes / stays | Benefit | Tradeoffs and risk |
|---|---|---|---|
| D1 | Keep: no order rule (current contract) | Nothing changes; historical or unusual documents are never blocked | An obvious typo (issued 2030, expires 2029) is saved |
| D2 | Refuse expiry before issue when both dates are present, in create and update | Catches the typo at entry | Reverses a recorded contract; a stored card already in that state must be corrected before it saves again |

No recommendation is made on D1 versus D2: the current rule was a deliberate decision, and the review rates the finding P2.

## 5. Impact and compatibility

Option B:
- Files: `lib/booking-validation.ts` (booking date, hold expiry), `lib/actions/events.ts` (event date, create and update), `lib/booking-travel-validation.ts` (legs, stays, documents), `lib/booking-finance.ts` (payment due and paid dates), one small shared helper, unit tests. Callers are the existing server actions and the forms that pre-validate with the same schemas.
- Data and schema: none changed. No stored value is rewritten.
- Existing rows outside the range (U1): reading is unaffected. Writing: the booking editor calls the date schema on every save, so such a booking could not be saved (even for a note) until its date is corrected; the event editor sends the date on every save, same effect; a payment correction would need a valid date. This is the main compatibility point and the reason for U1.
- Tenancy, Auth, roles, RLS, privacy, secrets, dependencies, build, operations, performance: no change.
- Money: the payment schemas only gain an input check on two date fields; totals, history and currency rules are untouched.

Option C adds: one migration with CHECKs on the listed columns, a preflight that fails if a row violates them, rollback that drops the constraints, and an apply by Alberto per target.

Option D2: `travelDocumentSchema` gains one cross-field rule; `docs/travel-documents.md` line 47 and one unit test change with it. No SQL.

## 6. Rollout, rollback and failure states

Option B: one PR to `staging`, normal `Quality` and Codex review, merge by Simone on Alberto's decision. Rollback: revert the commit; no data to restore. Failure state to expect: a user opens an old record with an out-of-range date and cannot save; the message names the range. If U1 finds such rows, correct them first or widen the bound. Production follows only with a release Alberto authorizes.

Option C: not sequenced here; it would need its own request revision with the preflight result.

## 7. Acceptance and smallest next step

| Check | Contract / observable outcome | Test or readback | Environment/authority required |
|---|---|---|---|
| AC1 | `0026-12-14`, `1999-12-31` and `2101-01-01` are refused for booking date and hold expiry, with the range message; `2026-12-14` is accepted | Unit test on `createBookingSchema` and `updateBookingSchema` | Local |
| AC2 | Same for event date (create and update), leg dates, stay dates, payment due and paid dates | Unit tests on each schema | Local |
| AC3 | Document issue 1985 and expiry 1995 accepted; issue year 0085 refused | Unit test on `travelDocumentSchema` | Local |
| AC4 | Date of birth rules unchanged | Existing unit test stays green | Local |
| AC5 | Typing year `26` in New booking in a real browser does not save | Manual check on staging with synthetic data | Staging, after merge |
| AC6 (only D2) | Expiry before issue refused in create and update; a card with only one of the two dates accepted | Unit test | Local |

Smallest sequence after approval: implement B on a branch from `staging` (the code existed in the first commit of PR #74 and passed 2317 local tests there), PR, review, merge.

## 8. Explicit questions for Alberto

1. Year range: A, B or C? If B or C, are the bounds right: operational dates 2000 to 2100, document dates 1900 to 2100, date of birth unchanged?
2. Existing rows: can you run, or authorize, a read-only count of rows outside the chosen range on staging and production before the change is merged?
3. Document order: D1 (keep) or D2 (refuse expiry before issue)?
4. If B (and D2): is a bounded local implementation plus PR to `staging` authorized on this decision?

## 9. Work state and package

Paused: the year-range part of DATE-01 and all of DOC-01.
Independent authorized work: PR #74 (date controls stop at a four-digit year; a partly typed date is not saved as "no date"), which changes no acceptance rule; the other review findings that are UI or copy only.
Actions already performed: read-only analysis and this package. A range implementation was written, pushed in the first commit of PR #74 (`7dc9b90`) and removed in the second (`438c6c3`) after Codex's comment; nothing was merged or deployed.
Unrun checks: real-browser typing; any hosted read; SQL suites.
Attachments: `EVIDENCE.md`, `package.json`.
Delivery status: this folder is in a pull request to `staging` on GitHub, readable by Alberto; the ZIP is attached in Simone's chat.
