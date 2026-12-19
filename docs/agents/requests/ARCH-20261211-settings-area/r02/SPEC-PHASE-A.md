# Phase A specification: workspace time zone, date and time formats, default currency

Request: ARCH-20261211-settings-area r02. Status: **CANDIDATE - FOR OWNER REVIEW, not approved, not implemented.**
Basis: Alberto's proposal of 2026-12-18 (options 1b, 2a, 3a, 4a, 7a, 8a, 12a; REQUEST.md section 2), his statement that `BACKBEAT_CALENDAR_TIME_ZONE` is unset on both Vercel projects, his currency rule, and Simone's choice on decision 8. Anchors: `EVIDENCE.md` (E-ids). Undecided points are marked **(Qn)** and listed in REQUEST.md section 5. Where a Qn is open, this spec gives the r01 proposal and flags it; it does not decide it.

Out of phase A: workspace name and logo (phase B), user profile, email, password and personal time zone (phase C; decisions 5, 6, 9, 10, 11 deferred), team and member management (decided in ARCH-20261219-workspace-invitations, PR #97).

## 1. Data

One optional row per workspace in a new table `public.workspace_settings` (1b). Candidate bytes: `candidate/workspace_settings.sql`.

| Column | Type | Null means | Allowed values | Database check |
|---|---|---|---|---|
| `workspace_id` | uuid, PK, FK `workspaces(id)` ON DELETE CASCADE | — | the actor's current workspace | FK, PK |
| `time_zone` | text | not set: fall back (section 3) | an IANA zone name accepted by the server's `Intl` (4a) | length 1–64 only (Q7) |
| `date_format` | text | not set: Q2 | `DD/MM/YYYY`, `MM/DD/YYYY`, `YYYY-MM-DD`, `D MMM YYYY` (r01 proposal, Q1) | CHECK list |
| `time_format` | text | not set: Q2 | `24h`, `12h` (r01 proposal, Q1) | CHECK list |
| `default_currency` | text | not set: no prefill (section 6) | `EUR`, `USD`, `GBP`, `JPY` (same as the booking fee, E7) | CHECK list |
| `updated_by` | uuid | — | set by trigger to `auth.uid()` | no member grant |
| `created_at`, `updated_at` | timestamptz | — | default `now()`; `updated_at` set by trigger on every write | no member grant |

- No row = every value not set. The migration inserts **no rows** (no backfill, 3a).
- No change to `workspaces`, `workspace_members`, `profiles`, `bookings` or any existing policy or grant (1b).
- The `getCurrentUser` DTO is unchanged; settings are read by a new explicit read (E11).

## 2. Who can read and write (2a)

| Actor | Read the workspace's row | Insert | Update | Delete |
|---|---|---|---|---|
| Active member with role `master` | yes | yes | yes (`time_zone`, `date_format`, `time_format`, `default_currency` only) | no |
| Active `admin` or `member` | yes | no | no | no |
| Inactive or pending member, another workspace's member, anon | no | no | no | no |

- Enforced by RLS and column grants (candidate section "RLS and grants"), not only by the UI.
- The role is read at the moment of each write through `backbeat_workspace_settings_master` (active membership, role `master`). Who holds `master`, role changes and any transfer belong to ARCH-20261219-workspace-invitations; this spec does not define them (Q10).
- The workspace **name** keeps its current creator rule and is not part of phase A (2a; E4).

## 3. Time zone resolution ("today")

Resolution order (3a): `workspace_settings.time_zone` → `BACKBEAT_CALENDAR_TIME_ZONE` → `"UTC"`.

- Fact (Alberto, 2026-12-18): the variable is unset in `backbeat-staging` and `backbeat-app`, so on both hosted deployments the fallback is **UTC** and today's "today" is the UTC calendar day. REQUEST.md section 3 states the consequences.
- Every current `configuredCalendarDay()` caller (E1) switches to the workspace-resolved day of the actor's current workspace, computed on the server at the request or action: paid today (BOOK-PAY-04), completion `date <= today`, BOOK-STATE-07, hold expiry, date of birth not in the future, CSV file name, dashboard Overdue/Upcoming, events list, artist calendar, travel sheet.
- Each server action that writes with "today" reads the zone in the same action (no client value). Pages pass the resolved day down as today.
- Stored data is unchanged: `date` and `time` columns are venue wall-clock values (E2) and are never converted; `timestamptz` values are absolute. A change of zone changes only which day is "today" from then on; a payment already marked paid keeps its date.
- The database backstop `date <= CURRENT_DATE + 1` (UTC) is unchanged (E10).
- The deployment variable stays as the fallback; retiring it is not part of phase A.

## 4. Validation (4a)

- **Time zone**: the server action accepts only a name contained in `Intl.supportedValuesOf("timeZone")` of the server runtime (Node `.node-version` 26.13.1), or `UTC`, or not set (Q6: whether "not set" can be chosen again after a value was saved). The database checks length only (Q7).
- **Formats and currency**: the server accepts only the listed values (same lists as the database CHECKs) or not set.
- Input is a closed object with exactly the four fields; unknown fields are refused.
- **Unreadable stored zone** (a value the runtime `Intl` rejects, possible because the database does not check the list): fail closed. Pages that need "today" show an error state ("The workspace time zone is not valid. A master must choose it again in Settings."); actions that need "today" refuse with the same message and write nothing. No silent fallback to UTC (4a).
- **Unreadable format or currency value** (not possible through the CHECKs): treated as a read error (section 7).

## 5. Date and time formats (7a)

- Scope: every date and time the app displays, including the travel sheet. Native `<input type="date">` controls and the CSV export keep ISO `YYYY-MM-DD` (E8).
- One display module takes `{ dateFormat, timeFormat }` and formats stored `date` values and stored `time` values without zone conversion. Current surfaces that move to it are listed in EVIDENCE E8.
- Compact layouts that show only part of a date (dashboard and calendar badges: short month + day) and labels with a weekday (new booking dialog) are not defined by 7a (Q4).
- Displayed instants (today only the deleted travel document's archive time, printed in UTC, E3): which zone they use is not defined by phase A's decisions (Q5).
- Amount formatting (`EUR 1,250.00`) is unchanged (Q11).
- Values not set: Q2 (keep today's per-surface formats, or apply one default).

## 6. Default currency (8a; currency rule of 2026-12-18; Simone's choice on decision 8)

Rule, exactly as stated by Alberto: **the currency is a proposal, also on existing bookings without a fee; a fee already saved is never changed.**

- Booking fee editor: when the booking has no saved fee (`fee_currency` null), the currency select starts at the workspace default instead of empty (E7). This applies to new and existing bookings alike.
- The prefill is a starting value, not a change: it does not mark the draft as edited, does not move the saved baseline used by the version check (BF02, E13), and does not enable Save on its own. Nothing is written to the booking until the user enters an amount and saves; the 004 pair rule (amount and currency both set or both null) is unchanged.
- A booking with a saved fee always shows and keeps its own currency, whatever the default.
- A later change of the default changes the prefill of bookings that still have no fee; it rewrites no booking.
- Artist default-commission editor: starts at the workspace default instead of `EUR` (E7); with the default not set it starts at `EUR` as today (Q8).
- Default not set: fee select starts empty as today (Q8).

## 7. Read path and error cases

- `getWorkspaceSettings()` (server): session user, current workspace (`getCurrentWorkspaceId`), select the four values, `updated_at`, and the caller's role (as `getReferenteContext` reads it, E12). Returns `{ settings | null, version | null, canEdit }`. One read per request, shared by the page and its components.
- `updateWorkspaceSettings(input, expectedVersion)` (server action):
  - No row yet (`expectedVersion` null): INSERT with the current workspace id. A unique violation (someone saved first) → "These settings were changed by someone else. Reload to see them." Nothing written.
  - Row exists: UPDATE `.eq("workspace_id", id).eq("updated_at", expectedVersion)` and require the row back (same compare-and-set pattern as BF02, Q9). No row back → same "changed by someone else" message.
  - Not master (RLS refusal on insert, no row on update) → "Only the workspace master can change these settings." Nothing written.
  - Validation failure → field-level message; nothing sent to the database.
  - Any other database error → "Unable to save the settings. Please try again." with no partial state.
- Settings read fails (network, RLS, unexpected value): pages and actions that need "today" or formats show an unavailable state and write nothing. They do not fall back to UTC or default formats, because that would silently change "today" for a workspace that set a zone (AGENTS.md: honest error and unavailable states) (Q16).

## 8. What the UI shows (Settings › Workspace, card "Date, time and currency")

- Fields: Time zone (select; Q6 for list and "not set" label), Date format (select), Time format (24-hour / 12-hour), Default currency (select; label per section 6, not "for new bookings"), and a preview line with an example date and time in the chosen settings.
- When the zone is not set, the field shows the effective zone: "Not set — UTC (deployment default)" on the hosted deployments (wording: Q6).
- Master: fields editable; buttons Discard and Save. Save is enabled only when a field differs from the saved row. Success shows "Settings saved" and the page uses the new values on its next render.
- Admin and member: same card read-only, no Save, with the note "Only the workspace master can change these settings."
- Changing the time zone: whether a confirmation explains that "today" moves (holds may show as expired, "paid today" uses the new day) is a product question (Q12).
- Placement in Settings next to the theme choice, the legal profile of open PR #73 and the Team area of ARCH-20261219-workspace-invitations: Q14. Workspace name and logo are not shown as editable in phase A (Q15).

## 9. Behaviour on existing data

- No existing row is read differently or written. Bookings, payments, events, travel, documents, workspaces, memberships and profiles are byte-identical before and after the migration (preflight and postflight digests, section 10).
- Every workspace starts with no settings row: "today" stays the UTC day on hosted deployments, every surface keeps today's format (subject to Q2) and no currency is prefilled, until a master saves.

## 10. Verification

Before applying (target = staging, Alberto):

1. Repository: the exact candidate bytes match the manifest hash Alberto approved; the number assigned at implementation time is free on `origin/staging` and not used by an open PR.
2. `candidate/preflight.sql` on the target: marker row of staging, `settings_objects_present = 0`, role CHECK lists master/admin/member, `workspaces_without_active_master` reported (Q10), the four digests recorded.
3. The app version that reads `workspace_settings` is not yet deployed to `backbeat-staging` (the order is SQL first, app second).

After applying:

1. `candidate/postflight.sql`: values listed in its header; digests equal to preflight.
2. Synthetic accounts on staging (master, admin, member, inactive member of the same workspace; master of a second workspace), each through the app or with the repository's local SQL test pattern (`request.jwt.claim.sub`, `SET LOCAL ROLE authenticated`, E14):
   - master inserts, then updates, its row: success; `updated_by` = master, `updated_at` moves.
   - admin and member: insert refused (42501), update changes 0 rows; read succeeds.
   - inactive member, second workspace's master, anon: read returns 0 rows; insert refused; update 0 rows.
   - any role: DELETE refused (no grant); update of `workspace_id`, `updated_by`, `created_at` refused (no column grant).
   - `date_format = 'X'`, `default_currency = 'CHF'`, a 65-character zone: refused (23514).
3. App on staging (after the app deploy): with no row, "today" equals the UTC day (compare around a midnight boundary only if a check at 23:00–24:00 UTC is arranged); master saves Europe/Rome → paid today, completion, BOOK-STATE-07, hold expiry and Overdue/Upcoming follow the Rome day; formats applied on the listed surfaces; fee select prefilled only on bookings without a fee; saved fees unchanged; booking rows unchanged by a settings save.

After rollback (`candidate/rollback.sql`, after reverting the app):

1. `candidate/postflight.sql`: table, rows, policies and trigger present; every member and anon privilege 0; `member_can_execute` false; digests equal to preflight.
2. The reverted app behaves as before phase A: "today" from the variable, then UTC; no prefill; formats as today.
3. A member request to `workspace_settings` through the API is refused.

## 11. Implementation outline after approval (not authorized by this revision)

Migration file with the approved bytes under `migrations/` (number assigned then), `ops/supabase/workspace-settings/{preflight,postflight,rollback}.sql`, local SQL test `tests/sql/workspace-settings.sql`, `lib/actions/workspace-settings.ts`, a workspace-aware replacement of `configuredCalendarDay`, a display-format module, the Settings card, prefill changes in the fee and commission editors, unit and component tests for every rule above. One PR to `staging` with Quality and Codex review; Alberto applies the migration.
