# Evidence for ARCH-20261211-settings-area / r02

## Source authority

- Observed at: 2026-12-19, Europe/Rome.
- Repository / base: `Loadout-gg/backbeat-app`, `origin/staging` `039155ec0607e9ad140b85ad140d177ed94aa66c` (merge of #93).
- Worktree: branch `docs/arch-settings-area-r01`, r01 head `143b7164da073b881d4f192f3d0a00195c0f9dec`, merged with `origin/staging` `039155e` (no rebase) as `336b52c4f8c20ef79bf68f8b7e6169d40da33993`; conflicts only in `docs/HANDOVER.md` and `docs/BACKLOG.md`, both sides kept. Line numbers below are at `336b52c`; application and migration files there are byte-identical to `origin/staging` `039155e`.
- Open PR read for E18: #97 `docs/arch-f4-workspace-invitations`, head `0abd0adaf0573a9e9d9e5b6ae010426b67dfaeac` (not merged).
- Relevant files (SHA-256 at `336b52c`):
  - `lib/calendar-day.ts` `c2f6b78429e8375ea60e8b0dc387c31264b0179c05cd7a4419abb1b703b1080b`
  - `lib/actions/workspace.ts` `857fefc5a77efb63fc88ec8065f9f1c9f2e92844bc2826b2119d644017215e2d`
  - `lib/actions/bookings.ts` `09ef2b37a742404334f8e04e59a06d9a535b98edda39978ecaf0b0da70b570c4`
  - `lib/actions/booking-payments.ts` `4046e9cd55a9f5af4444d1bf6f846019314401cbbdb010b0377ff8a3d7f6f580`
  - `lib/actions/referente.ts` `f81b4cffaa03de409ffcd11c9a8f94ff8c6e74dc8c36536c70cbad1ed09cdd26`
  - `lib/actions/artist-travel-documents.ts` `c049d8cb9b2ccef6282fd34a723c460ab4a82977087839951bece447cf101b95`
  - `lib/actions/artist-export.ts` `a4fa282ae41859ae0c627699064034a13f4d3e2b3d301e669f1db1558a2e47fe`
  - `lib/booking-display.ts` `8348d341f28411a5211860581ce565fa2fb20daaf90a48130ccef73546a30da2`
  - `lib/booking-fee.ts` `1c729524c2bbe45c921cd914e358cd6d24879be154a7f68c0b659fcb39e68f52`
  - `lib/booking-finance.ts` `2947cbf342a9693988f021c91302778e30fcc506421544b7641bb51158cb862c`
  - `lib/booking-version.ts` `a23ac628093fee7928ee2cb2432a08012b540b226ed3bdf160c37eb39543b952`
  - `lib/travel-sheet.ts` `8a952ceb50b27aa99a42abd995471e385b7a13f47f3ecc155112d8854fe8760c`
  - `lib/event-date-display.ts` `93c3e2c1c6d6dcc27ac03380d48c834349bd37dd26ef4340c0945381e95581d9`
  - `lib/artist-base-rate.ts` `2bf7cb99ebae5a8e74ccc0a5a30331569a66fa937a9ba9fb99fddd1ea95e9fe0`
  - `app/dashboard/settings/page.tsx` `0addbe0faa6c563d4b847c1d386685473a2055d3271f05c832ec567ba91b39b9`
  - `app/dashboard/page.tsx` `922f91eb401ed04c4c9de8e8b3d45f04af56642768983f9bb14e24f2329e2ab8`
  - `app/dashboard/dashboard-content.tsx` `d6c87ad32f206e6e8f4b3b298187c18f4d18823c143252b0cf3b681a014dd7c4`
  - `app/dashboard/bookings/[id]/event-booking-client.tsx` `a7dcfb67baccb7b217eca3c36993f377b77e60c5f134e2a114036d75ec277c88`
  - `app/dashboard/artists/[id]/artist-default-commission.tsx` `d2b6cea0c0963d19c7c43fca9e02537b5d2235da1476c36027acf526829b2fe8`
  - `app/dashboard/artists/[id]/artist-profile-client.tsx` `53aa0cc9f493daf2542dd5d2a3b38f22b9d2f1d108725b761016bef86b1679e9`
  - `components/dashboard/new-booking-modal.tsx` `741a12b368115c2cae7a0473feb2d75865f06cfd4dc9c569c593a71e44faf4b9`
  - `components/dashboard/artist-travel-documents-section.tsx` `66ed5e351c3b107ab7b14fa8164dc986e7235e66420f7c4c05d0c0cdfa91e2c2`
  - `migrations/001_development_schema.sql` `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4`
  - `migrations/003_access_foundation.sql` `ecf4309da77217ce404bc98dd8c9eb900f93e921ef83280e893ff6a5381fc0b5`
  - `migrations/004_booking_fee.sql` `8c50a88b4ecca8b2f2518f776c786a575d89267e19191be35bc4d3c4d296e46a`
  - `migrations/006_booking_lifecycle.sql` `d17959550810eda4262bbf866ffa3902209dc922374ad32be856f1ca140f1296`
  - `migrations/009_booking_travel_stays.sql` `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93`
  - `migrations/012_booking_show_details.sql` `0a8a9e417fad8a4e0cb7f1ca87f96b3485ef3850085a32eabb12f21034caf0d6`
  - `migrations/013_booking_contracts.sql` `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6`
  - `ops/supabase/booking-contracts/rollback.sql` `74d27537773d7ec6890d395133445b598b2ac77d7d92cdbace6a4be489f4e42d`
  - `tests/sql/booking-contracts.sql` `75e846e2a2d3cf8c48404d80c614602914754da706588a1fcbfb029da19c0904`
  - `ops/local/Dockerfile` `38f7b494b6af17036bd128d52e86329d64a83a32f86095eb965c77cd2625d0cf`
  - `README.md` `edb57375702347eea29420ef1cc350b15bc5be5ac3ef15a8b12bc8d8f8ddba9d`
  - `.node-version` `5c293036fc0a61ad76e15d85f454c3c7cec157e181e035b69f95058a2c239144`
- Schema facts come only from `migrations/` files in this repository and from the owner statements in E19. No hosted database, Storage, Auth or Vercel setting was read. No SQL was run anywhere, locally included.

## Call paths

```
"today" (server), 12 call sites of configuredCalendarDay()   lib/calendar-day.ts:10-13   env ?? "UTC"
  writes
    updateBookingStatus (completed)          lib/actions/bookings.ts:330,340      .lte("date", today)
    updateBooking (BOOK-STATE-07)            lib/actions/bookings.ts:556-558
    markBookingPaymentPaidToday (BOOK-PAY-04) lib/actions/booking-payments.ts:182-197
    dateOfBirthSchema                        lib/actions/artist-travel-documents.ts:358
    artistsCsvFileName                       lib/actions/artist-export.ts:28
  pages
    app/dashboard/page.tsx:32; bookings/page.tsx:115; bookings/[id]/page.tsx:98,112;
    bookings/[id]/travel-sheet/page.tsx:40; events/page.tsx:99; artists/[id]/page.tsx:41
    isHoldExpired(booking, today)            lib/booking-display.ts:139-141
  DB backstop (UTC)                          migrations/006_booking_lifecycle.sql:129-134

Settings read/write precedent
  getCurrentWorkspaceId                      lib/actions/workspace.ts:99-130   onboarding workspace + active membership
  role read in a server action               lib/actions/referente.ts:32-41    workspace_members.role, active
  013 settings table                         migrations/013_booking_contracts.sql:83-93 (helper), 100-140 (table),
                                             333-350 (stamp), 473-535 (RLS and grants)
  013 rollback                               ops/supabase/booking-contracts/rollback.sql:1-63

Fee currency
  createBooking insert (no fee columns)      lib/actions/bookings.ts:246-261
  fee editor initial currency                app/dashboard/bookings/[id]/event-booking-client.tsx:207   booking.fee_currency ?? ""
  commission display currency fallback       app/dashboard/bookings/[id]/event-booking-client.tsx:216   booking.fee_currency ?? "EUR"
  default-commission initial currency        app/dashboard/artists/[id]/artist-default-commission.tsx:25-26
```

## Evidence ledger

| ID | Kind | Exact source/anchor | Observation | Limits |
|---|---|---|---|---|
| E1 | Source | `lib/calendar-day.ts:1-13`; callers above (`grep configuredCalendarDay`: 12 call sites); `README.md:123` | `calendarDay(now, timeZone)` via `Intl.DateTimeFormat`; `configuredCalendarDay` = `process.env.BACKBEAT_CALENDAR_TIME_ZONE ?? "UTC"`; README: unset → UTC, invalid fails, "not a per-workspace timezone product feature" | Hosted values from E19 only |
| E2 | Source | `migrations/001_development_schema.sql:97,115-116`; `009_booking_travel_stays.sql:118`; `012_booking_show_details.sql:116` | `date date NOT NULL`, `start_time time NOT NULL`; "Local date + time per endpoint, no conversion"; "no time zone conversion" | Repository text, not the hosted catalog |
| E3 | Source | `components/dashboard/artist-travel-documents-section.tsx:34-43,382` | Archive instant shown as `YYYY-MM-DD HH:MM UTC`; copy "times in UTC" | Only instant with a visible time found |
| E4 | Source | `migrations/001_development_schema.sql:29-40,195-201,208-212,222-231` | `profiles(id, full_name, avatar_url, created_at)`; `workspaces(id, name, created_by, created_at)`; `GRANT UPDATE (name) ON workspaces`; `workspace_update` by `created_by = auth.uid()` | Same |
| E5 | Source | `migrations/003_access_foundation.sql:98-105,148-153`; `001:41-47` | Role CHECK `master/admin/member` (constraint `workspace_members_role_check`); creators aligned to `master`; bootstrap inserts the creator as `master`, `active`; status CHECK `active/inactive/pending` | Same |
| E6 | Source | `migrations/001_development_schema.sql:127-148`; `013_booking_contracts.sql:15-21,22-69,83-93,100-140,333-350,473-535`; `ops/supabase/booking-contracts/rollback.sql:1-63`, `preflight.sql`, `postflight.sql` | `backbeat_is_active_member` (active membership); 013 target guard on `runtime_environment` marker, staging `hosted:hupkygptbvnzrihrlcxv`; `backbeat_contract_admin` helper; 1:1 `workspace_legal_profiles` (`workspace_id` PK/FK CASCADE, `updated_by`, `created_at`, `updated_at`, length CHECKs); stamp trigger; RLS read = active member, insert/update = helper, no DELETE; column grants; rollback revokes table and column grants and EXECUTE, keeps tables and rows | Candidate follows this pattern; 013 applied state not read |
| E7 | Source | `lib/booking-fee.ts:3`; `migrations/004_booking_fee.sql:40-47`; `lib/actions/bookings.ts:246-261`; `app/dashboard/bookings/[id]/event-booking-client.tsx:207,216`; `app/dashboard/artists/[id]/artist-default-commission.tsx:25-26` | Currencies `EUR, USD, GBP, JPY` in code and CHECK; amount/currency both null or both set; booking insert without fee columns; fee select starts `booking.fee_currency ?? ""`; commission formatted with `booking.fee_currency ?? "EUR"`; default commission `INITIAL_CURRENCY = "EUR"` ("decision 12") | — |
| E8 | Source | `lib/booking-display.ts:5-31`; `lib/travel-sheet.ts:127-136`; `event-booking-client.tsx:100-106`; `components/dashboard/new-booking-modal.tsx:351-366`; `app/dashboard/dashboard-content.tsx:143-164,225`; `lib/event-date-display.ts:3-12`; `app/dashboard/artists/[id]/artist-profile-client.tsx:561-563`; `lib/booking-finance.ts:161-167`; `lib/artist-base-rate.ts:4` | Display surfaces under 7a: 24-hour booking times and ranges; travel sheet `DD/MM/YYYY`, 24-hour; booking editor `11 Dec 2026` (en-GB, UTC); new booking dialog `May 9, 2025 (Tuesday)` (en-US); dashboard badges short month + day, time 12-hour `toLocaleTimeString("en-US")` in the browser zone (`"use client"`, line 1); event badges en-US short month UTC; artist profile event badge; amounts `EUR 1,250.00` | `grep toLocale|Intl.DateTimeFormat` over `lib app components`; `components/ui/calendar.tsx` is the date-picker widget |
| E9 | Source | `app/dashboard/settings/page.tsx:1-15` | Settings page: "Workspace settings coming soon. You'll be able to manage your team, billing, and preferences here." + `ThemePreference` | — |
| E10 | Source | `migrations/006_booking_lifecycle.sql:129-134` | Completion trigger refuses `NEW.date > (CURRENT_DATE + 1)` (UTC backstop, "one day of tolerance … zones ahead of UTC") | Same |
| E11 | Source | `lib/actions/workspace.ts:65-91,99-130` | `getCurrentUser` selects `profiles.*` and `workspaces(*)`: a new `workspaces` column would widen this DTO (avoided by 1b); `getCurrentWorkspaceId` = onboarding workspace with active membership | — |
| E12 | Source | `lib/actions/referente.ts:26-41` | Server action reads the caller's `workspace_members.role` for the current workspace, active only; read error → error, no default | Precedent for `canEdit` |
| E13 | Source | `lib/booking-version.ts:1-17`; `lib/actions/bookings.ts:556-569` | BF02 compare-and-set: the save carries the read's `updated_at` string; `UPDATE … .eq("updated_at", expectedVersion)` and the row back; no row → conflict, nothing written | Pattern proposed for settings (Q9) |
| E14 | Source | `tests/sql/booking-contracts.sql:66-68` | Local SQL tests act as a member with `set_config('request.jwt.claim.sub', …)`, `request.jwt.claim.role = authenticated`, `SET LOCAL ROLE authenticated` | Local pattern; staging checks are Alberto's |
| E15 | Source / GitHub | `migrations/` listing (`001`–`014`, last `014_payment_receipts.sql`); `tests/unit/travel-documents-static.test.ts:197`; `gh pr diff 92`, `gh pr diff 94` (2026-12-19) | Highest applied-path file 014; open PR #92 adds `015_booking_payment_correction_version.sql`; open PR #94 adds `016_event_promoter_version.sql`; a static test pins the 011–014 file list | Open PRs can change; number assigned at implementation |
| E16 | Source | `migrations/013_booking_contracts.sql:17-19,31-45`; `001:21-27` | Target marker `public.runtime_environment` (one row, `synthetic_only`), staging ref `hupkygptbvnzrihrlcxv`, "Production has no marker table" | Same guard copied into the candidate |
| E17 | Source | `ops/local/Dockerfile:12`; `tests/runtime/build-policy.test.cjs:23` | Local image sets `BACKBEAT_CALENDAR_TIME_ZONE=Europe/Rome`; a runtime test pins it | Local only |
| E18 | Source (staging + open PR) | `docs/BACKLOG.md:11` (F4 row) and `docs/HANDOVER.md:7` (F4 P0 line) at `039155e`; PR #97 `docs/agents/requests/ARCH-20261219-workspace-invitations/r01/REQUEST.md:23,25,82,204,220` at `0abd0ad` | F4 is P0; F4 request: SP1 "Only the Master invites", SP3 "Master can change the role at any time", "Master transfer is out of this request", D10-A definer functions for memberships, slice "Settings › Team" master-only actions | Request not decided; nothing of it is pre-empted here |
| E19 | Owner statements (relayed) | Alberto, 2026-12-18; Simone, decision 8 — both as relayed in Simone's task brief of 2026-12-19 | Options 1b, 2a, 3a, 4a, 7a, 8a, 12a proposed; review only phase A spec and SQL; `BACKBEAT_CALENDAR_TIME_ZONE` unset in both Vercel projects (UTC); currency rule; 5, 6, 9, 10, 11 deferred; Simone: prefill for any booking without a fee | Original message not in the repository; no Vercel readback by the agent |
| E20 | Source | `.node-version` (`26.13.1`) | Server runtime for `Intl.supportedValuesOf("timeZone")` (4a list) | List contents not enumerated here |

## Not verified

- The candidate SQL has not been executed or parsed by any database (task rule: no SQL anywhere).
- Applied state of 001, 003, 007 and 013 on staging; hosted catalog in general.
- Vercel environment variables (taken from E19); Preview-scoped values.
- No test, build or browser run of application behavior (docs-only revision). Repository checks run for the PR are reported in the PR, not here.
