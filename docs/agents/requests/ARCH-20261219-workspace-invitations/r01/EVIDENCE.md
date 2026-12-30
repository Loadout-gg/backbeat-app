# Evidence for ARCH-20261219-workspace-invitations / r01

## Source authority

- Observed at: 2026-12-19 (Europe/Rome).
- Repository: `Loadout-gg/backbeat-app`. Source baseline: `origin/staging` at `e7dd76b590127c1c0e1c0abaebe46db796511bdc` (Merge PR #96, F4 P0 line).
- Worktree state: branch `docs/arch-f4-workspace-invitations` at the baseline, clean before this package. Only documentation is changed by this branch: this r01 package, `docs/BACKLOG.md` (F4 row) and `docs/HANDOVER.md` (Current state bullet, log row).
- Method: static read of repository files at the baseline. Schema read only from `migrations/*.sql`. No SQL and no database, Supabase project, Auth, Vercel, Resend or browser access. No test was run.
- Product source: Simone's task brief of 2026-12-19; `docs/BACKLOG.md` F4; register `PRODUCT-PDR-V01`.
- Applicable Alberto decisions: [GOV-20261123-POINT3-R03](../../../decisions/GOV-20261123-POINT3-R03.md); [ARCH-20261202-REFERENTE-R02](../../../decisions/ARCH-20261202-REFERENTE-R02.md) (option A, 011); [GOV-20261205-ALBERTO-TELEGRAM-DECISIONS](../../../decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md) point 4 (separate promoter accounts). No decision on team invitations, member management, roles matrix or an email provider found (`NONE_FOUND`).
- No real personal data appears in this package. Examples are synthetic.

### Pinned source hashes (SHA-256, at the source baseline)

| Repository-relative path | SHA-256 |
|---|---|
| `AGENTS.md` | `604ae0d25c02276fa733f5ecfb2101752b14307de3f2fdc926fbce70d1a6755e` |
| `docs/agents/architecture-decisions.md` | `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c` |
| `docs/agents/architecture.md` | `654eda9f418a5f72380c8f9273808094d44b69891444ff6645c0dbd834733174` |
| `docs/agents/decision-register.md` | `86fa16095e637ecb43f3f50f895a421577c0d097d5a9e3eac1357d3d5809fd5f` |
| `docs/agents/decisions/GOV-20261123-POINT3-R03.md` | `425781c839bdeceb74c9f2938a169d95378b01499e72ae164ecdce278f7d381e` |
| `docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md` | `b9f9990586faa699856201085de73813ca0d9c74cb7e366730d86b2ed05fedb3` |
| `docs/agents/decisions/ARCH-20261202-REFERENTE-R02.md` | `9781c449d1c79cf313901b9c50900af56f6b54b860a4a217c7d2384f33ceabc0` |
| `docs/agents/requests/ARCH-20261123-promoter-portal/r01/REQUEST.md` | `5f73639fb4fb82e325d8be5e13f538c3534facd8ef86ef0f5683d9330a827ef5` |
| `docs/access-foundation.md` | `1e7b9d7b77c8b81d1d6965dbf56fc3dd921bbc8dcdd1074c43890ff4fce4b34d` |
| `docs/referente.md` | `05b2c4f79740c65cc8b814c24035a03767447e8892dc7065b851e0ee2d963cd7` |
| `docs/BACKLOG.md` (before this branch's edit) | `737705b1fe1757d33f4a1b071302207cfa02899d081b07fe819979a736746379` |
| `migrations/001_development_schema.sql` | `75da4bc3466b22a1574e0a093981c980302558bd0dfec866faf9dfb54fa927d4` |
| `migrations/003_access_foundation.sql` | `ecf4309da77217ce404bc98dd8c9eb900f93e921ef83280e893ff6a5381fc0b5` |
| `migrations/011_referente.sql` | `3bc21d461160ded45579226d6ff8c84bf1e9aab9e720415cce65b77c43a399f7` |
| `migrations/013_booking_contracts.sql` | `a689d21a9ba2c2417e3753118cd59bbc4c211e56fe8d0ac1a2b41efe41be48a6` |
| `migrations/014_payment_receipts.sql` | `0489c15c0ce581431f091fb5f56f131bb3421776d81fe3fb6d7599baab3065ec` |
| `lib/actions/workspace.ts` | `857fefc5a77efb63fc88ec8065f9f1c9f2e92844bc2826b2119d644017215e2d` |
| `lib/actions/referente.ts` | `f81b4cffaa03de409ffcd11c9a8f94ff8c6e74dc8c36536c70cbad1ed09cdd26` |
| `lib/supabase/proxy.ts` | `ec10568af98d8448b3e00492962f938d708dd5f129a70cc2faba2acd562e6251` |
| `lib/supabase/privileged.ts` | `b220c9c814d5eb29cd194fa85a6f862693d9583a99b727f81e8a8b5f4062cde4` |
| `lib/supabase/environment.ts` | `a53e04390d62119408a019394a0a1c7c448edba63366dae7cd20d21fd8be6f7c` |
| `app/auth/signup/page.tsx` | `66d29e2ae1c7a1fabb5dc212c0148008ab2038922df30dfaa8a8346e9d02a820` |
| `app/dashboard/settings/page.tsx` | `0addbe0faa6c563d4b847c1d386685473a2055d3271f05c832ec567ba91b39b9` |
| `PRODUCT.md` | `a40d6577d908b40134d3034dfbef4f62fd88213085af85bfb2a5f183911ac9a0` |
| `package.json` | `f75cc6e47142de4e1f6baefae5b0c5965f71f847fc0978e7df6d6bc30bb9e449` |

## Evidence ledger

All entries are static source inspection at the baseline. They do not prove the effective state of any database or hosted service.

| ID | Exact source/anchor | Observation | Limits |
|---|---|---|---|
| E1 | `docs/agents/architecture-decisions.md` classification table | "Change schema outside that allowance, tenancy, ownership, RLS/grants, roles, identity/Auth, sensitive-data handling, provider behavior or retention … Alberto's exact authorization required". New mailer/external service is architectural. | — |
| E2 | `AGENTS.md` point 3 | Reserved security changes include "Auth, roles/membership, RLS/grants, isolation, sensitive-data exposure/storage, external disclosure, retention/restore, secrets, infrastructure and workflow". | — |
| E3 | `docs/agents/architecture.md:36, 40, 42, 46-48` | Active membership in the exact selected workspace; business policies "do not … define a complete `master/admin/member` CRUD hierarchy"; "Never substitute a service-role application client to bypass an authorization failure"; "Changing provisioning, recovery or role policy goes to Alberto." | — |
| E4 | `docs/BACKLOG.md:11` (F4) | "Team and invitations: invite flow, member management, role permission matrix + RLS, multi-workspace selection"; needs "Request package: roles, invite channel, production email, data on removal"; `Needs decision`. | — |
| E5 | `migrations/001_development_schema.sql:41-47, 128-149, 194-203, 233-243` | Schema excerpt below. Helper `backbeat_is_active_member` (definer, `status = 'active'`). Grants: `SELECT` on `workspace_members` to `authenticated`; `INSERT` later revoked by 003. `membership_read`: own active row or any row of a workspace where the caller is active. "No membership UPDATE/DELETE grants or policies. FK cascades still clean up." | Effective staging grants not read. |
| E6 | `migrations/003_access_foundation.sql:98-105, 107-163, 165-174` | Role CHECK becomes `master/admin/member`; `backbeat_bootstrap_workspace(text)` is the only membership writer (Master row); ambiguity/inactive/pending/orphan failures; every client INSERT on `workspaces`/`workspace_members` revoked, bootstrap policy dropped. | 003 guard is Development-only; how 003-equivalent state reached staging is not recorded here. |
| E7 | `migrations/001_development_schema.sql:208-212` | `profile_read`/`profile_update`: own row only. Colleague profile data are reachable only through a definer function. | — |
| E8 | `migrations/013_booking_contracts.sql:83-92, 474`; `migrations/014_payment_receipts.sql:177-185, 282-292` | Only role-aware rules: master/admin write agency settings (013) and void receipts (014). Both are candidates. | Apply state unknown (U2). |
| E9 | `migrations/011_referente.sql:87-95, 105-124, 224-226, 286-300, 314-326, 351-353` | Referente FK to `workspace_members(workspace_id, user_id)` `ON DELETE SET NULL (referente_user_id)`; append-only `referente_audit` with no FKs; master/admin may assign others; trigger `workspace_members_referente_end` (status leaves `active`) clears artists and open bookings, keeps completed/cancelled; `backbeat_workspace_member_names` returns **active** members' `full_name` only, no email or role. | Candidate; apply state unknown (U2). |
| E10 | `lib/actions/workspace.ts:99-131` | `getCurrentWorkspaceId`: onboarding selection → active membership in that workspace, else `throw new Error("No active workspace membership")`. | — |
| E11 | `lib/supabase/proxy.ts:55-66` | Public routes: `/auth/login`, `/auth/signup`, `/auth/signup-success`, `/auth/error`, and `/`; anything else without a session → `/auth/login`. Authenticated users without completed onboarding → `/onboarding`. | — |
| E12 | `app/auth/signup/page.tsx:77-82`; `lib/actions/workspace.ts:37-63` | `signUp` with names in metadata, `emailRedirectTo` = `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL` or `<origin>/onboarding`. `createWorkspace` calls `backbeat_bootstrap_workspace`. | — |
| E13 | `grep -rn "auth.admin\|inviteUserByEmail\|generateLink" app lib components` | No match. No invite or Auth admin code. | — |
| E14 | `docs/access-foundation.md:7, 11, 20-29` | Email OTP (six digits, `verifyOtp` type `email`); bootstrap contract; local GoTrue: `GOTRUE_MAILER_AUTOCONFIRM=false`, OTP length 6, private SMTP catcher `mailpit:1025`; OTP expiry default 86400 s, "not a separately approved production expiry policy. No production configuration was modified or certified." | Local only. |
| E15 | `package.json` (no `resend`, `nodemailer`, `postmark`, `sendgrid`); `grep -rhoE 'process\.env\.[A-Z_0-9]+' app lib components proxy.ts` | No email dependency. Env vars read: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKBEAT_ENV`, `NEXT_PUBLIC_BACKBEAT_ENV`, `NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL`, `BACKBEAT_CALENDAR_TIME_ZONE`, `TRAVEL_DOC_SCANS_ENABLED`, `PAYMENT_RECEIPTS_ENABLED`. `.github/workflows/ci.yml:18-22` sets placeholder Supabase values only. `vercel.json` has install/build commands only. | Values per Vercel environment not readable (U3). |
| E16 | `lib/supabase/privileged.ts:1-30` | Service-role client: two flagged uses (travel-document scans, payment receipts), each with a single importing module enforced by a static test. | — |
| E17 | `docs/agents/decision-register.md` row `PRODUCT-PDR-V01` | "every active team member sees and works on everything (only agency settings reserved to master/admin)". Product direction, not architecture approval. | — |
| E18 | `docs/agents/requests/ARCH-20261123-promoter-portal/r01/REQUEST.md:43-46, 76, 80, 93, 100, 145-149` | Simone's promoter requirements: one account per person with agency selector (R2.2), only master/admin invite and revoke (R2.3), invitations through Resend, "no copied-link fallback" (R2.4), depends on F4 and a Resend account from Alberto (R2.5). U1: staging Auth SMTP unknown; "default Supabase SMTP delivers only to project-team addresses". D4.1 invite: sha256 token hash, 7 days, single use, bound to email. D4.5 one shared Resend module + Auth custom SMTP. | Requested, not approved. Later revisions exist outside the repository; r01 is the in-repo version. |
| E19 | `app/dashboard/settings/page.tsx:7-9`; `PRODUCT.md:27` | Settings: "Workspace settings coming soon. You'll be able to manage your team, billing, and preferences here." Product: "invitations/recovery … are separate incomplete capabilities". | — |
| E20 | `docs/referente.md:3, 56-60` | 011 "CANDIDATE, not applied anywhere" at its commit. "Alberto's readback found no staging workspace with more than one active member, and no app path adds one (F4)." Multi-member acceptance list: master + admin + member A + member B + one inactive member. | Owner readback relayed in docs; not re-verified. |
| E21 | `migrations/009_booking_travel_stays.sql:291-315`; `migrations/013_booking_contracts.sql:119, 188, 205, 239`; `migrations/014_payment_receipts.sql:88, 92` | History columns hold user ids without FK: travel-document audit `actor_id`; contracts `updated_by`, `actor_id`, `created_by`; receipts `uploaded_by`, `voided_by`. | Name resolution for inactive users not defined anywhere. |
| E22 | `docs/HANDOVER.md` "Supabase projects" | Staging ref `hupkygptbvnzrihrlcxv`, production `jttrznlbbjyufzyqmzzs` (forbidden to agents); Simone's Vercel login has no access to the Backbeat projects. | Stated by Simone, not agent-verified. |

### Schema excerpts (from migration files, not from a database)

`migrations/001_development_schema.sql:41-47`

```sql
CREATE TABLE public.workspace_members (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'member')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending')),
  PRIMARY KEY (workspace_id, user_id)
);
```

`migrations/001_development_schema.sql:128-136`

```sql
CREATE FUNCTION public.backbeat_is_active_member(target_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.workspace_members AS m
    WHERE m.workspace_id = target_workspace AND m.user_id = auth.uid()
      AND m.status = 'active'
  );
$$;
```

`migrations/001_development_schema.sql:233-243`

```sql
CREATE POLICY membership_read ON public.workspace_members FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND
    ((user_id = auth.uid() AND status = 'active')
      OR public.backbeat_is_active_member(workspace_id)));
