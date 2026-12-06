# Booking contracts, phase 1: database (migration 013)

Status: **candidate, database slice only**. Migration 013 is not applied anywhere and no app code uses it. Alberto approves the exact bytes, the staging target and the order, and applies it. The app slices (actions, renderer, settings, contract page and print) follow in later PRs and are merged only after the apply.

Authority: request [ARCH-20261123-contracts-email r01](https://github.com/Loadout-gg/backbeat-app/pull/53), options **A + E1**, approved for phase 1 by Alberto on Telegram on 2026-12-05, point 2 ([record](agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md)): dedicated tables, rules in the database, generation and print from the browser; no email, no integrated signature, no stored PDF. Product rules: Simone, request §1.2 (S1–S15) and his answers on PR #53 of 2026-12-05.

## What 013 adds

| Object | Purpose |
|---|---|
| `bookings.hotel_by`, `bookings.ground_transport_by` | Deal conditions, nullable, `promoter` / `artist` / `not_needed` (same vocabulary as `transport_to_city`, aligned with the promoter portal #56) |
| `workspace_legal_profiles` | One row per workspace: legal name, trading name, address, VAT ID, signatory, contact email, governing law, court seat, the agency's own bank account (booking fee on top), and `contract_prefix` |
| `artist_bank_accounts` | Several per artist; EUR, USD or GBP; IBAN or account number required; archived (`archived_at`), never deleted |
| `artist_bank_account_changes` | Append-only log: actor, instant, action, full row before and after |
| `contract_templates` | One row per workspace: `parameters` (clause defaults) and `template_version`. The agreement text is a code module in phase 1 |
| `contracts` | `booking_id`, `number`, `status`, `terms`, `parameter_overrides`, `bank_account_id`, `bank_snapshot`, `legal_snapshot`, `template_version`, instants |
| `contract_counters` | Per workspace and year; no member access |

## Rules enforced by the database (E1)

| Rule | How |
|---|---|
| Every active member reads legal profile, bank accounts, change log, template and contracts (S1) | SELECT policies on active membership |
| Only an active **master or admin** writes legal profile, bank accounts and template (S2, S5, S6) | INSERT/UPDATE policies on `backbeat_contract_admin` (own helper of this file; independent of 011). Inactive and pending memberships are refused |
| Any active member creates a contract and moves its status | INSERT/UPDATE policies on active membership |
| Nobody deletes a bank account or a contract | No DELETE grant |
| Every bank account insert, change, archive or unarchive writes exactly one log row; the log cannot be updated, deleted or truncated, not even by the owner (S3) | Triggers, `BB044` |
| **The database numbers the contract**: `<prefix>-<year>-<NNN>`, counter per workspace and year, allocated under lock; a cancelled number is never reused | Trigger; a contract without a legal profile is refused (`BB043`) |
| **The database copies bank account and agency data into the contract**; a client can supply neither a number nor a snapshot | Trigger + column grants |
| The account must be a current (not archived) account of the booking's own artist | `BB042` |
| While `draft`, each write takes the snapshots again, including the write that sends it: a draft follows the account, a sent contract is frozen (S4, S8, Simone 2026-12-05) | Trigger |
| After `draft` only the status moves; terms, overrides, account, snapshots, number are fixed, at owner level too | `BB041` |
| `draft → sent → signed`; `draft`, `sent` or `signed → cancelled`; `cancelled` is final | `BB040` |
| A contract that left draft always has both snapshots | CHECK |
| One contract that is not cancelled per booking | Partial unique index |
| A booking with a contract cannot be deleted; an artist with bank accounts cannot be deleted; removing the whole workspace still cascades | Foreign keys `NO ACTION` |

## Choices made in this candidate, for Alberto's review

These were open questions of the request (Q3, Q5, Q7) that his Telegram answer did not settle one by one.

1. **Change log holds full before/after values** (S3 asks for before and after). The alternative is masked values (last four characters plus a hash).
2. **Change log read scope**: all active members, as the accounts themselves.
3. **Contract number**: per-workspace, per-year counter under lock; format from Simone (`<agency>-YYYY-NNN`, restarting each year). The prefix is a field of the legal profile, upper-case letters and digits, 2–12 characters.
4. **Template text in the repository** as a code module for phase 1.
5. **Snapshots are taken again on every draft write.** A printed draft can therefore differ from a later draft; only `sent` freezes.
6. **Agency bank account** lives in the legal profile and is not separately logged (only artist accounts are, per S3).
7. **Workspace removal** cascades to contracts, accounts and the log.

## Retention (explicit; nothing inherited from another feature)

- Contracts, bank accounts and the change log: **no purge path, kept for the life of the workspace**. They are removed only with the whole workspace.
- No duration is proposed. The request notes that accounting records are commonly kept ten years in Italy (not legal advice). **Open for Alberto**: a duration, and whether workspace removal should keep them instead of cascading.
- The rollback never drops them (below).

## Interaction with other candidates

- **Trash (#68)**: a booking with a contract cannot be purged (the foreign key refuses it). The trash eligibility test should also answer "blocked" for a booking with a contract, so the user is told at move time; to add when both are on staging.
- **011 and 012**: independent; any order. All three candidates edit the same line of `tests/unit/travel-documents-static.test.ts` (the list of migrations after 010): expect a trivial conflict at merge.

## Apply, verify, roll back (Alberto only)

```sh
psql ... -f ops/supabase/booking-contracts/preflight.sql
psql ... -c "SET backbeat.booking_contracts_target = 'hosted:hupkygptbvnzrihrlcxv'" -f migrations/013_booking_contracts.sql
psql ... -f ops/supabase/booking-contracts/postflight.sql
```

The preflight shows how many active members hold each role: a workspace whose only active members have role `member` could not set up contracts. Rollback (`rollback.sql`) revokes every member privilege on the six tables and keeps every table and row; dropping financial records is a separate destructive operation and has no script here.

## Verification

- `tests/sql/booking-contracts.sql` on a throwaway local cluster: target guards; role matrix (master, admin, member, inactive admin, pending admin, master of another workspace); log rows and append-only refusals; numbering; database-owned snapshots; draft follows the account, sent does not; status graph; immutability after draft at member and owner level; delete blocks; workspace cascade; rollback. Acceptance AC1–AC4 and AC8 of the request. Auth is a stub: not proof of hosted behaviour.
- `tests/unit/booking-contracts-migration.test.ts`: static source contracts.
- **Not verified**: hosted staging (not applied); AC10 multi-member check on staging; AC5–AC7 and AC9 (deal name, renderer, print, no health fields: no app code yet).

## App slice 1: settings (`feat/contracts-53-settings`)

Legal profile and artist bank accounts. No contract page, renderer or print yet; `hotel_by` and `ground_transport_by` are not in the editor yet.

- **Safe before 013**: both reads answer "Contracts are not enabled on this workspace yet." when the tables do not exist (`42P01`, `PGRST205`), and the rest of Settings and of the artist page is unchanged. Not verified on a hosted database.
- **Settings → Agency legal profile** (`components/settings/legal-profile-section.tsx`): every member reads it; "Set up" / "Edit" is shown when `backbeat_contract_admin` answers true. The prefix is upper-cased; bank codes are stored without spaces, upper-case.
- **Artist page → Bank accounts** (`components/dashboard/artist-bank-accounts-section.tsx`): list with full values for every active member (S1), add, edit, archive, restore; no delete. An archived account is restored before it is edited. The change history shows date, action and **which fields changed**; the app never returns the before/after values of the log, though the 013 policy lets a member read them directly (choice 1 above is still Alberto's).
- **Actions** (`lib/actions/contract-settings.ts`): session client only, explicit columns, no privileged client. The role is decided by row-level security; the helper is used only to show or hide controls and to tell "not allowed" from "changed in the meantime". Updates carry the `updated_at` the form was loaded with, so a concurrent save is not overwritten. Only SQLSTATEs are logged, never a bank value.
- **Definitions** (`lib/contract-settings.ts`): field lists with the 013 limits; `tests/unit/contract-settings.test.ts` checks them against the migration text.
- Tests: `tests/unit/contract-settings.test.ts`, `tests/component/contract-settings.test.tsx`. Mocked database. **Not verified**: anything hosted; the role matrix through the app (AC10); `updated_at` equality through PostgREST.
