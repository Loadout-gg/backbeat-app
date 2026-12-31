# Evidence for ARCH-20261231-documents-storage / r01

## Source authority

- Observed at: 2026-12-31, Europe/Rome.
- Repository: `Loadout-gg/backbeat-app`, branch `docs/arch-documents-storage` created from `origin/staging` `ee6f8f907067a49594c041453e8d8d4d18a0931e`.
- Worktree state: clean at the start; this branch changes documentation only.
- Applicable Alberto decision on artist or booking document storage: NONE_FOUND. Related decisions, not extended here: ARCH-20261127-TRAVEL-DOCUMENTS (scans), GOV-20261205-ALBERTO-TELEGRAM-DECISIONS points 2 (contracts), 4 (receipts) and 5 (trash).
- Product answers P1–P4: Simone's task brief of 2026-12-31. P5–P12: Simone's follow-up brief of the same day.
- This r01 was completed with P5–P12 before its first delivery; no earlier version was delivered.

## Evidence ledger: repository

All rows are source inspection at the baseline commit, not runtime proof.

| ID | Exact source | Observation |
|---|---|---|
| E1 | `app/dashboard/bookings/[id]/event-booking-client.tsx`: `TABS` (line 118) and the generic panel (line 1623) | The booking tab Documents renders "This section is coming soon." |
| E2 | `app/dashboard/artists/new/page.tsx`: step 3 (line 544) and step 4 (line 626) | Both upload controls are disabled. `formData.documents` starts empty and no control fills it; it is sent only when not empty |
| E3 | `app/dashboard/artists/[id]/artist-profile-client.tsx`: Documents tab (line 643) | Upload and Delete are disabled. Entries in `artists.documents` are listed, with a View link when the URL is supported |
| E4 | `app/dashboard/artists/[id]/edit/page.tsx`: step 3 (line 684) and step 4 (line 764) | Upload disabled. Existing entries are listed; the save does not send `documents` |
| E5 | `migrations/001_development_schema.sql`: `artists.documents` (line 76), `backbeat_is_active_member`, `artist_access` (line 245); `lib/actions/artists.ts` (lines 239, 317); `lib/artist-validation.ts` | jsonb list with default `[]`. Any active member may write the artist row, with no role or uploader check. Create and update still accept `documents`. Membership is read from the table on each call |
| E6 | `lib/payment-receipts/receipt-service.ts`, `lib/payment-receipt-file.ts`, the receipts download route | Reserve, one-time upload URL, server check of the complete stored bytes, finalize, 60-second attachment link. PDF, JPEG, PNG, HEIC, WebP; 10 MB |
| E7 | `migrations/014_payment_receipts.sql`; `ops/supabase/payment-receipts/storage-provision.sql` | Reserve and finalize are server-only and re-read the actor's active membership and role. Private bucket with a restrictive policy denying browser sessions. Bucket file separate from the migration |
| E8 | `lib/supabase/privileged.ts`; `docs/payment-receipts.md` "Second use of the server credential" | Two factories, one flag and one importing module each, both off by default. The credential bypasses row-level security project-wide |
| E9 | `docs/HANDOVER.md` (Alberto's report of 2026-12-23, relayed by Simone); `docs/BACKLOG.md` F3 (#36), F31, F32 | 011, 012, 015 and 017 applied on staging; 013 and 014 not. Scans bucket absent and flag off. No later record of an apply was found; the hosted system was not read |
| E10 | GOV-20261205 decision record, point 2; `docs/booking-contracts.md` | Contracts phase 1: dedicated tables, database rules, browser print; no email, integrated signature or stored PDF. One contract that is not cancelled per booking; status, number and copies are owned by the database |
| E11 | `docs/recoverable-deletion.md` | Trash candidate: 30 days for promoters, bookings and standalone events; not applied |
| E12 | `docs/travel-documents.md` | Scans: storage key hidden from members, audit of each download, 12-month recovery, no backup of files (accepted risk) |
| E13 | ARCH-20261123-promoter-portal r01, D2 and R4.4 | Portal logistics files are proposed in their own bucket; portal readings are explicit field lists |
| E14 | ARCH-20261114-booking-domain r02, D3.5 (outside the repository, never approved by Alberto) | Earlier proposal: link-only first, storage as a separate request. This request is that separate one and reconsiders the order |

## Evidence ledger: official provider pages

Retrieved on 2026-12-31. Read as documentation; nothing was tested and no account was used. "Page date" is the date shown on the page, where there is one.

| ID | URL | Page date | Supported fact |
|---|---|---|---|
| S1 | https://supabase.com/docs/guides/storage/pricing and https://supabase.com/pricing | 2026-11-06 (first) | Free 1 GB; Pro 100 GB included, then $0.0213 per GB per month. Pro from $25 per month, 250 GB egress included, then $0.09 per GB |
| S2 | https://supabase.com/docs/guides/storage/uploads/file-limits | 2026-12-03 | Global file limit: 50 MB on Free, up to 500 GB on Pro. A bucket can set a lower size and restrict types |
| S3 | https://supabase.com/docs/guides/storage/management/delete-objects | 2026-11-25 | Delete through the Storage API is permanent unless object versioning is on. SQL deletion orphans the file |
| S4 | https://supabase.com/docs/guides/platform/backups | 2026-12-30 | Database backups do not include Storage objects; restoring does not bring deleted objects back |
| S16 | https://supabase.com/docs/guides/storage/security/access-control and https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl | 2026-12-09 (first) | Every operation is denied without a policy; a secret key skips policies; a signed URL works until it expires. Signed upload URLs last 2 hours |
| S5 | https://developers.google.com/workspace/drive/api/guides/api-specific-auth | 2026-09-03 | `drive.file` is per-file and non-sensitive. `drive` and `drive.readonly` are restricted; storing or transmitting restricted data on servers requires a security assessment |
| S6 | https://support.google.com/cloud/answer/13464321 | none shown | Brand verification for all apps: owned domain, home page, published privacy policy, limited use of data |
| S7 | https://developers.google.com/workspace/drive/api/guides/about-shareddrives | 2026-12-11 | Files in a shared drive belong to the organization. Service accounts cannot own files |
| S8 | https://developers.google.com/identity/protocols/oauth2 and https://support.google.com/cloud/answer/15549945 | 2026-11-19 (first) | Refresh tokens can stop working: revoked, six months unused, admin restriction, more than 100 per account and client; 7 days for an external app in "Testing", which is limited to 100 test users |
| S9 | https://developers.google.com/workspace/drive/api/guides/delete | 2026-09-03 | Trash is emptied after 30 days; permanent delete also exists; only the owner can trash a file |
| S10 | https://developers.google.com/workspace/drive/api/guides/quotas | 2026-12-12 | Standard tier has no charge; standard limits and scaled-tier charges take effect on 2027-04-01 |
| S11 | https://docs.dropboxapi.com/dropbox-api/docs/oauth | none shown | Short-lived access tokens; long-lived refresh tokens for offline access; the user can revoke |
| S12 | https://docs.dropboxapi.com/dropbox-api/docs/developer-resources/developer-guide | none shown | App folder or full Dropbox. Development status: up to 500 linked users, and after 50 linked users two weeks to get production approval before new links are frozen. Privacy policy required |
| S13 | https://docs.dropboxapi.com/dropbox-api/docs/team-files | none shown | With app folder access, calls are rooted in an app folder within the team member's own folder |
| S14 | https://help.dropbox.com/delete-restore/recover-deleted-files-folders | 2026-12-11 | Recovery 30, 180 or 365 days depending on the plan; permanently deleted files cannot be recovered |
| S15 | https://vercel.com/docs/functions/limitations | 2026-12-11 | Request bodies up to 4.5 MB by default; up to 20 MiB in public beta |
| S17 | https://support.microsoft.com/en-us/office/vba/open-xml-formats-and-file-name-extensions | not recorded | Files saved with the default "x" suffix, such as `.docx`, cannot contain VBA or XLM macros; only extensions ending in "m" can |
| S18 | https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html (OWASP guidance, not a provider) | not recorded | ZIP files are not recommended; use antivirus or content cleaning where available; set limits for unpacked size; PDFs can carry scripts and embedded files |
| S19 | https://support.google.com/drive/answer/7166529 and https://help.dropbox.com/share/create-and-share-link | not recorded | A Drive link can be "Restricted" or open to anyone who has it. Anyone with a Dropbox view link can preview the content; passwords and expiry depend on the plan |

**Not verified:** malware scanning by Google Drive or Dropbox for files handled through their API, and by Supabase Storage (no statement found in the pages read); Dropbox API charges; provider data location and processing terms; prices of Google and Dropbox plans; Supabase object versioning settings of the project; time needed for provider reviews.

**Inference, not a provider statement:** the risk to every document when the person who connected Drive or Dropbox leaves; it follows from S7, S8, S11 and S13.

## Existing versus proposed behavior

| Contract | Today | Proposed with option E |
|---|---|---|
| Artist documents | Stored name and link pairs, read-only on screen | One table of files, plus links for riders and press kits; older links still shown |
| Booking documents | None | The same table; the artist's files shown read-only |
| Who can delete | Nobody on screen; any active member could rewrite the jsonb field through the API | Uploader, Master, admin, enforced in the database |
| Contract record (013, not applied) | Only source of number, status and terms | Unchanged; optional link from a signed copy |
| Scans and receipts | Own tables, buckets, flags | Unchanged |

Flow for a file: member's browser → server (session and workspace verified) → database reserves a row → browser sends the file straight to the private bucket → server reads and checks the stored bytes → database publishes the row. Download: database re-checks the person → server issues a 60-second link.

## Verification records

- Repository facts above: read at the baseline commit.
- Application tests, SQL suites, hosted reads, provider calls: NOT_RUN. The change is documentation only and no hosted read was authorized.

## Unknowns and decision sensitivity

- U1 (plan, region, limits) changes cost and the maximum size, not the recommendation.
- U2 (existing link entries) changes slice 2 copy only, as long as entries stay readable.
- P5 (agencies use both Drive and Dropbox) moved the recommendation from own storage alone to own storage plus links for riders and press kits. If one provider turned out to be used by nearly all agencies, connecting it would deserve a new look.
- The archive check for Word and ZIP (request 5.9) was not prototyped. "No package expected" is an estimate.
- U4 (hosted Storage behaviour) is a gate at the start of slice 2. Failure stops the slice and reopens this request.

## Pinned source hashes (SHA-256 at the source baseline)

| File | SHA-256 |
|---|---|
| `lib/payment-receipts/receipt-service.ts` | `ca31d563335baa96fbd3801b2fb0bdd438750cde7580f455c05a9391cd5abf28` |
| `lib/payment-receipt-file.ts` | `453ad7dc902bf0f9c8d8ab3ba8225d3e57b9ff6a931bc35c2128125a703cccc7` |
| `lib/supabase/privileged.ts` | `b220c9c814d5eb29cd194fa85a6f862693d9583a99b727f81e8a8b5f4062cde4` |
| `lib/travel-documents/scan-service.ts` | `5332e299c9464a08540ba515aed25633d928cb31fa38a454fc55291ccdbbebee` |
| `lib/travel-document-scan.ts` | `7bd5df4185a01b30e8df1fcc27303f289edab5d625f768bf2da6b894fc52d3e0` |
| `lib/artist-validation.ts` | `08672328343994713c5e58f32aadaa2e1053209515cafb50026b8a8d64e5ee45` |
| `lib/actions/artists.ts` | `a6f7c4102107afe93b3ba4627df4637f3ce4e0e870c4192da58f1243a3fd9557` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/009_booking_travel_stays.sql` | `c84d736a2094cde56d10a563a2573a023152c2f991e28d423466972c50049f93` |
| `migrations/013_booking_contracts.sql` | `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6` |
| `migrations/014_payment_receipts.sql` | `0489c15c0ce581431f091fb5f56f131bb3421776d81fe3fb6d7599baab3065ec` |
| `ops/supabase/payment-receipts/storage-provision.sql` | `e459e2825c6bf15dd0efde72c1fe9ddbb5beb3ba0f2c4fa63199f257f64972a8` |
| `app/dashboard/artists/new/page.tsx` | `4167bbf254c73ae4d9c5066d83e5f45b0f941ebd6dac7ce6ee630831686f3a94` |
| `app/dashboard/artists/[id]/edit/page.tsx` | `8a9b920e651a79d76b085ac6774aa09534f3d0533faeb0de0097d28f0cd98e6f` |
| `app/dashboard/artists/[id]/artist-profile-client.tsx` | `8b82cb03f1750e1a2158c7ac4c100f112145b584270017f592cc9ee57d900c0f` |
| `app/dashboard/bookings/[id]/event-booking-client.tsx` | `a7dcfb67baccb7b217eca3c36993f377b77e60c5f134e2a114036d75ec277c88` |
| `docs/payment-receipts.md` | `9fd9b76e02af8c999bc3ae5702ccb2b3eea4107d810613f52754378a2b8d8aa0` |
| `docs/travel-documents.md` | `5ae213d8a0248bf6f339f8057bebdede391a5cb27dd2c68883d2d6d892a20e77` |
| `docs/booking-contracts.md` | `f6e4d6aa9305190c21fa4816744243f3aefa692690af189494323fbc4d8e5316` |
| `docs/recoverable-deletion.md` | `58abaa22bea284deb24aabb74b359fa519094a3a99e4deaec81aa341b09707b1` |

## Sanitization and delivery checks

- [x] No credentials, tokens, environment contents or real customer data.
- [x] No private absolute machine paths, raw logs or repository dump.
- [x] Every attached file is necessary and within scope.
- [x] Relative package links resolve; repository sources are identified at the recorded revision.
- [x] Manifest hashes and ZIP members checked after the last edit; the manifest does not hash itself. Results are reported outside the package.
- [x] Published in the pull request that adds this folder. The ZIP has not been sent to Alberto.