-- (membership_bootstrap INSERT policy, dropped by 003)
-- No membership UPDATE/DELETE grants or policies. FK cascades still clean up.
```

`migrations/003_access_foundation.sql:98-100, 136-153, 166-168` (abridged)

```sql
ALTER TABLE public.workspace_members ADD CONSTRAINT workspace_members_role_check
  CHECK (role IN ('master', 'admin', 'member'));
-- in backbeat_bootstrap_workspace, no selection:
    IF active_count > 1 THEN
      RAISE EXCEPTION 'Ambiguous active memberships; contact your workspace administrator' USING ERRCODE = '42501';
    ...
      IF EXISTS (SELECT 1 FROM public.workspace_members AS m WHERE m.user_id = actor) THEN
        RAISE EXCEPTION 'Inactive or pending membership; contact your workspace administrator' USING ERRCODE = '42501';
    ...
      INSERT INTO public.workspace_members (workspace_id, user_id, role, status)
        VALUES (selected_workspace, actor, 'master', 'active');
REVOKE INSERT ON public.workspaces, public.workspace_members FROM PUBLIC, anon, authenticated;
REVOKE INSERT (workspace_id, user_id, role, status) ON public.workspace_members FROM PUBLIC, anon, authenticated;
```

`migrations/011_referente.sql:351-353`

```sql
CREATE TRIGGER workspace_members_referente_end AFTER UPDATE OF status ON public.workspace_members
  FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status <> 'active')
  EXECUTE FUNCTION public.backbeat_referente_membership_end();
