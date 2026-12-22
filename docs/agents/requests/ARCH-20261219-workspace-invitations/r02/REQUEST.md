# Architecture request: ARCH-20261219-workspace-invitations / r02 / Workspace invitations and member activation (F4, first slice)

Status: OWNER_DECISIONS_RECORDED; slice 1 approved by Alberto within this r02 perimeter (relayed by Simone) and implemented as a candidate in PR #99, not here. Migration bytes, staging apply, enabling, email setup and production are **not** approved.
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-21 ("PR97 Backbeat": write r02), then Simone's brief of 2026-12-22, which corrects this text in place (same perimeter, no r03) and relays Alberto's answers of 2026-12-21/22. Earlier inputs: r01 brief and addendum of 2026-12-19; `docs/BACKLOG.md` F4 (P0).
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `8a0f852702a96730fe2dd0957d8911618b23b16e` (Merge PR #92), merged into `docs/arch-f4-workspace-invitations`. Of the files pinned in r01, `docs/BACKLOG.md`, `lib/actions/workspace.ts` and `lib/supabase/proxy.ts` changed since (#93, #86, #92); the rest are identical. See [EVIDENCE.md](EVIDENCE.md).
Supersedes: [r01](../r01/REQUEST.md). r01 holds the full options, consequences and evidence ledger (E1–E22). r02 changes only the decision state and does not repeat r01's option tables.
Authority note: the owner decisions and answers below are recorded as **relayed by Simone** (briefs of 2026-12-21 and 2026-12-22). The repository has no primary record of them, such as a Telegram excerpt or a decision file. Under AGENTS.md ("Alberto's decisions on Telegram") agents proceed on an OK that Alberto has given.

## 1. Decision in one sentence

Alberto accepts the first slice: Master-only invitations, an email-bound single-use token, a public `/invite/<token>` route, deactivation by status flip and database-function-only writes. Simone starts it with a copyable link and will add automatic email through Resend later on the same token model. No second workspace is created and migration 011 is not changed.

## 2. Decision table r01 → r02

| ID | r01 (recommendation / preference) | r02 (recorded decision) | Decided by |
|---|---|---|---|
| D1 | D1-A Master only (SP1) | **D1-A accepted.** Only the active Master invites, revokes, deactivates, reactivates and changes roles | Alberto (SP1 accepted) |
| D2 | D2-A + Master role change in slice 1 (SP3); guards proposed | **D2-A + role change accepted** (SP3). Guards: `master` is **never** assigned or removed through an invitation or a role change. **Nobody changes their own role or status.** The Master changes `member` ↔ `admin` | Alberto |
| D3 | D3-B email from the start (SP2); D3-D fallback | **D3-D: copyable link first, automatic email added when Resend is ready, same token model.** The order (link before email) is Simone's choice. Alberto's condition: a copy-link is acceptable if bound to the email as in D4 | Simone (link before email), Alberto (security condition) |
| D4 | Email-bound, sha256, single-use, revocable, 7 days, uniform refusal | **Accepted.** Token bound to the confirmed email; single use; revocable; stored only as a hash; one generic refusal message; expiry **at most 7 days** (owner cap). Simone: **7 days** | Alberto (properties, cap), Simone (7 days) |
| D5 | 5c-A refuse; acceptance may set selection | **5c: a person already active in another workspace is refused.** Acceptance sets the workspace selection **only for someone with none** (5b); a selection pointing to a workspace where the person has no active membership counts as none (QS14-2). 5f (own workspace created before accepting) follows 5c | Alberto |
| D6 | D6-A `/invite/<token>` + accept function | **D6-A accepted** with the stated headers (`Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`). **Accepting requires sign-in** | Alberto |
| D7 | D7-B Resend + Auth custom SMTP; D7-A fallback | **D7-B for application email: Resend**, sender **distinct from Auth**, **separate keys per environment**, **server-side only**. **Alberto will configure Resend and will say when it is ready**; this has not happened yet. Not in the first slice (D3-D) | Alberto |
| D8 | D8-A status flip + R-A | **D8-A accepted:** status change only, **no forced logout, no deletion**; data access ends at the next request. **Reactivation fails if the person is active in another workspace.** A **successful** reactivation returns the person with the **base role** (`member`, R-B); a refused one changes nothing, neither role nor status | Alberto (mechanism, guard), Simone (base role) |
| D9 | D9-A names kept; K1 open | **Inactive members show name only.** Member and invitee **emails visible to the Master only.** **Expired or revoked invitations are deleted 30 days after the earlier of expiry and revocation**; no other invitation is deleted by this rule. **Inactive memberships kept while the workspace exists** | Alberto |
| K1 | D9-R1 vs D9-R2 | **D9-R1: 011 unchanged; D9-R2 is out of the first slice** (Alberto). **How the open booking is shown after a deactivation is Simone's choice:** it returns to "to assign" and shows the former referente's name from the audit until it is reassigned | Alberto (011 unchanged, no D9-R2), Simone (display; SP4) |
| D10 | D10-A definer functions + invitation table | **D10-A accepted:** invitations and memberships are written only through database functions, never by the client on `workspace_members`. **On rollback, accepted memberships stay active** | Alberto |
| D11 | Slice 1 with email (2b) | **First slice accepted**, as amended in §5: no second workspace, no 011 change (Alberto). **Copy-link instead of 2b, i.e. link before email, is Simone's choice** | Alberto (slice), Simone (link before email) |
| SP1 | Master only invites | Accepted | Alberto |
| SP2 | Automatic email from the start | **Replaced by Simone (2026-12-21):** copy-link first, email when Resend is ready | Simone |
| SP3 | Join as `member`; Master changes role | Accepted | Alberto |
| SP4 | Immediate loss of access; name kept and reassignable | Accepted. "Immediate" means **data access ends at the next request** with no forced logout (D8). "Name kept" uses D9-R1 | Alberto |

### Hosted facts reported by Alberto (r01 unknowns)

| ID | r01 | r02 |
|---|---|---|
| U1 | Unknown hosted Auth email | **Staging:** sign-up email code verified on 17 Dec (QA-03..06). **Production:** configured, but **must be retested before the first customer is invited**. The configuration lives in Supabase. Repository evidence: none (owner readback, relayed) |
| U3 | Unknown Vercel env vars | **No email variable on Vercel** (staging 16 vars, production 18). Names not listed |
| U2 | Which of 011–014 are applied on staging | **Answered (OA3):** 011 and 012 are applied on staging; 013 and 014 are not |
| U4 | Client already has an account? | **Answered (QS11):** the first customer is invited with an email that has no Backbeat account yet |
| U5 | Sending domain | **Still open.** Part of Alberto's future Resend setup (OA5) |

## 3. Consequences of the recorded decisions

- **Order of the first slice.** The copy-link slice does not wait for Resend. It still needs the hosted Auth sign-up email, because an invitee without an account must receive the six-digit code. This works on staging (U1). On production it must be retested before the first customer is invited.
- **Email phase.** Adding Resend later is additive: one server-only sender module and one per-environment key, sending a link with the same token, from a sender distinct from Auth. Alberto alone will set the key and domain. Until he says Resend is ready, no email code path is enabled.
- **Email binding and copy-link.** A forwarded link cannot add a stranger. Acceptance checks the signed-in user's **confirmed** email against the invitation, on the server. An invalid, expired, used, revoked or wrong-email invitation always gives the same generic refusal; an account active in another workspace gets its own message (QS12).
- **Join without the link (QS13).** Onboarding may accept a pending invitation without the token, because the invitation is bound to the confirmed email and the check runs on the server. The workspace name is visible only to that signed-in user.
- **Deactivation.** A deactivated member keeps a valid session until the token expires (A1 in r01), but row-level security returns no business rows from the next request. The app shows an ended-access screen instead of throwing (`getCurrentWorkspaceId`, r01 F6). Nothing is deleted.
- **Reactivation guard.** Reactivation checks that the person has no `active` membership elsewhere. Only if it succeeds does the role return to `member`. If it is refused, nothing changes: status and role stay as they were. Every reactivation refusal gives one code and one neutral message (QS12). The Master may still infer from a refusal that the person is active elsewhere; Simone accepts this residual inference for now, and a domain rule is out of scope.
- **Removed person opens their own agency.** Simone would allow it, but Alberto keeps today's block (OA1): a user whose only membership is `inactive` cannot create a workspace ("Inactive or pending membership; contact your workspace administrator", r01 F5). `backbeat_bootstrap_workspace` is unchanged. That screen shows the support link.
- **Support link.** `support@backbeat.show`, one constant in `lib/support.ts`, on the refusal and ended-access screens and on the OA1 screen.
- **30-day deletion.** It applies only to expired or revoked invitations and counts from the **earlier** of expiry and revocation, so revoking an already expired invitation does not restart the 30 days. It runs automatically through `pg_cron` (OA2) and is part of the feature. Alberto will enable `pg_cron` on staging before the migration is applied. The repository has no scheduler today.
- **Referente (011).** 011 is applied on staging. Its membership-end trigger clears the referente on the person's artists and open bookings at deactivation; reactivation does not restore them. The "Previously: <name>" label reads the 011 audit table.
- **One active membership per person.** The rule behind 5c and the reactivation guard is enforced in the database on every path, not only by checks in the functions: concurrent accept, workspace creation and reactivation cannot leave a person active in two workspaces. The mechanism is part of the candidate migration, whose bytes Alberto approves (OA8).
- **Name visibility.** A name read for history labels and the team list returns active **and inactive** members of the same workspace. Inactive members are shown by name only (D9-A). This "name only" rule applies to the **new F4 lists only**; the existing `workspace_members` read is unchanged (QS8). Emails are returned only to the active Master.

## 4. Owner points: answers of 2026-12-21/22 (relayed)

| ID | Point | Answer | State |
|---|---|---|---|
| OA1 | May a person whose only membership is `inactive` create their own workspace? | **Keep today's block**; support link on that screen. No bootstrap change | Closed |
| OA2 | Mechanism for the 30-day deletion | **Automatic, through `pg_cron`, part of the feature.** Alberto will enable `pg_cron` on staging before the apply | Closed; enabling is an owner step |
| OA3 | Which of 011–014 are applied on staging | **011 and 012 applied; 013 and 014 not** | Closed |
| OA4 | Production Auth email retest before the first customer (U1) | Unchanged, Alberto's | Open (Alberto) |
| OA5 | Resend readiness: sending domain (U5), sender, per-environment keys | Unchanged, Alberto's. Gate for the email phase only | Open (Alberto) |
| OA6 | 5d: an `inactive` member of **this** workspace who receives a new invite | **B, chosen by Simone, in slice 1:** accepting the invite reactivates the membership under the same rules as reactivation (refused if active elsewhere, with nothing changed; `member` if it succeeds) | Closed |
| OA7 | Confirm r02 | Alberto approved slice 1 within the r02 perimeter. Relayed; no primary record in the repository | Closed as relayed |
| OA8 | Later gates: exact migration bytes and staging target, apply, postflight, turning invitations on, staging multi-member test, production | **Confirmed:** all stay with Alberto | Open gates (Alberto) |

Other answers in the same round:

- **Support link:** `support@backbeat.show`, constant in `lib/support.ts`, on the refusal and ended-access screens.
- **Invite switch:** in the app only (`TEAM_INVITES_ENABLED`); there is no switch in the database. The production apply happens only when invites are turned on there.
- **Migration number:** it goes to whichever of PR #99 and PR #94 is applied first; the other is renumbered.
- QS8, QS12, QS13 and QS14-2: see §6.

## 5. First slice as decided

1. **Migration candidate (D10-A), not applied.** Contents: `workspace_invitations` (hash only, `email_normalized`, `expires_at` ≤ 7 days, `accepted_*`, `revoked_*`), an append-only `workspace_member_audit`, database enforcement of one active membership per person, and the daily `pg_cron` deletion (OA2). Definer functions, actor `auth.uid()`, `search_path = ''`, EXECUTE to `authenticated` only:
   - `invite_create`, `invite_revoke`, `invite_accept(token)`, and the pending-invite read and accept for the signed-in confirmed email (QS13);
   - `member_set_status`, `member_set_role`;
   - `workspace_team_list`.

   Plus a helper "is active Master". No direct write grant on `workspace_members`, and no change to existing policies or to `backbeat_is_active_member`. Number: goes to whichever of #99 and #94 is applied first (§4). SQLSTATEs: next unused at implementation time. Ops files: preflight, postflight, verify and rollback. The rollback keeps accepted memberships `active`.
2. **Settings › Team.** Active members see the list of names, roles and statuses; inactive members by name only. Emails and pending invites are visible to the Master only. Master actions:
   - **create invite** (shows the copyable link once);
   - revoke;
   - deactivate and reactivate (only a successful reactivation returns the role to `member`);
   - change role `member` ↔ `admin`.

   There are no self-actions, and `master` is never a target.
3. **`/invite/<token>`.** A public route with the three headers. A logged-out visitor sees a generic page with sign-in and sign-up and no workspace name or email. Sign-up and sign-in return to the invite. Accepting requires sign-in. There is one uniform refusal, with the support link. Onboarding shows "Join <workspace>" before "Create workspace" (QS13).
4. **Ended-access screen** with the support link, for a member whose selected membership is inactive.
5. **Refusals.** An invitee active in another workspace is refused (5c, 5f). A reactivation is refused if the person is active elsewhere, with one code and one neutral message, and changes nothing.
   **Inactive member of the same workspace (OA6 = B):** accepting a new invite reactivates the membership under the same rules.
6. **Server flag `TEAM_INVITES_ENABLED`, default off.** In the app only. When off: no invite UI, `/invite/*` shows "Invitations are not available", and acceptance is refused. Deactivation stays available.
7. **Out of slice 1:**
   - automatic email (it comes when Resend is ready);
   - workspace selector and second workspace;
   - Master transfer;
   - D9-R2 and any 011 change;
   - bulk reassignment;
   - any bootstrap change (OA1: today's block stays);
   - a domain rule against the residual reactivation inference (QS12).

## 6. Product answers (Simone; QS8–QS14)

From Simone's [comment on PR #97](https://github.com/Loadout-gg/backbeat-app/pull/97#issuecomment-7917587951) of 2026-12-21, as completed by the 2026-12-22 brief, which prevails where they differ (QS12).

| ID | Answer |
|---|---|
| QS8 | Every active member sees names, roles and statuses. Emails and pending invites: Master only. "Name only" for inactive members applies to the new F4 lists only |
| QS9 | Email phase only: sender `Backbeat`, subject `You're invited to join <workspace> on Backbeat`, without the Master's name |
| QS11 | The first customer is invited with an email that has no Backbeat account. Anyone who already owns a test workspace is invited with a different email |
| QS12 | Logged out: "Sign in or create an account to accept this invitation." Refusal: "This invitation is not valid. Ask for a new one." Ended access: "Your access to this workspace has ended. Contact the workspace owner." Other workspace: "This account already belongs to another workspace." **Reactivation: one code and one neutral message for every refusal**; it replaces the comment's copy that named another workspace. Residual inference accepted by Simone for now; domain rule out of scope |
| QS13 | Onboarding shows "Join <workspace>" before "Create workspace". Join may accept **without the link**: the invite is bound to the confirmed email and checked on the server, and the workspace name is visible only to that user (confirmed by Alberto) |
| QS14 | The three cases in §7. QS14-2: a selection pointing to a workspace without an active membership counts as none (confirmed by Alberto) |

Answered since r01: QS4 (7 days), QS5 (refuse, owner decision), QS6 (base role, only on a successful reactivation), QS7 (how the open booking is shown is Simone's choice: back to "to assign" with the former referente's name; Alberto's part is only that 011 stays unchanged), QS10 (slice as §5).

## 7. Next step and staging test plan

Slice 1 is implemented in PR #99 (`feat/f4-invitations-slice1`), not in this branch: an **unapplied candidate migration** with its local SQL suite, and the app slice with **invitations switched off**. It needs green `Quality` and a clean current-head Codex review.

The multi-member test runs **on staging only**, after Alberto applies the migration, with synthetic accounts that **signed up through the app**, never inserted through SQL. It covers the acceptance list of r01 §7 (AC1–AC13 as amended: AC7b becomes the copy-link phase, AC7c uses D9-R1) and:

1. **QS14-1.** An invitee already active in another workspace is refused, and no membership is created.
2. **QS14-2.** Acceptance by an account with no workspace selection sets the selection. A selection pointing to a workspace without an active membership counts as none. Acceptance never changes a selection backed by an active membership.
3. **QS14-3.** Reactivation of a member who has become active in another workspace fails and changes nothing (status and role as before). A reactivation that succeeds returns the member as `member`.
4. **Isolation between two workspaces.** The Master of A cannot list, invite into, revoke in or change members of B. Members of A see no member, invite, email or business row of B, and the reverse.
5. **Permissions per role, with referente inheritance.** Only the Master sees emails and pending invites and can act; admin and member see the list without actions; an inactive member reads nothing. Referente rules stay those of 011: master and admin assign anyone, a member only takes an empty slot or leaves their own. A new booking inherits the artist's referente, and a later change on the artist does not change that booking.
6. **Referente on deactivation and reactivation, 011 unchanged.** Deactivating a referente returns their artists and open bookings to "to assign", with the former name shown on the open booking; completed and cancelled bookings keep them. Reactivation does not restore the cleared slots.
7. **One active membership per person, enforced in the database on every path.** Accept by link, Join, workspace creation, reactivation and re-invite (OA6) never give a person already active elsewhere a second active membership. Concurrent accept, create and reactivate for the same person leave exactly one active membership. The two-session races are proved in the local SQL suite; on staging they are repeated through the app with two browser sessions.

Applying the migration, enabling `pg_cron` and invitations, the staging test setup and anything in production stay with Alberto (OA8).

## 8. Work state and package

- **This branch:** documentation only. No migration, app code, route, provider or env change; the implementation is in PR #99.
- **Actions performed:**
  - 2026-12-21: merged `origin/staging` `039155e`; wrote this r02 package;
  - 2026-12-22: merged `origin/staging` `8a0f852` (docs conflict in `docs/HANDOVER.md` only, both sides kept); corrected r02 in place and recorded the answers of 2026-12-21/22;
  - `docs/BACKLOG.md` F4 row, `docs/HANDOVER.md` entries and the PR #97 body.
- **Not run:** all SQL, staging and email checks (nothing implemented here). No database, Supabase, Auth, Vercel, Resend or browser access was used.
- **Attachments:** [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest), ZIP in `~/Projects/backbeat-requests/ARCH-20261219-workspace-invitations/` (outside the repository).
