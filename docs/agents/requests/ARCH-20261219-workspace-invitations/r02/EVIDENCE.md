# Evidence for ARCH-20261219-workspace-invitations / r02

## Source authority

| Source | Authority | Use in r02 |
|---|---|---|
| [r01 EVIDENCE.md](../r01/EVIDENCE.md) (ledger E1–E22, schema excerpts, existing-vs-missing) | Repository observation at `e7dd76b` | Carried forward unchanged; re-pinned below |
| Simone's task briefs of 2026-12-21 and 2026-12-22 | Simone (product); relay Alberto's owner decisions and answers | O1–O23 and S1–S9 below |
| Alberto's owner decisions | Owner (architecture, security, data, production) | **Relayed only.** No Telegram excerpt or decision file in the repository |
| Simone's comment on PR #97 of 2026-12-21 (QS8–QS14) | Simone (product); primary record on GitHub | S6–S9 |
| `AGENTS.md` "Alberto's decisions on Telegram", point 3; `docs/agents/git-workflow.md` | Governance | Decision split, gates |

## Baseline re-pin

The branch merged `origin/staging` `8a0f852702a96730fe2dd0957d8911618b23b16e` (Merge PR #92, after #93 and #86). Every file pinned in [r01](../r01/EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline) was re-hashed there:

- **Unchanged (22 files):** `AGENTS.md`, `docs/agents/architecture-decisions.md`, `docs/agents/architecture.md`, `docs/agents/decision-register.md`, the three decision files, the promoter-portal r01 request, `docs/access-foundation.md`, `docs/referente.md`, migrations 001, 003, 011, 013, 014, `lib/actions/referente.ts`, `lib/supabase/{privileged,environment}.ts`, `app/auth/signup/page.tsx`, `app/dashboard/settings/page.tsx`, `PRODUCT.md`, `package.json`.
- **Changed (3):**
  - `docs/BACKLOG.md`, now `bff9de61fbc5b96c562cbaf7877931213eb64f98a45b13da67007cee800cae44` (unrelated rows);
  - `lib/actions/workspace.ts`, now `39ece60deb8fa98124076b342a489dc683c34a57f90b62f1cc1971d48ca53ba9` (#86: a failed status read is no longer "no workspace"; the active-membership check is unchanged);
  - `lib/supabase/proxy.ts`, now `73458ef063d11fe4d4759974e27486b9991c43724a4a580a756739c80b63f36a` (#86: a failed onboarding read offers Retry; public routes and the onboarding rule otherwise unchanged).
- Added pin: `docs/agents/git-workflow.md` `e81111224b3402d1865aeece92dbeba04c83fd87bfce243799140ccc92bf67bf` (unchanged).

r01's file:line references hold except those into the two changed `lib/` files, which refer to the r01 baseline.

## Owner decisions as relayed (Alberto)

| ID | Decision | r01 item |
|---|---|---|
| O1 | Accepts SP1, SP3, SP4 and the first slice of D11 (its link-before-email order is S1); no second workspace; no change to migration 011 | SP1/3/4, D11 |
| O2 | Master role is never assigned or removed via invitations or role change; nobody changes their own role or status | D1, D2 |
| O3 | Email from the app via Resend (D7-B), sender distinct from Auth, separate per-environment keys, server-side only; Alberto will configure Resend and will say when it is ready | D3, D7 |
| O4 | Copy-link also acceptable if bound to the email as in D4 | D3 |
| O5 | Token bound to the confirmed email, single-use, revocable, stored only as a hash, one generic rejection message, expiry max 7 days | D4 |
| O6 | Person already active in another workspace is rejected (5c); acceptance sets workspace selection only for someone with none | D5 |
| O7 | D6-A public route `/invite/<token>` with the stated headers; accepting requires sign-in | D6 |
| O8 | Deactivation changes status only; no forced logout, no deletion; data access ends at the next request; reactivation fails if the person is active in another workspace, and then changes nothing | D8 |
| O9 | Inactive members show name only; member and invitee emails visible to the Master only; expired or revoked invitations (only those) deleted 30 days after the earlier of expiry and revocation; inactive memberships kept while the workspace exists | D9 |
| O10 | K1: D9-R1 needs nothing (011 unchanged); D9-R2 out of the first slice | K1 |
| O11 | D10-A: invitations and memberships written only through DB functions, never by the client on `workspace_members`; on rollback accepted memberships stay active | D10 |
| O12 | U1: staging email code verified 17 Dec (QA-03..06); production configured but to be retested before inviting the first customer; config lives in Supabase | U1 |
| O13 | U3: no email variable on Vercel (staging 16 vars, production 18) | U3 |
| O14 | Applying, enabling and production stay with Alberto (confirmed 2026-12-21/22) | Gates, OA8 |
| O15 | Slice 1 approved within the r02 perimeter | OA7 |
| O16 | Support link `support@backbeat.show`, constant in `lib/support.ts`, on refusal and ended-access screens | Copy |
| O17 | Keep today's block for a person with only an inactive membership; support link on that screen | OA1 |
| O18 | Automatic deletion through `pg_cron`, part of the feature; Alberto will enable it on staging before the apply | OA2 |
| O19 | 011 and 012 applied on staging; 013 and 014 not | OA3 / U2 |
| O20 | OA4 and OA5 unchanged, Alberto's | U1, U5 |
| O21 | Join may accept without the link: invite bound to the confirmed email, checked server-side; workspace name visible only to that user | QS13 |
| O22 | A selection pointing to a workspace without an active membership counts as none | QS14-2 |
| O23 | "Name only" for inactive members applies to new F4 lists only; invite switch in the app only; production apply only when invites are turned on; migration number to whichever of #99 and #94 is applied first | QS8, D10, OA8 |

O15–O23 come from the 2026-12-22 brief (Alberto's answers of 2026-12-21/22).

The QA-03..06 identifiers are not defined anywhere in the repository (search of `docs/` at `039155e`: no match). They are recorded as given.

## Product choices as relayed (Simone)

| ID | Choice | Effect |
|---|---|---|
| S1 | Link before email: start with copy-link; add the automatic email when Resend is ready (same token model) | Replaces SP2; D3-D, D11 |
| S2 | Expiry 7 days | D4.2 (within O5 cap) |
| S3 | A successful reactivation returns with the base role; a refused one changes nothing | R-B |
| S4 | A removed person may open their own agency | Not adopted: Alberto keeps today's block (O17) |
| S5 | Open booking after a deactivation: back to "to assign", former referente's name shown until reassigned | K1 display, QS7 (SP4) |
| S6 | OA6 = B, in slice 1: accepting a new invite reactivates an inactive member under the reactivation rules | 5d |
| S7 | Reactivation refusals: one code, one neutral message; residual inference accepted for now, domain rule out of scope | QS12 |
| S8 | Team list for every active member; emails and pending invites Master only; Join before Create workspace | QS8, QS13 |
| S9 | Email sender and subject; first customer without an account; the three staging cases | QS9, QS11, QS14 |

## Repository facts used for the new consequences

| ID | Fact | Location (at `8a0f852`) |
|---|---|---|
| N1 | Bootstrap refuses an inactive/pending-only user: `RAISE EXCEPTION 'Inactive or pending membership; contact your workspace administrator' USING ERRCODE = '42501'` | `migrations/003_access_foundation.sql:145` |
| N2 | `getCurrentWorkspaceId` throws `No active workspace membership` (ended-access screen needed) | `lib/actions/workspace.ts:155` |
| N3 | No scheduler exists yet: no `cron`/`pg_cron` in `migrations/` or `vercel.json` (OA2 adds one with the candidate) | `git grep pg_cron\|cron -- migrations vercel.json` → no match |
| N4 | Highest migration file is `015_booking_payment_correction_version.sql`; the next number is contended by #99 and #94 (O23) | `ls migrations` |
| N5 | Multi-member staging acceptance list (master + admin + member A + member B + one inactive) and "no staging workspace with more than one active member" | `docs/referente.md:56-64` |

## Unknowns remaining

U2 and U4 are answered (O19, S9).

| ID | Unknown | Owner |
|---|---|---|
| U5 | Sending domain for Resend | Alberto (OA5) |
| U6 | Production Auth email retest result | Alberto (OA4) |
| U7 | Primary record of the relayed owner decisions and answers (none in the repository; not required to proceed, AGENTS.md) | Alberto |