```

## Existing versus missing

| Capability | Exists today (baseline) | Missing |
|---|---|---|
| Signup + email confirmation | Yes: names, password, six-digit OTP, return to `/onboarding` (E12, E14) | Return to an invite; hosted SMTP known to deliver to arbitrary addresses (U1) |
| Workspace creation with Master | Yes: `backbeat_bootstrap_workspace` (E6) | — |
| Membership/role table | Yes: `workspace_members`, roles `master/admin/member`, status `active/inactive/pending` (E5, E6) | Any write path after bootstrap |
| RLS reading membership | Yes: `backbeat_is_active_member` on every business table; role checks only in 011/013/014 candidates (E5, E8, E9) | Role helper for team management |
| Invite / member-status columns | `status` column with `inactive`/`pending` values, unused by the app except as refusals in bootstrap (E6) | Invitation table, tokens, expiry, revocation |
| Email sending | None: no provider, dependency or env var; local mailpit for Auth only (E14, E15) | Provider, domain, secrets, Auth custom SMTP (D7) |
| Admin invite by email | None (E13) | All |
| Invite acceptance | None; no public route beyond `/auth/*` (E11) | Route, accept function, onboarding guard |
| Activate / deactivate member | None (no UPDATE grant/policy, E5) | Functions, guards, ended-access screen |
| Role assignment from a panel | None | Function, guards |
| Member list UI | None; Settings is a placeholder (E19); colleague names only for active members via 011 (E9) | Team panel, team DTO, email visibility rule |
| Multi-workspace selection | One selection per user; bootstrap fails on ambiguity (E6, E10) | Selector (later slice) |

## Unknowns and smallest investigation

| ID | Unknown | Smallest authorized investigation |
|---|---|---|
| U1 | Hosted Auth SMTP/sender/rate limit on staging and production; whether arbitrary addresses get the signup OTP | Alberto reads the Supabase Auth email settings (no secrets) |
| U2 | Which of 011–014 are applied on staging | Alberto readback of migration markers/objects |
| U3 | Env var names per Vercel environment | Alberto, names only |
| U4 | Client already has an account; any production user with two workspaces | Simone (client); Alberto (production readback) |
| U5 | Sending domain available and DNS control | Alberto |
| U6 | Access-token lifetime configured on hosted Auth (A1) | Alberto readback; not needed for D8-A correctness because RLS re-reads membership |
