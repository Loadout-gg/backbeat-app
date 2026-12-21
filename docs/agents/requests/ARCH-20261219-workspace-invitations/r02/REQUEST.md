# Architecture request: ARCH-20261219-workspace-invitations / r02 / Workspace invitations and member activation (F4, first slice)

Status: OWNER_DECISIONS_RECORDED. Bounded local implementation of slice 1 may follow (§7). Migration bytes, staging apply, enabling, email setup and production are **not** approved.
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-21 ("PR97 Backbeat": write r02). It relays Alberto's owner decisions on r01 and Simone's product choices. Earlier inputs: r01 brief and addendum of 2026-12-19; `docs/BACKLOG.md` F4 (P0).
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `039155ec0607e9ad140b85ad140d177ed94aa66c` (Merge PR #93), merged into `docs/arch-f4-workspace-invitations`. Every source file pinned in r01 has the same SHA-256 at this baseline except `docs/BACKLOG.md`, which changed for unrelated reasons (F43 row). See [EVIDENCE.md](EVIDENCE.md).
Supersedes: [r01](../r01/REQUEST.md). r01 holds the full options, consequences and evidence ledger (E1–E22). r02 changes only the decision state and does not repeat r01's option tables.
Authority note: the owner decisions below are recorded as **relayed by Simone** in the brief of 2026-12-21. The repository has no primary record of them, such as a Telegram excerpt or a decision file. Under AGENTS.md ("Alberto's decisions on Telegram") agents proceed on an OK that Alberto has given. Alberto should confirm this revision on PR #97 so that the record is bound to the exact bytes.

## 1. Decision in one sentence

Alberto accepts the first slice: Master-only invitations, an email-bound single-use token, a public `/invite/<token>` route, deactivation by status flip and database-function-only writes. Simone starts it with a copyable link and adds automatic email through Resend later on the same token model. No second workspace is created and migration 011 is not changed.

## 2. Decision table r01 → r02

| ID | r01 (recommendation / preference) | r02 (recorded decision) | Decided by |
|---|---|---|---|
| D1 | D1-A Master only (SP1) | **D1-A accepted.** Only the active Master invites, revokes, deactivates, reactivates and changes roles | Alberto (SP1 accepted) |
| D2 | D2-A + Master role change in slice 1 (SP3); guards proposed | **D2-A + role change accepted** (SP3). Guards: `master` is **never** assigned or removed through an invitation or a role change. **Nobody changes their own role or status.** The Master changes `member` ↔ `admin` | Alberto |
| D3 | D3-B email from the start (SP2); D3-D fallback | **D3-D: copyable link first, automatic email added when Resend is ready, same token model.** Alberto: copy-link acceptable if bound to the email as in D4 | Simone (product), Alberto (security condition) |
| D4 | Email-bound, sha256, single-use, revocable, 7 days, uniform refusal | **Accepted.** Token bound to the confirmed email; single use; revocable; stored only as a hash; one generic refusal message; expiry **at most 7 days** (owner cap). Simone: **7 days** | Alberto (properties, cap), Simone (7 days) |
| D5 | 5c-A refuse; acceptance may set selection | **5c: a person already active in another workspace is refused.** Acceptance sets the workspace selection **only for someone with none** (5b). 5f (own workspace created before accepting) follows 5c | Alberto |
| D6 | D6-A `/invite/<token>` + accept function | **D6-A accepted** with the stated headers (`Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`). **Accepting requires sign-in** | Alberto |
| D7 | D7-B Resend + Auth custom SMTP; D7-A fallback | **D7-B for application email: Resend**, sender **distinct from Auth**, **separate keys per environment**, **server-side only**. **Alberto configures it and says when it is ready.** Not in the first slice (D3-D) | Alberto |
| D8 | D8-A status flip + R-A | **D8-A accepted:** status change only, **no forced logout, no deletion**; data access ends at the next request. **Reactivation fails if the person is active in another workspace.** Reactivation returns with the **base role** (`member`, R-B) | Alberto (mechanism, guard), Simone (base role) |
| D9 | D9-A names kept; K1 open | **Inactive members show name only.** Member and invitee **emails visible to the Master only.** **Expired or revoked invitations deleted after 30 days.** **Inactive memberships kept while the workspace exists** | Alberto |
| K1 | D9-R1 vs D9-R2 | **D9-R1: 011 unchanged.** The open booking returns to "to assign" and shows the former referente's name from the audit until it is reassigned. **D9-R2 is out of the first slice** | Alberto (SP4 accepted under D9-R1) |
| D10 | D10-A definer functions + invitation table | **D10-A accepted:** invitations and memberships are written only through database functions, never by the client on `workspace_members`. **On rollback, accepted memberships stay active** | Alberto |
| D11 | Slice 1 with email (2b) | **First slice accepted**, as amended in §5: copy-link instead of 2b, no second workspace, no 011 change | Alberto |
| SP1 | Master only invites | Accepted | Alberto |
| SP2 | Automatic email from the start | **Replaced by Simone (2026-12-21):** copy-link first, email when Resend is ready | Simone |
| SP3 | Join as `member`; Master changes role | Accepted | Alberto |
| SP4 | Immediate loss of access; name kept and reassignable | Accepted. "Immediate" means **data access ends at the next request** with no forced logout (D8). "Name kept" uses D9-R1 | Alberto |

### Hosted facts reported by Alberto (r01 unknowns)

| ID | r01 | r02 |
|---|---|---|
| U1 | Unknown hosted Auth email | **Staging:** sign-up email code verified on 17 Dec (QA-03..06). **Production:** configured, but **must be retested before the first customer is invited**. The configuration lives in Supabase. Repository evidence: none (owner readback, relayed) |
| U3 | Unknown Vercel env vars | **No email variable on Vercel** (staging 16 vars, production 18). Names not listed |
| U2 | Which of 011–014 are applied on staging | **Still open** |
| U4 | Client already has an account? | **Still open** (QS11) |
| U5 | Sending domain | **Still open.** Part of Alberto's Resend setup |

## 3. Consequences of the recorded decisions

- **Order of the first slice.** The copy-link slice does not wait for Resend. It still needs the hosted Auth sign-up email, because an invitee without an account must receive the six-digit code. This works on staging (U1). On production it must be retested before the first customer is invited.
- **Email phase.** Adding Resend later is additive: one server-only sender module and one per-environment key, sending a link with the same token, from a sender distinct from Auth. Alberto alone sets the key and domain. Until he says Resend is ready, no email code path is enabled.
- **Email binding and copy-link.** A forwarded link cannot add a stranger. Acceptance checks the signed-in user's **confirmed** email against the invitation. Every failure gives the same generic refusal.
- **Deactivation.** A deactivated member keeps a valid session until the token expires (A1 in r01), but row-level security returns no business rows from the next request. The app shows an ended-access screen instead of throwing (`getCurrentWorkspaceId`, r01 F6). Nothing is deleted.
- **Reactivation guard.** Reactivation checks that the person has no `active` membership elsewhere. Otherwise it fails with an honest message, and the role resets to `member`.
- **Removed person opens their own agency (Simone).** This conflicts with today's bootstrap. A user whose only membership is `inactive` cannot create a workspace ("Inactive or pending membership; contact your workspace administrator", r01 F5). Allowing it changes `backbeat_bootstrap_workspace`, which is reserved: Alberto's open point **OA1** (§6). Until he decides, the slice keeps today's fail-closed behavior. If he allows it, the reactivation guard then applies, because the person is active elsewhere.
- **30-day deletion.** Expired and revoked invitations must be deleted after 30 days. No scheduler exists in the repository (no `pg_cron` or Vercel schedule for the database). The mechanism is Alberto's open point **OA2**. Until it runs, rows are kept and the retention is not yet enforced.
- **Referente (011).** The membership-end trigger clears referente slots only where 011 is applied (U2). If 011 is not applied on the staging target, deactivation still ends access but does not clear slots. The "Previously: <name>" label needs the 011 audit table. Without 011 the label is simply absent.
- **Name visibility.** A name read for history labels and the team list returns active **and inactive** members of the same workspace, name only (D9-A). Emails are returned only to the active Master.

## 4. Still open for the owner (Alberto)

| ID | Point | Why it matters |
|---|---|---|
| OA1 | May a person whose only membership is `inactive` create their own workspace (Simone's choice)? This changes `backbeat_bootstrap_workspace` | Reserved (provisioning, r01 D8). Slice 1 keeps fail-closed until decided |
| OA2 | Mechanism for deleting expired/revoked invitations after 30 days (scheduled database job, request-time cleanup inside the invite functions, or an owner-run ops script) | Retention is decided; enforcement path is infrastructure |
| OA3 | U2: which of 011–014 are applied on the staging target | Referente clearing and the "Previously" label depend on 011 |
| OA4 | Production Auth email retest before the first customer (U1) and its result | Gate before inviting a real client |
| OA5 | Resend readiness: sending domain (U5), sender name, per-environment keys | Gate for the email phase only |
| OA6 | 5d: an `inactive` member of **this** workspace who receives a new invite. Options: **A** refuse the invite; the only way back is reactivation by the Master (r01 recommendation) · **B** accepting the invite reactivates the membership | **BLOCKED until Alberto decides.** Not covered by the relayed decisions. A recommendation or silence is not approval (AGENTS.md), so neither option is in the authorized slice. Until he decides, the slice implements no 5d behavior: the candidate leaves this case out and the flag stays off |
| OA7 | Confirm this r02 on PR #97 (decisions relayed, no primary record in the repository) | Binds the record to these bytes |
| OA8 | Later gates (not requested now): approve the exact migration bytes and staging target, apply, verify postflight, turn invitations on, run the staging multi-member test, production | Reserved to Alberto |

## 5. First slice as decided

1. **Migration candidate (D10-A), not applied.** Contents: `workspace_invitations` (hash only, `email_normalized`, `expires_at` ≤ 7 days, `accepted_*`, `revoked_*`) and an append-only `workspace_member_audit`. Definer functions, actor `auth.uid()`, `search_path = ''`, EXECUTE to `authenticated` only:
   - `invite_create`, `invite_revoke`, `invite_accept(token)`;
   - `member_set_status`, `member_set_role`;
   - `workspace_team_list`.

   Plus a helper "is active Master". No direct write grant on `workspace_members`, and no change to existing policies or to `backbeat_is_active_member`. Number and SQLSTATEs: next unused at implementation time, not reserved. Ops files: preflight, postflight, verify and rollback. The rollback keeps accepted memberships `active`.
2. **Settings › Team.** Active members see the list of names, roles and statuses. Emails and pending invites are visible to the Master only. Master actions:
   - **create invite** (shows the copyable link once);
   - revoke;
   - deactivate and reactivate (reactivation resets the role to `member`);
   - change role `member` ↔ `admin`.

   There are no self-actions, and `master` is never a target.
3. **`/invite/<token>`.** A public route with the three headers. A logged-out visitor sees a generic page with sign-in and sign-up and no workspace name or email. Sign-up and sign-in return to the invite. Accepting requires sign-in. There is one uniform refusal.
4. **Ended-access screen** for a member whose selected membership is inactive.
5. **Refusals.** An invitee active in another workspace is refused (5c, 5f). A reactivation is refused if the person is active elsewhere.
   **Blocked (OA6):** what happens when an inactive member of the same workspace accepts a new invite. This is not decided and is not implemented until Alberto chooses option A or B.
6. **Server flag `TEAM_INVITES_ENABLED`, default off.** When off: no invite UI, `/invite/*` shows "Invitations are not available", and acceptance is refused. Deactivation stays available.
7. **Out of slice 1:**
   - automatic email (it comes when Resend is ready);
   - workspace selector and second workspace;
   - Master transfer;
   - D9-R2 and any 011 change;
   - bulk reassignment;
   - the bootstrap change of OA1.
   - the 5d case (OA6), blocked until Alberto decides.

## 6. Open for Simone (product, no access effect)

| ID | Point |
|---|---|
| QS8 | Team list for non-Master members: names, roles and statuses visible to every active member (recommended, matches the PDR "everyone sees everything"), or the Master only? |
| QS9 | Email phase: sender display name and invite email wording (needed only when Resend is ready) |
| QS11 | Does the onboarding client already have a Backbeat account (U4)? |
| QS12 | Copy: logged-out invite page, uniform refusal, ended-access screen, "active in another workspace" refusal, reactivation refusal |
| QS13 | Should onboarding show a pending invite for the signed-in email ("Join <workspace>") before "Create workspace", or only the `/invite` link? |
| QS14 | Confirm the three multi-member cases to test on staging (§7). This revision reads them as the D5/D8 cases listed there |

Answered since r01: QS4 (7 days), QS5 (refuse, owner decision), QS6 (base role), QS7 (D9-R1, owner decision: 011 unchanged), QS10 (slice as §5).

## 7. Next step

After r02, the first slice is implemented on a new branch from `origin/staging`. It contains:
- an **unapplied candidate migration** with its local SQL suite;
- the app slice with **invitations switched off** (`TEAM_INVITES_ENABLED` off);
- a PR to `staging` with green `Quality` and a clean current-head Codex review.

The multi-member test runs **on staging only**, with accounts that **signed up through the app**, never inserted through SQL. It covers the acceptance list of r01 §7 (AC1–AC13 as amended: AC7b becomes the copy-link phase, AC7c uses D9-R1) and these three cases:

1. An invitee already active in another workspace is refused, and no membership is created.
2. Acceptance by an account with no workspace selection sets the selection. Acceptance never changes an existing selection.
3. Reactivation of a member who has become active in another workspace fails. A reactivation that succeeds returns the member as `member`.

Applying the migration, enabling invitations, the staging test setup and anything in production stay with Alberto.

## 8. Work state and package

- **Paused:** implementation until the next brief. No migration, app code, route, provider or env change in this branch.
- **Actions performed:**
  - merged `origin/staging` `039155e` into the branch (docs conflict in `docs/HANDOVER.md` only, both sides kept);
  - this r02 package;
  - `docs/BACKLOG.md` F4 row, `docs/HANDOVER.md` entries and the PR #97 body.
- **Not run:** all SQL, unit, route, staging and email checks (nothing implemented). No database, Supabase, Auth, Vercel, Resend or browser access was used.
- **Attachments:** [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest), ZIP in `~/Projects/backbeat-requests/ARCH-20261219-workspace-invitations/` (outside the repository).
