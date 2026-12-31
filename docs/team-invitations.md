# Team and invitations (F4 slice 1)

Request: ARCH-20261219-workspace-invitations r02 (`docs/agents/requests/ARCH-20261219-workspace-invitations/r02/REQUEST.md`, merged with PR #97) with Simone's QS8–QS14 and Alberto's additions relayed on 2026-12-21. Classification: `WITHIN_APPROVED_PLAN` (Alberto approved r02 for slice 1; relayed by Simone, 2026-12-21).

**State: merged into staging (PR #99, `d59c95b`, 2026-12-30). Migration `017` is applied on staging by Alberto (2026-12-22 15:23, recorded as `20261222142358 workspace_invitations_017_e980d49`, sha256 `3be170ec7d2a2877dd1c977e46d3af349a72cd826d5ab5d7ac68bccb049ea485`; postflight `ALL PASS 13/13` after the apply, on 2026-12-23 and again in his message of 2026-12-30 20:05; `pg_cron` active, automatic purge succeeded every night since 2026-12-23; relayed by Simone). It is immutable: any change needs a new migration. It is NOT applied in production. Invitations are switched off by default (`TEAM_INVITES_ENABLED` unset). In staging they are on: Alberto set it to `true` on `backbeat-staging` on 2026-12-30 at 19:28, on commit `14057ca`, after #99 and the remembered-invite fix (BACKLOG F52, #107), and it stays on for the next deploys. Production stays off. He checked the signed-out pages only (an unknown link offers sign-in and sign-up, a malformed one is refused). The account flow is partly done (2026-12-30, relayed by Simone; BACKLOG F4): joining from an invite as Member and the refusal of a used link are confirmed, also in Alberto's logs; a member sees no emails or actions, per Simone. Checked by Simone on staging on 2026-12-31: a revoked link and an account with the wrong email are refused, both OK. Expired link, deactivate and reactivate, and the two-workspace cases are still open. Staging has one accepted invitation. BACKLOG F53 (Firefox error screen while leaving the invite page) must be fixed before invites are turned on in production. No email is sent (Resend is a later slice). Migration `011` is unchanged.**

## What exists

| Area | Behaviour |
| --- | --- |
| Invite | The Master enters an email and gets a link, shown once. The link is bound to that email, works once, for 7 days, and can be revoked. A new invite for the same email revokes the open one. Only the SHA-256 of the token is stored. |
| `/invite/<token>` | Public. Signed out: a generic page with sign-in/sign-up, no workspace name, no email, no token lookup. Signed in: an explicit "Accept invitation" button. Headers `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`. |
| Acceptance | The person joins as `member`. The confirmed account email must equal the invited email. Refused when the person is active in another workspace. An inactive membership in the inviting workspace is reactivated as `member` (OA6 = B). Already active in the inviting workspace: the invite is consumed, nothing else changes (5e). |
| Refusal | One message for invalid, expired, used, revoked, wrong email, unknown token: "This invitation is not valid. Ask for a new one." Active elsewhere: "This account already belongs to another workspace." Both carry the support link. |
| Return to the invite | Sign-in, sign-up and the confirmation step return to the invite they were opened from. The exact invite path travels as `next` on every link and navigation between those pages and is kept in the tab's `sessionStorage`. The page's own `next` decides: an auth page opened without a valid one (sign-out, a redirect to sign-in, a typed address) forgets the earlier invite, so an abandoned invite never catches a later sign-in (F52). |
| Onboarding | "Join <workspace>" is shown before "Create workspace" for a signed-in user whose confirmed email matches a valid invite; joining needs no link (QS13, confirmed by Alberto). |
| Team list (Settings › Team) | Every active member sees names, roles and statuses. Emails and pending invites: Master only. Inactive members: name and status only, for everyone (new F4 list only; the existing `workspace_members` read is unchanged). |
| Team list read | Read in pages of 500 with an exact count and a total order (`kind`, `user_id`, `invitation_id`); shown only when every counted row arrived exactly once, otherwise "Team management is not available." Display order is applied in the app: active members by name, then the others; invitations by expiry. |
| Deactivate / reactivate | Master only, never on self, never on a Master. Deactivation changes the status only (role kept in the row, 011 referente trigger runs unchanged). Reactivation returns the person as `member`. **Every refused reactivation is one answer**: the database raises the same `BB073` / `MEMBER_NOT_REACTIVATABLE` (no detail, no hint) and the app shows "This person can't be reactivated.", whatever the cause (active elsewhere, caller not the Master, own row, unknown person, Master row, row not inactive, concurrent activation). Residual, accepted by Simone for now: a refusal of a person the Master sees as inactive still hints at a membership elsewhere; the domain rule is out of scope. |
| Role change | Master only, `admin` ⇄ `member`, never on self, never to or from `master`. |
| Ended access | A deactivated member who opens the app sees "Your access to this workspace has ended. Contact the workspace owner." with the support link and a sign-out button. Such a person still cannot create a workspace (OA1); that failure shows the support link too. |
| Deletion after 30 days | Expired or revoked invites are deleted by a daily database job, 30 days after the **earlier** of expiry and revocation (revoking an already expired invite does not restart the 30 days). Accepted invites are kept (audit trail). |
| Analytics | Vercel Analytics never receives an invite token: `beforeSend` (`lib/analytics.ts`, mounted by `components/backbeat-analytics.tsx`) replaces the token in `/invite/<token>` and in `?next=%2Finvite%2F<token>` on sign-in, sign-up and confirmation with `redacted` before a pageview or event is sent. |

## Database (migration `017_workspace_invitations.sql`)

- Guard: `backbeat.workspace_invitations_target` must be `development` or `hosted:hupkygptbvnzrihrlcxv`, matched against the synthetic `runtime_environment` marker; anything else, production included, is refused (`INVITES_017_*`).
- `workspace_members_one_active_per_user`: unique partial index on `workspace_members (user_id) WHERE status = 'active'`. The migration refuses to apply when any user already has more than one active membership (`INVITES_017_MULTIPLE_ACTIVE_MEMBERSHIPS`).
- `workspace_invitations` and append-only `workspace_member_audit`: RLS on, no policy, no grant to `anon`, `authenticated`, `service_role` or `PUBLIC`.
- All writes go through `SECURITY DEFINER` functions with `search_path = ''`, actor = `auth.uid()`, EXECUTE for `authenticated` only: `backbeat_invite_create`, `backbeat_invite_revoke`, `backbeat_invite_accept`, `backbeat_invite_accept_pending`, `backbeat_invite_pending_for_me`, `backbeat_member_set_status`, `backbeat_member_set_role`, `backbeat_workspace_team_list`. Internal (no EXECUTE for any app role): `backbeat_is_active_master`, `backbeat_invite_accept_core`, `backbeat_invite_purge`, `backbeat_member_audit_guard`.
- No policy, grant or column on `workspace_members`, `onboarding_status`, `workspaces` or `profiles` is changed. The client still has no INSERT/UPDATE/DELETE on `workspace_members`.
- SQLSTATEs: `BB070` invite not valid, `BB071` other workspace (told to the invited person only), `BB072` not allowed, `BB073` reactivation refused (the only code of a refused reactivation), `BB074` state changed, `BB075` audit append-only. `BB072` and `BB074` are never raised for a reactivation.
- Migration number: `017`, fixed. `016` belongs to #94; #91 takes the first free number when it restarts (Alberto, 2026-12-23).
- Postflight: a check that cannot be evaluated (NULL) is a FAIL. Every aggregated condition is `bool_and(coalesce(…, false))` and the summary is `ALL PASS` only for 13 rows that are all true.
- Ops: `ops/supabase/workspace-invitations/{preflight,postflight,rollback}.sql`. Rollback drops the 017 functions, the schedule and the unique index, and renames both tables to `*_rollback_backup` (no data deleted). **Memberships created or reactivated by acceptance stay active after a rollback.**

## Owner answers (Alberto, relayed by Simone on 2026-12-22)

Review of migration candidate 017 at `d6a05a1` (`2d6ce83` changed only `lib/actions/team.ts`).

- **OA2:** the `pg_cron` purge is accepted. `pg_cron` is active on staging (2026-12-23).
- **QS14-2:** the reading is accepted: a selection pointing to a workspace without an active membership counts as none.
- **Support link:** stays `mailto:support@backbeat.show`; the constant in `lib/support.ts` is unchanged.
- **Invite switch:** the switch in the app only (`TEAM_INVITES_ENABLED`) is fine. In production he applies 017 only when invites are turned on.
- **Migration number:** fixed as `017` (see Database).
- **Fixes required before apply** (after apply every change needs a new migration), done in this candidate: one refusal for every refused reactivation; purge counted from the earlier of expiry and revocation; postflight NULL = FAIL; invite token stripped from Vercel Analytics.

These answers did not approve an apply, merge or activation: 017 changed after the review. Alberto then applied the final file on staging (2026-12-22). On 2026-12-23 he allowed the merge of #99 once `Quality` and Codex are clean on the new commit, with no further check by him. Activation of `TEAM_INVITES_ENABLED` on staging follows #99 and BACKLOG F52.

## Flagged for Alberto

Items 1 to 3 are answered above and kept for the record.

1. **OA2 mechanism (proposal).** The 30-day deletion is `pg_cron`: `cron.schedule('backbeat-invite-purge', '17 3 * * *', 'SELECT public.backbeat_invite_purge()')`. On a hosted target the migration refuses to apply without `pg_cron` (`INVITES_017_PG_CRON_REQUIRED`) and does not create the extension itself: enabling `pg_cron` is an owner step before applying 017 (done on staging; still needed in production). Alternative if refused: a Vercel schedule calling a privileged route (needs a service credential; not built).
2. **Support link target.** One constant, `lib/support.ts` → `SUPPORT_LINK_HREF = "mailto:support@backbeat.show"`. Placeholder; target not decided.
3. **Interpretation of QS14-2 (Simone, Q7 = b).** "Sets the workspace selection only for someone with none": a selection that points to a workspace where the person has no active membership counts as "none", so a successful acceptance moves it to the new workspace. A selection backed by an active membership is never changed. To be confirmed.
4. **One active membership per person** is a new database constraint on an existing table (index only; no policy change). It also binds `backbeat_bootstrap_workspace`: a concurrent accept and create are serialized by the existing per-person advisory lock and the loser is refused.
5. **Stricter than r01 on reads.** No table grant on invitations or audit, even for the Master: the list and the pending-invite read are functions. No audit read exists in the app yet.
6. **Fail-closed cases.** An invitee whose row in the inviting workspace is `pending`, or is an inactive Master, is refused with the uniform message. The purge is not audited.
7. **Sign-up from an invite.** The invite path is never put in `emailRedirectTo`; the return is carried as `next` between the auth pages and kept in the tab's `sessionStorage` (F52). Confirming on another device lands on onboarding, where "Join <workspace>" appears.
8. **Flag scope (Simone, Q6 = a).** With `TEAM_INVITES_ENABLED` off, only invite create/revoke/accept, `/invite` and onboarding Join are off. The team list, deactivate, reactivate and role change work as soon as 017 is applied. Before 017 is applied, Settings › Team shows "Team management is not available."
9. Role `master` is shown as "Owner".
10. No decision-register row was added (governance files are Alberto's).

## Rule → test map

SQL: `tests/sql/workspace-invitations.sql` (executed on a throwaway local PostgreSQL 17 cluster, `PG_BIN=… sh tests/sql/run-local.sh workspace-invitations`; label prefix in brackets). Unit/component: Vitest.

| Rule | Tests |
| --- | --- |
| Target guard, production refused | SQL [guard]; `workspace-invitations-migration.test.ts` |
| Stored only as hash | SQL [HASH-ONLY]; `team-actions.test.ts` "HASH ONLY"; static test |
| Bound to the confirmed email | SQL [REFUSAL], [QS13] |
| Single use | SQL [SINGLE-USE] |
| Revocable | SQL [REVOCABLE]; `team-section.test.tsx` |
| Expiry 7 days | SQL [7-DAYS]; static test |
| One generic refusal message | SQL [REFUSAL]; `team-actions.test.ts` "UNIFORM REFUSAL"; `invite-page.test.tsx` |
| `/invite/<token>` public, headers | `team-proxy.test.ts`; `tests/runtime/security-headers.test.cjs`; `invite-page.test.tsx` |
| Accepting requires sign-in | SQL [NO-ANON]; `team-actions.test.ts`; `invite-page.test.tsx` |
| Accept as member; selection only when none (QS14-2, Q7) | SQL [ACCEPT], [QS14-2], [Q7] |
| Refused when active elsewhere (5c, QS14-1) | SQL [QS14-1]; `team-actions.test.ts` "5c" |
| 5e no-op | SQL [5e] |
| OA6 = B reactivation by invite | SQL [OA6-B] |
| Master never assigned/removed; nobody changes own role or status | SQL [MASTER-NEVER], [STATUS], [ROLE]; `team-actions.test.ts`; `team-section.test.tsx`; static test |
| Deactivation changes status only; 011 referente unchanged | SQL [STATUS], [REFERENTE] |
| Reactivation refused if active elsewhere, returns as member (QS14-3), neutral copy | SQL [QS14-3]; `team-actions.test.ts` "NEUTRAL"; `team-section.test.tsx` |
| One answer for every refused reactivation (15 causes: same SQLSTATE, message, detail, hint; nothing written) | SQL [ONE-REFUSAL]; `team-actions.test.ts` "NEUTRAL"; static test |
| "Previously: <name>" on an open booking whose referente was deactivated (K1, Simone): name only, newest clearing only, absent on any failed read, no database change | SQL [PREVIOUSLY]; `former-referente.test.ts`; `previous-referente.test.tsx` |
| Team list per QS8 | SQL [TEAM-LIST]; `team-actions.test.ts`; `team-section.test.tsx` |
| Team list is complete or unavailable, never truncated (Codex P2 on #99) | `team-actions.test.ts` "TEAM LIST PAGING" (more rows than the PostgREST limit; missing count, empty or failed page, moving count, duplicate row) |
| Onboarding Join before Create (QS13) | SQL [QS13]; `onboarding-join.test.tsx` |
| Writes only through DB functions; no anon/PUBLIC EXECUTE | SQL [NO-DIRECT-WRITE], [NO-ANON], [MASTER-ONLY], [AC10]; static test |
| One active membership on every path, concurrent included | SQL [ONE-ACTIVE], [RACE accept/accept/create], [RACE reactivate/reactivate], [RACE accept/reactivate] (two sessions via dblink) |
| Deleted automatically 30 days after the earlier of expiry and revocation | SQL [PURGE] (p4: expired 34 days ago, revoked 29 days ago, deleted; p6: revoked 29 days ago before its expiry, kept), [OA2]; static test |
| Postflight: NULL is FAIL | SQL [POSTFLIGHT-NULL] (a function without `search_path` fails check 7 and the summary); static test |
| Invite token never sent to Vercel Analytics | `analytics-invite-token.test.ts`; `invite-return-flow.test.tsx` "PRIVACY" |
| An abandoned invite is forgotten; one in progress survives login, sign-up, confirmation, close/reopen and reload (F52) | `invite-return-flow.test.tsx` |
| Isolation between two workspaces | SQL [ISOLATION] |
| OA1 block kept + support link | SQL [OA1]; `onboarding-join.test.tsx`; `ended-access.test.tsx` |
| Audit append-only | SQL [AUDIT] |
| Feature off by default | `team-actions.test.ts` "FLAG OFF"; `invite-page.test.tsx`; `team-section.test.tsx` |
| Rollback | SQL [ROLLBACK]; static test |

Red → green: five mutations of 017 each turn the suite red (email binding removed → [REFUSAL]; expiry check removed → [7-DAYS]; index not unique → postflight; reactivation keeps old role → [QS14-3]; self/master role guard removed → [MASTER-NEVER]); the unmodified file is green. 2026-12-22 fixes, each red before the fix: [STATUS]/[ONE-REFUSAL] (three codes for a refused reactivation; a `DETAIL` on one cause also turns [ONE-REFUSAL] red), [PURGE] (p4 kept), [POSTFLIGHT-NULL] (check 7 passed and the summary said `ALL PASS 13/13` for a function without `search_path`), `team-actions.test.ts` "NEUTRAL" (`BB072`/`BB074` gave other copy), `analytics-invite-token.test.ts` "WIRING" (no `beforeSend`).

## Staging test plan (017 applied on staging 2026-12-22; invites on since 2026-12-30; account flow partly done, see the state above; synthetic accounts only)

1. QS14-1: a person active in workspace B opens a valid invite to A → refused, still only in B.
2. QS14-2: a new confirmed account accepts → member of A, lands on A's dashboard; a person with an active selection is not moved.
3. QS14-3: deactivate a member of A, they join B, Master of A reactivates → "This person can't be reactivated."; without B, reactivation returns them as Member. The same message for any other refused reactivation (for example a second click on a person already reactivated in another tab).
4. Isolation: Master of A cannot list, invite into, revoke in or change members of B; a member of A sees nothing of B.
5. Permissions per role: Master sees emails/invites and all actions; admin and member see names, roles, statuses only and no action; referente pickers still follow 011 (admin assigns anyone, member self-assigns).
6. Referente on deactivation and reactivation: deactivating a referente returns their artists and open bookings to "to assign" (011 unchanged); reactivation does not restore them. The open booking shows "Previously: <name>" in the booking list and on the booking page, for every active member, until someone is assigned; completed and cancelled bookings do not show it.
7. Onboarding Join, wrong-email refusal, revoked link, used link, expired link (Simone creates the invite and sends Alberto the invited email; he expires it). Flag off: no new check needed; before activation the invite page answered "Invitations are not available" (Alberto, 2026-12-30).
8. Analytics (browser network tab on staging, with invites on): open `/invite/<token>` signed out, then Sign in; no request to `/_vercel/insights/*` contains the token (the URL shows `/invite/redacted`). NOT_RUN locally: the Vercel script is not loaded in development.
9. Remembered invite (F52, with invites on): open an invite signed out, choose Sign in, then open `/auth/login` in the same tab and sign in → dashboard, not the invite. Again from the invite: Sign in → Sign up → register → close the confirmation → Continue confirmation → confirm → back on the invite.
