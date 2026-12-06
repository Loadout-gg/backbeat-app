-- SQL contract test for migration 013: guards, role matrix (master, admin, member, inactive,
-- pending, other workspace), bank change log, contract numbering, database-owned snapshots,
-- status graph, immutability after draft, delete blocks, and the non-destructive rollback.
-- Acceptance ids AC1-AC4 and AC8 of request ARCH-20261123-contracts-email r01.
-- Run through tests/sql/run-local.sh booking-contracts on a throwaway local cluster; never hosted.
\set ON_ERROR_STOP on
\ir local-stub.sql
\ir ../../migrations/001_development_schema.sql
\ir ../../migrations/002_booking_venue_primary_contact.sql
\ir ../../migrations/003_access_foundation.sql
SET backbeat.booking_fee_target = 'development';
\ir ../../migrations/004_booking_fee.sql
SET backbeat.booking_lifecycle_target = 'development';
\ir ../../migrations/005_booking_workspace_key.sql
\ir ../../migrations/006_booking_lifecycle.sql
SET backbeat.booking_finance_target = 'development';
\ir ../../migrations/007_booking_finance.sql
\ir ../../ops/supabase/booking-finance/007-forward-payment-history.sql
SET backbeat.booking_payment_history_target = 'development';
\ir ../../migrations/010_booking_payment_history.sql
SET backbeat.booking_event_target = 'development';
\ir ../../migrations/008_booking_event.sql
SET backbeat.booking_travel_target = 'development';
\ir ../../migrations/009_booking_travel_stays.sql

