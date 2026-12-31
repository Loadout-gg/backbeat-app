# Artist and booking documents (migration 019)

Status: **candidate, slice 1. Applied nowhere; the app does not use it.** Alberto approves the exact bytes, the staging target and the order, and applies them.

Authority: [decision record](agents/decisions/ARCH-20261231-DOCUMENTS-STORAGE-R01.md) of ARCH-20261231-documents-storage r01 (it wins over the [request](agents/requests/ARCH-20261231-documents-storage/r01/REQUEST.md)). Automatic permanent deletion: [decided design](workspace-documents-purge.md), built in slice 2.

## What 019 adds

One table, `workspace_documents`. Each row belongs to exactly one artist or booking of the same workspace.

| Rule | In the database |
|---|---|
| Kinds | `signed_contract`, `technical_rider`, `hospitality_rider`, `press_kit`, `photo`, `other`. `other` needs a label (1–80 characters); the others take none |
| Content | A file or a link, never both |
| Links | Only the two riders and the press kit. `https` on `drive.google.com`, `docs.google.com`, `dropbox.com` or `www.dropbox.com`; no user, port or other host. Title 1–200 characters |
| Signed contracts | Only on a booking, only as a file |
| Files | PDF, JPEG, PNG, HEIC, WebP, up to 25 MB (26,214,400 bytes). Word waits for slice 6; ZIP is refused |
| States | `pending` (never shown) → `stored` → `deleted` → `purged`. A restore returns `deleted` to `stored` |
| After purge | Only ids, kind and times stay |

`artists.documents` and every existing row, grant and policy are unchanged.

## Access

| Who | Can |
|---|---|
| Active member | Read stored documents; add a link; delete own uploads; restore an own upload they deleted themselves |
| Active Master or admin | Also delete and restore any document |
| Deactivated or pending member, other workspace, visitor | Nothing |
| Any browser session | No direct write. Storage key, digest and purge columns are not readable |
| Server (`service_role`) | Only the functions below; no table access |

A deleted document is listed only for the people who may restore it, until its deadline.

## Functions

| Function (`backbeat_document_…`) | Caller | Answer |
|---|---|---|
| `add_link(workspace, artist, booking, kind, url, title)` | Member | New id |
| `delete(workspace, document)` | Member | `deleted`, `already_deleted` |
| `restore(workspace, document)` | Member | `restored`, `already_stored` |
| `can_restore(workspace, uploaded_by, deleted_by)` | Read policy | About the session user only |
| `reserve`, `pending_path`, `finalize`, `authorize_download` | Server | Upload and download steps, each for a named person checked again here |
| `purge_links`, `purge_claim`, `purge_finish`, `purge_fail`, `purge_status` | Server | Permanent deletion |

| Error | Meaning |
|---|---|
| `BB080` | Not an active member, or not allowed on this document |
| `BB081` | No such artist, booking or document in this workspace |
| `BB082` | The document's state does not allow it |
| `BB083` | The restore window is closed |
| `BB084` | The values are not accepted |
| `BB085` | Storage does not confirm that the file is gone |

**The links slice needs only 019.** It lists with a `SELECT` on the granted columns (`state = 'stored'` for the list, `state = 'deleted'` for what this person may restore) and calls `add_link`, `delete` and `restore` with the member's own session. It needs no bucket and no server credential.

## Effect on deleting artists and bookings

| Path | Today | With 019 |
|---|---|---|
| Delete a booking (`deleteBooking`) | Refused when completed, with an event or with payments | Also refused (`23503`, `workspace_documents_booking_fkey`) while it has a document that is not purged. **The app would show "Unable to delete booking. Please try again."** Simone's decision: the links slice adds a clear message with the reason and the suggestion to cancel the booking instead |
| Delete an artist | No screen does it. Members hold the database permission, and it also deletes the artist's bookings | Refused while the artist, or any of their bookings, has a document that is not purged |
| Remove a workspace | Cascades | Still cascades and takes the rows. **The files stay in the bucket with no list of them** (r01 §5.1: an operator clears the files first) |
| Trash candidate (F30, not applied) | – | **Must change before it is applied.** See below |

A deleted document keeps blocking for its 30 days and until it is actually cleared. **Until slice 2 starts the daily run nothing is cleared, so a deleted link blocks its booking or artist for that whole time** ([details](workspace-documents-purge.md#between-the-links-slice-and-slice-2)). An unfinished upload blocks for up to 48 hours in the same way, and members cannot see it.

The F30 candidate, unchanged, does this with a booking that has documents (`tests/sql/workspace-documents-trash.sql`):

1. The booking can go to the trash, and members can still add documents to it.
2. **At purge time that one booking makes the whole `backbeat_trash_purge` call fail** (`23503`), so nothing else is purged either.

It needs three small changes: skip a booking whose documents are not purged (r01 §5.1), refuse new documents on a trashed booking (its `BB033` rule), and decide whether documents block the move to the trash or stay with the booking.

## Choices in these bytes, for Alberto's review

1. **Unfinished uploads expire after 48 hours.** An upload address lasts 2 hours, a resumable one 24. The decision gives no term.
2. **The `purge_*` functions are granted to `service_role` already**, as his decision of 15:18 allows, although nothing calls them before slice 2.
3. **An ex-admin who is not the uploader cannot restore**, even what they deleted.
4. **Purged rows stay** for the life of the workspace, without content.
5. **`purge_finish` fails closed.** It refuses if it cannot read the Storage catalog without row filtering. The preflight reports whether the hosted database allows it.

Decided by Simone on 2026-12-31: the four link hosts above, and that a second deletion changes nothing, so an uploader who deleted first can still restore after a Master deletes again.

## Apply, verify, roll back (Alberto only)

```sh
psql ... -f ops/supabase/workspace-documents/preflight.sql
psql ... -c "SET backbeat.workspace_documents_target = 'hosted:hupkygptbvnzrihrlcxv'" -f migrations/019_workspace_documents.sql
psql ... -f ops/supabase/workspace-documents/postflight.sql
```

The preflight must end with `READY_FOR_019`, the postflight with `ALL PASS`, and both must print the same access fingerprint. The bucket file, `storage-provision.sql`, is separate. Links do not need it; run it before the first file slice.

`rollback.sql` closes every function and the member read. It keeps the table, rows, files and foreign keys, so documented bookings still cannot be deleted. Opening again needs a forward file.

## Verification

- `tests/sql/workspace-documents.sql`: 157 checks on a throwaway PostgreSQL 17 with the staging shape (001–012, 015–018), including eleven two-session races.
- `tests/sql/workspace-documents-trash.sql`: 6 checks with 013, 014 and the F30 candidate.
- Eight deliberate faults put into copies of 019 (for example no deadline, no lease, or membership read before the row lock) were each caught by the suite.
- `tests/unit/workspace-documents-migration.test.ts`: static source contracts.
- **Not verified:** anything hosted. Auth and Storage are stand-ins. Real uploads, the bucket policy on Supabase, HEIC, and the catalog read in `purge_finish` need staging.
