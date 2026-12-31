# Proposal: what starts the automatic permanent deletion

For Alberto. **Nothing here is approved, built or turned on.** Migration 019 holds the database side; this page is about what calls it and with which credential ([decision record](agents/decisions/ARCH-20261231-DOCUMENTS-STORAGE-R01.md), QA6). Provider facts were read on 2026-12-31 (sources at the end).

## Recommendation

- **Files: option A**, a Vercel schedule that calls one route of our app every 6 hours. Build and turn it on together with the first file slice, so no file is stored before deletion exists.
- **Links: a daily database job** (`pg_cron`) that calls `backbeat_document_purge_links()`. It needs no credential, and 017 already uses `pg_cron` on staging. Turn it on with the links slice. Without it, deleted links are never cleared and keep blocking the deletion of their booking or artist.

## What every option does

1. `purge_claim` takes up to 20 due files for 10 minutes: deletions past 30 days and uploads unfinished after 48 hours.
2. The caller removes each file through the Storage API.
3. `purge_finish` checks that Storage no longer lists the file, then empties the row. On an error, `purge_fail` records a short code and delays the retry: 15 minutes, doubling up to 24 hours.

**A restored file is never removed.** A restore works only before the deadline and a claim only from the deadline on, under the same row lock. A claimed document can never be restored.

Repeated or overlapping runs are safe: each file goes to one worker, and removing a missing file is harmless.

## Options for files

| | A. Vercel schedule → app route | B. Supabase Cron → Edge Function | C. GitHub Actions schedule → script |
|---|---|---|---|
| New parts | A `schedules` entry in `vercel.json`, one route, one secret, one flag. No package | `pg_net` extension, a first Edge Function with its own runtime and deploy, a Vault secret | A workflow file and repository secrets |
| Started by | Vercel, with `CRON_SECRET` in the `Authorization` header; the route refuses anything else, also when the secret is not set | `pg_cron` through `pg_net` | GitHub |
| Where the key lives | Vercel, server only, where the scans and receipts keys are planned | Supabase: Edge Functions receive the project's secret keys by default | GitHub: a new place for a key with full access |
| If a run fails | Not retried by Vercel. The next run, 6 hours later, continues | `pg_net` documents no retry; its default timeout is 2 seconds. The next run continues | The next run continues. GitHub may delay or drop runs |
| Runs by itself | Yes | Yes | Yes, but only from the default branch; in a public repository it stops after 60 days without activity |
| Main drawback | Schedules are in beta | Most new parts. If the secret key is used for the call, it sits readable in the `pg_net` queue while the request waits; a separate random secret avoids that | The key leaves the hosting providers |
| Cost | Free, see below | Free: 500,000 calls a month | Uses the account's Actions minutes; not checked |

**Why A:** it adds the fewest parts, keeps the key where the server path already needs it, and runs our own tested code.

If schedules in beta are not acceptable, the older Vercel Cron Jobs work with the same route. On Hobby they run once a day, which is enough. Vercel calls them legacy and will migrate them.

## Credential, exactly

- **What it can do:** a Supabase secret key acts as `service_role` and skips row-level security **in the whole project**: every table and every bucket. The Supabase page describes no way to limit a key to one bucket or function.
- **How we limit its use:** a separate secret key named for documents, so it can be revoked alone; its own factory, flag and single importing module (QA2); static tests on that boundary. The code calls only the five `purge_*` functions, and `remove` on the keys `purge_claim` returned, in the bucket `workspace-documents`. It never lists or empties the bucket.
- **In the database:** `service_role` has no direct access to the documents table.
- **`CRON_SECRET`:** a random value per Vercel project. It can only start a run; it reads and chooses nothing.
- **Timing:** Supabase is deprecating the old `anon` and `service_role` keys in early 2027. The scans and receipts code uses `SUPABASE_SERVICE_ROLE_KEY`, so this affects them too.

## When something goes wrong

| Case | Result |
|---|---|
| The run stops halfway | Files already finished stay finished. The others are free again after 10 minutes |
| The file is removed, then the run stops | The next run removes nothing and finishes the row |
| Storage is down or refuses | The row and its key stay, and the retry waits longer each time. It never gives up |
| Runs stop altogether | Nothing is lost and nothing can be restored late: the deadline still holds. Files stay longer than 30 days |
| The free Supabase project is paused | Nothing runs until it is restored. Supabase pauses free projects after about 7 days of low activity |
| The key is wrong or revoked | Every run fails and nothing is deleted |

**Someone must notice.** Each run should report `purge_status` (counts only, no names) and raise an error in our monitoring when a file has been claimed three times or more, or when the oldest due file is more than 2 days late.

**Not covered:** files of a removed workspace. The rows go with it, so no run can find them.

## Cost

| | Included | This job |
|---|---|---|
| Vercel Hobby: schedule runs | 5,000 a month, at most one every 15 minutes, started within a 15-minute window | About 120 a month |
| Vercel Hobby: function calls | 1,000,000 a month, 300 seconds each | About 120 a month |
| Supabase Free | 1 GB of files; no charge for removals found in the pages read | A few calls per run |

The Vercel plan is assumed to be Hobby, from the wording in the Git workflow. On Pro the limits are higher.

`vercel.json` is shared by the staging and live projects, so the schedule would exist in both. The route must do nothing while its flag is off, and the flag is set per project.

## To decide

1. Files: A, B or C?
2. Links: the daily `pg_cron` job, together with the links slice?
3. A separate secret key for documents, with the scope above?
4. Every 6 hours for files, and the two alert thresholds?

## Sources

Vercel (page dates 2026-11-12 to 2026-12-16): [schedules](https://vercel.com/docs/schedules), [limits](https://vercel.com/docs/schedules/limits), [delivery and retries](https://vercel.com/docs/schedules/concepts), [`CRON_SECRET`](https://vercel.com/docs/schedules/handle-runs), [Cron Jobs](https://vercel.com/docs/cron-jobs/usage-and-pricing), [function limits](https://vercel.com/docs/functions/limitations), [Hobby plan](https://vercel.com/docs/plans/hobby).

Supabase (no page date shown): [Cron](https://supabase.com/docs/guides/cron), [scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions), [function pricing](https://supabase.com/docs/guides/functions/pricing), [`pg_net`](https://supabase.com/docs/guides/database/extensions/pg_net), [function secrets](https://supabase.com/docs/guides/functions/secrets), [delete objects](https://supabase.com/docs/guides/storage/management/delete-objects), [API keys](https://supabase.com/docs/guides/api/api-keys), [project pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [signed upload address](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl), [resumable uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads). The 1 GB limit is from the decision record (QA9).

GitHub (no page date shown): [schedule event](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule).
