# Architecture request: ARCH-20261231-documents-storage / r01 / Where artist and booking documents live

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-31, and Simone's follow-up answers of the same day (§1); `docs/BACKLOG.md` F7
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `ee6f8f907067a49594c041453e8d8d4d18a0931e` (Merge PR #112). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Requested authorization: architecture and specification decision only. Migration bytes, bucket, credentials, implementation, staging apply, activation, merge and any production step are separate, later gates.

## 1. Decision in one sentence

Choose where the files behind the "Documents" screens live (the agency's Google Drive, the agency's Dropbox, Backbeat's own private storage, or our storage plus links for some kinds), so that every active member can open and add them and only the right people can delete them.

**Screens in scope, all placeholders today (E1–E4):** the booking tab Documents; the artist profile tab Documents; New artist and Edit artist, step 3 "Documents" and step 4 "Supporting documentation".

**Product answers by Simone (2026-12-31):**

| ID | Answer |
|---|---|
| P1 | Kinds: signed contracts; technical and hospitality riders; press kit and photos; an open "other" kind for documents that may come. Invoices and receipts were not selected. |
| P2 | View and upload: every active member of the workspace. |
| P3 | Delete: the person who uploaded the file, plus Master and admin. |
| P4 | Where files live: Simone asks Alberto to choose between Google Drive, Dropbox and our own storage. |
| P5 | Agencies already use both Google Drive and Dropbox, a bit of each. |
| P6 | The artist's riders and press kit also show on the booking, read-only. |
| P7 | File types: PDF, images, Word and ZIP. |
| P8 | Signed contracts are on the booking only, never on the artist. |
| P9 | Whoever deletes a file may restore it. |
| P10 | No photo credit or usage-rights note in the first version. |
| P11 | New artist: files upload right after the artist is saved. |
| P12 | The step 4 "Supporting documentation" box is removed, because it would collect health data. |

These are decided product needs (AGENTS.md point 3), **not access grants**: none of them activates an access, an upload, a file type or a deletion.

**Out of scope, unchanged:** travel-document scans (ARCH-20261127) and payment receipts (ARCH-20261123-promoter-portal, phase 1). They keep their own tables, buckets, flags and decisions. An identity document or a receipt must not be uploaded here; the upload screen says so.

## 2. Why this is an architecture question

- Sensitive storage, retention, external disclosure and deletion are reserved to Alberto (AGENTS.md point 3).
- Drive and Dropbox are new external services, with stored tokens. That is an architectural decision by the classification rules.
- P3 is a per-person and per-role rule. The artist row can be written by any active member (E5), so the existing `artists.documents` field cannot enforce it.
- The receipts pattern uses a privileged server credential behind a boundary approved for two features (E8). A third use needs Alberto's approval.
- Contracts phase 1 was approved with "no stored PDF" (E10). Storing a signed copy widens that decision.

## 3. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence / how to resolve |
|---|---|---|---|
| F1 | VERIFIED | No screen in scope can upload or delete. The booking tab says "This section is coming soon"; the others show disabled controls. | E1–E4 |
| F2 | VERIFIED | `artists.documents` (jsonb, name and URL pairs) exists. The profile shows stored entries with a View link. `createArtist` and `updateArtist` still accept the field, but no form lets a person add an entry. Bookings have no equivalent. | E3–E5 |
| F3 | VERIFIED | The receipts pattern: private bucket closed to browser sessions, reserve, one-time upload URL, server check of the stored bytes, 60-second download link, flag off by default. | E6–E8 |
| F4 | VERIFIED (owner report, 2026-12-23) | Migrations 013 (contracts) and 014 (receipts) are not applied on staging. The receipts and scans storage paths have never been run against real hosted Storage in the records read. | E9 |
| F5 | VERIFIED | Active membership is read from the database on every access, so deactivation takes effect at once. | E5, E7 |
| F6 | VERIFIED | Supabase database backups do not contain Storage files. | S4 |
| F7 | REPORTED BY SIMONE | Agencies use both Drive and Dropbox. How many use each, and on which plan, is not known. | P5 |
| F8 | VERIFIED | Files saved as `.docx` cannot contain Office macros; `.docm` can. OWASP does not recommend accepting ZIP files, because they can contain anything. | S17, S18 |
| U1 | UNKNOWN | Supabase plan, region and global file limit of staging and production. Decides cost and the largest file. | Alberto, QA9 |
| U2 | UNKNOWN | How many artists have entries in `artists.documents`, and what they point to. | A read-only count by Alberto, QA8 |
| U4 | UNKNOWN | How Storage handles HEIC content types and the closed bucket policy in the hosted project. | Slice 2 hosted check, synthetic files |

## 4. Options and recommendation

Provider facts are from official pages read on 2026-12-31 (S1–S19 in EVIDENCE.md). "Unverified" marks what was not found there. Effort is relative size of the change, not time.

- **A. Own storage:** a private Supabase bucket plus one table, on the receipts pattern.
- **B. Google Drive:** the agency connects an account; Backbeat stores files there and keeps references.
- **C. Dropbox:** the same, with an app folder.
- **D. Links only:** members paste a link to a file kept elsewhere.
- **E. Mixed:** A for files, **plus** pasted Drive or Dropbox links for riders and press kits only, never for signed contracts. No account is connected. In the table, E is column A for files and column D for those links.

| Topic | A. Own storage | B. Google Drive | C. Dropbox | D. Links only |
|---|---|---|---|---|
| **User steps** | Choose file, choose kind. No setup | Master or admin connects an account once and again whenever access is lost. Then choose file and kind | As B | Upload elsewhere, set sharing there, copy the link, paste it |
| **Tenant isolation** | Database rule per workspace, bucket closed to browsers; same as receipts | Backbeat's rule covers only access through Backbeat. One stored token per workspace: a mix-up would reach another agency's files | As B | The rule covers the link text only. Whoever has the link follows the sharing set elsewhere |
| **Deactivated member** | Loses access at once. A link already issued works for up to 60 s | Loses Backbeat access at once, keeps any access given in Drive. If that person connected the account, everyone's documents are at risk | As B | Keeps access to every link already seen |
| **Who owns the files** | The agency, held by Backbeat in its Supabase project | The connected account, or the organization when a shared drive is used (S7) | App folder sits in the connecting member's own folder (S13) | Whoever uploaded them |
| **OAuth scopes** | None | `drive.file`: only files created with or opened in the app; non-sensitive (S5). Wider scopes are restricted and can need a security assessment (S5) | App folder access, or full Dropbox. App folder is the least (S12) | None |
| **Tokens** | None. Uses the existing server credential | A long-lived refresh token per workspace, to store encrypted. Can stop working: user revokes, six months unused, admin policy; 7 days while the app is in "Testing" (S8) | Refresh token to store securely; the user can revoke it (S11) | None |
| **External disclosure** | None new: Supabase already holds the data | New: contracts and photos go to Google, under the agency's own account terms. Backbeat needs a published privacy policy and brand verification (S6) | New: to Dropbox. Privacy policy and production review (S12) | Backbeat sends nothing; the member already did |
| **Deletion and retention** | Backbeat decides both. Physical deletion through the Storage API is permanent (S3) | Shared with Google: trash for 30 days, and only the file's owner can trash it (S9). A file can also disappear without Backbeat knowing | Recovery 30, 180 or 365 days by plan (S14). Same risk of silent removal | Deleting the link leaves the file |
| **File types and size** | Closed list and size limit in the bucket, the database and the server | Checked by Backbeat only for files uploaded through it | As B | No check possible |
| **Malware** | No scan. Type is checked from the bytes and files are only downloaded, never opened in the app | Provider scanning through this API: unverified. Do not rely on it | As B | None |
| **Cost** | Pro plan: 100 GB of files included, then $0.0213 per GB per month; 250 GB of traffic included, then $0.09 per GB. Free plan: 1 GB, 50 MB per file (S1, S2). Current plan: U1 | The agency's Google storage. The API's standard tier is free; from 2027-04-01 usage above the standard limits is throttled, or charged on the scaled tier (S10) | The agency's Dropbox plan. API charges: unverified | None |
| **New dependencies** | None | A Google client or hand-written calls, a file picker script, encryption key handling. Changes the browser security surface | A Dropbox client or hand-written calls, encryption key handling | None |
| **Failure states** | Storage down: list still shows, upload and download say "try again" | Adds: disconnected, token expired, quota full, file moved or deleted, sharing changed | As B, plus a cap on linked accounts while the app is in development status (S12) | Dead or private links, not detectable |
| **Rollback** | Flag off: screens go back to placeholders, files and rows stay | Flag off, then disconnect. Files stay in the agency's Drive | As B | Hide the links |
| **Effort** | Medium: one table, one bucket, a copy of a known path | Large: account connection, token vault, picker, reconnect screens, provider review | Large, as B | Small to medium: P3 still needs a table |

### Recommendation: E, own storage plus links for riders and press kits (not an approval)

**Do Simone's answers change the recommendation? Yes, in one point.** Before them it was A alone. Own storage stays the base, for stronger reasons; links are added for riders and press kits.

1. **Own storage is the only place where view and delete rules hold for the file itself**, and a deactivated member loses access at once.
2. **Agencies use both Drive and Dropbox (P5).** Connecting one leaves part of them out; connecting both means two integrations, two sets of tokens and two provider reviews.
3. **Links let them keep riders and press kits where they already are**, with no tokens, no new service and no large files to move.
4. **Signed contracts stay only in our storage**, enforced in the database, not just hidden on the screen.
5. **No new package is expected**, and the design follows the one already approved in shape for scans and receipts.

**What E costs.** Backbeat becomes responsible for retention, deletion and backup of the files, and database backups do not cover them (F6). The storage pattern is still unproven on hosted Storage (F4), so slice 2 starts with a hosted check. For linked documents P2 and P3 cover only the entry in Backbeat: a former member who kept a link can still open it until sharing changes in Drive or Dropbox, and a link can break without notice. That is acceptable for material made to be sent around, not for contracts.

**If Alberto does not accept that limit,** the fallback is A alone. Links are a separate slice, so nothing else changes.

**Why not the others.** B and C add a second place where access is decided, and P5 weakens both. D cannot hold signed contracts, and P3 needs a table for it anyway.

## 5. Proposed design for E

### 5.1 Data and migration outline (no SQL)

One additive migration. The number and error codes are assigned at PR time; nothing is reserved. It does not depend on 013 or 014.

| Element | Proposal |
|---|---|
| Table | One new table for both screens. Each row belongs to a workspace and to **exactly one** of artist or booking, with same-workspace foreign keys |
| Kind | `signed_contract`, `technical_rider`, `hospitality_rider`, `press_kit`, `photo`, `other`. "Other" requires a short label written by the member |
| Content | **Either** a file **or** a link, never both. File: original name, observed type, size, digest, random storage key with ids only, never the file name. Link: address and title |
| Limits by kind | Links only for `technical_rider`, `hospitality_rider` and `press_kit`. `signed_contract` only on a booking, only as a file. Both enforced in the database |
| People and times | Uploaded by and when; deleted by and when; restore deadline |
| States | `pending` (never shown) → `stored` → `deleted` → `purged`; a restore returns `deleted` to `stored` |
| Existing data | No row is changed. `artists.documents` stays as it is (5.4) |
| Bucket | One new private bucket, in a separate file run by Alberto, closed to browser sessions like the receipts one |

**Parents.** An artist or booking that still has documents cannot be hard-deleted, so no file is left without an owner; the app says why. This also adds a condition to the trash candidate (F30): a trashed booking keeps its documents, and its purge is refused until they are purged. Removing a whole workspace removes the rows but not the files: an operator must clear the files first.

### 5.2 Access rules

| Who | Can |
|---|---|
| Active member | See stored documents of the workspace, upload, download |
| Uploader, while an active member | Also delete own uploads, and restore the ones they deleted themselves |
| Active Master or admin | Also delete and restore any document |
| Deactivated or pending member, other workspace, signed-out visitor | Nothing |
| Browser session, any role | No direct insert, update or delete on the table; no access to the bucket |
| Server credential | Only the reserve, check, finish and authorize steps, each for a person it verified; no direct table access |

- **Row-level security:** on, with one read policy for active members. The storage key and digest are not readable by members, as for scans.
- **Delete and restore** run in the database as the signed-in person and check uploader or role there. The hidden button is not the control.
- **Download** asks the database to re-check membership and state, then issues a 60-second attachment link.
- **Upload** follows the receipts steps. If a member is deactivated between reserving and finishing, the upload never becomes visible.
- **Server credential:** a third, separate factory and flag, one importing module, and the static tests extended by exact path. The scans and receipts boundaries do not change.

### 5.3 Files

- **First version:** PDF, JPEG, PNG, HEIC, WebP: the receipts list, detected from the bytes. "Other" is an open kind, not an open file type.
- **Word and ZIP (P7):** needed, but proposed as a later slice with its own approval (5.9, QA4).
- **Size:** 25 MB per file proposed, for every type, instead of 10 MB. The server reads the whole file to check it, so a higher limit costs memory and time and needs a measurement first. Larger press kits can use a link. Files go straight from the browser to Storage, so Vercel's request limit (S15) does not apply.
- **No preview in the first version.** Files are only downloaded. A recognized type is not a malware verdict: a PDF can also carry active content (S18).

### 5.4 One source of truth

- **Riders and press kit** belong to the artist. The booking tab shows them read-only (P6), beside the booking's own documents, and never copies them. A rider agreed for one show is uploaded on the booking.
- **`artists.documents`:** stored entries stay visible as "older links". The app stops accepting new ones. No automatic conversion. Retiring the field is a later decision.
- **Step 3** uses the same component and list as the profile tab.
- **New artist:** the artist does not exist until it is saved, so files are uploaded right after saving (P11). A failed upload never loses the artist; the person retries from the profile.
- **Step 4 "Supporting documentation"** is removed from New and Edit artist (P12). The allergies, diet and special-needs text fields stay as they are. Health documents are out of scope; storing them would need its own decision.

### 5.5 Signed contracts and F26/F31

The contract record of migration 013 stays the only source for number, status, terms, amounts and bank details. The uploaded file is **evidence attached to it**, nothing more.

- Signed contracts are uploaded on the booking only (P8), always as files.
- The document row holds no number, amount, date or status of the contract, and the screen never asks for them.
- Uploading or deleting a signed copy never changes the contract's status, and marking a contract "signed" never requires a file.
- Until 013 is applied, a signed contract is a booking document with no link. Afterwards, slice 7 adds an optional link to a contract **of the same booking**. Older files are linked by hand, never guessed.
- Phase 1's "no stored PDF" was about contracts Backbeat generates. Generated PDFs remain unstored. Only a copy signed outside and uploaded by a member is stored, and only if Alberto agrees (QA3).

### 5.6 Promoter portal

Promoters get **nothing** from this feature: no policy, no function, no field in any portal reading, no link in the travel sheet. Portal logistics files keep the separate storage proposed in their own request. Sending a rider to a promoter means a member downloads it and sends it. Sharing from Backbeat would be a new request.

### 5.7 Photos and personal data

- Signed contracts can hold names, addresses, signatures and bank details. Photos show identifiable people and can carry the place where they were taken.
- The bucket is never public, and a photo here never becomes the artist's profile image automatically.
- Location data is **not** removed from photos in the first version: it would need an image library. The upload screen says files are kept as they are.
- Usage rights and photographer credit are not recorded in the first version (P10).
- File names can contain personal data. They are shown to members and never written to logs, storage keys or download names.
- A request to erase someone's data is handled by delete plus purge (5.8).

### 5.8 Deletion, retention and backup

- **Delete** hides the document at once and blocks downloads. It can be restored for **30 days**, the same window as the trash (F30), by the person who deleted it (P9) or by a Master or admin. An uploader cannot undo a deletion made by a Master or admin.
- **Purge** then removes the file through the Storage API, never by SQL, and keeps an empty row with ids and times. It is destructive, so Alberto runs or schedules it (QA6). Until the purge exists, the app must not promise permanent deletion.
- **No automatic expiry** for stored documents: they stay for the life of the workspace unless Alberto sets a term.
- **Backup:** none for the files unless Alberto decides otherwise (F6, QA7).
- **Unfinished uploads** stay invisible and are cleared by the same purge.

### 5.9 Word and ZIP

| | Word | ZIP |
|---|---|---|
| **Main risk** | Macros in `.docm` and old `.doc` files. A `.docx` cannot hold macros (S17) but can hold links and embedded files | Can contain anything, programs included. OWASP does not recommend accepting it (S18) |
| **What we can check** | That the file is really a `.docx` and declares no macro part | The list of names and declared sizes, without unpacking |
| **What we cannot check** | Whether the content is harmful | Whether the content is harmful, or whether names and sizes are true |
| **Proposed limits** | `.docx` only; `.doc` and `.docm` refused; 25 MB | 25 MB; at most 200 files and 100 MB declared once unpacked; no password, no archive inside an archive, no program, script or macro file names, no unsafe paths. Never unpacked by the server |

- **No malware scan exists in Backbeat**, and none was found in the Supabase pages read. These limits reduce accidents; they do not make a file safe. A real scan means a new service that receives the files, which is a separate decision.
- **Download only, no preview.** The screen says the file was not scanned.
- **Proposal:** PDF and images first; Word and ZIP together in slice 6, because both need the same check of an archive's list. No package is expected for it; to confirm in that slice. Until then, a Word rider can be saved as PDF, and a ZIP press kit can be a link once slice 5 is live.

### 5.10 Links for riders and press kits

- Only `https` addresses of Google Drive, Google Docs and Dropbox. Backbeat never opens, checks, previews or copies them.
- The entry says "Opens in Google Drive" or "Opens in Dropbox" and that access is managed there. It opens in a new tab.
- The add screen warns that anyone holding the link may be able to open the file, depending on its sharing setting (S19).
- Deleting or restoring the entry follows the same rules as files, and never touches the file in Drive or Dropbox.

## 6. Impact and compatibility

| Area | E (recommended; A is the same without links) | B and C | D |
|---|---|---|---|
| App files | Booking and artist pages, both artist forms, one shared component, one service, one download route, the privileged client, static tests | The same screens plus workspace settings, connection routes, token service | The same screens, one action file |
| Data | One new table; no existing row changes | Document table plus a connection table with encrypted tokens | One table |
| Auth, roles | No change; reads the existing roles | Adds a second sign-in to a third party | No change |
| Runtime, build | No package | Likely packages; browser security headers reviewed | No package |
| Operations | Bucket, flag, purge, storage usage to watch | Provider console, app review, key rotation, reconnect support | None |
| Performance | Not measured. The server reads each file once at upload | Not measured. An extra provider call per action | None |
| Accessibility | Native file input, plain buttons, usable at phone width | Provider picker, not under our control | Text field |
| Documentation | New document page, architecture contract, backlog | The same, plus privacy policy | The same |

## 7. Slices, each with its own PR and rollback

| Slice | Content | Waits for | Rollback |
|---|---|---|---|
| 1. Database candidate | Migration, bucket file, preflight, postflight, rollback, local SQL tests. Nothing applied | Alberto's decision on this request | Close the PR. After an apply: withdraw functions and read access, keep table, rows and files |
| 2. Artist profile tab | Upload, download, delete, restore, older links. Flag off by default. Starts with the hosted check of U4 on staging, synthetic files | Alberto applies slice 1, creates the bucket, sets the flag | Flag off: placeholder returns, nothing is deleted |
| 3. Booking tab | The booking's own documents plus the artist's, read-only | Slice 2 | Revert the PR; rows and files stay |
| 4. Artist forms | Step 3 live in New and Edit; step 4 box removed (P12) | Slice 2 | Revert the PR |
| 5. Links | Drive and Dropbox links for riders and press kits | Slice 2, QA5 | Hide the links; entries stay |
| 6. Word and ZIP | The checks in 5.9, plus a small migration and bucket change to admit the types | Slice 2, QA4 | Refuse new uploads; stored files stay downloadable |
| 7. Contract link | Small additive migration: optional link from a signed copy to its contract | 013 applied, QA3 | Hide the link; the column stays |
| 8. Purge | Operator tool, dry run by default | QA6. **Before any production activation** | Stop running it. A purged file cannot be recovered |

Stop conditions: target or environment not certain, hosted check not as expected, or any read that crosses workspaces.

## 8. Acceptance criteria

All `NOT_RUN`: nothing is implemented.

| Check | Observable outcome | Test | Environment |
|---|---|---|---|
| AC1 | Every active member sees, uploads and downloads; a deactivated member, another workspace and a visitor get nothing | SQL role matrix; two-account check | Local, then staging |
| AC2 | A member deletes own uploads and is refused on a colleague's; Master and admin delete any | SQL, component | Local, then staging |
| AC3 | A browser session cannot list, read, write or sign anything in the bucket | Direct calls with a member session | Staging |
| AC4 | A renamed or oversized file is refused and never appears | Unit on bytes, hosted check | Local, then staging |
| AC5 | A download link stops working after 60 seconds; a deactivated member cannot obtain one | Hosted check | Staging |
| AC6 | A lost connection during upload never claims "nothing was saved" and never shows a half-finished file | Component | Local |
| AC7 | Delete hides at once; the person who deleted, a Master or an admin restores before the deadline; it is refused after it, and to an uploader when a Master or admin deleted | SQL with a controlled clock | Local |
| AC8 | An artist's rider appears on the booking read-only, with one stored file | Component, SQL | Local |
| AC9 | Uploading or deleting a signed copy leaves the contract record unchanged | SQL | Local |
| AC10 | No promoter path returns a document; scans and receipts tests pass unchanged | Static and SQL | Local |
| AC11 | Existing `artists.documents` entries are unchanged and still open | Component, before and after read | Local, then staging |
| AC12 | A signed contract is refused as a link and refused on an artist, also when the screen is bypassed | SQL | Local |
| AC13 | A link outside the allowed addresses is refused; deleting an entry makes no call to Drive or Dropbox | Unit, component | Local |
| AC14 | `.docm`, `.doc`, a renamed archive, a password-protected ZIP and one over the limits are refused | Unit on synthetic files | Local |
| AC15 | Flag off: every screen behaves as today | Component | Local |

## 9. Questions for Alberto

- **QA1.** Where do the files live: E (recommended), A alone, B, C or D?
- **QA2.** May the server credential serve a third feature, with its own flag and boundary (5.2)?
- **QA3.** May signed contracts uploaded by members be stored, given phase 1's "no stored PDF" (5.5)?
- **QA4.** Word and ZIP, with no malware scan: accept them in slice 6 with the limits in 5.9 (proposed), accept Word only, or wait for a scanning service?
- **QA5.** Links for riders and press kits: do you accept that a former member's saved link works until sharing changes in Drive or Dropbox?
- **QA6.** Deletion: 30 days to restore, then purge. Agreed? Who runs the purge, by hand or scheduled?
- **QA7.** Keep documents for the life of the workspace, with no file backup? If not, which term and which backup?
- **QA8.** Can you run a read-only count of artists with entries in `artists.documents`, on staging and production?
- **QA9.** Which Supabase plan, region and global file limit do staging and production have? Is 25 MB per file acceptable?
- **QA10.** No record of each download, as for receipts (proposed), or one, as for scans?
- **QA11.** After the decision, is slice 1 authorized as a local candidate and PR, with nothing applied?

## 10. Questions for Simone

None open. The answers of 2026-12-31 are P5–P12 in §1.

## 11. Work state and package

Paused: all implementation behind the Documents screens (F7).
Independent authorized work: none under this request. Scans and receipts continue under their own decisions.
Actions performed: read-only analysis of the repository and of public provider documentation; these documents, `docs/BACKLOG.md` F7 and `docs/HANDOVER.md`. No code, SQL, migration, dependency, prototype or external account.
Unrun checks: every acceptance check in §8; any hosted read.
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json`.
Delivery status: published for Alberto in the pull request that adds this folder; the PR text carries the manifest and ZIP hashes. The ZIP itself is on Simone's computer and has not been sent.
