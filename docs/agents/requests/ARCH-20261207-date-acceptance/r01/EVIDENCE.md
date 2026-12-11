# Evidence for ARCH-20261207-date-acceptance / r01

## Source authority

- Observed at: 2026-12-07, about 06:30 Europe/Rome.
- Repository identity / branch / full HEAD: `Loadout-gg/backbeat-app`, `staging`, `4e47083bafc167a4cf67f0770a22727c16ced24f`.
- Worktree state: branch `docs/arch-date-acceptance-r01` from that HEAD; only this package added.
- Relevant current files (SHA-256 at that HEAD):
  - `lib/booking-validation.ts` `ebb7302ff6a4cf30675ea4027c05b137a4d1124b4976d0d793514840a32d6220`
  - `lib/actions/events.ts` `f7f240674323c5c56894a41220c303c4d40a2d27858e5c0b59d0be9296527139`
  - `lib/booking-travel-validation.ts` `f83bdda7c2ba521a7439da675898e30b9e652a59c54cc645c5a835e472a53db9`
  - `lib/booking-finance.ts` `d9bb690c25c1159d072ff5d9214ec33b3cbfd598d9ab43911f8729eca950ac25`
  - `components/ui/input.tsx` `b8cdd8c381b7c85ee7722b9c0dc539f30de3c5114b811c916260c8497199be6c`
  - `docs/travel-documents.md` `1b4f47ae14a17f336e2fe5ff8055d7fcce1538f97e2838d7132649a287e98b3d`
  - `docs/agents/architecture-decisions.md` `b64c2b05a72465ea0b550fd1abcb3794020d3ee8eadd83caf00e74173f4dfb5c`
- Applicable Alberto decision: NONE_FOUND for a year range. For the document dates, the requirements of ARCH-20261127-TRAVEL-DOCUMENTS as recorded in `docs/travel-documents.md`.

## Evidence ledger

| ID | Kind | Exact source/anchor | Observation | Limits |
|---|---|---|---|---|
| E1 | Source inspection | `lib/booking-validation.ts:12` and `:69` | `const date = z.string().date("Enter a valid booking date")`; `hold_expires_on: z.string().date(...)`. No bound | Not runtime proof |
| E2 | Source inspection | `lib/actions/events.ts:112-117` | Event date: `z.string().date(...)` plus a refusal of values starting with `0000-`. Used by create and update | Not runtime proof |
| E3 | Source inspection | `lib/booking-travel-validation.ts:30`, `:63`, `:67`, `:115-116`, `:143-144`, `:165-169` | `optionalDate` is `"" or z.string().date()`; used for leg, stay and document dates. `dateOfBirthSchema` adds `>= 1900-01-01` and `<= today` | Not runtime proof |
| E4 | Source inspection | `lib/booking-finance.ts:339`, `:347-348`, `:360` | Payment `due_on` and `paid_on`: `z.string().date(message).nullable().optional()` | Not runtime proof |
| E5 | Source inspection | `migrations/001_development_schema.sql:97`, `:115`; `migrations/009_booking_travel_stays.sql:329-333` | `bookings.date` and `events.date` are `date NOT NULL` with no CHECK on the year. Only `artists.date_of_birth` has a CHECK (`>= DATE '1900-01-01'`) | Migration text, not the state of any hosted database |
| E6 | Third-party report | Review package of 2026-12-04 on `staging` `aab0740a`, finding DATE-01, with its own screenshots and receipts (not included here) | Chromium 153: year `26` shown as `0026`, booking confirmed for year 26, request with `0026-12-14`; five and six digits accepted on screen and refused at save. Same four/six digit contrast on New event and date of birth | Not re-run for this request. Review states it did not test the original device or browser |
| E7 | Source inspection | `docs/travel-documents.md:47`; `tests/unit/booking-travel-validation.test.ts:94-95` | "no order rule ties issue date and expiry"; test asserts issued 2030, expires 2029 is accepted | Contract as documented |
| E8 | Source inspection | `docs/agents/architecture-decisions.md:27` | "Change a public action/DTO, field meaning, validation acceptance, null/omission semantics, date/money policy or business metric: Contract decision; do not silently choose a new meaning" | Classification rule |
| E9 | Executed check | First commit of PR #74 (`7dc9b90`), local, Node 26: `pnpm typecheck`, `pnpm lint`, `pnpm test` | With option B implemented: 121 files, 2317 tests passed | Mocked database; no browser typing; that code was removed in `438c6c3` |

## Existing versus proposed behavior

| Input | Today | Option B |
|---|---|---|
| Booking or event date `0026-12-14` | Saved | Refused: "Enter a booking date between 2000 and 2100" |
| Booking date `1999-12-31` or `2101-01-01` | Saved | Refused, same message |
| Booking date `2026-12-14` | Saved | Saved |
| Year typed with six digits | Shown, then refused at save | With PR #74 the control stops at four digits (independent of this request) |
| Document issued `1985-03-01` | Saved | Saved |
| Document issued `0085-03-01` | Saved | Refused: "Enter an issue date between 1900 and 2100" |
| Date of birth | 1900 to today | Unchanged |
| Document expiry before issue | Saved | Saved under D1; refused under D2 |

## Verification records

Only E9. No hosted read, no SQL suite and no browser run was performed for this request.

## Unknowns and decision sensitivity

- U1 (existing rows outside the range) decides how safe option B is to merge without a clean-up first. A read-only count per column on each database resolves it; it needs Alberto.
- U2 (Safari, Firefox) does not affect option B, which acts in the schema.

## Sanitization and delivery checks

- [x] No credentials, session tokens, passwords, OTPs, private keys, environment-file contents or real customer data.
- [x] No private absolute machine paths, unrelated research, raw production logs or repository dump.
- [x] Every attached file is necessary and within authorized source scope.
- [x] Relative package links resolve; referenced repository sources are identified at the recorded revision.
- [x] Manifest file hashes and ZIP members were checked after the last edit; manifest does not hash itself.
- [x] Delivery: pull request on GitHub and ZIP attached in Simone's chat.
