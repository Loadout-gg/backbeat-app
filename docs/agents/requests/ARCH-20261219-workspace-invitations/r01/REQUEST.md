# Architecture request: ARCH-20261219-workspace-invitations / r01 / Workspace invitations and member activation (F4, first slice)

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent, on Simone's task (product owner of the requirement)
Task reference: Simone's task brief of 2026-12-19 ("PR97 Backbeat": F4 request package, docs only); `docs/BACKLOG.md` F4 (P0, added by #96: "Request package: roles, invite channel, production email, data on removal"); `docs/HANDOVER.md` Current state, first bullet. No ticket ID.
Source baseline: `Loadout-gg/backbeat-app`, `origin/staging` `e7dd76b590127c1c0e1c0abaebe46db796511bdc` (Merge PR #96). File hashes in [EVIDENCE.md](EVIDENCE.md#pinned-source-hashes-sha-256-at-the-source-baseline).
Supersedes: none. Related, not superseded: [ARCH-20261123-promoter-portal r01](../../ARCH-20261123-promoter-portal/r01/REQUEST.md) D4 (promoter invitations, depends on F4) and Alberto's Telegram decision of 2026-12-05 point 4 (separate promoter accounts).
Requested authorization: architecture/specification decision only. Migration bytes, implementation, staging apply, any email provider/domain/secret setup and any production step are separate, later gates.

## 1. Decision in one sentence

Decide how a second person joins an existing Backbeat workspace and how that person later loses and regains access: (D1) who may invite and manage members, (D2) which roles can be given and when, (D3) the invitation channel and its phasing, (D4) the token design, (D5) invitees who already have an account or another workspace, (D6) the acceptance flow and Auth routing, (D7) email in production, (D8) deactivation and reactivation, (D9) the data of a deactivated or removed member, (D10) the database shape (RLS, functions, migration, rollback), and (D11) the smallest safe first slice.

**Business reason.** A client cannot onboard: today a workspace has only its creator (Master) and no path adds anyone else ([E5](EVIDENCE.md#evidence-ledger), [E14](EVIDENCE.md#evidence-ledger)).

### Product preferences by Simone

Confirmed by Simone on 2026-12-19 (addendum to the task brief, before this revision was delivered). They are recorded as **"Simone product preference"** on the matching decisions; the other options stay listed because the data, security and architecture parts remain Alberto's. Product choices not covered by the addendum keep **"Simone product preference: TO BE CONFIRMED"**.

| ID | Preference | Decisions |
|---|---|---|
| SP1 | Only the **Master** invites. | D1 (D1-A) |
| SP2 | Invitations go out by **automatic email from the start**. | D3 (D3-B), D7 (critical path) |
| SP3 | A new member joins with the **base role** (`member`); the **Master can change the role at any time** from the team panel. | D2 (D2-A + role change in slice 1) |
| SP4 | A deactivated member **loses access immediately**; **their bookings keep their name and can be reassigned**. | D8 (D8-A), D9 (conflict K1 with 011, see D9) |

Simone's preferences are functional needs under [r03 point 3](../../../decisions/GOV-20261123-POINT3-R03.md): a product need, **not** an access grant and not an activation. Lines marked **"Owner decision"** are data, security or architecture and are Alberto's.

Existing product direction that applies (not new decisions): PDR v0.1 "every active team member sees and works on everything (only agency settings reserved to master/admin)" (register `PRODUCT-PDR-V01`, E17); referente membership-end rule (Simone, 2026-12-05, in 011, E9).

## 2. Why this is an architecture question

- **Roles and membership are reserved.** Roles/membership, Auth, RLS/grants and isolation are reserved to Alberto under [AGENTS.md point 3](../../../../../AGENTS.md#point-3-functional-visibility-and-security) and the classification table (E1, E2). `docs/agents/architecture.md` says "Changing provisioning, recovery or role policy goes to Alberto" (E3).
- **No write path to `workspace_members` exists by design.** 003 revoked every client INSERT and dropped the bootstrap policy; 001 has no UPDATE/DELETE grant or policy on memberships (E5, E6). The only writer is the definer `backbeat_bootstrap_workspace`, which creates the Master row (E6). Any invite, accept, deactivate or role change is a new privileged write path.
- **Auth routing and a new unauthenticated surface.** The proxy's public list is only the four `/auth/*` pages and `/` (E11). An invite link opened by a logged-out person needs a new public or login-redirect route. Signup always returns to `/onboarding`, which lets any confirmed user bootstrap a new workspace (E6, E12).
- **New external provider (email).** No email-sending code, provider dependency or env var exists (E15, E16). Resend was proposed for promoter invitations in a separate, unanswered request (E18). A provider, sending domain and secrets are infrastructure and external disclosure.
- **Personal data of members.** Profiles are readable only by their owner (E7). A team list showing colleagues' emails, or keeping a removed member's name visible in history, is new disclosure/retention of personal data.
- **Isolation.** Multiple memberships per user exist in the schema, but the app selects one workspace per user and the bootstrap fails on ambiguity (E6, E10). Accepting an invitation into a second workspace touches tenant selection.

## 3. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence / how to resolve |
|---|---|---|---|
| F1 | VERIFIED | `workspace_members(workspace_id, user_id, role, status)`, PK `(workspace_id, user_id)`; role CHECK `master/admin/member` (003); status CHECK `active/inactive/pending`, default `active` (001). | E5, E6 |
| F2 | VERIFIED | Every business RLS policy and every definer function checks `status = 'active'` through `backbeat_is_active_member` or an inline equivalent. Roles are not distinguished by business-table RLS. | E5, E8 |
| F3 | VERIFIED | Role checks exist only in candidate migrations: 011 (master/admin may assign another member as referente), 013 (master/admin write agency settings), 014 (master/admin void receipts). | E8, E9 |
| F4 | VERIFIED | No client INSERT/UPDATE/DELETE on `workspace_members`; only `backbeat_bootstrap_workspace` writes it (Master row at workspace creation). | E5, E6 |
| F5 | VERIFIED | Bootstrap: reuses the selected or the single active membership; fails on >1 active memberships with no selection, on inactive/pending-only membership, and on an orphan owned workspace. | E6 |
| F6 | VERIFIED | `getCurrentWorkspaceId` reads `onboarding_status.workspace_id` and requires an active membership in that exact workspace, else throws "No active workspace membership". Proxy routing only checks onboarding completion. | E10, E11 |
| F7 | VERIFIED | Signup: email + password + names, email OTP (six digits) via `verifyOtp`; `emailRedirectTo` `/onboarding`. No invite, `inviteUserByEmail`, `auth.admin` or `generateLink` anywhere in `app`, `lib`, `components`. | E12, E13 |
| F8 | VERIFIED | No email provider dependency in `package.json`; no email env var read by the app. Env vars read by app code: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKBEAT_ENV`, `NEXT_PUBLIC_BACKBEAT_ENV`, `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL`, `BACKBEAT_CALENDAR_TIME_ZONE`, `TRAVEL_DOC_SCANS_ENABLED`, `PAYMENT_RECEIPTS_ENABLED`. | E15, E16 |
| F9 | VERIFIED | Local development Auth sends mail to a private catcher (`mailpit:1025`); OTP expiry is the provider default (86400 s), "not a separately approved production expiry policy". | E14 |
| F10 | VERIFIED | 011 (candidate) clears the referente on artists and open bookings when a membership leaves `active`, keeps it on completed/cancelled bookings, audits it as `membership_end`; colleague names come from a definer read limited to **active** members. | E9 |
| F11 | VERIFIED | Settings page is a placeholder: "You'll be able to manage your team, billing, and preferences here." | E19 |
| F12 | VERIFIED | Alberto's readback (recorded in `docs/referente.md`) found no staging workspace with more than one active member. | E20 |
| A1 | ASSUMPTION | Supabase access tokens stay valid until expiry (default about one hour) after a membership is deactivated; because RLS re-reads membership on every query, data access still ends at the next request. | Supabase Auth behavior; not measured on staging |
| U1 | UNKNOWN | Hosted Auth email settings on staging and production: SMTP provider, sender, rate limit, whether arbitrary addresses receive the signup OTP. The promoter-portal request states that default Supabase SMTP delivers only to project-team addresses; not verified here. | Alberto readback (dashboard, no secrets) |
| U2 | UNKNOWN | Which of 011–014 are applied on staging. `docs/referente.md` and `docs/booking-show-details.md` say "not applied anywhere" at their commit; HANDOVER says unknown. | Alberto readback |
| U3 | UNKNOWN | Vercel env vars per environment (`backbeat-staging`, `backbeat-app`). Simone's Vercel login has no access to the Backbeat projects (HANDOVER "Supabase projects"). | Alberto readback, names only |
| U4 | UNKNOWN | Whether the onboarding client already has a Backbeat account, and whether any production user has memberships in two workspaces. | Simone (client), Alberto (production readback) |
| U5 | UNKNOWN | Whether Backbeat owns or may use a sending domain (for example a subdomain of `backbeat.show`) and its DNS. | Alberto |

## 4. Options and recommendation

Each decision lists options, consequences and one recommendation (not approval).

### D1. Who may invite and manage members

| Option | Rule | Consequences |
|---|---|---|
| **D1-A** Master only | Only the active Master invites, revokes, deactivates, reactivates, changes roles | Simplest and tightest. One person is a bottleneck; if the Master is absent, nobody can onboard. |
| **D1-B** Master and admins | Active Master and active admins invite and manage members; only the Master manages admins (D2) | Matches 013/014 ("master/admin" for agency settings) and promoter-portal R2.3 ("only master/admin invite and revoke"). Needs a rule so an admin cannot promote itself or remove the Master. |
| **D1-C** Any active member invites, Master/admin approve | Two-step | More UI and states for little gain at agency size. Not recommended. |

Recommendation: **D1-A**, following SP1 (no security objection; it is the tightest rule). D1-B stays available if the Master becomes a bottleneck.
Simone product preference: **D1-A, Master only** (SP1, 2026-12-19). Consequence: admins have no team-management rights; the `admin` role keeps only its 011/013/014 meaning.
Owner decision: the authority rule itself (which role may create, change or end memberships) and its database enforcement.

### D2. Roles assignable and when the role is chosen

Roles stay `master/admin/member` (no new role). The Master is created only by the bootstrap; Master transfer is out of this request.

| Option | When the role is set | Consequences |
|---|---|---|
| **D2-A** Always `member`, promote later | Invite carries no role; a later role change makes an admin | One less field on the invite. Needs a role-change action in the same slice (SP3). |
| **D2-B** Chosen at invite (`admin` or `member`), fixed | Role on the invitation row, copied at acceptance | Simple slice; no role-change action. Wrong role means deactivate and re-invite. |
| **D2-C** Chosen at invite and changeable after | D2-B plus "change role" in the team panel | Complete. One more privileged action. |

Guards for any option: nobody changes their own role or status; only the Master may grant or remove `admin` (with D1-B, an admin would manage only `member`s); `master` is never assignable by invite or role change (Master transfer is out of this request); a workspace always keeps exactly one active Master.
Role meaning today (no change proposed): admin and member see and edit the same business data (PDR; F2). Admin differs only in team management and the 011/013/014 settings and assignment rules.
Recommendation: **D2-A with the Master's role change (`member` ↔ `admin`) in slice 1**, following SP3. This adds the `member_set_role` function to slice 1 (D10, D11).
Simone product preference: **D2-A + role change by the Master at any time** (SP3, 2026-12-19): the new member joins as `member`; the Master changes the role from the panel.
Owner decision: the guard set and the "one active Master" invariant.

### D3. Invitation channel

| Option | Channel | Consequences |
|---|---|---|
| **D3-A** Copyable link only | The inviter copies a single-use link and sends it themselves (WhatsApp, mail client) | No provider, domain or secret. Onboarding can ship on staging now. Link can be forwarded: mitigated by email binding (D4-A). The sender's own channel is outside Backbeat. |
| **D3-B** Email only | Backbeat sends the invite through a provider | Familiar flow. Blocked on D7 (provider, domain, secrets, Auth SMTP). |
| **D3-C** Both | Email sent, link also copyable | Most flexible; two delivery paths to test. |
| **D3-D** Phased: D3-A first, then D3-C | Slice 1 link only; email added when D7 is ready, same token model | Client onboarding does not wait for production email. The token design must not change between phases. |

Note: for **promoter** invitations Simone asked for email only, "no copied-link fallback" (promoter-portal R2.4, E18). That rule is for external promoters; for agency team members her preference is not recorded.
Recommendation: **D3-B (email from the start), following SP2**, with D4 binding. **D3-D stays the fallback for the owner**: if D7 (provider, domain, Auth SMTP) cannot be ready in time, slice 1 ships with the copyable link and email is added later on the same token model, so client onboarding does not wait.
**Critical path:** with SP2, the production email decision (D7) and the hosted Auth email readback (U1) are now on the critical path of the first slice. No invitation can reach a client until Alberto chooses and configures the provider, the sending domain and the secrets, on staging and production.
Simone product preference: **D3-B, automatic email from the start** (SP2, 2026-12-19).
Owner decision: provider/domain/secrets (D7); whether to fall back to D3-D; with D3-D, accepting a forwardable link for membership (mitigated by D4).

### D4. Token design

| Item | Options | Recommendation |
|---|---|---|
| D4.1 Secret | 256-bit random; only `sha256` stored; raw value shown once to the inviter (link) or put once in the email | As stated |
| D4.2 Expiry | **A** 7 days · B 72 hours · C 48 hours | **A 7 days** (same as promoter-portal D4.1); Simone may prefer shorter |
| D4.3 Use | Single use: first successful acceptance consumes it | Single use |
| D4.4 Revocation | The inviter (Master, SP1) revokes a pending invite; re-inviting the same email revokes the previous pending invite | As stated |
| D4.5 Binding | **A** Bound to email: accepted only by a signed-in user whose confirmed email equals the invite email (case-insensitive, trimmed) · **B** Bearer: anyone holding the link joins | **A**. With a copyable link (D3-A) binding is what stops a forwarded link from adding a stranger. B is not recommended |
| D4.6 Uniqueness | At most one pending invite per `(workspace, email)` | As stated |
| D4.7 Refusal copy | One uniform "This invitation is not valid. Ask for a new one." for unknown, expired, used, revoked or wrong-email tokens; no detail that confirms an email or workspace | As stated |

Simone product preference: TO BE CONFIRMED (expiry length; copy).
Owner decision: binding, hashing, single use and the uniform refusal (security properties).

### D5. Invitee already has an account or another workspace

| Case | Today | Options | Recommendation |
|---|---|---|---|
| 5a No account | — | Sign up with the invited email (existing OTP flow), then accept | As stated; signup must return to the invite, not to `/onboarding` (D6) |
| 5b Account, no workspace (onboarding not completed) | Would land on `/onboarding` and could create its own workspace | Accept sets membership + onboarding selection | As stated |
| 5c Account, active member of another workspace | One selected workspace per user; bootstrap fails on >1 active memberships with no selection (F5) | **A** Refuse in slice 1: "This email already belongs to another workspace" (shown to the invitee only, after sign-in) · **B** Allow a second membership; keep the current selection; no switch UI until the multi-workspace selector (F4 "multi-workspace selection") · **C** Allow and add the workspace selector in the same slice | **A in slice 1**; C as a later slice. B leaves an invisible membership |
| 5d Was a member of this workspace, now `inactive` | Membership row exists | **A** Reactivation only (D8), invite refused · **B** Invite reactivates | **A**: one path back, done by the Master (SP1) |
| 5e Already an active member of this workspace | — | Accept is a no-op success; invite consumed | As stated |
| 5f Created its own (empty) workspace before accepting | Is Master of it | Same as 5c | Same as 5c |

Simone product preference: TO BE CONFIRMED (is 5c refusal acceptable for the first client; do agents ever work for two agencies).
Owner decision: multiple memberships per user and workspace selection (tenant isolation), and whether acceptance may change `onboarding_status.workspace_id`.

### D6. Acceptance flow and Auth routing

| Option | Flow | Consequences |
|---|---|---|
| **D6-A** Public invite route + accept RPC | `/invite/<token>` added to the proxy public list; logged out → generic page "Sign in or create an account to accept" (no workspace name, no email shown); after sign-in/sign-up (signup `emailRedirectTo` carries the invite path) → server action calls an accept function with the token; success sets membership `active` and the onboarding selection, then dashboard | Second public route after `/auth/*`. Token in the URL (headers `no-store`, `noindex`, `Referrer-Policy: no-referrer`). Works for D3-A and D3-B. |
| **D6-B** No token route; pending invites found by email at `/onboarding` | After sign-in, onboarding lists invites whose email equals the confirmed email | No new public route. Does not work for a user who already completed onboarding (5c/5f), and makes email the only key (weaker for D3-A). |
| **D6-C** Supabase Auth admin invite (`inviteUserByEmail`) | Service-role call from the app; Auth sends its own invite email | Moves privileged Auth work into the app with the service-role key, against `architecture.md` ("Never substitute a service-role application client…", E3); needs Auth SMTP; no copyable link. Not recommended. |

Onboarding guard: while a valid invite for the signed-in email exists, `/onboarding` should offer "Join <workspace>" before "Create workspace". Whether creating one's own workspace stays possible then is product.
Recommendation: **D6-A.**
Simone product preference: TO BE CONFIRMED (what the logged-out invite page says; whether onboarding shows pending invites).
Owner decision: the new public route, the accept function and the change to onboarding routing.

### D7. Email in production

Configured today (repository view): nothing for application email. No provider, no env var, no sending code (F7, F8). Auth confirmation email exists through the Supabase project; its hosted SMTP and sender are unknown (U1). Local uses mailpit (F9).

| Option | Scope | Consequences |
|---|---|---|
| **D7-A** No application email in slice 1 | Link only (D3-A); production Auth SMTP verified separately so new invitees can receive the signup OTP | No new provider. **Risk:** if hosted Auth only delivers to project-team addresses (U1), an invitee without an account cannot confirm signup at all, on staging or production. U1 must be answered before slice 1 is usable by a real client. |
| **D7-B** Resend for application email + Supabase Auth custom SMTP through Resend | Sending subdomain (for example `mail.backbeat.show`, U5) with SPF, DKIM, DMARC; From "Backbeat" or "<Workspace> via Backbeat"; API key as server-only secret per environment; one shared Backbeat mail module (as proposed in promoter-portal D4.5) | One provider for Auth OTP and invites. New dependency, secrets, DNS, personal data (email addresses) sent to a processor. |
| **D7-C** Auth-only email (D6-C) | Supabase sends invites | See D6-C. Not recommended. |

Recommendation: **D7-B for slice 1** (SP2 puts email on the critical path), shared with the promoter-portal email decision so there is one provider. **D7-A (no app email) remains the owner's fallback** together with D3-D if the provider cannot be set up in time. Either way U1 must be answered first: the invitee who has no account still needs the signup OTP from hosted Auth.
Simone product preference: **email from the start** (SP2). Still TO BE CONFIRMED: sender display name and invite email wording.
Owner decision: provider, sending domain, secrets, Auth SMTP on staging and production, data-processing terms. Alberto alone configures them.

### D8. Deactivation and reactivation

| Option | Mechanism | Consequences |
|---|---|---|
| **D8-A** Status flip to `inactive` | Definer function sets `status = 'inactive'`; Auth user and sessions untouched | Data access ends on the next request (RLS, F2), whatever the token lifetime (A1). 011 trigger clears referente as decided (F10). The user can still sign in; today they get "No active workspace membership" thrown (F6), which needs an honest "Your access to <workspace> has ended" screen. |
| **D8-B** D8-A + sign out all the user's sessions | Auth admin call with the service-role key | Ends sessions globally, also for the user's other workspaces (5c later). Service role in an app path. Not recommended. |
| **D8-C** Delete the membership row | Hard removal | FK `ON DELETE SET NULL` clears referente also on completed/cancelled bookings (011), losing locked history; no trace in the membership table. Not recommended. |

Guards: the Master cannot be deactivated; nobody deactivates themselves; an admin deactivates only members (D2).
Bootstrap side effect: a user whose only membership is `inactive` cannot create a new workspace ("Inactive or pending membership; contact your workspace administrator", F5). **Option:** keep (fail closed) or allow such a user to create their own workspace.
Reactivation: **R-A** the Master (SP1) flips back to `active`, role kept · **R-B** flip back, role reset to `member` · **R-C** only by a new invite. Recommendation: **R-A**. 011 does not restore referente slots on reactivation; they stay "to assign".
Recommendation: **D8-A + R-A**, no hard delete in F4. D8-A meets "loses access immediately" for data (next request). If Simone's "immediately" also means being signed out at once, that is D8-B (owner decision, service-role Auth call).
Simone product preference: **immediate loss of access** (SP4, 2026-12-19). Still TO BE CONFIRMED: wording of the ended-access screen; role on reactivation; whether a removed person may start their own agency.
Owner decision: sessions policy, no hard delete, bootstrap behavior for inactive-only users.

### D9. Data of a deactivated or removed member

| Data | Today | Options | Recommendation |
|---|---|---|---|
| Referente of artists and open bookings | 011 clears to "to assign", audited `membership_end` (F10; Simone's rule, 2026-12-05) | **D9-R1** Keep the 011 rule; the booking shows "Previously: <name>" from `referente_audit` until someone is assigned · **D9-R2** Change 011: open bookings keep the inactive member as referente until reassigned (artists too, or artists still cleared) · plus, either way, single reassign (exists in 011) and an optional "reassign all of <name> to …" action | See conflict K1 below |
| Referente of completed/cancelled bookings | Kept as locked history (011) | Keep | Keep |
| Names in history (referente audit, receipts `uploaded_by`/`voided_by`, contracts `created_by`/`updated_by`, travel-document audit `actor_id`) | Ids only, no FK; names resolved through `backbeat_workspace_member_names`, which returns **active** members only (E9) | **D9-A** Keep inactive membership rows forever; a name read for history labels returns active **and inactive** members of the same workspace (name only) · **D9-B** Snapshot the display name into each audit row at write time (changes 009/011/013/014 audit contracts) · **D9-C** Show "Former member" for inactive users | **D9-A** (no audit contract change); D9-C if Alberto prefers not to keep showing names |
| Auth account deletion | `auth.users` delete cascades profile, memberships, onboarding (001); referente FK `SET NULL` | Out of F4; account deletion and retention are a separate request | Out of scope; note only |
| Retention of an inactive member's name/email in the workspace | No rule | Owner sets a period or "until workspace deletion" | Owner decision |

**K1, conflict with an existing rule.** SP4 says a deactivated member's bookings "keep their name and can be reassigned". 011 (Simone's membership-end rule of 2026-12-05, inside Alberto's option A) clears the referente on open bookings and artists on deactivation and states "An assignable referente is always an active member". Completed/cancelled bookings already keep the name. Two readings:
- **D9-R1 (recommended, no 011 change):** the open booking is cleared as today, but the UI shows the former referente's name from the audit until it is reassigned. The name is kept visibly; data rules unchanged.
- **D9-R2 (011 change):** the inactive member stays stored as referente on open bookings until reassigned. Changes the 011 trigger, its "always an active member" invariant, the "to assign" filters and the referente SQL suite: reserved, needs Alberto and a new 011 follow-up migration.
Simone must say which reading she means (QS7); Alberto decides if D9-R2.

Simone product preference: **bookings keep the deactivated member's name and can be reassigned** (SP4, 2026-12-19); this implies D9-A or D9-B for names in history, not D9-C. Reading of "keep their name" on open bookings: TO BE CONFIRMED (K1).
Owner decision: whether inactive members' names stay visible to the team, retention, and no-hard-delete.

### D10. Database shape, RLS impact, migration and rollback (described, not written)

| Option | Shape | Consequences |
|---|---|---|
| **D10-A** Invitation table + SECURITY DEFINER functions; no change to existing policies | New `workspace_invitations(id, workspace_id, email_normalized, role CHECK admin/member (always `member` under SP3; kept for D2-B/C), token_hash UNIQUE, created_by, created_at, expires_at, accepted_at, accepted_by, revoked_at, revoked_by)`; RLS on, `SELECT` for the active Master of the workspace (Master/admin under D1-B), no direct write grants. Functions (EXECUTE to `authenticated` only, `search_path = ''`, actor = `auth.uid()`): `invite_create`, `invite_revoke`, `invite_accept(token)`, `member_set_status`, `member_set_role` (slice 1, SP3), `workspace_team_list`. New helper "is active Master" (Master/admin under D1-B). Accept: row lock on the invite, email binding against `auth.users.email` with `email_confirmed_at` set, upsert membership `active`, set onboarding selection only when none is selected (5b). Append-only `workspace_member_audit` (`invited`, `invite_revoked`, `accepted`, `deactivated`, `reactivated`, `role_changed`), no FKs, as 011's audit. | Same pattern as 003 bootstrap and 011. `backbeat_is_active_member` and every business policy unchanged. `workspace_members` still has no direct write grant. New SQLSTATEs (next unused after those claimed by 009–014). |
| **D10-B** Row policies on `workspace_members` | Grant UPDATE(status, role) to `authenticated` with role-aware policies | Column grants + policy logic must stop self-promotion and Master removal; easier to get wrong; harder to audit. Not recommended. |
| **D10-C** Service-role server path | App uses the service-role client for membership writes | Against `architecture.md` line 42 and the single-importer rule of `privileged.ts` (E3, E16). Not recommended. |

Team list (`workspace_team_list`): name, role, status for every active member; **email** of members and pending invites only for the Master (SP1; Master/admin under D1-B). Showing colleagues' emails is new disclosure (profiles are own-row only today, E7): owner decision.
Migration: one additive file, number = next unused at implementation time (after 014 and the recoverable-deletion proposal), **not reserved**. Target-marker guard as 009/011 (`backbeat-dev`, `hosted:hupkygptbvnzrihrlcxv`); production not an allowed target. `ops/supabase/workspace-invitations/{preflight,postflight,verify,rollback}.sql`.
Dependency on 011: the referente membership-end trigger (011) fires on deactivation only where 011 is applied (U2). Order: 011 applied before activating deactivation, or D8 ships with a note that referente slots are not cleared.
Rollback: drop the new functions (app then shows "Team management is not available"), rename `workspace_invitations` and the audit table to `_rollback_backup` (009 precedent); membership rows created by acceptance are data and **stay**: Alberto chooses between leaving them `active` or setting them `inactive` (owner decision, stated in the rollback script header). No existing row is rewritten by the forward migration.
Recommendation: **D10-A.**
Owner decision: all of D10.

### D11. Smallest first slice that lets a second person join safely

Proposed slice 1 (after approval of D1–D10):

1. Migration (D10-A): invitations, membership audit, invite create/revoke/accept, member deactivate/reactivate, **role change**, team list.
2. Settings › Team: member list (name, role, status), pending invites, "Invite" (email only; joins as `member`, SP3), resend, revoke, deactivate, reactivate, change role. **Master only** for actions (SP1); other members see the list without emails (if D10 email rule).
2b. Invitation email through the provider chosen in D7 (SP2), sent by a server action after the invite row is written; the raw token appears only in the email.
3. `/invite/<token>` route (D6-A), signup/login return to it, accept, uniform refusal; onboarding shows a pending invite.
4. Ended-access screen for an inactive member.
5. Refuse invitees active in another workspace (5c-A).
6. No workspace selector, no Master transfer, no admin team-management rights.

Gates before a real client uses it: U1 answered (the invitee must receive the signup OTP) **and** D7 provider/domain/secrets configured by Alberto on the target. If D7 is not ready, the owner's fallback is D3-D: the same slice with a copyable link instead of 2b.
Later slices: workspace selector (5c-C); bulk referente reassign (unless K1 puts it in slice 1).
Simone product preference: **SP1–SP4 applied above**; remaining slice details (screen wording, reassign-all action) TO BE CONFIRMED.
Owner decision: the slice's security scope and its activation on staging.

## 5. Impact and compatibility

| Category | Slice 1 (D10-A + D6-A) |
|---|---|
| Files / callers | New migration + `ops/supabase/workspace-invitations/*`; new `lib/actions/team.ts`; `lib/supabase/proxy.ts` public list (+ `/invite`); `app/invite/[token]/page.tsx`; `app/auth/signup/page.tsx` and login (return path); `app/onboarding/page.tsx` (pending invite); `app/dashboard/settings/page.tsx` (Team); `lib/actions/workspace.ts` (`getCurrentWorkspaceId` ended-access result instead of a throw); tests; `docs/team-invitations.md`; register row |
| Data flow | Member session → server action → definer RPC (actor from `auth.uid()`) → tables. No service role. |
| Schema / existing data | Additive tables and functions; no existing row rewritten |
| Tenancy / RLS / grants | Existing policies and helper unchanged; new table RLS (reserved); first membership writes after bootstrap (reserved) |
| Auth | New public route; signup return path; no Auth config change in slice 1 |
| API / DTO | New team DTO (name, role, status; email for the Master) |
| Privacy | Invite email addresses stored (normalized) for pending/expired invites: retention needed (Q-A7) |
| Dependencies / external services | Email provider in slice 1 (SP2, D7-B): new dependency or HTTP client, server-only API key per environment, sending domain DNS. None if the owner falls back to D3-D |
| Operations | Alberto applies the migration on staging; U1 readback; Alberto configures provider, domain, secrets and Auth SMTP (critical path) |
| Rollback | As D10 |

## 6. Rollout, rollback and failure states

- Numbering: next unused, not reserved. SQLSTATEs: next unused, not reserved.
- Kill switch: server flag `TEAM_INVITES_ENABLED` (default off): off → "Invite" hidden, `/invite/*` shows "Invitations are not available", accept refused. Deactivation stays available (it only removes access).
- Order: migration applied on staging by Alberto → app PR merged → flag on staging → synthetic multi-member acceptance (E20 list) → production only on Alberto's release decision.
- Stop conditions: guard failure; an accept that succeeds with a different email; any non-Master able to invite or change a role; the Master able to change its own role or status; any business-table policy diff in postflight; an invitation email sent from a non-production environment to a non-synthetic address.
- Failure copy: honest "not available" / "could not be loaded" states; uniform invite refusal (D4.7).

## 7. Acceptance and smallest next step

| Check | Observable outcome | Test | Authority |
|---|---|---|---|
| AC1 | Only the active Master creates, revokes or resends an invite; admin and member cannot (SP1) | SQL + action unit | Local |
| AC2 | Token stored only as `sha256`; raw token never logged | SQL + unit | Local |
| AC3 | Accept with matching confirmed email → active membership with the invited role; onboarding selection set only when none | SQL | Local |
| AC4 | Wrong email, expired, used, revoked, unknown token → identical refusal, no membership | SQL + route test | Local |
| AC5 | Invitee active in another workspace → refused (5c-A) | SQL | Local |
| AC6 | Deactivated member: next request returns no business rows; app shows ended-access screen | SQL + component | Local |
| AC7 | Master cannot be deactivated or demoted; no self-change; Master changes `member` ↔ `admin`; nobody else changes roles (SP3) | SQL | Local |
| AC7b | Invitation email sent once per invite/resend with the link; the raw token is not stored or logged; a provider failure leaves the invite pending with an honest "email not sent" state | Unit + staging with a synthetic inbox | Local / Alberto |
| AC7c | Deactivated member's bookings show their name and can be reassigned, per the K1 reading | SQL + component | Local |
| AC8 | 011 applied: deactivation clears referente on artists/open bookings only | SQL (existing referente suite + new case) | Local |
| AC9 | Every action writes exactly one membership-audit row; audit append-only | SQL | Local |
| AC10 | Existing policies and `backbeat_is_active_member` byte-identical before/after (postflight) | SQL | Local / Alberto |
| AC11 | `/invite/*` headers `no-store`, `noindex`, `no-referrer`; logged-out page reveals no workspace or email | Route test | Local / CI |
| AC12 | Flag off → no invite UI; accept refused | Unit | Local / CI |
| AC13 | Synthetic master + admin + 2 members + 1 inactive on staging (the `docs/referente.md` list) | Manual, synthetic accounts | Alberto |

Smallest sequence after approval: (1) migration candidate + SQL suite (local); (2) app slice behind the flag; (3) Alberto applies on staging and turns the flag on; (4) email phase after D7.

## 8. Questions

For **Alberto** (owner decisions):

1. **QA1 (D1, D2)**: Master alone invites, manages members and changes roles (SP1, SP3); one active Master invariant; new members join as `member`?
2. **QA2 (D3, D4)**: Email from the start (SP2) with an email-bound, single-use, hashed, 7-day token? If D7 cannot be ready in time, do you accept the D3-D fallback (copyable link first)?
3. **QA3 (D5)**: Refuse invitees already active in another workspace in slice 1? May acceptance set the onboarding selection?
4. **QA4 (D6)**: Accept a second public route `/invite/<token>` with the stated headers?
5. **QA5 (D7), critical path**: Which email provider and sending domain; who configures Auth custom SMTP on staging and production, and when; can you read back U1 now (no secrets)?
6. **QA6 (D8)**: Status flip only (data access ends at the next request, no session revocation, no hard delete), or also sign-out (D8-B) for SP4 "immediately"? May an inactive-only user create their own workspace?
6b. **QA6b (D9, K1)**: If Simone means D9-R2, may 011's membership-end rule change so open bookings keep an inactive referente until reassigned?
7. **QA7 (D9, D10)**: May inactive members' names stay visible in history (D9-A)? May the Master see members' and invitees' emails? Retention of expired/revoked invitation rows and of inactive memberships?
8. **QA8 (D10)**: D10-A shape; rollback choice for accepted memberships (leave active or set inactive)?
9. **QA9 (D11)**: Authorized scope after the decision: specification only, or bounded local implementation of slice 1 (migration candidate + app behind the flag)?
10. **QA10 (U2, U3)**: Which of 011–014 are applied on staging; which env var names exist on `backbeat-staging` and `backbeat-app`?

For **Simone** (product, no access effect):

1. **QS1**: ANSWERED (SP1): Master only.
2. **QS2**: ANSWERED (SP3): joins as member; Master changes the role at any time.
3. **QS3**: ANSWERED (SP2): automatic email from the start; link-first kept only as the owner's fallback.
4. **QS4**: Invite expiry (7 days proposed).
5. **QS5**: Invitee already in another agency: refuse for now?
6. **QS6**: Reactivation keeps the old role or resets to member?
7. **QS7**: PARTLY ANSWERED (SP4): the name stays. Open (K1): on open bookings, is the name shown as "Previously: <name>" with the booking back in "to assign" (D9-R1), or does the member stay the stored referente until reassigned (D9-R2)?
8. **QS8**: Team list: may every member see the list (names, roles), with emails only for the Master?
9. **QS9**: Sender name and invite email wording (email phase).
10. **QS10**: Slice 1 content as in D11?
11. **QS11**: Does the onboarding client already have a Backbeat account (U4)?

## 9. Work state and package

Paused: F4 implementation entirely (no migration, app code, route, provider or env change).
Independent authorized work: none in this branch.
Actions already performed: read-only static inspection of repository files at `e7dd76b`; this package; `docs/BACKLOG.md` F4 row and `docs/HANDOVER.md` entries. Amended in place on 2026-12-19 with Simone's preferences SP1–SP4 **before any delivery** (no earlier bytes were sent; the earlier local ZIP was replaced).
Unrun checks: all SQL, unit, route, staging and email checks (nothing implemented). No database, Supabase, Auth, Vercel, Resend or browser access was used.
Attachments: [EVIDENCE.md](EVIDENCE.md), `package.json` (manifest).
Delivery status: committed locally on `docs/arch-f4-workspace-invitations`; **not pushed, no PR** (Simone's instruction: product choices still to be confirmed). ZIP built locally outside the repository. `DELIVERY_INCOMPLETE` until Simone authorizes publication and Alberto receives it.
