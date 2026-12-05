# Decision record: ARCH-20261202-referente / r02

Status: OPTION_A_APPROVED_FOR_CANDIDATE_PREPARATION. Apply, activation, merge and release NOT approved.

Request: [ARCH-20261202-referente r02](../requests/ARCH-20261202-referente/r02/REQUEST.md) at `ce13e733730ff50da6e9d08fe660411879252f04`, manifest SHA-256 `fae59e6d29c6da67d2b5385d3e3babfbd8179763b6386522ed365e830efe2ee0`. The request stays as delivered; this record does not rewrite it.

Decision owner: Alberto (`DerekLoadout`). Source: his comment on PR #50 of 2026-12-04 17:01:06 UTC, "Alberto's decision: ARCH-20261202-referente r02", [issuecomment-7418303288](https://github.com/Loadout-gg/backbeat-app/pull/50#issuecomment-7418303288) (SHA-256 of `gh api … --jq .body` output, trailing newline included, read 2026-12-05: `5287fe9a82b2113187c38f984d2babdc7f30aa4d344ccaadd9e310e1c96c1073`). The comment is the authority; the text below is a summary. If they differ, the comment wins. Recorded by Claude Code on Simone's instruction; a recording is not an approval.

## What was decided

| | Decision |
|---|---|
| Option | **A**, with an append-only audit in the first slice, for preparation of the implementation candidate. Product behavior follows Simone's PDR v0.1 (as restated in r02 §1); no parallel requirements or redesign. |
| Schema | Optional `referente_user_id` on artists and bookings, same-workspace membership FK, `ON DELETE SET NULL (referente_user_id)`. |
| Enforcement | Assignment rules in the database, server-action checks for UX. Reset on membership end retained. Artist/booking visibility unchanged. |
| Roles | PDR role behavior. Active `master` and `admin` use the administrative path; `pending` and `inactive` memberships are not assignable. |
| Names | Colleague-name access limited to the identifiers/display names needed for active members of the same workspace; no general access to entire profiles. |
| History | Automatic, append-only assignment history from the first slice. The candidate states the proposed audit read scope, retention and rollback/data-preservation behavior; the decision does not select a retention duration or authorize destructive rollback/purge. |
| Sequencing | Proceed without waiting for F4. `011` as the proposed migration number, rechecked when preparing; existing migration-before-app rollout and target guards. |
| Readbacks (staging, by the owner) | Role CHECK admits `master/admin/member`; status admits `active/inactive/pending`. Two active master memberships in two separate workspaces, none with multiple active members. Staging-only observations; no account or membership changed. The candidate's acceptance plan must include multi-member verification. |
| Authorized next step | Simone may prepare the bounded implementation, migration, operational scripts, tests and a PR toward `staging`, following the existing workflow. r02 stays as delivered; this record is separate. |

## Not authorized by this decision

Applying 011 or other SQL; activating the new access or audit; changing credentials or infrastructure; merging the implementation PR; releasing to production. These stay tied to Alberto's clearance of the concrete candidate and rollout order, with current-head `Quality` and review. No change to the existing division of work.

## Simone's functional answers on the candidate (2026-12-05, r03 point 3)

Recorded as Simone's product decisions within the approved scope, not as Alberto's approval.

- Membership end clears the referente on artists and on open bookings only. Completed and cancelled bookings keep the deactivated member as locked history and stay out of "to assign". Invariant: an assignable referente is an active member (not every stored referente). Hard membership delete still clears every slot through the approved FK.
- Audit read access for all active members of the workspace is kept in this slice.

## Candidate

[docs/referente.md](../../referente.md) describes the candidate prepared under this decision (migration `011`, ops scripts, actions, UI, tests), the proposed audit read scope, retention and rollback.
