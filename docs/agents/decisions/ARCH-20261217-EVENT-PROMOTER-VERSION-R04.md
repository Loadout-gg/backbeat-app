# Decision record: ARCH-20261217-event-promoter-version / r04

Status: APPROVED_BY_ALBERTO for the r04 specification, with one change (below). Final migration bytes, apply and production NOT approved.

Request: [ARCH-20261217-event-promoter-version r04](../requests/ARCH-20261217-event-promoter-version/r04/REQUEST.md), PR #94, at `553d13982f6a6a98d835aa8bf6307d09b20c03ef`, manifest SHA-256 `0516ad1a22821bdf678350cb696f656d98df638f51b6be4d12182199edc8b48a`. The request stays as delivered, its `REQUESTED_NOT_APPROVED` status line included; this record does not rewrite it.

Decision owner: Alberto (`DerekLoadout`). Source: his Telegram message of 2026-12-23 17:31, relayed by Simone to the agent on 2026-12-30. Authority for the channel: `AGENTS.md` "Alberto’s decisions on Telegram". The agent did not see the message; no screenshot or verbatim text is in the repository. The text below is a summary of what was relayed. If it differs from Alberto's message, his message wins. Recorded by Claude Code on Simone's instruction; a recording is not an approval.

## What was decided

| | Decision |
|---|---|
| Specification | r04 is OK. |
| Merge of #94 | Allowed once `Quality` and Codex are clean after the realignment with `staging`. |
| Next step | A separate implementation PR for EVENT-01 and PROMOTER-01 carries the three SQL files (migration, rollback, verify) in their final locations. |
| Final bytes and apply | Alberto checks the bytes in that PR and applies `016` on staging before that PR is merged. |
| Change from r04 | In all three final files the target and marker check moves **before** the `LOCK`s, so a file run by mistake on the wrong database stops without locking tables. The checks on tables, columns, triggers and dependencies stay **after** the `LOCK`s. r04 has the target check after them because his request was unclear. |
| Migration number | `016` is fixed for this work. This replaces "proposed, not reserved" in r04. |

Final locations, as named in r04 sections 5 to 7: `migrations/016_event_promoter_version.sql`, `ops/supabase/event-promoter-version/rollback.sql`, `ops/supabase/event-promoter-version/verify.sql`.

## Not authorized by this decision

The final migration bytes, which differ from the r04 candidates; applying `016` or any other SQL by anyone but Alberto; any `main` or production step. The implementation PR keeps its own gates: current-head `Quality`, clean Codex review and Alberto's apply before the merge.

## Change control

Supersedes: none. A change to the specification beyond the check order above needs a new revision or decision.
