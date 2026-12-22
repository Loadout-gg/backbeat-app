# Referente (F24): work owner of artists and bookings

Status: CANDIDATE, not applied anywhere. Prepared under [Alberto's decision on ARCH-20261202-referente r02](agents/decisions/ARCH-20261202-REFERENTE-R02.md) (option A + append-only audit). Product behavior: Simone's PDR v0.1, as restated in [r02 §1](agents/requests/ARCH-20261202-referente/r02/REQUEST.md). Applying `011`, activating its access, merge and release are Alberto's.

## Behavior

- The referente is the active member responsible for an artist or a booking. It splits work; it does **not** change who can see or edit anything. Every active member still reads and writes every artist and booking.
- At most one per artist and per booking; empty = "to assign".
- A new booking inherits the artist's referente at creation. Changing the artist's referente affects bookings created afterwards only.
- Active `master` and `admin`: assign, reassign or clear any active member. `member`: take an empty slot for themselves, or remove themselves; never take, hand over or clear someone else's slot. `pending` and `inactive` members are never assignable.
- Completed and cancelled bookings are locked: their referente cannot be changed by anyone and they never appear in "to assign". Reopening a cancelled booking (status `in_progress`) unlocks it.
- Membership end (Simone, 2026-12-05): when a membership leaves `active`, its artists and open bookings (every status except completed and cancelled) return to "to assign". **Completed and cancelled bookings keep the deactivated member** as locked history; nobody can clear or change it (BB025), and they never appear in "to assign". Invariant: an **assignable** referente is always an active member; a stored referente on a completed/cancelled booking may not be. It is shown as "Former member" (inactive members' names are not readable). Reopening such a cancelled booking returns it to "to assign" (audited as `membership_end`). Reactivation restores nothing automatically. The audit keeps who held each slot. With F4 slice 1 (017 applied) an open booking emptied this way shows "Previously: <name>" until it is assigned ([team invitations](team-invitations.md)); 011 is unchanged.
- Membership **delete** (no app path; owner/cascade only): the approved FK `ON DELETE SET NULL (referente_user_id)` clears every slot of that member, completed and cancelled bookings included; each clear is audited as `membership_end`.
- Filters: Artists list "My artists" / "To assign"; Bookings list "My bookings" / "To assign" (open bookings only), combined with the status filter in the URL (`?referente=mine|unassigned`).
- Picker: on the artist profile (under the header) and on the booking page (above the editor, outside the booking draft: it saves on its own). Admins get a select of active members plus "No referente"; members get "Assign to me" or "Remove me". A failed team read shows the current value and offers no change; filters are hidden rather than showing a false empty list.

## Database (migration `migrations/011_referente.sql`)

| Object | Purpose |
|---|---|
| `artists.referente_user_id`, `bookings.referente_user_id` | Nullable uuid; FK `(workspace_id, referente_user_id) → workspace_members(workspace_id, user_id) ON DELETE SET NULL (referente_user_id)`. No backfill. |
| 4 partial indexes | `(workspace_id, referente_user_id)` where set; `(workspace_id)` where empty (bookings: open statuses only). |
| `backbeat_referente_enforce()` | BEFORE INSERT / UPDATE OF `referente_user_id, workspace_id` on artists and bookings. Inheritance, lock, assignee-is-active, role rule. Actor = `auth.uid()`; no signed-in user = operator session (any active member, never pending/inactive). |
| `backbeat_referente_audit_write()` | AFTER triggers; the only writer of `referente_audit`. |
| `backbeat_referente_membership_end()` | AFTER UPDATE OF status on `workspace_members` when leaving `active`: clears artists and open bookings only. Membership delete is handled by the FK's SET NULL, recognised by the enforce/audit triggers. The bookings enforce/audit triggers also fire on `status`, to clear a former member when a locked booking is reopened. |
| `referente_audit` | Append-only (BB026 on UPDATE/DELETE/TRUNCATE for every role), no FKs, DB timestamp + sequence; `actor_id`, `from_user_id`, `to_user_id`, `reason` in `assign/reassign/clear/inherit/membership_end`. |
| `backbeat_workspace_member_names(p_workspace_id)` | SECURITY DEFINER; returns only `user_id` and `profiles.full_name` of **active** members of a workspace the caller is an active member of. `profiles` RLS (own row only) unchanged. |

SQLSTATE: BB022 not an active member, BB023 slot taken, BB024 change not allowed, BB025 booking locked, BB026 audit append-only. The server actions map them to fixed copy (`lib/referente.ts`).

Guard: explicit `SET backbeat.referente_target` = `development` (marker `backbeat-dev`) or `hosted:hupkygptbvnzrihrlcxv` (marker `backbeat-staging`); production has no marker and is refused. Also requires RLS on artists/bookings/workspace_members/profiles, the `(workspace_id, user_id)` membership key, a role CHECK admitting `master/admin/member`, and refuses a second run (`REFERENTE_011_ALREADY_PRESENT`).

## Proposed, for Alberto's clearance

- **Audit read scope (proposed):** every active member of the workspace (`referente_audit_read` policy + `SELECT` grant to `authenticated`). No app screen reads it in this slice. Inactive/pending members and other workspaces read nothing.
- **Retention:** none selected. Rows are kept indefinitely, including after the artist, booking, membership or workspace is deleted (unreadable by members once the workspace is gone). No purge script exists.
- **Rollback:** non-destructive only, `ops/supabase/referente/rollback.sql`. Redeploy the app version without referente first. It drops the enforcement, audit-writing and membership-end triggers and functions, the name function, the audit read policy and grant. It **keeps** the columns, FKs, indexes, every assignment value and every audit row (still append-only). After it, the kept columns are unenforced and 011 cannot be re-run as is (a forward re-enable would be a new reviewed script). A destructive rollback is **not provided**.

## Rollout order (reserved operations, Alberto)

1. Before clearance, require the corrected `011` (`3bc21d461160ded45579226d6ff8c84bf1e9aab9e720415cce65b77c43a399f7`, SHA-256) to pass the two-session reopen/deactivation test in both orders (`tests/sql/referente-reopen.sql`, included in the throwaway `referente` suite; never run it on hosted staging). The prior PR-body digest and test receipt do not cover this correction. Approve the exact verified bytes of `011` and its ops scripts and the target `hupkygptbvnzrihrlcxv`.
2. Run `ops/supabase/referente/preflight.sql` (read-only): expect marker class `staging`, role CHECK with master/admin/member, `0/11`, `READY_FOR_011`.
3. Apply `011` with `SET backbeat.referente_target = 'hosted:hupkygptbvnzrihrlcxv';` in the same run.
4. Run `ops/supabase/referente/postflight.sql`: expect `ALL PASS 10/10`.
5. Merge the PR to `staging` (current-head `Quality` and Codex review), then verify the `backbeat-staging` deployment of the merge commit. The app reads the new columns, so it must not be deployed before step 3.

## Verification

| Check | Where | Result in this candidate |
|---|---|---|
| Role matrix, inheritance, lock, membership end (status and delete), FK, audit, read scope, names, two-session race, workspace delete, rollback | `tests/sql/referente.sql` via `PG_BIN=… sh tests/sql/run-local.sh referente` (throwaway local PostgreSQL 17, auth stub) | See PR body. Not hosted proof. |
| Static migration contracts | `tests/unit/referente-migration.test.ts` | `pnpm test` |
| Actions (CAS, pre-checks, error mapping, name projection) | `tests/unit/referente-actions.test.ts` | `pnpm test` |
| Helpers, picker, list filters | `tests/unit/referente.test.ts`, `tests/component/referente.test.tsx` | `pnpm test` |

### Multi-member acceptance on staging: NOT_RUN (for Alberto)

Alberto's readback found no staging workspace with more than one active member, and no app path adds one (F4). After 011 is applied, with synthetic accounts in one workspace — **master + admin + member A + member B + one inactive member** — set up by the owner:

1. Each active role sees every artist and booking (visibility unchanged); the inactive member sees nothing.
2. Member A: "Assign to me" on an empty artist; member B sees A's name and no action; B cannot take it (BB023 copy).
3. Member A: "Remove me". Admin assigns B; master reassigns to admin; admin clears.
4. The inactive member is not in the picker; a direct write naming them is refused (BB022).
5. New booking of an artist with referente A starts with A; changing the artist's referente does not change that booking.
6. Completed / cancelled bookings: picker locked; absent from "To assign".
7. Filters: My artists, My bookings, To assign (artists and open bookings).
8. Owner sets member A to `inactive`: A's artists and open bookings show "To assign"; A's completed/cancelled bookings still show A as "Former member", locked; `referente_audit` has `membership_end` rows for the cleared slots only.
9. Reopen one of A's cancelled bookings: it becomes "To assign".
10. Postflight still `ALL PASS` (check 10 covers artists and open bookings only).

## Out of scope

Notifications (later slice), an audit history screen, member management (F4), CSV export of the referente.
