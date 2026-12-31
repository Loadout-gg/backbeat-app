# Architecture request: ARCH-20261231-documents-storage / r01 / Where artist and booking documents live

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-31, with the product answers in §1; `docs/BACKLOG.md` F7
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `ee6f8f907067a49594c041453e8d8d4d18a0931e` (Merge PR #112). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Requested authorization: architecture and specification decision only. Migration bytes, bucket, credentials, implementation, staging apply, activation, merge and any production step are separate, later gates.

## 1. Decision in one sentence

Choose where the files behind the "Documents" screens live (the agency's Google Drive, the agency's Dropbox, or Backbeat's own private storage), so that every active member can open and add them and only the right people can delete them.

**Screens in scope, all placeholders today (E1–E4):** the booking tab Documents; the artist profile tab Documents; New artist and Edit artist, step 3 "Documents" and step 4 "Supporting documentation".

**Product answers by Simone (2026-12-31):**

| ID | Answer |
|---|---|
| P1 | Kinds: signed contracts; technical and hospitality riders; press kit and photos; an open "other" kind for documents that may come. Invoices and receipts were not selected. |
| P2 | View and upload: every active member of the workspace. |
| P3 | Delete: the person who uploaded the file, plus Master and admin. |
| P4 | Where files live: Simone asks Alberto to choose between Google Drive, Dropbox and our own storage. |

These are functional needs (AGENTS.md point 3). They do not activate any access, upload or deletion.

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
| A1 | ASSUMPTION | An agency wants its files available to colleagues without each needing a Google or Dropbox account. | QS2 |
| U1 | UNKNOWN | Supabase plan, region and global file limit of staging and production. Decides cost and the largest file. | Alberto, QA8 |
| U2 | UNKNOWN | How many artists have entries in `artists.documents`, and what they point to. | A read-only count by Alberto, QA7 |
| U3 | UNKNOWN | Which agencies use Drive or Dropbox, and on which plan. | Simone, QS2 |
| U4 | UNKNOWN | How Storage handles HEIC content types and the closed bucket policy in the hosted project. | Slice 2 hosted check, synthetic files |

## 4. Options and recommendation

Provider facts are from official pages read on 2026-12-31 (S1–S16 in EVIDENCE.md). "Unverified" marks what was not found there. Effort is relative size of the change, not time.

- **A. Own storage:** a private Supabase bucket plus one table, on the receipts pattern.
- **B. Google Drive:** the agency connects an account; Backbeat stores files there and keeps references.
- **C. Dropbox:** the same, with an app folder.
- **D. Links only:** members paste a link to a file kept elsewhere. A possible first step, not a full answer.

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

### Recommendation: A, own storage on the receipts pattern (not an approval)

1. **It is the only option where P2 and P3 hold for the file itself**, not only for its entry in Backbeat.
2. **Deactivating a member closes access at once**, without anyone tidying up sharing in another product.
3. **No tokens to an agency's Google or Dropbox account** to store, protect and renew, and no new company receiving contracts and photos.
4. **No new package**, and the design was already approved in shape for scans and receipts.
5. **It does not close the door:** an "import from Drive" button can be a later request that copies a file into this storage.

What A costs us: Backbeat becomes responsible for retention, deletion and backup of these files, and database backups do not cover them (F6). The pattern is also still unproven on hosted Storage (F4), so slice 2 starts with a hosted check.

**Why not D first.** D looks quick, but P3 needs a table for it too, links keep working for people who left, and photos and contracts would sit behind sharing settings nobody in Backbeat can see. If storage has to wait, D is acceptable for riders and press kits only, never for signed contracts.

**Why not B or C.** Both suit an agency that already lives in Drive or Dropbox, but they add a second place where access is decided. Between them, B has the narrower permission and shared drives that belong to the organization; C ties the app folder to one person.

## 5. Proposed design for A

### 5.1 Data and migration outline (no SQL)

One additive migration. The number and error codes are assigned at PR time; nothing is reserved. It does not depend on 013 or 014.

| Element | Proposal |
|---|---|
| Table | One new table for both screens. Each row belongs to a workspace and to **exactly one** of artist or booking, with same-workspace foreign keys |
| Kind | `signed_contract`, `technical_rider`, `hospitality_rider`, `press_kit`, `photo`, `other`. "Other" requires a short label written by the member |
| File facts | Original name, observed type, size, digest, random storage key. The key contains ids only, never the file name |
| People and times | Uploaded by and when; deleted by and when; restore deadline |
| States | `pending` (never shown) → `stored` → `deleted` → `purged`; a restore returns `deleted` to `stored` |
| Existing data | No row is changed. `artists.documents` stays as it is (5.4) |
| Bucket | One new private bucket, in a separate file run by Alberto, closed to browser sessions like the receipts one |

**Parents.** An artist or booking that still has documents cannot be hard-deleted, so no file is left without an owner; the app says why. This also adds a condition to the trash candidate (F30): a trashed booking keeps its documents, and its purge is refused until they are purged. Removing a whole workspace removes the rows but not the files: an operator must clear the files first.

### 5.2 Access rules

| Who | Can |
|---|---|
| Active member | See stored documents of the workspace, upload, download |
| Uploader, while an active member | Also delete and restore own uploads |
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

- **Types in the first version:** PDF, JPEG, PNG, HEIC, WebP: the receipts list, detected from the bytes. No Word, ZIP, video or audio (QS4). "Other" is an open kind, not an open file type.
- **Size:** 25 MB per file proposed, instead of 10 MB, for press kits and photos. The server reads the whole file to check it, so a higher limit costs memory and time and needs a measurement first. Files go straight from the browser to Storage, so Vercel's request limit (S15) does not apply.
- **No preview in the first version.** Files are downloaded. A recognized type is not a malware verdict.

### 5.4 One source of truth

- **Riders and press kit** belong to the artist. The booking tab shows them read-only, beside the booking's own documents, and never copies them. A rider agreed for one show is uploaded on the booking.
- **`artists.documents`:** stored entries stay visible as "older links". The app stops accepting new ones. No automatic conversion. Retiring the field is a later decision.
- **Step 3** uses the same component and list as the profile tab.
- **New artist:** the artist does not exist until it is saved, so files are uploaded after saving. A failed upload never loses the artist; the person retries from the profile.
- **Step 4 "Supporting documentation"** sits under allergies, diet and special needs. Files there would likely be **health data**, which P1 does not list. Proposal: remove the box and keep the text fields. Storing health documents needs its own decision (QA6, QS5).

### 5.5 Signed contracts and F26/F31

The contract record of migration 013 stays the only source for number, status, terms, amounts and bank details. The uploaded file is **evidence attached to it**, nothing more.

- The document row holds no number, amount, date or status of the contract, and the screen never asks for them.
- Uploading or deleting a signed copy never changes the contract's status, and marking a contract "signed" never requires a file.
- Until 013 is applied, a signed contract is a booking document with no link. Afterwards, slice 5 adds an optional link to a contract **of the same booking**. Older files are linked by hand, never guessed.
- Phase 1's "no stored PDF" was about contracts Backbeat generates. Generated PDFs remain unstored. Only a copy signed outside and uploaded by a member is stored, and only if Alberto agrees (QA3).

### 5.6 Promoter portal

Promoters get **nothing** from this feature: no policy, no function, no field in any portal reading, no link in the travel sheet. Portal logistics files keep the separate storage proposed in their own request. Sending a rider to a promoter means a member downloads it and sends it. Sharing from Backbeat would be a new request.

### 5.7 Photos and personal data

- Signed contracts can hold names, addresses, signatures and bank details. Photos show identifiable people and can carry the place where they were taken.
- The bucket is never public, and a photo here never becomes the artist's profile image automatically.
- Location data is **not** removed from photos in the first version: it would need an image library. The upload screen says files are kept as they are.
- Usage rights and photographer credit are not recorded (QS6).
- File names can contain personal data. They are shown to members and never written to logs, storage keys or download names.
- A request to erase someone's data is handled by delete plus purge (5.8).

### 5.8 Deletion, retention and backup

- **Delete** hides the document at once and blocks downloads. It can be restored for **30 days**, the same window as the trash (F30).
- **Purge** then removes the file through the Storage API, never by SQL, and keeps an empty row with ids and times. It is destructive, so Alberto runs or schedules it (QA4). Until the purge exists, the app must not promise permanent deletion.
- **No automatic expiry** for stored documents: they stay for the life of the workspace unless Alberto sets a term.
- **Backup:** none for the files unless Alberto decides otherwise (F6, QA5).
- **Unfinished uploads** stay invisible and are cleared by the same purge.

## 6. Impact and compatibility

| Area | A (recommended) | B and C | D |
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
| 4. Artist forms | Step 3 live in New and Edit; step 4 per QA6 and QS5 | Slice 2 | Revert the PR |
| 5. Contract link | Small additive migration: optional link from a signed copy to its contract | 013 applied, QA3 | Hide the link; the column stays |
| 6. Purge | Operator tool, dry run by default | QA4. **Before any production activation** | Stop running it. A purged file cannot be recovered |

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
| AC7 | Delete hides at once; restore works before the deadline and is refused after it | SQL with a controlled clock | Local |
| AC8 | An artist's rider appears on the booking read-only, with one stored file | Component, SQL | Local |
| AC9 | Uploading or deleting a signed copy leaves the contract record unchanged | SQL | Local |
| AC10 | No promoter path returns a document; scans and receipts tests pass unchanged | Static and SQL | Local |
| AC11 | Existing `artists.documents` entries are unchanged and still open | Component, before and after read | Local, then staging |
| AC12 | Flag off: every screen behaves as today | Component | Local |

## 9. Questions for Alberto

- **QA1.** Where do the files live: A (recommended), B, C, or D as a first step?
- **QA2.** If A: may the server credential be used for a third feature, with its own flag and boundary (5.2)?
- **QA3.** May signed contracts uploaded by members be stored, given phase 1's "no stored PDF" (5.5)?
- **QA4.** Deletion: 30 days to restore, then purge. Agreed? Who runs the purge, and is it by hand or scheduled?
- **QA5.** Retention and backup: keep documents for the life of the workspace, with no file backup? If not, which term and which backup?
- **QA6.** Agreed that health documents are excluded and the step 4 box is removed?
- **QA7.** Can you run a read-only count of artists with entries in `artists.documents`, on staging and production?
- **QA8.** Which Supabase plan, region and global file limit do staging and production have? Is 25 MB per file acceptable?
- **QA9.** Should each download be recorded, as for scans? Proposed: no, as for receipts; uploads, deletions and restores keep person and time.
- **QA10.** After the decision, is slice 1 authorized as a local candidate and PR, with nothing applied?

## 10. Questions for Simone

- **QS1.** Should the booking tab also show the artist's riders and press kit, read-only (5.4)? Proposed: yes.
- **QS2.** Do agencies already keep these files in Drive or Dropbox? Would they miss working on them there?
- **QS3.** Can a signed contract also belong to an artist, for example a management agreement? Proposed: no, bookings only at first.
- **QS4.** Are PDF and images enough to start, or do you need Word files or ZIP press kits?
- **QS5.** What was the "Supporting documentation" box in step 4 meant for? Can it go?
- **QS6.** Do photos need a credit or usage-rights note? Proposed: not in the first version.
- **QS7.** New artist: is it fine that files upload right after saving (5.4)?
- **QS8.** May the uploader also restore what they deleted, or only Master and admin? Proposed: both.

## 11. Work state and package

Paused: all implementation behind the Documents screens (F7).
Independent authorized work: none in this request. Scans and receipts continue under their own decisions.
Actions performed: read-only analysis of the repository and of public provider documentation; these documents, `docs/BACKLOG.md` F7 and `docs/HANDOVER.md`. No code, SQL, migration, dependency, prototype or external account.
Unrun checks: every acceptance check in §8; any hosted read.
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json`.
Delivery status: `DELIVERY_INCOMPLETE`. The commit and the ZIP are local to Simone's computer; Alberto cannot open them until Simone sends the ZIP or authorizes a push.
