# Decision record: ARCH-20261231-documents-storage / r01 (answers QA1–QA11)

Status: SPECIFICATION_APPROVED_BY_ALBERTO_TELEGRAM, option E with the changes below; SLICE_1_LOCAL_CANDIDATE_AND_PR_AUTHORIZED; MIGRATION_BYTES_APPLY_BUCKET_CREDENTIALS_AND_ACTIVATION_RESERVED_ALBERTO.

Request: [ARCH-20261231-documents-storage r01](../requests/ARCH-20261231-documents-storage/r01/REQUEST.md) at `0e82a9a337dd0f5bb130a7cd0dce28272f79cd7b` (PR #116), manifest SHA-256 `e1ae32c3c117aef317a87d957c8a03ded6feebc5217c3aac60991de4cf604437`. The request stays as delivered: its status line and its §9 still read as open, and this record answers them. Where the two differ, this record wins.

Decision owner: Alberto (`DerekLoadout`). Channel: Telegram, 2026-12-31 14:51. Authority for the channel: `AGENTS.md` "Alberto’s decisions on Telegram".

How it reached the repository: Simone relayed the answers in the agent's task brief of 2026-12-31. The agent did not see the message or a screenshot, and the brief is not marked as a verbatim quote. The text below is a record of the relayed answers, not a quotation. If it differs from Alberto's message, his message wins. Recorded by Claude Code on Simone's instruction; a recording is not an approval.

## Relayed answers

| Question | Answer |
|---|---|
| QA1 (where files live) | E, mixed: our own storage for files; Drive or Dropbox links only for riders and press kit. |
| QA2 (server credential) | Yes, with a separate factory, flag and module, as for receipts. |
| QA3 (signed contracts) | Yes: only signed copies uploaded by a member, and only on the booking. All active members see them, as already foreseen for contracts and bank accounts in 013. |
| QA4 (Word and ZIP) | Word: yes, in slice 6, with the limits of r01 §5.9. ZIP: no for now. A press kit with many photos often does not fit in 25 MB; links cover it. |
| QA5 (limit of links) | Yes, accepted. |
| QA6 (deletion) | 30 days to restore, then permanent deletion. It must be automatic and part of the feature, with no manual step by Alberto or by us. The slice 1 candidate already proposes the mechanism, because the table must provide for it. For now it does not rely on Supabase object versioning and lifecycle policies: they are in public alpha, and the `storage-js` 2.93.1 in use does not handle them. |
| QA7 (retention, backup) | Yes: kept for the life of the workspace, no file backup, as for scans. |
| QA8 (existing entries) | Staging: 2 artists, none with entries in `artists.documents`, read on 2026-12-31 at 14:08. Production not read: Alberto counts before slice 2. |
| QA9 (plan and limits) | Free plan for both: 1 GB of files, at most 50 MB per file, no automatic backup, not even of the database. Staging is in `eu-central-1`, production in `eu-central-2`. 25 MB per file is fine. He checks the global limit when he creates the bucket, and decides the production plan before the feature is turned on. |
| QA10 (download log) | None, as for receipts. |
| QA11 (slice 1) | Yes: local candidate and PR, nothing applied. He gets the files with their SHA-256, as for 018. |

**Before slice 2 starts uploading files,** Alberto tests uploads on staging with the scans feature: same mechanism, never turned on until now.

## Slice order

Alberto proposed to do the links right after slice 1, because they need no bucket, no server credential and no file deletion. Simone accepted on 2026-12-31. The slice numbers of r01 §7 are kept as names, so the answers above still point to the right slice.

| Order | Slice (r01 number) | Change from r01 |
|---|---|---|
| 1st | 1. Database candidate | Also proposes the automatic deletion mechanism |
| 2nd | 5. Links for riders and press kit | Was after slice 2; now right after slice 1 |
| 3rd | 2. Artist profile tab, files | Now after the links. Waits for Alberto's upload test with scans and his production count |
| 4th | 3. Booking tab | None |
| 5th | 4. Artist forms | None |
| 6th | 6. Word | ZIP leaves this slice |
| 7th | 7. Contract link | None; still waits for 013 |
| – | 8. Purge | Removed as a separate operator tool. Automatic deletion replaces it |

## Where r01 now reads differently

| r01 | Replaced by |
|---|---|
| §5.8, §7 slice 8: Alberto runs or schedules the purge; an operator tool, dry run by default | Automatic, no manual step (QA6) |
| §5.2: the server credential does only the reserve, check, finish and authorize steps | Automatic deletion of stored files needs a wider server credential, with its own steps, and something that starts them. The slice 1 candidate proposes both for Alberto's approval; neither is approved yet |
| §1 P7, §5.9, slice 6, AC14: ZIP accepted with limits | ZIP refused. P7 stays Simone's product need, not met for now; links cover riders and press kit only |
| §7: slice 5 waits for slice 2 | Slice 5 waits only for slice 1, applied by Alberto. It must therefore bring the document list, delete and restore for links, which r01 placed in slice 2 |
| §7 slice 2: starts with the hosted check of U4 | Alberto's test with scans comes first. Scans stop at 10 MB, so that test does not cover files up to 25 MB |
| F6, §4 "What E costs": database backups do not cover the files | On the current plan there is no automatic backup of the database either, so neither the files nor their list can be recovered from one |
| §4 cost row: Pro plan prices | The current plan is free, with 1 GB: about 40 files at the 25 MB limit |

## To settle in the slice 1 candidate

Notes by the agent, not Alberto's words:

- The deletion mechanism: what starts it, with which credential, how it retries, and how it never removes a file that was just restored. Files are removed through the Storage API, never by SQL (r01 S3). Unfinished uploads follow the same path.
- A link has no file: after 30 days only its entry is cleared.
- When automatic deletion is built and turned on. Proposed: together with slice 2, so no file is stored before it exists. Until then the app does not promise permanent deletion (r01 §5.8).
- How the links are switched on, since the flag of QA2 belongs to the file path.

A mechanism that needs a new service, extension, dependency or scheduled job is an architectural choice: the candidate describes it and Alberto decides. **He decided it at 15:18: see the addendum below.**

## Addendum, 2026-12-31 15:18: automatic deletion

Alberto's decision on Telegram, relayed by Simone in the agent's task brief of 2026-12-31. As above, the agent did not see the message; this is a record, not a quotation, and his message wins if it differs. It answers the deletion mechanism left open in "To settle in the slice 1 candidate" and in the §5.2 row above. Design: [automatic deletion](../../workspace-documents-purge.md).

| Point | Decision |
|---|---|
| Trigger | One Vercel cron, once a day (more often is not allowed on the current plan and the deploy would fail). It calls a route protected by `CRON_SECRET` that accepts no parameters |
| `pg_net` | No: it writes the server key in a queue that other database roles can read |
| Credential | The documents server credential may also do the cleanup, as for scans: dedicated SQL functions executable only by the server, no direct table access |
| Steps | As in `ops/supabase/booking-travel/purge-travel-documents.mjs`: the database claims expired rows, files are removed one at a time through the Storage API, then the database confirms |
| When | Turned on together with slice 2 |
| Production | The same `vercel.json` reaches production: with the flag off the cron does nothing |
| `LIFE-02` | The test in `tests/unit/travel-documents-static.test.ts` forbids crons in `vercel.json`. Slice 2 narrows it, but it must keep forbidding automatic cleanup of scans |
| 25 MB | Alberto also uploads a 25 MB file to a temporary space on staging. The server check is measured at the start of slice 2 with the real bucket |
| Approval | He approves the exact scope and files on the slice 1 candidate |

Not decided: clearing expired links. The candidate proposes that the same daily run does it from slice 2.

### Simone's product decisions, 2026-12-31

- A booking that cannot be deleted because of its documents gets a clear message with the reason and the suggestion to cancel the booking instead. Built in the links slice.
- Link hosts stay `drive.google.com`, `docs.google.com`, `dropbox.com` and `www.dropbox.com`.
- An uploader who deleted a document first may still restore it, even if a Master deletes it again.

## Not authorized by this decision

The migration bytes; applying them or any SQL on a hosted database; creating the bucket; setting credentials or flags; turning on links, uploads or automatic deletion; ZIP; connecting a Google or Dropbox account; any change to scans or receipts; promoter access; any `main` or production step. Merges keep their own gates: current-head `Quality`, a clean Codex review, and Alberto's check and apply where a slice needs the migration.

## Change control

Supersedes: none. Accepting ZIP, a file backup, a download log, another provider or a different restore period needs a new revision or decision.
