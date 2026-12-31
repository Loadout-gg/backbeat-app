# Automatic permanent deletion of documents

**Decided by Alberto on Telegram, 2026-12-31 15:18** ([addendum](agents/decisions/ARCH-20261231-DOCUMENTS-STORAGE-R01.md#addendum-2026-12-31-1518-automatic-deletion)). **Nothing is built or turned on.** Migration 019 holds the database side; slice 2 builds the rest. Alberto still approves the exact scope and files. Points marked *proposed* are not his decision.

## Decided design

| Part | Decision |
|---|---|
| Trigger | One Vercel cron, once a day. More often is not allowed on the current plan, and the deploy would fail |
| Route | Protected by `CRON_SECRET`. Accepts no parameters |
| Credential | The documents server credential also does the cleanup, as for scans: dedicated SQL functions that only the server can run, no direct table access |
| Steps | As in `ops/supabase/booking-travel/purge-travel-documents.mjs`: the database claims expired rows, files are removed one at a time through the Storage API, then the database confirms |
| Turned on | Together with slice 2 |
| Production | The same `vercel.json` reaches it. With the flag off, the cron does nothing |
| Ruled out | `pg_net`: it writes the server key in a queue that other database roles can read |

## One run

1. Check `CRON_SECRET`; refuse the call if it is wrong or not set. Then check the flag; if it is off, stop without touching the database or Storage.
2. *Proposed:* clear expired links with `purge_links`. This is a database step only.
3. Claim **one** file with `purge_claim(1)`: a deletion past its 30 days, or an upload unfinished after 48 hours.
4. Remove that key through the Storage API and check that it is gone. A file that is already missing counts as removed.
5. Confirm with `purge_finish`, which refuses while the Storage catalog still lists the file. On any error, call `purge_fail` with a short code.
6. Repeat from step 3 until nothing is due or the time budget ends (*proposed:* 4 minutes, with the function limited to 5). The rest waits for the next day.
7. Log the counts of `purge_status`: no names, keys or ids.

**A restored file is never removed.** A restore works only before the deadline and a claim only from the deadline on, under the same row lock. A claimed document can never be restored.

## 019 against this design

| Point | In 019 | Fits a daily run? |
|---|---|---|
| Retry the next day | The wait after a failure started at 15 minutes and doubled up to 24 hours | **No, changed to at most 12 hours.** Vercel starts the run at any minute of its hour, so two runs can be 23 hours apart. From the eighth failure, a 24-hour wait would have skipped a day |
| Lease | 10 minutes | Yes. It is longer than a run (5 minutes) and ends long before the next day |
| Batch size | The caller chooses 1 to 100; the default is 20 | Yes. The run asks for 1 each time, so an interrupted run leaves at most one file claimed |
| Same file twice in a run | A failed file waits at least 15 minutes | Yes. It is not taken again in the same run |
| Run started twice, or overlapping | Each file goes to one worker, with a token | Yes |
| Server-only functions | `service_role` only; no table access | Yes, as decided |

## When something goes wrong

| Case | Result |
|---|---|
| The run fails, or Vercel skips it | Vercel does not retry. The next day's run continues |
| The run stops halfway | Finished files stay finished. The one in progress is taken again the next day |
| Storage is down or refuses | The row and its key stay, and the file is tried again the next day. It never gives up |
| Runs stop altogether | Files stay longer than 30 days. Nobody can restore them late |
| The free Supabase project is paused | Nothing runs until it is restored |

A file is normally removed within a day of its deadline.

*Proposed alert:* raise an error in our monitoring when a file has been claimed three times or more, or when the oldest due item is more than 2 days late.

**Not covered:** the files of a removed workspace. Its rows go with it, so no run can find them.

## Between the links slice and slice 2

The links slice comes first, and the daily run starts only with slice 2. In between:

- **A deleted link disappears at once.** For 30 days, the people allowed to restore it can still do so.
- **After 30 days nobody can see or restore it, but its row stays in the database, address included.** Nothing clears it until the daily run starts.
- **Its booking or artist cannot be deleted in that whole period,** not even after the 30 days. No button in the app frees it. A booking can be cancelled instead.
- **The app must not promise permanent deletion** until the daily run is on.

When slice 2 is turned on, the first runs clear every expired link, if Alberto accepts the proposal below. **If he does not, deleted links are never cleared and keep blocking.**

## Credential

A Supabase secret key opens the whole project: every table and every bucket. The Supabase page describes no way to limit it to one bucket. What limits it here is our own code: a separate factory, flag and module (QA2), only the documents functions, and `remove` only on the key just claimed, in the bucket `workspace-documents`.

`CRON_SECRET` is a different random value in each Vercel project. It can only start a run. A new value takes effect at the next deploy.

## For slice 2

- `LIFE-02` in `tests/unit/travel-documents-static.test.ts` forbids any cron in `vercel.json`. Slice 2 narrows it to allow exactly this one. **It must keep forbidding automatic cleanup of scans.**
- Alberto uploads a 25 MB file to a temporary space on staging. We then measure the server's check of a 25 MB file with the real bucket, at the start of slice 2.
- Vercel runs crons only on a project's production deployment. For `backbeat-staging` that is expected to be the `staging` branch; verify it there.

## Still open for Alberto

1. May the same daily run also clear expired links, from slice 2?
2. The exact scope and files of the cleanup on this candidate.
3. The time budget and the alert above.

## Sources

Read on 2026-12-31. Vercel: [cron usage and limits](https://vercel.com/docs/cron-jobs/usage-and-pricing) (updated 2026-11-05: once a day on Hobby, at any minute of the scheduled hour, more frequent expressions fail at deploy), [managing cron jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs) (updated 2026-12-11: `CRON_SECRET`, no retry, possible duplicates and overlap), [function limits](https://vercel.com/docs/functions/limitations). Vercel now calls Cron Jobs legacy and plans to migrate them to [Schedules](https://vercel.com/docs/schedules).

Supabase: [scheduled functions](https://supabase.com/docs/guides/functions/schedule-functions) (the `pg_net` queue), [delete objects](https://supabase.com/docs/guides/storage/management/delete-objects), [API keys](https://supabase.com/docs/guides/api/api-keys), [project pausing](https://supabase.com/docs/guides/platform/free-project-pausing).
