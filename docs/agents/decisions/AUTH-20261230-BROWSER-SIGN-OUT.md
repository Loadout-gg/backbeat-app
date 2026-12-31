# Decision record: AUTH-20261230-browser-sign-out

Status: APPROVED_BY_ALBERTO, with the conditions below.

Request: none as a package. The options came from the analysis of BACKLOG F53 on `fix/invite-accept-firefox` at `15fd46f1b92914e9207f0cb342792d371a95ce35` and were passed to Alberto by Simone.

Decision owner: Alberto (`DerekLoadout`). Source: his Telegram message of 2026-12-30 23:55, relayed by Simone to the agent. Authority for the channel: `AGENTS.md` "Alberto’s decisions on Telegram". The agent did not see the message; no screenshot or verbatim text is in the repository. The text below is a summary of what was relayed. If it differs from Alberto's message, his message wins. Recorded by Claude Code on Simone's instruction; a recording is not an approval.

## Why a decision was needed

A server action that clears the session cookies makes Next.js add a redrawn page to its response. The caller leaves with a full load, Firefox aborts the response and Next.js can show "This page couldn't load". Where the session is ended is Auth, reserved to Alberto.

## What was decided

Option 1: the browser Supabase client ends the session, in the same PR as the `acceptInvite` fix.

| | Condition |
|---|---|
| 1 | The client is created only on click, as login does, never when the header loads. Otherwise every dashboard page starts refreshing the session on its own, in parallel with the server. |
| 2 | The `signOut` server action is removed: one way out only. Tests still cover every SHELL-01 rule, and the `signOut()` row of the [fix handoff](../../fix-handoff-20261207.md) is updated. |
| 3 | Nothing else changes in Auth: `signOut()` stays without options and the files in `lib/supabase` stay as they are. |

Extra effect, wanted: signing out in one tab also clears a payment draft started in another tab. Before, that draft stayed. It is written in the PR and has a test.

Known limit, accepted by Alberto on 2026-12-31 (relayed by Simone): a tab that has already left the booking page keeps its draft, as it did before this change. In the app only the same person can see it again, in the same workspace and on the same booking.

Alberto's own check, as relayed: a small app with these session files and a simulated Supabase, on Firefox and Chrome. Same cookies cleared, sign-out still global, no error screen; on a Supabase error or a dropped connection the session and the draft stay and the retry works.

## Not authorized by this decision

Any other Auth, session or cookie change; the merge of the PR, which keeps its own gates; any `main` or production step.

## Change control

Supersedes: the server action used for sign-out since PR #86. The SHELL-01 behavior is unchanged. Another way to end the session, a scope other than global, or a client created outside the click needs a new decision.