\set master '''a0000000-0000-4000-8000-000000000001'''
\set admin  '''a0000000-0000-4000-8000-000000000002'''
\set member '''a0000000-0000-4000-8000-000000000003'''
\set gone   '''a0000000-0000-4000-8000-000000000004'''
\set invited '''a0000000-0000-4000-8000-000000000005'''
\set other  '''b0000000-0000-4000-8000-000000000001'''
\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  (:master, 'master@example.test', now()), (:admin, 'admin@example.test', now()),
  (:member, 'member@example.test', now()), (:gone, 'gone@example.test', now()),
  (:invited, 'invited@example.test', now()), (:other, 'other@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES (:wa, 'Workspace A', :master), (:wb, 'Workspace B', :other);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (:wa, :master, 'master', 'active'), (:wa, :admin, 'admin', 'active'), (:wa, :member, 'member', 'active'),
  (:wa, :gone, 'admin', 'inactive'), (:wa, :invited, 'admin', 'pending'), (:wb, :other, 'master', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a471', :wa, 'Artist A'),
  ('a0000000-0000-4000-8000-00000000a472', :wa, 'Artist A2'),
  ('b0000000-0000-4000-8000-00000000b471', :wb, 'Artist B');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  ('a0000000-0000-4000-8000-0000000b0001', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00'),
  ('a0000000-0000-4000-8000-0000000b0002', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-02', '21:00'),
  ('a0000000-0000-4000-8000-0000000b0003', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-03', '21:00'),
  ('b0000000-0000-4000-8000-0000000b00b1', :wb, 'b0000000-0000-4000-8000-00000000b471', '2030-05-01', '21:00');

CREATE FUNCTION bb_test.apply(statement text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END
$$;
CREATE FUNCTION bb_test.call_as(actor uuid, expression text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE answer text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(actor::text, ''), true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE 'SELECT (' || expression || ')::text' INTO answer;
    EXECUTE 'RESET ROLE';
    RETURN answer;
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    RETURN SQLSTATE;
  END;
END
$$;

-- G: guards.
\set ON_ERROR_STOP off
RESET backbeat.booking_contracts_target;
\ir ../../migrations/013_booking_contracts.sql
ROLLBACK;
SET backbeat.booking_contracts_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../migrations/013_booking_contracts.sql
ROLLBACK;
\set ON_ERROR_STOP on
SELECT bb_test.eq('G1 refused runs created nothing', (to_regclass('public.contracts') IS NULL)::text, 'true');
\ir ../../ops/supabase/booking-contracts/preflight.sql
SET backbeat.booking_contracts_target = 'development';
\ir ../../migrations/013_booking_contracts.sql

SELECT $$INSERT INTO public.workspace_legal_profiles (workspace_id, legal_name, contract_prefix, bank_iban) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'Agency Ltd', 'AGENCY', 'XX00AGENCY')$$ AS legal_insert \gset
SELECT $$INSERT INTO public.artist_bank_accounts (id, workspace_id, artist_id, currency, holder, iban) VALUES ('a0000000-0000-4000-8000-0000000acc01', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', 'EUR', 'Artist A', 'XX00TEST0001')$$ AS account_insert \gset

-- N: without a legal profile no contract can be numbered.
SELECT bb_test.eq('N1 contract without legal profile is refused', bb_test.run_as(:member, $$INSERT INTO public.contracts (workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'v1')$$), 'BB043');

-- AC1: role matrix on legal profile, bank accounts and template.
SELECT bb_test.eq('AC1 member cannot create the legal profile', bb_test.run_as(:member, :'legal_insert'), '42501');
SELECT bb_test.eq('AC1 inactive admin cannot create the legal profile', bb_test.run_as(:gone, :'legal_insert'), '42501');
SELECT bb_test.eq('AC1 pending admin cannot create the legal profile', bb_test.run_as(:invited, :'legal_insert'), '42501');
SELECT bb_test.eq('AC1 master of another workspace cannot create it', bb_test.run_as(:other, :'legal_insert'), '42501');
SELECT bb_test.eq('AC1 master creates the legal profile', bb_test.run_as(:master, :'legal_insert'), 'OK:1');
SELECT bb_test.eq('AC1 admin updates the legal profile', bb_test.run_as(:admin, $$UPDATE public.workspace_legal_profiles SET signatory_name = 'Signer' WHERE workspace_id = 'a0000000-0000-4000-8000-0000000000aa'$$), 'OK:1');
SELECT bb_test.eq('AC1 member updates nothing in the legal profile', bb_test.run_as(:member, $$UPDATE public.workspace_legal_profiles SET signatory_name = 'x' WHERE workspace_id = 'a0000000-0000-4000-8000-0000000000aa'$$), 'OK:0');
SELECT bb_test.eq('AC1 nobody deletes the legal profile', bb_test.run_as(:master, $$DELETE FROM public.workspace_legal_profiles$$), '42501');
SELECT bb_test.eq('AC1 the stamp records who wrote last', (SELECT updated_by::text FROM public.workspace_legal_profiles WHERE workspace_id = :wa), 'a0000000-0000-4000-8000-000000000002');
SELECT bb_test.eq('AC1 lower-case prefix is refused', bb_test.run_as(:master, $$UPDATE public.workspace_legal_profiles SET contract_prefix = 'agency' WHERE workspace_id = 'a0000000-0000-4000-8000-0000000000aa'$$), '23514');
SELECT bb_test.eq('AC1 member cannot add a bank account', bb_test.run_as(:member, :'account_insert'), '42501');
SELECT bb_test.eq('AC1 other workspace cannot add a bank account', bb_test.run_as(:other, :'account_insert'), '42501');
SELECT bb_test.eq('AC1 admin adds a bank account', bb_test.run_as(:admin, :'account_insert'), 'OK:1');
SELECT bb_test.eq('AC1 member reads bank accounts (S1)', bb_test.call_as(:member, $$(SELECT count(*) FROM public.artist_bank_accounts)$$), '1');
SELECT bb_test.eq('AC1 inactive member reads none', bb_test.call_as(:gone, $$(SELECT count(*) FROM public.artist_bank_accounts)$$), '0');
SELECT bb_test.eq('AC1 other workspace reads none', bb_test.call_as(:other, $$(SELECT count(*) FROM public.artist_bank_accounts)$$), '0');
SELECT bb_test.eq('AC1 member cannot edit a bank account', bb_test.run_as(:member, $$UPDATE public.artist_bank_accounts SET holder = 'x'$$), 'OK:0');
SELECT bb_test.eq('AC1 nobody deletes a bank account', bb_test.run_as(:master, $$DELETE FROM public.artist_bank_accounts$$), '42501');
SELECT bb_test.eq('AC1 account for an artist of another workspace is refused', bb_test.run_as(:master, $$INSERT INTO public.artist_bank_accounts (workspace_id, artist_id, currency, holder, iban) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'b0000000-0000-4000-8000-00000000b471', 'EUR', 'x', 'XX00')$$), '23503');
SELECT bb_test.eq('AC1 currency outside EUR/USD/GBP is refused', bb_test.run_as(:master, $$INSERT INTO public.artist_bank_accounts (workspace_id, artist_id, currency, holder, iban) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', 'JPY', 'x', 'XX00')$$), '23514');
SELECT bb_test.eq('AC1 account without IBAN or number is refused', bb_test.run_as(:master, $$INSERT INTO public.artist_bank_accounts (workspace_id, artist_id, currency, holder) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', 'EUR', 'x')$$), '23514');
SELECT bb_test.eq('AC1 member cannot set the template', bb_test.run_as(:member, $$INSERT INTO public.contract_templates (workspace_id, template_version, parameters) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'v1', '{"acceptance_hours": 48}')$$), '42501');
SELECT bb_test.eq('AC1 master sets the template', bb_test.run_as(:master, $$INSERT INTO public.contract_templates (workspace_id, template_version, parameters) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'v1', '{"acceptance_hours": 48}')$$), 'OK:1');
SELECT bb_test.eq('AC1 template parameters must be an object', bb_test.run_as(:master, $$UPDATE public.contract_templates SET parameters = '[1]'$$), '23514');

-- AC2: one log row per real change, append-only.
SELECT bb_test.eq('AC2 the insert wrote one log row with the actor', (SELECT string_agg(action || ':' || actor_id::text || ':' || (before IS NULL)::text, ',') FROM public.artist_bank_account_changes), 'insert:a0000000-0000-4000-8000-000000000002:true');
SELECT bb_test.eq('AC2 an update is accepted', bb_test.run_as(:master, $$UPDATE public.artist_bank_accounts SET iban = 'XX00TEST0002' WHERE id = 'a0000000-0000-4000-8000-0000000acc01'$$), 'OK:1');
SELECT bb_test.eq('AC2 the update logged before and after', (SELECT (before ->> 'iban') || '>' || (after ->> 'iban') FROM public.artist_bank_account_changes WHERE action = 'update'), 'XX00TEST0001>XX00TEST0002');
SELECT bb_test.eq('AC2 a write that changes nothing is accepted', bb_test.run_as(:master, $$UPDATE public.artist_bank_accounts SET iban = iban WHERE id = 'a0000000-0000-4000-8000-0000000acc01'$$), 'OK:1');
SELECT bb_test.eq('AC2 and logs nothing', (SELECT count(*)::text FROM public.artist_bank_account_changes), '2');
SELECT bb_test.eq('AC2 member reads the log, other workspace does not',
  bb_test.call_as(:member, $$(SELECT count(*) FROM public.artist_bank_account_changes)$$) || '/' || bb_test.call_as(:other, $$(SELECT count(*) FROM public.artist_bank_account_changes)$$), '2/0');
SELECT bb_test.eq('AC2 members cannot write the log', bb_test.run_as(:master, $$DELETE FROM public.artist_bank_account_changes$$), '42501');
SELECT bb_test.eq('AC2 the owner cannot update the log', bb_test.apply($$UPDATE public.artist_bank_account_changes SET action = 'archive'$$), 'BB044');
SELECT bb_test.eq('AC2 the owner cannot delete from the log', bb_test.apply($$DELETE FROM public.artist_bank_account_changes$$), 'BB044');
SELECT bb_test.eq('AC2 the owner cannot truncate the log', bb_test.apply($$TRUNCATE public.artist_bank_account_changes$$), 'BB044');

-- C: contracts. Any active member creates; the database numbers and snapshots.
SELECT bb_test.eq('C1 member creates a draft with the account', bb_test.run_as(:member, $$INSERT INTO public.contracts (id, workspace_id, booking_id, template_version, bank_account_id) VALUES ('a0000000-0000-4000-8000-0000000c0001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'v1', 'a0000000-0000-4000-8000-0000000acc01')$$), 'OK:1');
SELECT bb_test.eq('C2 number is prefix-year-sequence, status draft, creator recorded',
  (SELECT number || '|' || status || '|' || created_by::text FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0001'),
  'AGENCY-' || to_char(now() AT TIME ZONE 'UTC', 'YYYY') || '-001|draft|a0000000-0000-4000-8000-000000000003');
SELECT bb_test.eq('C3 snapshots were taken by the database',
  (SELECT (bank_snapshot ->> 'iban') || '|' || (legal_snapshot ->> 'legal_name') || '|' || (legal_snapshot ->> 'bank_iban') FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0001'),
  'XX00TEST0002|Agency Ltd|XX00AGENCY');
SELECT bb_test.eq('C4 a client cannot supply number or snapshots', bb_test.run_as(:member, $$INSERT INTO public.contracts (workspace_id, booking_id, template_version, number, bank_snapshot) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0002', 'v1', 'FAKE-1', '{"iban":"EVIL"}')$$), '42501');
SELECT bb_test.eq('C5 a second open contract for the same booking is refused', bb_test.run_as(:member, $$INSERT INTO public.contracts (workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'v1')$$), '23505');
SELECT bb_test.eq('C6 a refused insert consumes no number: the next contract takes the next one', bb_test.run_as(:member, $$INSERT INTO public.contracts (id, workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000c0002', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0002', 'v1')$$) || '/' ||
  bb_test.call_as(:member, $$(SELECT count(*) FROM public.contracts WHERE number LIKE 'AGENCY-%')$$), 'OK:1/2');
SELECT bb_test.eq('C7 numbers are unique and increasing', (SELECT string_agg(number_seq::text, ',' ORDER BY number_seq) FROM public.contracts), '1,2');
SELECT bb_test.eq('C8 contract on a booking of another workspace is refused', bb_test.run_as(:member, $$INSERT INTO public.contracts (workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'b0000000-0000-4000-8000-0000000b00b1', 'v1')$$), '23503');
SELECT bb_test.eq('C9 other workspace cannot create a contract here', bb_test.run_as(:other, $$INSERT INTO public.contracts (workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0003', 'v1')$$), '42501');
SELECT bb_test.eq('C10 other workspace reads no contract', bb_test.call_as(:other, $$(SELECT count(*) FROM public.contracts)$$), '0');
SELECT bb_test.eq('C11 members cannot touch the counter', bb_test.call_as(:master, $$(SELECT count(*) FROM public.contract_counters)$$), '42501');
SELECT bb_test.eq('C12 an account of another artist is refused', bb_test.run_as(:admin, $$INSERT INTO public.artist_bank_accounts (id, workspace_id, artist_id, currency, holder, iban) VALUES ('a0000000-0000-4000-8000-0000000acc02', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a472', 'EUR', 'Artist A2', 'XX00OTHER')$$) || '/' ||
  bb_test.run_as(:member, $$UPDATE public.contracts SET bank_account_id = 'a0000000-0000-4000-8000-0000000acc02' WHERE id = 'a0000000-0000-4000-8000-0000000c0002'$$), 'OK:1/BB042');

-- AC4 + draft regeneration: a draft follows the account; a sent contract does not.
SELECT bb_test.eq('D1 account edited while the contract is a draft', bb_test.run_as(:master, $$UPDATE public.artist_bank_accounts SET iban = 'XX00TEST0003' WHERE id = 'a0000000-0000-4000-8000-0000000acc01'$$), 'OK:1');
SELECT bb_test.eq('D2 the next draft write takes the new account data', bb_test.run_as(:member, $$UPDATE public.contracts SET terms = '{"event_name":"Test night"}' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$) || '/' ||
  bb_test.call_as(:member, $$(SELECT bank_snapshot ->> 'iban' FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0001')$$), 'OK:1/XX00TEST0003');
SELECT bb_test.eq('D3 a draft without an account cannot be sent', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'sent' WHERE id = 'a0000000-0000-4000-8000-0000000c0002'$$), '23514');
SELECT bb_test.eq('D4 the draft is sent', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'sent' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'OK:1');
SELECT bb_test.eq('D5 sent instant comes from the database', (SELECT (sent_at IS NOT NULL AND signed_at IS NULL)::text FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0001'), 'true');
SELECT bb_test.eq('D6 account edited and archived after sending', bb_test.run_as(:master, $$UPDATE public.artist_bank_accounts SET iban = 'XX00TEST0004', archived_at = now() WHERE id = 'a0000000-0000-4000-8000-0000000acc01'$$), 'OK:1');
SELECT bb_test.eq('AC4 the sent contract still prints the account it froze', (SELECT bank_snapshot ->> 'iban' FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0001'), 'XX00TEST0003');
SELECT bb_test.eq('AC4 the archive was logged', (SELECT count(*)::text FROM public.artist_bank_account_changes WHERE action = 'archive'), '1');
SELECT bb_test.eq('AC4 an archived account cannot go on a draft', bb_test.run_as(:member, $$UPDATE public.contracts SET bank_account_id = 'a0000000-0000-4000-8000-0000000acc01' WHERE id = 'a0000000-0000-4000-8000-0000000c0002'$$), 'BB042');

-- AC3: status graph and immutability after draft.
SELECT bb_test.eq('AC3 terms are frozen after draft', bb_test.run_as(:member, $$UPDATE public.contracts SET terms = '{"x":1}' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB041');
SELECT bb_test.eq('AC3 overrides are frozen after draft', bb_test.run_as(:member, $$UPDATE public.contracts SET parameter_overrides = '{"x":1}' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB041');
SELECT bb_test.eq('AC3 the account is frozen after draft', bb_test.run_as(:member, $$UPDATE public.contracts SET bank_account_id = NULL WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB041');
SELECT bb_test.eq('AC3 the owner cannot rewrite a snapshot either', bb_test.apply($$UPDATE public.contracts SET bank_snapshot = '{"iban":"EVIL"}' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB041');
SELECT bb_test.eq('AC3 the number is fixed even at owner level', bb_test.apply($$UPDATE public.contracts SET number = 'X-1' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB041');
SELECT bb_test.eq('AC3 sent cannot go back to draft', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'draft' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB040');
SELECT bb_test.eq('AC3 draft cannot jump to signed', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'signed' WHERE id = 'a0000000-0000-4000-8000-0000000c0002'$$), 'BB040');
SELECT bb_test.eq('AC3 sent becomes signed', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'signed' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'OK:1');
SELECT bb_test.eq('AC3 signed cannot go back to sent', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'sent' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB040');
SELECT bb_test.eq('AC3 signed can only be cancelled', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'cancelled' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'OK:1');
SELECT bb_test.eq('AC3 cancelled is final', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'sent' WHERE id = 'a0000000-0000-4000-8000-0000000c0001'$$), 'BB040');
SELECT bb_test.eq('AC3 a cancelled contract stays in history with its snapshot and number',
  (SELECT status || '|' || (bank_snapshot ->> 'iban') || '|' || number_seq FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0001'), 'cancelled|XX00TEST0003|1');
SELECT bb_test.eq('AC3 after a cancellation the booking can get a new contract with the next number',
  bb_test.run_as(:member, $$INSERT INTO public.contracts (id, workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000c0003', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'v1')$$), 'OK:1');
SELECT bb_test.eq('AC3 its number is new: a cancelled number is never reused', (SELECT number_seq::text FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0003'), '3');
SELECT bb_test.eq('AC3 nobody deletes a contract', bb_test.run_as(:master, $$DELETE FROM public.contracts$$), '42501');
SELECT bb_test.eq('AC3 a draft can be cancelled directly', bb_test.run_as(:member, $$UPDATE public.contracts SET status = 'cancelled' WHERE id = 'a0000000-0000-4000-8000-0000000c0002'$$), 'OK:1');

-- The sequence keeps every digit past 999 (three digits is a minimum width).
UPDATE public.contract_counters SET last_seq = 999 WHERE workspace_id = :wa;
SELECT bb_test.eq('C13 the 1000th contract of the year is created', bb_test.run_as(:member, $$INSERT INTO public.contracts (id, workspace_id, booking_id, template_version) VALUES ('a0000000-0000-4000-8000-0000000c0004', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0002', 'v1')$$), 'OK:1');
SELECT bb_test.eq('C14 and its number keeps four digits', (SELECT right(number, 5) FROM public.contracts WHERE id = 'a0000000-0000-4000-8000-0000000c0004'), '-1000');

-- AC8: delete blocks; deal conditions.
SELECT bb_test.eq('AC8 a booking with a contract cannot be deleted', bb_test.run_as(:member, $$DELETE FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0001'$$), '23503');
SELECT bb_test.eq('AC8 an artist with bank accounts cannot be deleted', bb_test.run_as(:member, $$DELETE FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a472'$$), '23503');
SELECT bb_test.eq('AC8 a booking without a contract is deleted as before', bb_test.run_as(:member, $$DELETE FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0003'$$), 'OK:1');
SELECT bb_test.eq('B1 member sets the deal conditions', bb_test.run_as(:member, $$UPDATE public.bookings SET hotel_by = 'promoter', ground_transport_by = 'not_needed' WHERE id = 'a0000000-0000-4000-8000-0000000b0001'$$), 'OK:1');
SELECT bb_test.eq('B2 an unknown condition is refused', bb_test.run_as(:member, $$UPDATE public.bookings SET hotel_by = 'agency' WHERE id = 'a0000000-0000-4000-8000-0000000b0001'$$), '23514');

\ir ../../ops/supabase/booking-contracts/postflight.sql

-- W: removing a whole workspace still works and takes its contracts, accounts and log with it.
SELECT bb_test.eq('W1 workspace removal cascades', bb_test.apply($$DELETE FROM public.workspaces WHERE id = 'a0000000-0000-4000-8000-0000000000aa'$$), 'OK');
SELECT bb_test.eq('W2 nothing of that workspace is left',
  (SELECT count(*)::text FROM public.contracts) || (SELECT count(*)::text FROM public.artist_bank_accounts) || (SELECT count(*)::text FROM public.artist_bank_account_changes), '000');

-- R: rollback closes the feature and keeps the data.
INSERT INTO public.workspace_legal_profiles (workspace_id, legal_name, contract_prefix) VALUES (:wb, 'B Ltd', 'BB');
\ir ../../ops/supabase/booking-contracts/rollback.sql
SELECT bb_test.eq('R1 after rollback members read nothing', bb_test.call_as(:other, $$(SELECT count(*) FROM public.workspace_legal_profiles)$$), '42501');
SELECT bb_test.eq('R1b after rollback a member can create no contract', bb_test.run_as(:other, $$INSERT INTO public.contracts (workspace_id, booking_id, template_version) VALUES ('b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-0000000b00b1', 'v1')$$), '42501');
SELECT bb_test.eq('R1c nor write the legal profile', bb_test.run_as(:other, $$UPDATE public.workspace_legal_profiles SET legal_name = 'x'$$), '42501');
SELECT bb_test.eq('R1d nor add a bank account', bb_test.run_as(:other, $$INSERT INTO public.artist_bank_accounts (workspace_id, artist_id, currency, holder, iban) VALUES ('b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-00000000b471', 'EUR', 'x', 'XX')$$), '42501');
SELECT bb_test.eq('R1e no member privilege of any kind is left on the six tables',
  ((SELECT count(*) FROM information_schema.column_privileges WHERE grantee = 'authenticated' AND table_schema = 'public'
      AND table_name IN ('workspace_legal_profiles', 'artist_bank_accounts', 'artist_bank_account_changes', 'contract_templates', 'contract_counters', 'contracts'))
   + (SELECT count(*) FROM information_schema.table_privileges WHERE grantee = 'authenticated' AND table_schema = 'public'
      AND table_name IN ('workspace_legal_profiles', 'artist_bank_accounts', 'artist_bank_account_changes', 'contract_templates', 'contract_counters', 'contracts')))::text, '0');
SELECT bb_test.eq('R2 after rollback the data is still there', (SELECT count(*)::text FROM public.workspace_legal_profiles), '1');
\echo BOOKING_CONTRACTS_SQL_PASS
