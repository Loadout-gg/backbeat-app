# Evidence for ARCH-20261219-workspace-invitations / r02

## Source authority

| Source | Authority | Use in r02 |
|---|---|---|
| [r01 EVIDENCE.md](../r01/EVIDENCE.md) (ledger E1–E22, schema excerpts, existing-vs-missing) | Repository observation at `e7dd76b` | Carried forward unchanged; re-pinned below |
| Simone's task brief of 2026-12-21 | Simone (product); relays Alberto's owner decisions | O1–O14 and S1–S4 below |
| Alberto's owner decisions | Owner (architecture, security, data, production) | **Relayed only.** No Telegram excerpt or decision file in the repository; confirmation on PR #97 requested (r02 OA7) |
| `AGENTS.md` "Alberto's decisions on Telegram", point 3; `docs/agents/git-workflow.md` | Governance | Decision split, gates |

## Baseline re-pin

The branch merged `origin/staging` `039155ec0607e9ad140b85ad140d177ed94aa66c` (Merge PR #93; BF02/BOOK-CRE-01 booking fixes). Every file pinned in [r01](../r01/EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline) was re-hashed at `039155e`:

- **Unchanged (24 files):** `AGENTS.md`, `docs/agents/architecture-decisions.md`, `docs/agents/architecture.md`, `docs/agents/decision-register.md`, the three decision files, the promoter-portal r01 request, `docs/access-foundation.md`, `docs/referente.md`, migrations 001, 003, 011, 013, 014, `lib/actions/workspace.ts`, `lib/actions/referente.ts`, `lib/supabase/{proxy,privileged,environment}.ts`, `app/auth/signup/page.tsx`, `app/dashboard/settings/page.tsx`, `PRODUCT.md`, `package.json`.
- **Changed (1):** `docs/BACKLOG.md`, now `ede5935a5214ebfd40ab54adf507e8c6d19391d74b0061cf141a16bcde5ca869` at `039155e` (F43 row from #93; unrelated to F4).
- Added pin: `docs/agents/git-workflow.md` `e81111224b3402d1865aeece92dbeba04c83fd87bfce243799140ccc92bf67bf`.

r01's file:line references therefore still hold.

## Owner decisions as relayed (Alberto)

| ID | Decision | r01 item |
|---|---|---|
| O1 | Accepts SP1, SP3, SP4 and the first slice of D11; no second workspace; no change to migration 011 | SP1/3/4, D11 |
| O2 | Master role is never assigned or removed via invitations or role change; nobody changes their own role or status | D1, D2 |
| O3 | Email from the app via Resend (D7-B), sender distinct from Auth, separate per-environment keys, server-side only; Alberto configures it and says when ready | D3, D7 |
| O4 | Copy-link also acceptable if bound to the email as in D4 | D3 |
| O5 | Token bound to the confirmed email, single-use, revocable, stored only as a hash, one generic rejection message, expiry max 7 days | D4 |
| O6 | Person already active in another workspace is rejected (5c); acceptance sets workspace selection only for someone with none | D5 |
| O7 | D6-A public route `/invite/<token>` with the stated headers; accepting requires sign-in | D6 |
| O8 | Deactivation changes status only; no forced logout, no deletion; data access ends at the next request; reactivation fails if the person is active in another workspace | D8 |
| O9 | Inactive members show name only; member and invitee emails visible to the Master only; expired or revoked invitations deleted after 30 days; inactive memberships kept while the workspace exists | D9 |
| O10 | K1: D9-R1 needs nothing (011 unchanged); D9-R2 out of the first slice | K1 |
| O11 | D10-A: invitations and memberships written only through DB functions, never by the client on `workspace_members`; on rollback accepted memberships stay active | D10 |
| O12 | U1: staging email code verified 17 Dec (QA-03..06); production configured but to be retested before inviting the first customer; config lives in Supabase | U1 |
| O13 | U3: no email variable on Vercel (staging 16 vars, production 18) | U3 |
| O14 | Applying, enabling and production stay with Alberto | Gates |

The QA-03..06 identifiers are not defined anywhere in the repository (search of `docs/` at `039155e`: no match). They are recorded as given.

## Product choices as relayed (Simone)

| ID | Choice | Effect |
|---|---|---|
| S1 | Start with copy-link; add the automatic email when Resend is ready (same token model) | Replaces SP2; D3-D |
| S2 | Expiry 7 days | D4.2 (within O5 cap) |
| S3 | Reactivation returns with the base role | R-B |
| S4 | A removed person may open their own agency | Needs a bootstrap change: r02 OA1 |

## Repository facts used for the new consequences

| ID | Fact | Location (at `039155e`) |
|---|---|---|
| N1 | Bootstrap refuses an inactive/pending-only user: `RAISE EXCEPTION 'Inactive or pending membership; contact your workspace administrator' USING ERRCODE = '42501'` | `migrations/003_access_foundation.sql:145` |
| N2 | `getCurrentWorkspaceId` throws `No active workspace membership` (ended-access screen needed) | `lib/actions/workspace.ts:128` |
| N3 | No scheduler for database cleanup: no `cron`/`pg_cron` in `migrations/` or `vercel.json` | `grep -rl 'pg_cron\|cron' migrations vercel.json` → no match |
| N4 | Highest migration file is `014_payment_receipts.sql`; slice 1 number stays "next unused, not reserved" | `ls migrations` |
| N5 | Multi-member staging acceptance list (master + admin + member A + member B + one inactive) and "no staging workspace with more than one active member" | `docs/referente.md:56-64` |

## Unknowns remaining

| ID | Unknown | Owner |
|---|---|---|
| U2 | Which of 011–014 are applied on staging | Alberto (OA3) |
| U4 | Whether the onboarding client already has an account | Simone (QS11) |
| U5 | Sending domain for Resend | Alberto (OA5) |
| U6 | Production Auth email retest result | Alberto (OA4) |
| U7 | Primary record of the relayed owner decisions | Alberto (OA7) |
