# Evidence for ARCH-20261211-settings-area / r01

## Source authority

- Observed at: 2026-12-11, Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `d71ea1d040d6c6872363dc76d1a4672c9e10ac7f` (merge of #89).
- Worktree state: branch `docs/arch-settings-area-r01` from that HEAD; only this package and status notes in `docs/` added.
- Installed package read for E13: `@supabase/auth-js` 2.93.1 (bundled with `@supabase/supabase-js` 2.93.1 pinned in `package.json:48`), from the local `node_modules` of the main checkout at the same lockfile.
- Relevant current files (SHA-256 at that HEAD):
  - `lib/calendar-day.ts` `c2f6b78429e8375ea60e8b0dc387c31264b0179c05cd7a4419abb1b703b1080b`
  - `lib/actions/workspace.ts` `857fefc5a77efb63fc88ec8065f9f1c9f2e92844bc2826b2119d644017215e2d`
  - `lib/actions/bookings.ts` `f287bf22f368f4ecc5ff78dcbc1953b8b9f815f29a040e6eb4066110142508af`
  - `lib/actions/booking-payments.ts` `4046e9cd55a9f5af4444d1bf6f846019314401cbbdb010b0377ff8a3d7f6f580`
  - `lib/actions/artist-travel-documents.ts` `c049d8cb9b2ccef6282fd34a723c460ab4a82977087839951bece447cf101b95`
  - `lib/actions/artist-export.ts` `a4fa282ae41859ae0c627699064034a13f4d3e2b3d301e669f1db1558a2e47fe`
  - `lib/booking-display.ts` `8348d341f28411a5211860581ce565fa2fb20daaf90a48130ccef73546a30da2`
  - `lib/booking-finance.ts` `2947cbf342a9693988f021c91302778e30fcc506421544b7641bb51158cb862c`
  - `lib/booking-fee.ts` `1c729524c2bbe45c921cd914e358cd6d24879be154a7f68c0b659fcb39e68f52`
  - `lib/travel-sheet.ts` `8a952ceb50b27aa99a42abd995471e385b7a13f47f3ecc155112d8854fe8760c`
  - `lib/event-date-display.ts` `93c3e2c1c6d6dcc27ac03380d48c834349bd37dd26ef4340c0945381e95581d9`
  - `lib/supabase/privileged.ts` `b220c9c814d5eb29cd194fa85a6f862693d9583a99b727f81e8a8b5f4062cde4`
  - `app/dashboard/settings/page.tsx` `0addbe0faa6c563d4b847c1d386685473a2055d3271f05c832ec567ba91b39b9`
  - `app/dashboard/dashboard-content.tsx` `d6c87ad32f206e6e8f4b3b298187c18f4d18823c143252b0cf3b681a014dd7c4`
  - `app/dashboard/bookings/[id]/event-booking-client.tsx` `db3133b84b825998fcb2632723214f1b5823785cb7ed269d4fae7a68d0896161`
  - `app/onboarding/page.tsx` `724ae635dd53c92453ad0b23b9d184fb61292b452565a865da16124fa7d66970`
  - `app/auth/signup-success/page.tsx` `57a0f34696749fa00a857212768d2f328fd98c1b9762b978449495636527e10e`
  - `components/dashboard/sidebar.tsx` `0c7eaab2615d2e250cd719e3916f95ae1b2f7cb0b7e40f7f2e55598088407c8b`
  - `components/dashboard/header.tsx` `391b1eab00291ca148e744ef5f3d16e2857f2b3df3306b1e65f17295f6466dd2`
  - `components/dashboard/artist-travel-documents-section.tsx` `66ed5e351c3b107ab7b14fa8164dc986e7235e66420f7c4c05d0c0cdfa91e2c2`
  - `components/dashboard/new-booking-modal.tsx` `98040622bdab49fe29c7a2a4f7e14e1ca2c383d98f3b5f901b5cd19ee707e518`
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/003_access_foundation.sql` `ecf4309da77217ce404bc98dd8c9eb900f93e921ef83280e893ff6a5381fc0b5`
  - `migrations/004_booking_fee.sql` `8c50a88b4ecca8b2f2518f776c786a575d89267e19191be35bc4d3c4d296e46a`
  - `migrations/006_booking_lifecycle.sql` `d17959550810eda4262bbf866ffa3902209dc922374ad32be856f1ca140f1296`
  - `migrations/013_booking_contracts.sql` `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6`
- Applicable Alberto decisions: Telegram 2026-12-08 12:21 (settings area as the first feature after the fixes; relayed by Simone, not in the repository); #87 rules BOOK-PAY-04 and BOOK-STATE-07 (Telegram 2026-12-08 12:20, 2026-12-09 12:31); ARCH-20261207-date-acceptance B + D2 (#89); 013 role pattern (Telegram 2026-12-05 point 2). NONE_FOUND for a workspace time zone, display formats, a default currency, a logo store or in-app email/password change.
- Repository read-only; no hosted database, Storage, Auth or Vercel setting read. No customer data, no secrets.

## Call paths

```
"today" (server)
  configuredCalendarDay()                    lib/calendar-day.ts:11-13   env BACKBEAT_CALENDAR_TIME_ZONE ?? "UTC"
    markBookingPaymentPaidToday              lib/actions/booking-payments.ts:184-202   BOOK-PAY-04
    updateBookingStatus (completed)          lib/actions/bookings.ts:278-288           .lte("date", today)
    updateBooking (completed, future date)   lib/actions/bookings.ts:501-503           BOOK-STATE-07
    dateOfBirthSchema(today)                 lib/actions/artist-travel-documents.ts:358
    artistsCsvFileName(today)                lib/actions/artist-export.ts:28
    pages → props "today"/"calendarToday"    app/dashboard/page.tsx:32; bookings/page.tsx:115;
                                             bookings/[id]/page.tsx:98,112; bookings/[id]/travel-sheet/page.tsx:40;
                                             artists/[id]/page.tsx:41; events/page.tsx:99
      isHoldExpired(booking, today)          lib/booking-display.ts:139-142 (bookings/page.tsx:69; event-booking-client.tsx:438)
  DB backstop (UTC)                          migrations/006_booking_lifecycle.sql:129-134  date <= CURRENT_DATE + 1

Workspace / profile write paths today
  onboarding page                            app/onboarding/page.tsx:48,65
    updateProfile(fullName)                  lib/actions/workspace.ts:6-35   profiles.update({full_name}) own row, row required back
    createWorkspace(name)                    lib/actions/workspace.ts:37-63  rpc backbeat_bootstrap_workspace (creator → master)
  getCurrentUser                             lib/actions/workspace.ts:65-91  profiles.*, onboarding_status.*, workspaces(*)
  Settings page                              app/dashboard/settings/page.tsx:1-15   "coming soon" + ThemePreference

Booking creation and currency
  createBooking                              lib/actions/bookings.ts:185-239  insert without fee_amount_minor / fee_currency
  fee editor initial currency                app/dashboard/bookings/[id]/event-booking-client.tsx:206  booking.fee_currency ?? ""
  DB                                         migrations/004_booking_fee.sql:44-47  currency IN (EUR,USD,GBP,JPY); amount/currency both null or both set
```

## Evidence ledger

| ID | Kind | Exact source/anchor | Observation | Limits |
|---|---|---|---|---|
| E1 | Source | `lib/calendar-day.ts:1-13`; `README.md:123` | `calendarDay(now, timeZone)` via `Intl.DateTimeFormat("en-US", { timeZone, … })`; `configuredCalendarDay` uses `process.env.BACKBEAT_CALENDAR_TIME_ZONE ?? "UTC"`. README: unset → UTC; invalid zone fails; "not a per-workspace timezone product feature" | Hosted env values not read (U1) |
| E2 | Source | `migrations/001_development_schema.sql:97,115-116`; `009_booking_travel_stays.sql:118`; `012_booking_show_details.sql:116` | `date date NOT NULL`, `start_time time NOT NULL`; travel/stays "Local date + time per endpoint, no conversion"; hotel times "no time zone conversion" | Repository text, not the hosted catalog |
| E3 | Source | `components/dashboard/artist-travel-documents-section.tsx:34-42,382` | Archive instant shown as `YYYY-MM-DD HH:MM UTC`; copy "times in UTC" | Only instant with a visible time found |
| E4 | Source | `migrations/001_development_schema.sql:29-40,198,201,208-212,222-231`; `003_access_foundation.sql:175` | `profiles(id, full_name, avatar_url, created_at)`; `workspaces(id, name, created_by, created_at)`; `GRANT UPDATE (full_name, avatar_url) ON profiles`; `GRANT UPDATE (name) ON workspaces`; `workspace_update USING/WITH CHECK (created_by = auth.uid())`; 003 keeps "Creator name UPDATE/DELETE" | Same |
| E5 | Source | `003_access_foundation.sql:98-105,150-153,166-168`; `001:243` | Role CHECK `master/admin/member`; existing creators set to `master`; bootstrap inserts creator as `master`; member inserts revoked; "No membership UPDATE/DELETE grants or policies" | Same |
| E6 | Source | `013_booking_contracts.sql:83-93,474-500` | `backbeat_contract_admin(target_workspace)`: active member with role `master` or `admin`; RLS block "Read: active member. Settings writes: active master/admin" with column-level grants | Precedent only; 013 applied state not read |
| E7 | Source | `lib/actions/bookings.ts:185-239`; `004_booking_fee.sql:44-47`; `lib/booking-fee.ts:3`; `event-booking-client.tsx:206`; `artists/[id]/artist-default-commission.tsx:26` | Booking insert has no fee fields; CHECK `fee_currency IN ('EUR','USD','GBP','JPY')` and `(fee_amount_minor IS NULL) = (fee_currency IS NULL)`; editor select starts `""`; commission editor starts `"EUR"` | — |
| E8 | Source | `lib/booking-display.ts:7-31`; `lib/travel-sheet.ts:127-136`; `event-booking-client.tsx:100-105`; `new-booking-modal.tsx:341-352`; `dashboard-content.tsx:143-164`; `lib/event-date-display.ts:3-12`; `lib/booking-finance.ts:161-167`; `lib/artist-base-rate.ts:2-4` | Formats listed in REQUEST 3.3: 24-hour booking times, `DD/MM/YYYY` travel sheet, en-GB and en-US labels, dashboard `toLocaleTimeString("en-US", { hour12: true })` without `timeZone` (host zone), `EUR 1,250.00` | Display only |
| E9 | Source | `app/dashboard/settings/page.tsx:1-15`; `components/dashboard/sidebar.tsx:15`; `components/dashboard/header.tsx:52`; `components/settings/theme-preference.tsx:4,17-18` | Settings route exists; text "Workspace settings coming soon…"; theme choice via `next-themes` | — |
| E10 | Source (open PR, not merged) | PR #73 `feat/contracts-53-settings`: `app/dashboard/settings/page.tsx`, `lib/actions/contract-settings.ts:23,50` | Adds `LegalProfileSection` to the Settings page; "Only a workspace master or admin can change this."; checks `backbeat_contract_admin` | Not in `staging` |
| E11 | Source | `lib/actions/workspace.ts:6-35,65-91`; `app/onboarding/page.tsx:48,65,123,164`; `app/dashboard/layout.tsx:20` | Name/workspace edited only in onboarding; `getCurrentUser` selects `*` from `profiles` and `workspaces(*)`; header uses `profile.full_name`, `avatar_url` | — |
| E12 | Source | `app/auth/signup-success/page.tsx:36-41`; `app/auth/` (error, login, signup, signup-success); `lib/supabase/proxy.ts:55` | Sign-up confirmation by six-digit code `verifyOtp({ email, token, type: "email" })`; no callback/confirm route; public routes list | Hosted Auth settings unknown (U2) |
| E13 | Installed package | `@supabase/auth-js` 2.93.1 `dist/module/lib/types.d.ts:366-390`; `GoTrueClient.d.ts:224-227,289` | `UserAttributes { email?, phone?, password?, nonce? ("Call reauthenticate() to obtain the nonce first"), data? }`; `reauthenticate()` "Sends a reauthentication OTP to the user's email"; `updateUser(attributes, options?)`. No current-password field | Behavior of hosted secure-change settings not tested |
| E14 | Source | `lib/supabase/privileged.ts:11-16,28,43-48` | Service-role credential used only for receipts/travel-document buckets behind flags | Logo option A does not use it |
| E15 | Third-party report | Alberto, Telegram 2026-12-08 12:21, relayed by Simone | Settings area for user and workspace, e.g. time information, as first feature after the fixes | Message not in the repository |
| E16 | Product record | Simone, 2026-12-11 (task prompt); Design canvas `https://claude.ai/artifact/NwieoQZZYERJJF2sGZRu82` (private) | Choices 1-6 and the two screens of REQUEST 1.2-1.3; choice 5 revised by Simone 2026-12-11 14:14 after the Codex review of PR #91 (prefill for any booking without a fee, new or existing) | Canvas not attached; described from Simone's task text |

## Not verified

- U1: `BACKBEAT_CALENDAR_TIME_ZONE` on `backbeat-staging` and `backbeat-app` (Vercel).
- U2: hosted Auth settings (secure email change, secure password change, templates, redirect URLs, minimum password length, rate limits).
- U3: Storage buckets and `storage.objects` policies on staging.
- No test, build or browser run (docs-only package).
