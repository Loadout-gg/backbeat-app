# Architecture request: ARCH-20261211-settings-area / r01 / workspace and user settings

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (settings area proposal, 2026-12-11)
Task reference: Alberto on Telegram, 2026-12-08 12:21 (as relayed by Simone; the message is not in the repository): the first feature after the fixes should be a settings area for user and workspace, for example to set time information. Product choices: Simone, 2026-12-11 (section 1.2). Mockup: Simone's Design canvas "Backbeat — area impostazioni" (`https://claude.ai/artifact/NwieoQZZYERJJF2sGZRu82`, private to Simone; described in section 1.3, not attached)
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `d71ea1d040d6c6872363dc76d1a4672c9e10ac7f` (merge of #89; includes #87). This branch (`docs/arch-settings-area-r01`) adds only this package and status notes in `docs/`. File hashes in EVIDENCE.md
Requested authorization: architecture decisions only (section 9). **Scope is not open.** No implementation, migration, SQL, Storage bucket, Auth setting or deployment is requested or performed by this revision

## 1. Outcome and product choices

### 1.1 Outcome

A Settings area with two pages: **Workspace** (shared, edited by the master) and **Your profile** (each user). The first value it delivers is the workspace time zone, which today is a deployment-wide environment variable.

### 1.2 Product choices (Simone, 2026-12-11), verbatim

1. First version contains: workspace time zone; date format and time format; default currency for new bookings; workspace name and logo; user profile (full name, email, password). (Scope of the default currency as revised in choice 5.)
2. Only a master changes workspace settings. Admins and members see them read-only.
3. One time zone per workspace, plus a personal display preference per user ("Use the workspace time zone" on/off + own zone).
4. The personal time zone changes only how times are displayed to that user. What "today" means (paid today BOOK-PAY-04, hold expiry, completed-booking rule BOOK-STATE-07) always follows the workspace time zone.
5. Default currency prefills the fee currency of any booking that has no fee yet, new or existing. A booking with a saved fee keeps its currency. (Revised by Simone 2026-12-11 after Codex review; originally 'new bookings only'.)
6. Changing email requires confirmation from the new address; the old one works until confirmed.

### 1.3 Screens (mockup, described)

**Settings › Workspace (master view)**
- Card "Workspace": workspace name (text), logo (upload with preview).
- Card "Date, time and currency": time zone (select), default currency (select; the mockup label reads "for new bookings", the scope is choice 5 as revised), date format (select), time format 24-hour / 12-hour, and a preview line showing an example date and time in the chosen settings.
- Footer note on who can edit (only the master; admins and members see these settings read-only).
- Buttons: Discard / Save workspace settings.
- Admin and member view (choice 2): the same cards read-only, no Save.

**Settings › Your profile**
- Card "Your profile": full name, email.
- Card "Password": current password, new password, button Change password.
- Card "Your time zone": toggle "Use the workspace time zone", zone select (enabled when the toggle is off), preview.
- Buttons: Discard / Save your profile.

## 2. Why this is an architecture question

- Every option needs schema (new columns or a table), grants and RLS with a **role-based write rule** (master only), which `docs/agents/architecture-decisions.md:26` reserves to Alberto. The workspace row today is writable by its **creator**, not by role (E4).
- The workspace time zone replaces `BACKBEAT_CALENDAR_TIME_ZONE`, which defines "today" for three recorded rules (BOOK-PAY-04, BOOK-STATE-07, completion and hold expiry; #87, #89). That is a date-policy change (`architecture-decisions.md:27`).
- Logo upload needs a Storage bucket and `storage.objects` policies (infrastructure and access, reserved).
- Email and password change go through the Auth provider; its hosted settings (secure email change, templates, reauthentication) are reserved and unknown to this checkout (E12, U2).
- Display formats change what every page shows for dates, times and amounts; currency default changes the editor's initial state for a new booking (`architecture-decisions.md:27`, field meaning / money policy).

## 3. Current state (staging `d71ea1d`)

### 3.1 Time zone and "today"

- `lib/calendar-day.ts:11-13`: `configuredCalendarDay(now)` returns `calendarDay(now, process.env.BACKBEAT_CALENDAR_TIME_ZONE ?? "UTC")`. An invalid zone throws (`Intl.DateTimeFormat` RangeError), as `README.md:123` states. It is one value for the whole deployment, read on the server.
- Rules that depend on it:
  - BOOK-PAY-04 (#87): `markBookingPaymentPaidToday` writes `paid_on = configuredCalendarDay()` while unpaid (`lib/actions/booking-payments.ts:184-202`).
  - Completion: `updateBookingStatus` allows `completed` only with `date <= today` in the write (`lib/actions/bookings.ts:278-288`).
  - BOOK-STATE-07 (#87): `updateBooking` blocks moving a completed booking after today (`lib/actions/bookings.ts:501-503`; `docs/booking-lifecycle.md:18-19`).
  - Hold expiry: derived at read, `hold_expires_on < today` (`lib/booking-display.ts:139-142`), with `today` from the pages (`app/dashboard/bookings/page.tsx:115`, `app/dashboard/bookings/[id]/page.tsx:98,112`).
  - Date of birth not in the future (`lib/actions/artist-travel-documents.ts:358`), CSV file name day (`lib/actions/artist-export.ts:28`), dashboard Overdue/Upcoming (`app/dashboard/page.tsx:32`), events list and artist calendar (`app/dashboard/events/page.tsx:99`, `app/dashboard/artists/[id]/page.tsx:41`), travel sheet (`app/dashboard/bookings/[id]/travel-sheet/page.tsx:40`).
- #89 (DATE-01, DOC-01) accepted-date ranges are fixed years (`lib/calendar-date.ts:11-19`) and do **not** use the zone.
- Database backstop: completion allows `date <= CURRENT_DATE + 1` in UTC (`migrations/006_booking_lifecycle.sql:129-134`), so any zone ahead of UTC (up to +14) is never rejected by the database. Unchanged by this request.

### 3.2 Stored dates and times

- Booking, event, hold-expiry, payment and travel dates are SQL `date`; show `start_time` is `time` without zone (`migrations/001_development_schema.sql:97,115-116`). Travel legs and stays are "local date + time per endpoint, no conversion" (`migrations/009_booking_travel_stays.sql:118`; `012_booking_show_details.sql:116`). These are **wall-clock values at the venue**, not instants.
- Instants (`timestamptz`): `created_at`, `updated_at`, payment `voided_at`, document `archived_at`, receipt times. The only instant shown with a time today is the deleted travel document's archive time, printed as `YYYY-MM-DD HH:MM UTC` (`components/dashboard/artist-travel-documents-section.tsx:34-42`, `:382`).

### 3.3 How dates, times and amounts are formatted today

No shared formatting setting; each surface chooses:

| Surface | Format today | Anchor |
|---|---|---|
| Booking times | 24-hour `HH:MM`, ranges `21:30–23:00 (next day)` | `lib/booking-display.ts:7-31` |
| Travel sheet | `DD/MM/YYYY`, 24-hour | `lib/travel-sheet.ts:127-136` |
| Booking editor saved dates | `11 Dec 2026` (en-GB, UTC) | `app/dashboard/bookings/[id]/event-booking-client.tsx:100-105` |
| New booking dialog | `May 9, 2025 (Tuesday)` (en-US) | `components/dashboard/new-booking-modal.tsx:341-352` |
| Dashboard event cards | en-US short month; time 12-hour via `toLocaleTimeString` in the **host** zone | `app/dashboard/dashboard-content.tsx:143-164` |
| Event date badges | en-US short month, UTC | `lib/event-date-display.ts:3-12` |
| Amounts | `EUR 1,250.00` (ISO code, comma grouping) | `lib/booking-finance.ts:161-167`; artist rate `lib/artist-base-rate.ts:2-4` |
| Date inputs | native `<input type="date">`, shown in the browser's locale; not controllable by the app | `lib/calendar-date.ts:8-9` |

### 3.4 Currency

- Allowed: `EUR`, `USD`, `GBP`, `JPY` (`lib/booking-fee.ts:3`; database CHECK `migrations/004_booking_fee.sql:44-45`).
- A new booking is created **without a fee**: `createBooking` inserts no `fee_amount_minor`/`fee_currency` (`lib/actions/bookings.ts:226-239`), and the database requires both null or both set (`004:47`). The fee currency select starts empty for such a booking (`event-booking-client.tsx:206`). Payments take the booking's fee currency; existing currency locks after payments (BB005, 007).
- Artist default commission editor starts at `EUR` (`app/dashboard/artists/[id]/artist-default-commission.tsx:26`).

### 3.5 Settings page and navigation

- Sidebar item "Settings" → `/dashboard/settings` (`components/dashboard/sidebar.tsx:15`); also in the account menu (`components/dashboard/header.tsx:52`).
- The page shows "Workspace settings coming soon…" and a light/dark theme choice (`app/dashboard/settings/page.tsx:1-15`; `components/settings/theme-preference.tsx:17-18`, `next-themes`, browser-local).
- Open PR #73 (`feat/contracts-53-settings`, not merged) adds a "Legal profile" section to this same page, written by master **or admin** (013 `backbeat_contract_admin`). The new area must host it; its own role rule is unchanged by this request.

### 3.6 Profile and workspace name

- `profiles(id, full_name, avatar_url, created_at)`; no email column (email lives in `auth.users`) (`001:29-34`). Own-row read/update policies (`001:208-212`); `GRANT UPDATE (full_name, avatar_url)` (`001:198`).
- `workspaces(id, name, created_by, created_at)` (`001:35-40`). `GRANT UPDATE (name)` and policy `workspace_update` **by `created_by = auth.uid()`** (`001:201`, `:227-229`), kept by 003 (`003:175`).
- Onboarding (`app/onboarding/page.tsx:48,65`): `updateProfile(fullName)` updates own `full_name` and requires the row back (`lib/actions/workspace.ts:6-35`); `createWorkspace(name)` calls `backbeat_bootstrap_workspace` (`workspace.ts:37-63`). There is no screen to rename the workspace or the user after onboarding.
- `getCurrentUser` reads `profiles.*` and `onboarding_status.*, workspaces(*)` (`workspace.ts:65-91`): any new `workspaces` column is returned to that caller automatically.
- Display name and avatar in the header come from `profiles` (`app/dashboard/layout.tsx:20`).

### 3.7 Roles

- `workspace_members.role IN ('master','admin','member')` (`003:98-100`). The bootstrap gives the creator `master` and existing creators were migrated to `master` (`003:102-105`, `:150-153`). There is no grant or policy to update or transfer a membership (`001:243`; 003 revokes member inserts `:166-168`). So today **master = creator** in practice, but the workspace row's write rule is the creator, not the role.
- Precedent for role rules on settings data: 013 `backbeat_contract_admin` (master or admin, `013:83-93`) and its RLS block (`013:474-500`); 014 receipt void is master/admin.

### 3.8 Auth

- Supabase Auth via `@supabase/supabase-js` 2.93.1 (`package.json:48`). Sign-up confirmation is a six-digit code entered in the app (`app/auth/signup-success/page.tsx:36-41`, `verifyOtp({ type: "email" })`). No `/auth/callback` route exists (E12).
- Installed `auth-js` 2.93.1 `UserAttributes`: `email`, `phone`, `password`, `nonce` ("Call reauthenticate() to obtain the nonce first"), `data`. **There is no current-password parameter** (E13).

## 4. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source) | "Today" is one deployment-wide zone from `BACKBEAT_CALENDAR_TIME_ZONE`, UTC when unset | E1 |
| F2 | VERIFIED (source) | Booking, show, travel and stay dates/times are stored without zone (venue wall clock) | E2 |
| F3 | VERIFIED (source) | The workspace row is writable by its creator, not by role; master = creator by bootstrap and no transfer path exists | E4, E5 |
| F4 | VERIFIED (source) | A new booking has no currency; database requires amount and currency together | E7 |
| F5 | VERIFIED (installed package) | The Auth client cannot check a current password in `updateUser` | E13 |
| A1 | ASSUMPTION | One user belongs to one workspace in practice (onboarding creates one; no invite flow) | `onboarding_status.workspace_id` single value (E5); confirm before C if invites are planned |
| U1 | UNKNOWN | Value of `BACKBEAT_CALENDAR_TIME_ZONE` on staging and production | Owner: Alberto. Read the Vercel project env (`backbeat-staging`, `backbeat-app`); needed for decision 3 |
| U2 | UNKNOWN | Hosted Auth settings: "secure email change" (double confirmation), "secure password change", email templates, redirect allow-list, email rate limits | Owner: Alberto. Readback of the staging Auth configuration |
| U3 | UNKNOWN | Whether a Storage bucket for logos exists or which Storage policies exist on staging | Owner: Alberto. Readback |

## 5. Options

### 5.1 Workspace settings storage (decision 1)

| | A. Columns on `workspaces` | B. New `workspace_settings` table (1:1) |
|---|---|---|
| Schema | `time_zone text NULL`, `date_format text NULL`, `time_format text NULL`, `default_currency text NULL` (CHECK = fee currencies), `logo_path text NULL`; CHECKs on the format vocabularies | `workspace_settings(workspace_id PK/FK ON DELETE CASCADE, time_zone, date_format, time_format, default_currency, logo_path, updated_at)`; same CHECKs. No row = defaults |
| Migration | One `ALTER TABLE`, column `GRANT UPDATE (…)` | `CREATE TABLE`, RLS enable, grants, policies (as 013 `workspace_legal_profiles`) |
| RLS | Must change `workspace_update` (today creator-based, also governs `name`) or add a second role-based check per column (a policy cannot be per column: needs a trigger or a split). Risk of widening or narrowing name edits by accident | Read: active member. Insert/update: active **master** (new helper, as `backbeat_contract_admin` but master only). `workspaces` policies untouched |
| DTO | `getCurrentUser` `workspaces(*)` returns the new columns automatically (no secrets; still a widening to review). Explicit column list recommended | New explicit read `getWorkspaceSettings()`; nothing widens |
| Failure modes | A policy mistake affects the core tenancy row; creator-vs-master mismatch if roles ever transfer | Missing row (treated as defaults); one more read per request that needs "today" (cacheable per request) |
| Rollback | Drop columns (settings lost) or keep them unused | Drop table or keep it unused; core tables untouched |

**Recommendation: B.** Same pattern Alberto already approved for 013, no change to the tenancy row's policies, explicit DTO. Workspace **name** stays on `workspaces` with its current grant and policy (decision 2).

### 5.2 Personal time zone storage (decision 6)

| | A. Column on `profiles` | B. Separate `user_preferences` table |
|---|---|---|
| Schema | `display_time_zone text NULL`; null = "Use the workspace time zone" on | `user_preferences(user_id PK/FK, display_time_zone, …)` |
| RLS / grants | Existing own-row policies (`001:208-212`); add `display_time_zone` to the column `GRANT UPDATE` | New table, own-row select/insert/update policies |
| DTO | `getCurrentUser` reads `profiles.*`: column returned automatically, own row only | New read |
| Failure modes | None beyond validation; one row per user across workspaces (fine under A1) | Missing row = defaults; more code |

**Recommendation: A.** One nullable column, the own-row rule already exists, the toggle maps to null / not null.

### 5.3 Logo (decision 9)

| | A. Private bucket, user-session Storage policies | B. Public bucket | C. Defer the logo |
|---|---|---|---|
| Mechanism | Bucket `workspace-logos`, path `<workspace_id>/logo-<uuid>.<ext>`; `storage.objects` policies: read active member of that workspace, insert/update/delete master; app shows it through a short signed URL. No service-role credential | Same path; public read by URL; write master | Name only in phase B; logo later |
| Migration / infra | Bucket provisioning + Storage policies (reserved, Alberto applies) + `logo_path` | Same; public exposure of a workspace asset | None |
| Failure modes | Signed URL expiry on long-open pages (refresh on load); orphan objects when replaced (delete old in the same action; failure leaves an orphan, not a leak); file type/size validation (PNG/JPEG/WebP, ≤ 1 MB proposed) on client and in the bucket's allowed MIME types | Anyone with the URL sees the logo; guessable if paths are predictable | — |
| Where it is used | Only shown in Settings and the header in phase B; no use in contracts/travel sheet until decided | Same | — |

**Recommendation: A**, as its own revision with exact bucket and policy bytes. No use of `SUPABASE_SERVICE_ROLE_KEY` (`lib/supabase/privileged.ts` stays receipts/documents only).

## 6. Workspace time zone replacing the environment variable

Proposed behavior (decisions 3, 4, 5):

- **Resolution order:** `workspace_settings.time_zone` → `BACKBEAT_CALENDAR_TIME_ZONE` → `"UTC"`. With no row or a null value, behavior is exactly today's (decision 3 a). The env var stays as the deployment default for workspaces that never set a zone; it can be retired later by a separate decision.
- **Code shape:** `configuredCalendarDay()` becomes `workspaceCalendarDay(workspaceId)` (or takes the resolved zone). Every caller in 3.1 already has the workspace id (`getCurrentWorkspaceId()`); pages pass the resolved "today" down as now. The three write rules (BOOK-PAY-04, completion, BOOK-STATE-07) read the zone in the same server action, so "today" is always the workspace's, never the user's (choice 4).
- **Validation:** the server accepts only IANA names from `Intl.supportedValuesOf("timeZone")` (Node 26 ICU, `.node-version` 26.13.1). Decision 4 chooses whether the database also checks the name (trigger against `pg_timezone_names`) or only the app. An unreadable stored value: fail closed with a visible error on pages that need "today" (current behavior for an invalid env value) rather than silently using UTC.
- **Stored data: nothing changes.** No backfill, no conversion. `date` and `time` columns are wall-clock values and keep their meaning; `timestamptz` instants are absolute. Changing the zone changes only which calendar day is "today" from that moment on (e.g. Europe/Rome → America/New_York moves "today" back by up to one day around midnight). A payment already marked paid keeps its date.
- **Database backstop:** `CURRENT_DATE + 1` (UTC) stays; it already covers every zone up to UTC+14. Zones behind UTC are stricter in the app than in the database, as today.
- **Personal zone (choice 3, 4):** affects only display of **instants** (decision 5 a): archive time of deleted documents, payment history times, and any future "last edited" stamps. It never converts booking, show, travel or stay times, which are already in the venue's local clock (F2); converting them would show a 22:00 show in Rome as 16:00 to a user in New York. It never changes "today", hold expiry, Overdue/Upcoming or any write.
- **Date/time formats (decision 7):** one display module (e.g. `lib/display-format.ts`) taking `{ dateFormat, timeFormat }`; all surfaces in 3.3 move to it. Native date inputs and CSV export keep ISO `YYYY-MM-DD` (machine and browser formats). Proposed vocabularies: date `DD/MM/YYYY`, `MM/DD/YYYY`, `YYYY-MM-DD`, `D MMM YYYY`; time `24h`, `12h`. Defaults when unset: `DD/MM/YYYY`, `24h` (closest to the current travel sheet and booking times; Simone's call).
- **Default currency (decision 8):** prefill the fee currency select when a booking has no fee yet (`event-booking-client.tsx:206`), and the artist default-commission editor's initial currency. Nothing is stored on the booking until the user saves a fee. Existing bookings without a fee show the current workspace default too (choice 5 as revised), and a later change of the default changes their prefill; a booking with a saved fee keeps its currency. The 004 CHECK is unchanged.

## 7. Email and password change

### 7.1 Email (choice 6)

- **App:** `supabase.auth.updateUser({ email: newEmail })` from a server action with the user's session; shows "We sent a code to <new address>"; a code field calls `verifyOtp({ email: newEmail, token, type: "email_change" })` (same pattern as sign-up, no new route), or a link to a new `/auth/confirm` route (decision 11). Until confirmed, the profile shows "Pending: <new address>" from `user.new_email`.
- **Provider:** stores the pending address, sends the message, switches the login email only after confirmation; the old address keeps working until then. Choice 6 (confirmation from the new address only) requires the hosted "secure email change" (double confirmation) setting **off**; with it on, both addresses must confirm. That setting, the template wording and rate limits are hosted Auth configuration (U2, reserved to Alberto).
- No app table stores email; nothing to migrate.

### 7.2 Password

The mockup asks for the current password. The installed client cannot pass it to `updateUser` (F5). Options (decision 10):

- **a. App verifies, then updates.** A server action signs in with `email + currentPassword` on a separate non-persisting client, discards that session, then calls `updateUser({ password })` with the user's session. Cost: an extra sign-in event and session per change; counts against sign-in rate limits; wrong-password attempts must be rate-limited by the app. Matches the mockup.
- **b. Provider reauthentication.** `reauthenticate()` emails a code; `updateUser({ password, nonce })`. Requires the hosted "secure password change" setting; the "Current password" field becomes "Code from your email". No sign-in side effect.
- **c. No current password.** Session alone (provider default without secure password change). Weakest; not recommended.

In all cases: new-password rules are the provider's (min length from hosted config, U2); after success, sign out the user's **other** sessions (`signOut({ scope: "others" })`), keep this one. Recommendation: **b** if Alberto accepts the UX change (provider-native, no extra sign-ins); else **a**.

## 8. Phased plan (each phase its own PR to `staging`; each migration's exact bytes approved and applied by Alberto)

- **A — Time zone, formats, currency (first, small).** Migration: `workspace_settings` (time zone, date format, time format, default currency) with RLS and master helper. App: Settings › Workspace card "Date, time and currency" (master edits, others read-only), resolution order of section 6, display-format module on the surfaces in 3.3, currency prefill. No personal zone, no logo, no profile.
- **B — Workspace name and logo.** Name: rename from Settings using the existing grant and policy (no migration). Logo: separate request revision with bucket + Storage policy bytes; `logo_path` column on `workspace_settings`.
- **C — Your profile.** Full name (existing `updateProfile`), email change (7.1), password change (7.2), personal time zone (`profiles.display_time_zone` migration) shown on instants only.
- Acceptance for A (minimum): master saves Europe/Rome → "today" on bookings, paid today, completion and hold expiry follow it; admin and member see read-only and a direct write is refused by the database; no row → env var → UTC exactly as now; stored booking/payment rows byte-identical before/after; currency prefill only on a booking without fee.
- Rollback for A: revert the app; settings table can stay (unused) or be dropped by Alberto; "today" returns to the env var.

## 9. Decisions requested from Alberto

1. Workspace settings storage: **a** columns on `workspaces`, or **b** new `workspace_settings` table (1:1, as 013)?
2. Who may write: **a** active member with role `master` (new helper), for settings; workspace **name** keeps today's creator rule, or **b** same, and also move `workspace_update` (name) to the master role, or **c** master **or admin** (as 013)?
3. Zone when the workspace has none: **a** fall back to `BACKBEAT_CALENDAR_TIME_ZONE`, then UTC (no change at deploy), **b** backfill every workspace with the current env value in the migration, or **c** default UTC and ignore the env var?
4. Zone validation: **a** app only (IANA list), unreadable stored value fails closed, or **b** also a database check against `pg_timezone_names`?
5. Personal time zone scope: **a** display of instants only (never booking/show/travel wall-clock times, never "today"), or **b** also convert show times?
6. Personal preference storage: **a** nullable `profiles.display_time_zone`, or **b** separate `user_preferences` table?
7. Format scope: **a** every displayed date/time in the app and the travel sheet (inputs and CSV stay ISO), or **b** app screens only, travel sheet unchanged?
8. Default currency: **a** prefill only (fee editor and default-commission editor), nothing stored until a fee is saved; existing bookings without a fee are prefilled too, or **b** store the currency on the booking at creation, new bookings only (requires changing the 004 CHECK)?
9. Logo: **a** private bucket with user-session Storage policies and signed URLs, **b** public bucket, or **c** defer the logo?
10. Password change: **a** app verifies the current password by a separate sign-in, **b** provider reauthentication code, or **c** session only?
11. Email change confirmation: **a** code entered in the app (`verifyOtp` `email_change`), or **b** link to a new `/auth/confirm` route? (Either way: you set "secure email change" off on staging for choice 6, or tell Simone to change choice 6.)
12. Next step: **a** authorize a new revision r02 with exact migration bytes and spec for phase A only, **b** authorize a bounded implementation of phase A on a branch from `staging` (migration file for you to apply, app, tests, PR with Quality and Codex), or **c** scope stays closed for now?

## 10. Work state and package

Paused: the whole settings area (A, B, C). Nothing is implemented.
Independent authorized work: none created by this request; open PRs #73, #75, #86, #88, #90 untouched.
Actions performed: read-only source analysis and this package. No code, test, migration or SQL file changed; no hosted database, Storage, Auth or Vercel setting read or written.
Unrun checks: hosted readbacks U1–U3; no tests (docs only).
Attachments: `EVIDENCE.md`, `package.json`. ZIP outside the repository.
Delivery status: this folder is in a pull request to `staging` on GitHub, readable by Alberto; the ZIP is attached in Simone's chat.
