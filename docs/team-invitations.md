# Team and invitations (F4 slice 1)

Request: ARCH-20261219-workspace-invitations r02 (`docs/agents/requests/ARCH-20261219-workspace-invitations/r02/REQUEST.md` on `docs/arch-f4-workspace-invitations`, PR #97; not in this tree) with Simone's QS8–QS14 and Alberto's additions relayed on 2026-12-21. Classification: `WITHIN_APPROVED_PLAN` (Alberto approved r02 for slice 1; relayed by Simone, 2026-12-21).

**State: candidate. Migration `017` is NOT applied anywhere. Invitations are switched off by default (`TEAM_INVITES_ENABLED` unset). No email is sent (Resend is a later slice). Migration `011` is unchanged.**

## What exists

| Area | Behaviour |
| --- | --- |
| Invite | The Master enters an email and gets a link, shown once. The link is bound to that email, works once, for 7 days, and can be revoked. A new invite for the same email revokes the open one. Only the SHA-256 of the token is stored. |
| `/invite/<token>` | Public. Signed out: a generic page with sign-in/sign-up, no workspace name, no email, no token lookup. Signed in: an explicit "Accept invitation" button. Headers `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`. |
| Acceptance | The person joins as `member`. The confirmed account email must equal the invited email. Refused when the person is active in another workspace. An inactive membership in the inviting workspace is reactivated as `member` (OA6 = B). Already active in the inviting workspace: the invite is consumed, nothing else changes (5e). |
| Refusal | One message for invalid, expired, used, revoked, wrong email, unknown token: "This invitation is not valid. Ask for a new one." Active elsewhere: "This account already belongs to another workspace." Both carry the support link. |
| Onboarding | "Join <workspace>" is shown before "Create workspace" for a signed-in user whose confirmed email matches a valid invite; joining needs no link (QS13, confirmed by Alberto). |
| Team list (Settings › Team) | Every active member sees names, roles and statuses. Emails and pending invites: Master only. Inactive members: name and status only, for everyone (new F4 list only; the existing `workspace_members` read is unchanged). |
| Team list read | Read in pages of 500 with an exact count and a total order (`kind`, `user_id`, `invitation_id`); shown only when every counted row arrived exactly once, otherwise "Team management is not available." Display order is applied in the app: active members by name, then the others; invitations by expiry. |
| Deactivate / reactivate | Master only, never on self, never on a Master. Deactivation changes the status only (role kept in the row, 011 referente trigger runs unchanged). Reactivation returns the person as `member` and is refused, with the neutral copy "This person can't be reactivated.", when the person is active elsewhere. |
| Role change | Master only, `admin` ⇄ `member`, never on self, never to or from `master`. |
| Ended access | A deactivated member who opens the app sees "Your access to this workspace has ended. Contact the workspace owner." with the support link and a sign-out button. Such a person still cannot create a workspace (OA1); that failure shows the support link too. |
| Deletion after 30 days | Expired or revoked invites are deleted by a daily database job, 30 days after expiry/revocation. Accepted invites are kept (audit trail). |

## Database (migration `017_workspace_invitations.sql`)

- Guard: `backbeat.workspace_invitations_target` must be `development` or `hosted:hupkygptbvnzrihrlcxv`, matched against the synthetic `runtime_environment` marker; anything else, production included, is refused (`INVITES_017_*`).
- `workspace_members_one_active_per_user`: unique partial index on `workspace_members (user_id) WHERE status = 'active'`. The migration refuses to apply when any user already has more than one active membership (`INVITES_017_MULTIPLE_ACTIVE_MEMBERSHIPS`).
- `workspace_invitations` and append-only `workspace_member_audit`: RLS on, no policy, no grant to `anon`, `authenticated`, `service_role` or `PUBLIC`.
- All writes go through `SECURITY DEFINER` functions with `search_path = ''`, actor = `auth.uid()`, EXECUTE for `authenticated` only: `backbeat_invite_create`, `backbeat_invite_revoke`, `backbeat_invite_accept`, `backbeat_invite_accept_pending`, `backbeat_invite_pending_for_me`, `backbeat_member_set_status`, `backbeat_member_set_role`, `backbeat_workspace_team_list`. Internal (no EXECUTE for any app role): `backbeat_is_active_master`, `backbeat_invite_accept_core`, `backbeat_invite_purge`, `backbeat_member_audit_guard`.
- No policy, grant or column on `workspace_members`, `onboarding_status`, `workspaces` or `profiles` is changed. The client still has no INSERT/UPDATE/DELETE on `workspace_members`.
- SQLSTATEs: `BB070` invite not valid, `BB071` other workspace, `BB072` not allowed, `BB073` not reactivatable, `BB074` state changed, `BB075` audit append-only.
- Ops: `ops/supabase/workspace-invitations/{preflight,postflight,rollback}.sql`. Rollback drops the 017 functions, the schedule and the unique index, and renames both tables to `*_rollback_backup` (no data deleted). **Memberships created or reactivated by acceptance stay active after a rollback.**

## Flagged for Alberto

1. **OA2 mechanism (proposal).** The 30-day deletion is `pg_cron`: `cron.schedule('backbeat-invite-purge', '17 3 * * *', 'SELECT public.backbeat_invite_purge()')`. On a hosted target the migration refuses to apply without `pg_cron` (`INVITES_017_PG_CRON_REQUIRED`) and does not create the extension itself: enabling `pg_cron` on staging is an owner step before applying 017. Alternative if refused: a Vercel schedule calling a privileged route (needs a service credential; not built).
2. **Support link target.** One constant, `lib/support.ts` → `SUPPORT_LINK_HREF = "mailto:support@backbeat.show"`. Placeholder; target not decided.
3. **Interpretation of QS14-2 (Simone, Q7 = b).** "Sets the workspace selection only for someone with none": a selection that points to a workspace where the person has no active membership counts as "none", so a successful acceptance moves it to the new workspace. A selection backed by an active membership is never changed. To be confirmed.
4. **One active membership per person** is a new database constraint on an existing table (index only; no policy change). It also binds `backbeat_bootstrap_workspace`: a concurrent accept and create are serialized by the existing per-person advisory lock and the loser is refused.
5. **Stricter than r01 on reads.** No table grant on invitations or audit, even for the Master: the list and the pending-invite read are functions. No audit read exists in the app yet.
6. **Fail-closed cases.** An invitee whose row in the inviting workspace is `pending`, or is an inactive Master, is refused with the uniform message. The purge is not audited.
7. **Sign-up from an invite.** The invite path is never put in `emailRedirectTo`; the return is kept in the tab's `sessionStorage`. Confirming on another device lands on onboarding, where "Join <workspace>" appears.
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
| Team list per QS8 | SQL [TEAM-LIST]; `team-actions.test.ts`; `team-section.test.tsx` |
| Team list is complete or unavailable, never truncated (Codex P2 on #99) | `team-actions.test.ts` "TEAM LIST PAGING" (more rows than the PostgREST limit; missing count, empty or failed page, moving count, duplicate row) |
| Onboarding Join before Create (QS13) | SQL [QS13]; `onboarding-join.test.tsx` |
| Writes only through DB functions; no anon/PUBLIC EXECUTE | SQL [NO-DIRECT-WRITE], [NO-ANON], [MASTER-ONLY], [AC10]; static test |
| One active membership on every path, concurrent included | SQL [ONE-ACTIVE], [RACE accept/accept/create], [RACE reactivate/reactivate], [RACE accept/reactivate] (two sessions via dblink) |
| Deleted automatically after 30 days | SQL [PURGE], [OA2] |
| Isolation between two workspaces | SQL [ISOLATION] |
| OA1 block kept + support link | SQL [OA1]; `onboarding-join.test.tsx`; `ended-access.test.tsx` |
| Audit append-only | SQL [AUDIT] |
| Feature off by default | `team-actions.test.ts` "FLAG OFF"; `invite-page.test.tsx`; `team-section.test.tsx` |
| Rollback | SQL [ROLLBACK]; static test |

Red → green: five mutations of 017 each turn the suite red (email binding removed → [REFUSAL]; expiry check removed → [7-DAYS]; index not unique → postflight; reactivation keeps old role → [QS14-3]; self/master role guard removed → [MASTER-NEVER]); the unmodified file is green.

## Staging test plan (after Alberto applies 017; synthetic accounts only)

1. QS14-1: a person active in workspace B opens a valid invite to A → refused, still only in B.
2. QS14-2: a new confirmed account accepts → member of A, lands on A's dashboard; a person with an active selection is not moved.
3. QS14-3: deactivate a member of A, they join B, Master of A reactivates → "This person can't be reactivated."; without B, reactivation returns them as Member.
4. Isolation: Master of A cannot list, invite into, revoke in or change members of B; a member of A sees nothing of B.
5. Permissions per role: Master sees emails/invites and all actions; admin and member see names, roles, statuses only and no action; referente pickers still follow 011 (admin assigns anyone, member self-assigns).
6. Referente on deactivation and reactivation: deactivating a referente returns their artists and open bookings to "to assign" (011 unchanged); reactivation does not restore them.
7. Onboarding Join, wrong-email refusal, revoked link, used link, expired link (shortened by the operator on a synthetic row), flag off.
