# Architecture request: ARCH-20261217-event-promoter-version / r01 / version token for events and promoters (EVENT-01, PROMOTER-01)

Status: REQUESTED_NOT_APPROVED
Decision owner: Alberto
Requester: Claude Code agent on Simone's task (fix handoff of 7 December 2026)
Task reference: fix handoff package sent by Alberto on Telegram 2026-12-07 22:10 against release `a9d550c5`, findings EVENT-01 (P1) and PROMOTER-01 (P2); Alberto's rule A (Telegram 2026-12-08 12:20, 2026-12-09 12:31); Alberto's decision 4b on ARCH-20261211-payment-correction r01 (Telegram 2026-12-11 12:39, as relayed by Simone and recorded on PR #92): EVENT-01 and PROMOTER-01 follow the same version rule later and need their own migration; `docs/fix-handoff-20261207.md`
Source baseline: `Loadout-gg/backbeat-app`, branch `staging`, HEAD `9c4214e4fd0bbe51f8940cb7223dff7aa9a41842` (merge of #90). Open and not included: #86, #88, #91, #92 (migration 015), #93 (BF02, BOOK-CRE-01). This branch (`docs/arch-event-promoter-version-r01`) adds only this package and status notes in `docs/`. File hashes in EVIDENCE.md
Requested authorization: a mechanism and scope decision for the version token on `events` and `promoters`, then either a new revision with exact migration bytes or a bounded implementation. No SQL is run, no data is rewritten and nothing is deployed by this request

## 1. Decision in one sentence

Rule A was decided with the database-maintained `updated_at` as the token, but `events` and `promoters` have no `updated_at` column and no touch trigger, so the rule cannot be applied as decided: choose how the token is obtained for these two tables, and which other editable tables are brought under the same rule now.

## 2. Why this is an architecture question

- Rule A (Alberto, 2026-12-08 12:20, 2026-12-09 12:31): if the data changed in the meantime, report a conflict and do not write; sending only the changed fields is not enough when two people touch the same value. For BF01 Alberto chose the database-maintained `updated_at` as the token (decision 2a, 2026-12-11 12:39) and, by decision 4b, the same rule for EVENT-01 and PROMOTER-01 "later, with its own migration".
- The token does not exist on these tables (section 4). Every option that keeps the decided token adds a column and a trigger; every option without a migration uses a different mechanism than the one decided.
- `docs/agents/architecture-decisions.md:24` puts "a constraint or trigger that changes writes" outside the ordinary additive-schema allowance; `:26` makes any other schema change Alberto's exact authorization; `:27` makes a change of a public action/DTO or of null/omission semantics a contract decision; `:28` makes a new cross-layer pattern (for example RPC instead of table writes) an architectural decision.

## 3. The two findings against current code (staging `9c4214e`)

### EVENT-01, variant 1: a title edit restores the old date

1. Tab A and tab B open the same event (`/dashboard/events/<id>`). The page loads it with `getEvent` (`lib/actions/events.ts:223-242`, fields at `:201`: no version field). The editor seeds its state from that copy: title, date, location, status, artist and promoter (`app/dashboard/events/[id]/event-edit-client.tsx:73-78`).
2. Tab A changes the date from 2027-01-15 to 2027-02-20 and saves. `updateEvent` writes it (`lib/actions/events.ts:244-274`).
3. Tab B, still showing 2027-01-15, changes only the title and saves. `handleSubmit` always sends `title, date, location, status, artist_id, promoter_id` (`event-edit-client.tsx:109-113`); only `start_time` and the fee pair are sent when edited (`:79-84`, `:114-115`).
4. `updateEvent` validates, keeps every non-`undefined` key (`events.ts:255`) and runs `UPDATE events SET ... WHERE workspace_id = ? AND id = ?` (`:256-261`). No version or expected-value condition. The date goes back to 2027-01-15 and tab B shows success.

### EVENT-01, variant 2: a title edit reopens a cancelled standalone event

Same sequence, but tab A sets status **Cancelled** on an event with no booking (`booking_id` null). Tab B's title-only save sends its stale `status: "confirmed"`. The 008 guard `backbeat_keep_cancelled_event` returns early when `OLD.booking_id IS NULL` (`migrations/008_booking_event.sql:247-252`), so it does not apply to standalone events; the update passes and the event is **Confirmed** again. For an event created from a cancelled booking the same guard refuses with BB010 (`008:255-264`), so variant 2 is limited to standalone events.

### PROMOTER-01: a name edit restores the old phone

1. Tab A and tab B open the same promoter. `getPromoter` reads `id,name,company_name,email,phone,notes` (`lib/actions/promoters.ts:53-69`): no version field. `PromoterForm` seeds all five fields (`components/dashboard/promoter-form.tsx:26-32`).
2. Tab A changes the phone and saves.
3. Tab B changes only the name and saves. The form sends all five fields (`promoter-form.tsx:53`).
4. `updatePromoter` validates with `promoterSchema`, which turns every missing optional field into `null` (`lib/promoter-validation.ts:12-20`, `:29-44`), and writes `UPDATE promoters SET name, company_name, email, phone, notes WHERE workspace_id = ? AND id = ?` (`lib/actions/promoters.ts:97-102`). The old phone is written back; no conflict.

What already holds: both writes are workspace-scoped and require exactly the targeted row back (`events.ts:267`, `promoters.ts:106`); the artist editor already sends only changed fields (#78), which does not meet rule A either.

## 4. Current state: which tables carry a database-maintained version

The earlier note "the touch trigger exists on artists, bookings, booking_payments and the tables added in 009/013" is **not exact**. Re-read on `9c4214e`:

| Table | `updated_at` column | Set by the database on every update? | Evidence |
|---|---|---|---|
| `artists` | yes | yes, `backbeat_touch_updated_at()` | `001:79`, `001:174-175` |
| `bookings` | yes | yes, `backbeat_touch_updated_at()` | `001:122`, `001:176-177` |
| `booking_payments` | yes | yes, `backbeat_touch_updated_at()` (and `now()` in the 010 guard on void/correction) | `007:155`, `007:208-210`, `010:163-164` |
| `workspace_legal_profiles`, `contract_templates` | yes | yes, own function `backbeat_contract_settings_stamp()` | `013:121`, `013:207`, `013:333-350` |
| `artist_bank_accounts` | yes | yes, own function `backbeat_bank_account_stamp()` | `013:162`, `013:297-311` |
| `contracts` | yes | yes, inside `backbeat_contract_lifecycle()` | `013:241`, `013:465`, `013:470` |
| `booking_travel_legs`, `booking_stays` | yes | **no**: no trigger; the app writes the server clock (`booking-travel.ts:230`, `:288`) and `authenticated` holds `UPDATE (..., updated_at)` | `009:113`, `009:162`, `009:1141-1144` |
| `artist_travel_documents` | yes | **no**: no trigger; the app writes the server clock (`artist-travel-documents.ts:251`); `authenticated` holds `UPDATE (..., updated_at)`; set by the 009 functions only on lifecycle changes | `009:199`, `009:1159-1160`, `009:443`, `009:626` |
| `promoters` | **no** | no | `001:82-92`; no later migration adds it (search of `migrations/`) |
| `events` | **no** | no | `001:93-110`; 008 adds `booking_id`, `start_time`, `fee_amount_minor`, `fee_currency` only (`008:107-111`) |

`backbeat_touch_updated_at()` itself (`001:165-173`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`) is attached only to `artists`, `bookings` and `booking_payments`. The 013 tables use their own stamp functions. Whether 009, 013 and the touch triggers exist on the hosted staging database as in these files is not read here (U1).

How the two writes work today:

- `updateEvent(id, input)` (`events.ts:244-274`): Zod `updateEventSchema` (`:206-220`); `location`, `artist_id`, `promoter_id` become `null` when omitted (`:211-214`); `start_time` and the fee pair stay unchanged when omitted (`:191-195`, `:255`). One `UPDATE` by `workspace_id` and `id`, `.select("id")`; BB008-BB011 mapped to fixed copy (`:265`).
- `updatePromoter(id, input)` (`promoters.ts:90-110`): `promoterSchema` (all five fields, omitted optional = `null`); one `UPDATE` by `workspace_id` and `id`.
- Grants and RLS: `GRANT SELECT, INSERT, UPDATE, DELETE` on both tables to `authenticated` (`001:203-204`); one `FOR ALL` active-member policy each (`001:248-253`). A client-sent `updated_at` would be overwritten by a `BEFORE UPDATE` touch trigger, so the token stays database-maintained even with the table-level grant.
- Other writers of these rows: `bookings_cancel_event` sets the linked event's status when its booking is cancelled (`008:241-242`); deleting a promoter or an artist sets `events.promoter_id` / `artist_id` to null through the foreign keys (`001:106-109`). Both are real changes that a stale editor should see as a conflict; a row trigger fires on them, so option (a) covers them.

## 5. Options

None of the options changes RLS, policies, roles, membership, tenancy, Auth or grants, except (d), which adds function grants.

### (a) Additive migration: `updated_at` plus the existing touch trigger on `events` and `promoters` (recommended)

- **Schema.** `ALTER TABLE public.events ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()`; same for `promoters`; `CREATE TRIGGER events_updated_at BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.backbeat_touch_updated_at()`; same for `promoters`. Guard, explicit target marker and rollback file under `ops/supabase/` as in 010/015. On PostgreSQL 11+ a constant-at-statement default does not rewrite the table; every existing row gets the migration's transaction time (decision 3).
- **Action.** `updateEvent(id, input, expectedVersion)` and `updatePromoter(id, input, expectedVersion)` add `.eq("updated_at", expectedVersion)` to the same `UPDATE`. Zero rows: re-read by id in the workspace; missing → "not found", present → a distinct conflict ("changed elsewhere, nothing saved"). Same compare-and-set as `updateBookingStatus` (`bookings.ts:280-288`, `:312-315`) and as PR #93 for BF02 (`lib/booking-version.ts` on that branch: the token is kept as the exact string PostgREST returned, never parsed into a JS `Date`).
- **DTO.** `EVENT_DETAIL_FIELDS` and `EventDetail` gain `updated_at`; `getPromoter` / `PromoterDetail` gain `updated_at` (a database timestamp, no personal data). The editors carry it and keep the draft on conflict.
- **Satisfies rule A as decided:** yes (token = database-maintained `updated_at`, check in the same statement).
- **Cost.** One small migration (two columns, two triggers), two actions, two editors, tests. Reserved: a trigger that changes writes.
- **Risks.** (1) The app must not read `updated_at` before the column exists: the event and promoter pages would fail to load (decision 5 orders migration first). (2) `now()` is the transaction start: two writes in different transactions within the same microsecond would share a token (theoretical; same residual as accepted for BF01). (3) A cancellation cascade from a booking, or a promoter/artist delete that clears a link, bumps the event's token and turns a stale edit into a conflict; that is intended. (4) The promoter quick-create dialog inside the event and booking forms creates only; no token needed.
- **Rollback.** Revert the app; Alberto runs the rollback (drop both triggers, then both columns). No data other than the token is lost.

### (b) No migration: compare the original value of every editable column in the same update

- **Mechanism.** The editor keeps the value it loaded for every editable column and sends it; the action adds `.eq(column, original)` (or `.is(column, null)`) for each: events `title, date, location, status, artist_id, promoter_id, start_time, fee_amount_minor, fee_currency`; promoters `name, company_name, email, phone, notes`. Zero rows → re-read → conflict.
- **Satisfies rule A:** the behavior (conflict without write, same statement), but **not** the decided token. It detects only changes to the compared columns, and does not detect a change that was reverted in between (harmless).
- **Cost.** No migration. Wider action input (an "expected" copy of every field), larger DTO, careful equality for `time`, `date`, `bigint` and text with trimming/normalisation (the action normalises input, so the original must be compared as stored, not as typed). Every future editable column must be added to the comparison or the rule silently weakens.
- **Risks.** Contract change of both actions; per-table comparison lists drift; PostgREST filter encoding of values with commas, parentheses or quotes in text needs care. No reserved schema change.

### (c) Send only changed fields

- **Mechanism.** The editors send only fields changed since load; `updatePromoter` and `updateEventSchema` stop turning omission into `null`.
- **Satisfies rule A:** **no.** Alberto ruled it insufficient (2026-12-08): when both tabs touch the same field, the last write wins silently. It fixes both reproductions above only because they touch different fields.
- **Cost.** Client and action change, no migration; changes null/omission semantics of two public actions (a contract decision, `architecture-decisions.md:27`). Already done for the artist editor (#78), which therefore still does not meet rule A.

### (d) `xmin` through an RPC

- **Mechanism.** Use the row's system column `xmin` as the token. PostgREST does not expose system columns in table reads or filters, so the read and the write move to `SECURITY INVOKER` functions (for example `backbeat_event_read(id)` returning the row with `xmin::text`, and `backbeat_event_update(id, expected_xmin, ...)`), with `GRANT EXECUTE ... TO authenticated`.
- **Satisfies rule A:** the behavior, but **not** the decided token.
- **Cost.** No new column, but four new functions plus grants (reserved), a new cross-layer pattern for ordinary edits (RPC instead of table writes, `architecture-decisions.md:28`), duplicated validation in SQL parameters, schema reload after apply.
- **Risks.** `xmin` is a 32-bit transaction id: it changes on every update including no-op updates, it is meaningful only within the wraparound horizon, and it is an implementation detail other tools and future migrations (table rewrite, logical restore) do not preserve. A restore or `pg_dump`/reload gives every row a new `xmin`, turning every open editor into a conflict; acceptable but surprising.

### Comparison

| Option | Rule A behavior | Decided token (`updated_at`) | Migration | New pattern | Main risk |
|---|---|---|---|---|---|
| (a) | yes | yes | yes, reserved (trigger) | no | deploy order |
| (b) | yes, compared columns only | no | no | no (wider contract) | comparison drift, value encoding |
| (c) | no | no | no | no | silent last-writer-wins on the same field |
| (d) | yes | no | yes, reserved (functions, grants) | yes (RPC) | `xmin` semantics, new entry points |

## 6. Recommendation: (a)

(a) is the only option that applies rule A exactly as Alberto decided it (2a and 4b), reuses an existing, revoked trigger function, keeps the app on table writes with the compare-and-set shape already used by `updateBookingStatus` and by PR #93, and covers every writer of the row (cascade cancellations and link clears included). Its cost is one small additive migration that rewrites no data. (b) is the fallback if no migration is wanted now, at the price of a wider and drift-prone contract; (c) is rejected by rule A; (d) adds a pattern and entry points for no gain over (a).

Not an approval. Implementation waits for decision 6.

## 7. Ordering relative to migration 015 (PR #92) and numbering

- Migration 015 (`migrations/015_booking_payment_correction_version.sql`, PR #92, head `0235c83f397b1083399073e4f79dd4e2e173b769`) is open, not applied anywhere and under revision. It touches only `booking_payments` and two 010 functions.
- The migration proposed here touches only `events` and `promoters` and the trigger list of those tables; it neither reads nor depends on 015, and 015 does not depend on it. They can be applied in either order.
- Number: **016** (`migrations/016_event_promoter_version.sql`, rollback `ops/supabase/event-promoter-version/rollback.sql`), because 015 is taken by PR #92 even though not applied. If PR #92 is closed without merge, this file keeps 016 unless Alberto prefers to renumber it to 015 (decision 5 c).
- Requires 001 and 008 (the events columns it leaves untouched); it should check that `updated_at` and the two triggers are absent and that `backbeat_touch_updated_at()` exists with the 001 body, and refuse otherwise.
- PR #93 (open) changes `createEvent` in `lib/actions/events.ts`; the implementation of this request touches `updateEvent`/`getEvent` in the same file. Merge order of the app PRs is a coordination point, not an architectural one.

## 8. Other editable tables without a database-maintained version

So the scope is decided once (app write paths found by `grep "\.update("` on `lib/`; EVIDENCE E9):

| Table | Editable via | Version today | What rule A would need |
|---|---|---|---|
| `events` | `updateEvent` (`events.ts:256-261`) | none | this request |
| `promoters` | `updatePromoter` (`promoters.ts:97-102`) | none | this request |
| `booking_travel_legs` | `updateTravelLeg` (`booking-travel.ts:229-232`) | `updated_at` written by the app, client-writable column grant | touch trigger (and dropping `updated_at` from the column grant, a grant change) |
| `booking_stays` | `updateBookingStay` (`booking-travel.ts:287-290`) | same | same |
| `artist_travel_documents` | card update (`artist-travel-documents.ts:250-253`) | same; sensitive-data table (r03 point 3) | same, plus Alberto's sensitive-access review |
| `profiles` | `full_name` (`workspace.ts:20-24`) | none | own row only; two tabs of the same user. Low value |
| `workspaces` | `GRANT UPDATE (name)` (`001:201`); no app write path on `staging` (PR #91 proposes one) | none | decide with PR #91 |

Tables that already have a database-maintained `updated_at` but whose editors do not yet send it (no migration needed, app change only): `artists` (`updateArtist` `artists.ts:306-312`, default commission `:342-350`, date of birth `artist-travel-documents.ts:362-365`, referent `referente.ts:100-103`), `bookings` (`updateBooking`, covered by PR #93; `transport_to_city` `booking-travel.ts:326-329`; `updateBookingStatus` already compare-and-set on status), `booking_payments` (`updateBookingPayment` `booking-payments.ts:163-168`; corrections by PR #92). The 013 tables have no app write path on `staging` (contracts slice #73 open).

Not editable by members (append-only or function-only): `referente_audit`, `artist_bank_account_changes`, `artist_travel_document_audit`, `artist_travel_document_relationships`, `artist_travel_document_files`, `booking_payment_receipts`, `contract_counters`.

## 9. Facts, assumptions and unknowns

| ID | Classification | Statement | Evidence reference / how to resolve |
|---|---|---|---|
| F1 | VERIFIED (source) | `events` and `promoters` have no `updated_at` column and no update trigger in any repository migration | EVIDENCE E1 |
| F2 | VERIFIED (source) | `backbeat_touch_updated_at()` is attached only to `artists`, `bookings`, `booking_payments`; the 013 tables use their own stamp functions; 009 legs, stays and travel documents have `updated_at` without a trigger | EVIDENCE E2, E3 |
| F3 | VERIFIED (source) | The event editor always sends date, status, location and links; `updateEvent` writes them with no version condition | EVIDENCE E4, E5 |
| F4 | VERIFIED (source) | The promoter form sends all five fields; `updatePromoter` writes them with no version condition | EVIDENCE E6 |
| F5 | VERIFIED (source) | The 008 cancelled-event guard does not apply to standalone events | EVIDENCE E7 |
| F6 | VERIFIED (source) | Migration 015 (PR #92) touches only `booking_payments`; 016 is the next free number | EVIDENCE E8 |
| F7 | REPORTED (Alberto's handoff of `a9d550c5`, not re-run here) | Both EVENT-01 variants and PROMOTER-01 reproduce in two tabs | Handoff package (not in the repository) |
| F8 | REPORTED (Simone, relayed; recorded on PR #92) | Alberto decided 1A, 2a, 3a, 4b, 6a on ARCH-20261211-payment-correction r01 (2026-12-11 12:39); 4b: EVENT-01 and PROMOTER-01 later, own migration | `docs/fix-handoff-20261207.md` on `fix/bf01-atomic-payment-correction` |
| A1 | ASSUMPTION | The hosted PostgreSQL is 11 or later, so `ADD COLUMN ... DEFAULT now()` does not rewrite the tables | Alberto's readback |
| A2 | ASSUMPTION | PostgREST does not expose the system column `xmin` in table reads or filters, so option (d) needs functions | Not tested here; PostgREST schema-cache behavior |
| U1 | UNKNOWN | Whether the staging database has `events`, `promoters` and `backbeat_touch_updated_at()` exactly as in 001/008, and no `updated_at` on either table | Owner: Alberto. Read-only catalog readback before exact bytes are prepared. Nothing about any hosted database is asserted here |
| U2 | UNKNOWN | The Supabase projects are being renamed; the staging project ref (recorded as `hupkygptbvnzrihrlcxv` in 015's target marker) may change, and the target marker of this migration must follow the current one | Owner: Alberto. Confirm the ref when exact bytes are prepared |
| U3 | UNKNOWN | Real-browser two-tab run on current staging | Not run; part of the retest |

## 10. Decisions for Alberto

1. **Token source** for `events` and `promoters`: **a** database-maintained `updated_at` added by migration with the existing touch trigger (option a); **b** no migration, compare the original value of every editable column (option b); **c** `xmin` through RPC functions (option d); **d** send only changed fields (option c; does not meet rule A).
2. **Which tables now**: **a** `events` and `promoters` only; **b** also `booking_travel_legs` and `booking_stays` (touch trigger, and remove `updated_at` from their column grant); **c** b plus `artist_travel_documents` (sensitive-data review included); **d** a plus the app-only adoption on tables that already have a database version (`artists`, `booking_payments` edit, `bookings.transport_to_city`), as a separate PR.
3. **Value for existing rows** (with 1a): **a** `DEFAULT now()` at migration time, no row rewritten; **b** backfill from `created_at` (an `UPDATE` of every row); **c** nullable without default, the action treating null as "never edited" (weaker).
4. **Fail closed when the token is missing**: **a** yes: an update without a token, or with a malformed one, writes nothing and returns the conflict copy (an open page from before the deploy must reload); **b** accept tokenless updates for one release, then refuse.
5. **Deploy order** (with 1a): **a** migration on staging first, then merge the app PR (the app reads `updated_at`, so the reverse order breaks the event and promoter pages); **b** app first with a read that tolerates a missing column, then migration; **c** as a, with the file renumbered to 015 if PR #92 is closed unmerged.
6. **Next step**: **a** a new revision r02 of this request with the exact migration and rollback bytes for review; **b** a bounded implementation on a branch from `staging`: migration file and rollback for you to apply on staging, action, DTO and editor changes, tests, PR with normal Quality and Codex review; **c** scope stays closed.

## 11. Work state and package

Paused: EVENT-01 (event editor) and PROMOTER-01, pending the decisions above.
Independent authorized work: other handoff rows already in review or merged; PRs #86, #88, #91, #92, #93 not touched here.
Actions already performed: read-only source analysis and this package. No code, test, migration or SQL file changed; no hosted database read or written.
Unrun checks: real-browser two-tab run on current staging; any hosted readback (U1, U2); SQL suites.
Attachments: `EVIDENCE.md`, `package.json`.
Delivery status: this folder is in a pull request to `staging` on GitHub, readable by Alberto; the ZIP is attached in Simone's chat.
