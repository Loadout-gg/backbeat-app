# Architecture request: ARCH-20261211-settings-area / r02 / workspace settings, phase A

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task ("PR91 Backbeat", 2026-12-19: write r02 of this request on PR #91)
Task reference: Alberto's owner input of 2026-12-18 on r01 (as relayed by Simone in the task brief; the message itself is not in the repository): options 1b, 2a, 3a, 4a, 7a, 8a, 12a proposed; review only the specification and the SQL of phase A; `BACKBEAT_CALENDAR_TIME_ZONE` is not set in either Vercel project, both run on UTC; currency rule (section 2.3); decisions 5, 6, 9, 10, 11 deferred. Simone's product input: on decision 8, prefill for any booking without a fee (consistent with 8a). r01: `../r01/REQUEST.md` (frozen, manifest sha256 `fae34ce235388ff073c092897b9b7d897f224b2468b32b3d05c7a1b6aed91088`). Backlog: `docs/BACKLOG.md` F44 (was F43 in r01; renumbered when `origin/staging` merged because staging's F43 is BF02, #93)
Source baseline: `Loadout-gg/backbeat-app`, `staging`, HEAD `039155ec0607e9ad140b85ad140d177ed94aa66c` (merge of #93), merged without rebase into `docs/arch-settings-area-r01` (r01 head `143b7164da073b881d4f192f3d0a00195c0f9dec`). This branch changes only this package and status notes in `docs/`. File hashes in EVIDENCE.md
Requested authorization: specification and exact candidate SQL of **phase A only** (section 6). No implementation, migration file under `migrations/`, applied SQL, Storage, Auth or Vercel change is requested or performed by this revision

## 1. Decision in one sentence

Approve, or return with changes, the phase A specification (`SPEC-PHASE-A.md`) and the exact candidate SQL (`candidate/workspace_settings.sql`, `candidate/rollback.sql`, with read-only `candidate/preflight.sql` and `candidate/postflight.sql`), and answer the open questions in section 5 that block it, so that a workspace master can set the workspace time zone, date and time formats and default currency.

## 2. Decisions on r01, as recorded

### 2.1 Proposed by Alberto (2026-12-18)

These are recorded as Alberto's proposals for r02, in the words of the r01 option they select. They are the basis of this revision. They are **not** an approval of the phase A bytes: that is the decision requested in section 1.

| r01 decision | Record | r01 option text (quoted from `../r01/REQUEST.md` section 9) |
|---|---|---|
| 1. Workspace settings storage | Owner proposal 2026-12-18: **1b** | "**b** new `workspace_settings` table (1:1, as 013)" |
| 2. Who may write | Owner proposal 2026-12-18: **2a** | "**a** active member with role `master` (new helper), for settings; workspace **name** keeps today's creator rule" |
| 3. Zone when the workspace has none | Owner proposal 2026-12-18: **3a** | "**a** fall back to `BACKBEAT_CALENDAR_TIME_ZONE`, then UTC (no change at deploy)" |
| 4. Zone validation | Owner proposal 2026-12-18: **4a** | "**a** app only (IANA list), unreadable stored value fails closed" |
| 7. Format scope | Owner proposal 2026-12-18: **7a** | "**a** every displayed date/time in the app and the travel sheet (inputs and CSV stay ISO)" |
| 8. Default currency | Owner proposal 2026-12-18: **8a** | "**a** prefill only (fee editor and default-commission editor), nothing stored until a fee is saved; existing bookings without a fee are prefilled too" |
| 12. Next step | Owner proposal 2026-12-18: **12a** | "**a** authorize a new revision r02 with exact migration bytes and spec for phase A only" |

Product input on decision 8 (Simone): prefill for any booking without a fee, new or existing. Consistent with 8a and with r01 product choice 5 as revised on 2026-12-11.

### 2.2 Deferred (not designed in this revision)

| r01 decision | State |
|---|---|
| 5. Personal time zone scope | Deferred by Alberto, 2026-12-18 |
| 6. Personal preference storage | Deferred by Alberto, 2026-12-18 |
| 9. Logo | Deferred by Alberto, 2026-12-18 |
| 10. Password change | Deferred by Alberto, 2026-12-18 |
| 11. Email change confirmation | Deferred by Alberto, 2026-12-18 |

Phases B (workspace name and logo) and C (your profile: name, email, password, personal time zone) stay paused; their r01 analysis is unchanged and not repeated here.

### 2.3 Currency rule (Alberto, 2026-12-18), exactly as stated

The currency is a proposal, also on existing bookings without a fee; a fee already saved is never changed.

Consequence in the spec (`SPEC-PHASE-A.md` section 6): the workspace default only prefills the fee currency select of a booking whose `fee_currency` is null, new or existing; it never writes a booking, never marks a draft as changed and never touches a booking with a saved fee (E7, E13).

## 3. The UTC fact and its consequences for the time zone setting

Fact (Alberto, 2026-12-18): `BACKBEAT_CALENDAR_TIME_ZONE` is not set in `backbeat-staging` nor in `backbeat-app`, so both run "today" on UTC. This answers r01 unknown U1. Source: owner statement, not a readback by this agent (E19).

Consequences:

1. **Fallback 3a is UTC in practice.** With the variable unset, the resolution order workspace zone → variable → UTC gives UTC for every workspace that has no zone. Deploying phase A with no settings rows changes nothing on the hosted deployments: "today" stays the UTC calendar day (E1).
2. **Today's lag for agencies east of UTC.** For an agency in Europe/Rome, the app's "today" is still the previous day for the first hour after local midnight in winter (CET, UTC+1) and the first two hours in summer (CEST, UTC+2). Example: "Mark as paid today" at 00:30 Rome time on 15 January writes 14 January (BOOK-PAY-04 writes the server day, E1). Setting the workspace zone to Europe/Rome removes the lag.
3. **The first save of a zone can move "today" by one day.** Saved inside the lag window, a zone east of UTC moves "today" forward one day; a zone west of UTC (e.g. America/New_York) moves it back one day during the hours when the UTC day is already ahead of the local day. From the next render: hold expiry (derived at read) and dashboard Overdue/Upcoming follow the new day; completion and BOOK-STATE-07 are judged on the new day. No stored row changes; a paid date already written keeps its value (E1, E2).
4. **Database backstop still holds.** Completion is backstopped at `date <= CURRENT_DATE + 1` in UTC (E10). Any zone up to UTC+14 is never more permissive than that, so no zone choice makes the database reject what the app allows. Zones west of UTC are stricter in the app than in the database, as today.
5. **The variable layer is inert on hosted.** It stays in the resolution order (3a) and still matters for local development, where `ops/local/Dockerfile` sets Europe/Rome (E17), and for tests. The "invalid variable fails" path cannot occur on hosted today. Setting or retiring the variable on Vercel is not proposed (infrastructure, reserved).
6. **What the UI must show when no zone is set.** The effective zone is UTC on hosted, so the Settings field must show "UTC (deployment default)", not a guessed local zone, and the preview line must use UTC (Q6). An explicit "UTC" and "not set" are equivalent on hosted today and differ only if the variable is ever set (Q6).
7. **Time zones apply only to "today", never to stored values.** Booking, show, travel and stay dates and times are venue wall-clock values (E2) and are never converted by the workspace zone. The only displayed instant (deleted document archive time) is printed in UTC (E3); which zone it should use is Q5.

## 4. Overlap with team and member management (ARCH-20261219-workspace-invitations)

`origin/staging` carries F4 (Team and invitations) as P0 (E18). Its request, ARCH-20261219-workspace-invitations r01 (PR #97, open, not merged), is where membership, roles, role changes, Master transfer, activation and deactivation and the Settings › Team panel are decided. This revision **does not decide or duplicate any of that**:

- The phase A write rule reads the existing role column at write time (`role = 'master'`, `status = 'active'`, as 2a). Who holds `master`, whether one active Master is an invariant, and how roles change are F4's decisions (F4 SP1, SP3, D1, D2, D10; E18).
- A deactivated member loses read access to settings automatically (read requires an active membership, E6), whatever F4 decides about deactivation.
- The Team panel's place in Settings, and its content, are F4's. Phase A's card must sit next to it without pre-empting its design (Q14).
- Whether phase A uses its own helper (candidate: `backbeat_workspace_settings_master`, settings-only, as 013 did with `backbeat_contract_admin`) or a shared one defined by F4, and whether phase A waits for F4, is Q10 and Q13.

## 5. Open questions (not answered by the seven choices; not guessed)

Owner for each in brackets. "Spec" points to `SPEC-PHASE-A.md`.

- **Q1** [Simone, then Alberto for the CHECK] Format vocabularies. The candidate CHECKs carry the r01 proposal: date `DD/MM/YYYY`, `MM/DD/YYYY`, `YYYY-MM-DD`, `D MMM YYYY`; time `24h`, `12h`. Confirm or change. (Spec 1, 5.)
- **Q2** [Simone] Formats when not set: **a** every surface keeps today's format until a master saves (no visible change at deploy), or **b** one default applies everywhere at deploy (r01 proposal `DD/MM/YYYY`, `24h`; visible change for every workspace). (Spec 5, 9.)
- **Q3** [Simone] Month names in `D MMM YYYY`: English only (as every label today), or another language?
- **Q4** [Simone] Under 7a, layouts that show part of a date (dashboard and calendar badges with short month and day; the new booking dialog's weekday label): do they follow the chosen format, or keep a fixed layout? (Spec 5.)
- **Q5** [Alberto] Displayed instants in phase A (today only the deleted document archive time, shown in UTC, E3): keep UTC with the label, or show them in the workspace zone? Personal zone (decision 5) stays deferred either way. (Spec 5.)
- **Q6** [Simone] Time zone picker: full runtime list or a shorter list; label of "not set" (proposed "UTC (deployment default)"); can a master return to "not set" after saving a zone? (Spec 4, 8.)
- **Q7** [Alberto] 4a puts zone validation in the app. The candidate still bounds `time_zone` to 1–64 characters in the database. Keep that length bound, or no database check at all? (Candidate table CHECK `workspace_settings_time_zone_length`.)
- **Q8** [Simone] Default currency not set: fee select starts empty and the default-commission editor starts at `EUR` (today's behavior; `EUR` there comes from an earlier decision, E7). Confirm. And on a booking with no fee, should the fixed-commission amount be formatted in the default currency instead of today's `EUR` fallback (E7)? (Spec 6.)
- **Q9** [Alberto] Concurrent saves: compare-and-set on `updated_at`, as BF02 does for bookings (E13), or last write wins? (Spec 7.)
- **Q10** [Alberto] A workspace without an active master cannot edit its settings (preflight reports how many exist). Settings-only helper as in the candidate, or a shared master helper to be defined with F4? (Section 4.)
- **Q11** [Simone] Amount format (`EUR 1,250.00`) stays out of phase A? 7a names dates and times only. (Spec 5.)
- **Q12** [Simone] When a master changes the zone, show a confirmation that "today" moves (holds may show as expired, "paid today" uses the new day)? (Section 3 item 3; spec 8.)
- **Q13** [Alberto] Sequencing with F4 (P0): may phase A be implemented before ARCH-20261219-workspace-invitations is decided, or after? (Section 4.)
- **Q14** [Simone; Team content is F4's] Settings layout: where the phase A card sits relative to the theme choice, the legal profile of open PR #73 and the F4 Team area. (Spec 8.)
- **Q15** [Simone] In phase A, is the workspace name shown read-only on the Settings page, or not shown until phase B? (Spec 8.)
- **Q16** [Alberto] A failed settings read (not an invalid stored value) fails closed in the spec, extending 4a, so "today" never silently drops to UTC for a workspace that set a zone. Confirm. (Spec 7.)

## 6. Phase A: what is up for review

- **Specification**: `SPEC-PHASE-A.md`. Fields, validation, read and write access, defaults, behavior on existing data, error cases, UI, verification before applying, after applying and after rollback.
- **Candidate SQL** (header `CANDIDATE - NOT APPLIED - FOR OWNER REVIEW`, not under `migrations/`):
  - `candidate/workspace_settings.sql`: explicit-target guard (staging marker as 013/014, E16); `backbeat_workspace_settings_master(uuid)`; table `workspace_settings` with four nullable value columns and CHECKs; stamp trigger; RLS; `SELECT` to `authenticated`; column `INSERT (workspace_id, time_zone, date_format, time_format, default_currency)` and `UPDATE (time_zone, date_format, time_format, default_currency)`; policies read (active member), insert and update (active master); no DELETE; no backfill; no existing object touched.
  - `candidate/rollback.sql`: non-destructive, as the 013 rollback (E6): revokes member table and column privileges and the helper's EXECUTE; keeps table, rows, trigger and functions. App revert first.
  - `candidate/preflight.sql`, `candidate/postflight.sql`: read-only catalog checks, membership counts by role and status, workspaces without an active master, and md5 digests of `workspaces`, `workspace_members`, `bookings`, `booking_payments` to prove no existing row changed.
- **Migration number**: next free on `origin/staging` `039155e` is **015** (highest file `014_payment_receipts.sql`, E15). Open PR #92 already uses 015 and open PR #94 uses 016; the first number no open PR uses is 017. Nothing is reserved; the number is assigned at implementation.
- **No new SQLSTATE**: the candidate raises only standard errors (42501 privilege/RLS, 23514 CHECK, 23505 duplicate) and guard exceptions.
- **Order**: SQL first (old app ignores the table), then the app that reads it. Rollback: app first, then SQL.

## 7. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence |
|---|---|---|---|
| F1 | VERIFIED (source) | "Today" comes from `configuredCalendarDay()`: variable, else UTC; 12 call sites | E1 |
| F2 | VERIFIED (source) | Booking/show/travel/stay dates and times are stored without zone | E2 |
| F3 | VERIFIED (source) | Workspace name is writable by its creator; roles `master/admin/member`; bootstrap makes the creator `master` | E4, E5 |
| F4 | VERIFIED (source) | 013 is the precedent for a 1:1 settings table with a role helper, stamp trigger, column grants and a non-destructive rollback | E6 |
| F5 | VERIFIED (source) | A booking is created without a fee; amount and currency are both null or both set; four currencies | E7 |
| F6 | VERIFIED (owner statement) | `BACKBEAT_CALENDAR_TIME_ZONE` unset in `backbeat-staging` and `backbeat-app` | E19 |
| A1 | ASSUMPTION | `booking_payments` (007) exists on staging, for the preflight digest only | Preflight header; drop that line if absent |
| U1 | UNKNOWN | Whether Preview-scoped environment variables of the two projects differ from the stated fact | Owner: Alberto; affects only Preview builds |
| U2 | UNKNOWN | Applied state of 001/003 on staging (the candidate's prerequisites) | Candidate guard refuses if absent; preflight shows it |

## 8. Acceptance (after approval and implementation; summary of spec section 10)

| Check | Outcome | Test | Environment / authority |
|---|---|---|---|
| AC1 | Only an active master inserts/updates; admin, member, inactive, other workspace refused; no delete | Local SQL test (pattern E14) + postflight | Local; staging by Alberto |
| AC2 | No row → "today" = variable → UTC exactly as now | Unit tests on the resolver | Local |
| AC3 | Zone saved → BOOK-PAY-04, completion, BOOK-STATE-07, hold expiry, Overdue/Upcoming follow it | Unit + component tests | Local |
| AC4 | Unreadable zone or failed read → error state, no write | Unit + component tests | Local |
| AC5 | Formats on every listed surface; inputs and CSV ISO | Component tests | Local |
| AC6 | Prefill only on bookings without a fee; draft not dirty; saved fee untouched | Component tests | Local |
| AC7 | Existing rows byte-identical (digests) after apply and after rollback | Preflight/postflight | Staging, Alberto |

## 9. Explicit questions for Alberto

1. Approve the phase A specification and the exact candidate bytes (manifest hashes) for staging, or name the changes.
2. Answer Q5, Q7, Q9, Q10, Q13, Q16 (Simone answers Q1–Q4, Q6, Q8, Q11, Q12, Q14, Q15).
3. Execution scope after approval: bounded implementation of phase A on a branch from `staging` (migration file with the approved bytes, ops scripts, app, tests, PR with Quality and Codex review), with you applying the migration on staging. Not requested by this revision.

## 10. Work state and package

Paused: implementation of phase A; phases B and C; decisions 5, 6, 9, 10, 11.
Independent authorized work: none created by this request. Open PRs #73, #75, #86, #88, #92, #94, #97 untouched.
Actions performed: read-only source analysis, merge of `origin/staging` into this branch (docs conflicts only), this package. No application code, test or `migrations/` file changed; no SQL run anywhere (not locally either); no hosted database, Storage, Auth or Vercel setting read or written.
Unrun checks: the candidate SQL has not been executed or parsed by a database (NOT_RUN: the task forbids running SQL anywhere).
Attachments: `EVIDENCE.md`, `SPEC-PHASE-A.md`, `candidate/*.sql`, `package.json`. ZIP outside the repository (`~/Projects/backbeat-requests/ARCH-20261211-settings-area/`).
Delivery status: this folder is in PR #91 to `staging` on GitHub, readable by Alberto; the ZIP is with Simone for his chat.
