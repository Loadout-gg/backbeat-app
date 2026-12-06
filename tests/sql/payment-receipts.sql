-- SQL contract test for migration 014 (payment receipts, agency side): guards, access (member
-- session, trusted server role, other workspace, inactive), reserve / finalize / void, the paid
-- gate, legacy paid rows untouched, corrections taking their receipts along, rollback, and the
-- bucket provisioning against a stand-in catalog. AC1 and AC4 of ARCH-20261123-promoter-portal r01.
-- Run through tests/sql/run-local.sh payment-receipts on a throwaway local cluster; never hosted.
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
-- Stand-in for the Supabase storage catalog (only what storage-provision.sql touches).
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (bucket_id text NOT NULL, name text NOT NULL, PRIMARY KEY (bucket_id, name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

\set master '''a0000000-0000-4000-8000-000000000001'''
\set admin  '''a0000000-0000-4000-8000-000000000002'''
\set member '''a0000000-0000-4000-8000-000000000003'''
\set gone   '''a0000000-0000-4000-8000-000000000004'''
\set other  '''b0000000-0000-4000-8000-000000000001'''
\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  (:master, 'master@example.test', now()), (:admin, 'admin@example.test', now()),
  (:member, 'member@example.test', now()), (:gone, 'gone@example.test', now()), (:other, 'other@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES (:wa, 'Workspace A', :master), (:wb, 'Workspace B', :other);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (:wa, :master, 'master', 'active'), (:wa, :admin, 'admin', 'active'), (:wa, :member, 'member', 'active'),
  (:wa, :gone, 'member', 'inactive'), (:wb, :other, 'master', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a471', :wa, 'Artist A'), ('b0000000-0000-4000-8000-00000000b471', :wb, 'Artist B');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time, fee_amount_minor, fee_currency) VALUES
  ('a0000000-0000-4000-8000-0000000b0001', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00', 100000, 'EUR'),
  ('b0000000-0000-4000-8000-0000000b00b1', :wb, 'b0000000-0000-4000-8000-00000000b471', '2030-05-01', '21:00', 100000, 'EUR');
-- p1 unpaid; p2 legacy: paid before 014, no receipt; p3 unpaid, voided later; pb in workspace B.
INSERT INTO public.booking_payments (id, workspace_id, booking_id, kind, amount_minor, currency, paid_on) VALUES
  ('a0000000-0000-4000-8000-0000000d0001', :wa, 'a0000000-0000-4000-8000-0000000b0001', 'deposit', 30000, 'EUR', NULL),
  ('a0000000-0000-4000-8000-0000000d0002', :wa, 'a0000000-0000-4000-8000-0000000b0001', 'balance', 20000, 'EUR', '2029-01-01'),
  ('a0000000-0000-4000-8000-0000000d0003', :wa, 'a0000000-0000-4000-8000-0000000b0001', 'other', 5000, 'EUR', NULL),
  ('b0000000-0000-4000-8000-0000000d00b1', :wb, 'b0000000-0000-4000-8000-0000000b00b1', 'deposit', 30000, 'EUR', NULL);

-- One query as an API role; returns the first column of the first row, or the SQLSTATE.
CREATE FUNCTION bb_test.q(api_role text, actor uuid, query text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE result text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(actor::text, ''), true);
    EXECUTE format('SET LOCAL ROLE %I', api_role);
    EXECUTE query INTO result;
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN coalesce(result, 'NULL');
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN SQLSTATE;
  END;
END
$$;
CREATE FUNCTION bb_test.mem(actor uuid, query text) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.q('authenticated', actor, query) $$;
CREATE FUNCTION bb_test.svc(query text) RETURNS text LANGUAGE sql
AS $$ SELECT bb_test.q('service_role', NULL, query) $$;

-- G: guards.
\set ON_ERROR_STOP off
RESET backbeat.payment_receipts_target;
\ir ../../migrations/014_payment_receipts.sql
ROLLBACK;
SET backbeat.payment_receipts_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../migrations/014_payment_receipts.sql
ROLLBACK;
\set ON_ERROR_STOP on
SELECT bb_test.eq('G1 refused runs created nothing', (to_regclass('public.booking_payment_receipts') IS NULL)::text, 'true');
\ir ../../ops/supabase/payment-receipts/preflight.sql
SET backbeat.payment_receipts_target = 'development';
\ir ../../migrations/014_payment_receipts.sql

-- L: legacy rows are untouched.
SELECT bb_test.eq('L1 the legacy paid date is still there', (SELECT paid_on::text FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-0000000d0002'), '2029-01-01');

-- GATE: no first paid date without a stored receipt.
SELECT bb_test.eq('GATE1 marking paid without a receipt is refused', bb_test.mem(:member, $$UPDATE public.booking_payments SET paid_on = '2030-01-10' WHERE id = 'a0000000-0000-4000-8000-0000000d0001' RETURNING 'ok'$$), 'BB050');
SELECT bb_test.eq('GATE2 a new payment cannot be born paid', bb_test.mem(:member, $$INSERT INTO public.booking_payments (workspace_id, booking_id, kind, amount_minor, currency, paid_on) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'other', 100, 'EUR', '2030-01-10') RETURNING 'ok'$$), 'BB050');
SELECT bb_test.eq('GATE3 a new unpaid payment is created as before', bb_test.mem(:member, $$INSERT INTO public.booking_payments (workspace_id, booking_id, kind, amount_minor, currency) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'other', 100, 'EUR') RETURNING 'ok'$$), 'ok');

-- A: access to the trusted path and the table.
SELECT bb_test.eq('A1 a browser session cannot reserve', bb_test.mem(:master, $$SELECT receipt_id FROM public.backbeat_receipt_reserve('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000d0001', 'r.pdf')$$), '42501');
SELECT bb_test.eq('A2 a browser session cannot finalize', bb_test.mem(:master, $$SELECT public.backbeat_receipt_finalize('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', gen_random_uuid(), 'application/pdf', 10, repeat('a', 64))$$), '42501');
SELECT bb_test.eq('A3 a browser session cannot insert a receipt row', bb_test.mem(:master, $$INSERT INTO public.booking_payment_receipts (workspace_id, booking_id, payment_id, object_path, original_name) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'a0000000-0000-4000-8000-0000000d0001', 'x', 'x') RETURNING 'ok'$$), '42501');
SELECT bb_test.eq('A4 the server role cannot write the table directly either', bb_test.svc($$INSERT INTO public.booking_payment_receipts (workspace_id, booking_id, payment_id, object_path, original_name) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'a0000000-0000-4000-8000-0000000d0001', 'x', 'x') RETURNING 'ok'$$), '42501');
SELECT bb_test.eq('A5 the server refuses an actor who is not a member of that workspace', bb_test.svc($$SELECT receipt_id FROM public.backbeat_receipt_reserve('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000d0001', 'r.pdf')$$), 'BB051');
SELECT bb_test.eq('A6 and an inactive member', bb_test.svc($$SELECT receipt_id FROM public.backbeat_receipt_reserve('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000d0001', 'r.pdf')$$), 'BB051');
SELECT bb_test.eq('A7 a payment of another workspace is not found', bb_test.svc($$SELECT receipt_id FROM public.backbeat_receipt_reserve('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', 'b0000000-0000-4000-8000-0000000d00b1', 'r.pdf')$$), 'BB052');

-- U: reserve, finalize.
CREATE TABLE bb_test.r (k text PRIMARY KEY, id uuid, path text);
INSERT INTO bb_test.r SELECT 'r1', split_part(x, '|', 1)::uuid, split_part(x, '|', 2) FROM (SELECT bb_test.svc($$SELECT receipt_id || '|' || object_path FROM public.backbeat_receipt_reserve('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000d0001', '  Bonifico 10 gen.pdf  ')$$) AS x) AS t;
SELECT bb_test.eq('U1 the key holds ids and a random part, never the file name',
  (SELECT (path LIKE 'a0000000-0000-4000-8000-0000000000aa/a0000000-0000-4000-8000-0000000b0001/a0000000-0000-4000-8000-0000000d0001/%' AND path NOT ILIKE '%bonifico%')::text FROM bb_test.r WHERE k = 'r1'), 'true');
SELECT bb_test.eq('U2 the row is pending, name trimmed, uploader recorded',
  (SELECT state || '|' || original_name || '|' || uploaded_by::text || '|' || uploader_kind FROM public.booking_payment_receipts WHERE id = (SELECT id FROM bb_test.r WHERE k = 'r1')),
  'pending|Bonifico 10 gen.pdf|a0000000-0000-4000-8000-000000000003|agency');
SELECT bb_test.eq('U3 a pending receipt does not open the gate', bb_test.mem(:member, $$UPDATE public.booking_payments SET paid_on = '2030-01-10' WHERE id = 'a0000000-0000-4000-8000-0000000d0001' RETURNING 'ok'$$), 'BB050');
SELECT bb_test.eq('U4 the server reads the pending key', bb_test.svc(format($$SELECT public.backbeat_receipt_pending_path(%L, %L, %L) = %L$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'), (SELECT path FROM bb_test.r WHERE k = 'r1'))), 'true');
SELECT bb_test.eq('U5 another member cannot finalize someone else''s reservation', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'application/pdf', 1000, repeat('a', 64))$$, 'a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), 'BB053');
SELECT bb_test.eq('U6 a type outside the list is refused', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'text/html', 1000, repeat('a', 64))$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), '23514');
SELECT bb_test.eq('U7 a file over 10 MB is refused', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'application/pdf', 10485761, repeat('a', 64))$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), '23514');
SELECT bb_test.eq('U7b missing facts are refused: all NULL', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, NULL, NULL, NULL)$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), '23514');
SELECT bb_test.eq('U7c missing facts are refused: no hash', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'application/pdf', 1000, NULL)$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), '23514');
SELECT bb_test.eq('U7d missing facts are refused: no size', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'application/pdf', NULL, repeat('a', 64))$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), '23514');
SELECT bb_test.eq('U7e after the refusals the receipt is still pending and the gate still closed',
  (SELECT state FROM public.booking_payment_receipts WHERE id = (SELECT id FROM bb_test.r WHERE k = 'r1')) || '/' ||
  bb_test.mem('a0000000-0000-4000-8000-000000000003', $$UPDATE public.booking_payments SET paid_on = '2030-01-10' WHERE id = 'a0000000-0000-4000-8000-0000000d0001' RETURNING 'ok'$$), 'pending/BB050');
SELECT bb_test.eq('U8 the receipt is finalized', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'application/pdf', 1000, repeat('a', 64))::text$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), '');
SELECT bb_test.eq('U9 it cannot be finalized twice', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'image/png', 5, repeat('b', 64))$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r1'))), 'BB053');
SELECT bb_test.eq('U10 members of the workspace read it; inactive and other workspace do not',
  bb_test.mem(:member, $$SELECT count(*) FROM public.booking_payment_receipts WHERE state = 'stored'$$) || '/' ||
  bb_test.mem(:gone, $$SELECT count(*) FROM public.booking_payment_receipts$$) || '/' ||
  bb_test.mem(:other, $$SELECT count(*) FROM public.booking_payment_receipts$$), '1/0/0');

-- AC1: with a stored receipt the payment can be marked paid.
SELECT bb_test.eq('AC1 with a stored receipt the first paid date is accepted', bb_test.mem(:member, $$UPDATE public.booking_payments SET paid_on = '2030-01-10' WHERE id = 'a0000000-0000-4000-8000-0000000d0001' RETURNING 'ok'$$), 'ok');

-- V: void. Master or admin, with a reason; row kept; paid date kept (010).
SELECT bb_test.eq('V1 a member cannot void', bb_test.mem(:member, format($$SELECT public.backbeat_receipt_void('a0000000-0000-4000-8000-0000000000aa', %L, 'wrong file')$$, (SELECT id FROM bb_test.r WHERE k = 'r1'))), 'BB051');
SELECT bb_test.eq('V2 a master of another workspace cannot void', bb_test.mem(:other, format($$SELECT public.backbeat_receipt_void('a0000000-0000-4000-8000-0000000000aa', %L, 'wrong file')$$, (SELECT id FROM bb_test.r WHERE k = 'r1'))), 'BB051');
SELECT bb_test.eq('V3 a reason is required', bb_test.mem(:admin, format($$SELECT public.backbeat_receipt_void('a0000000-0000-4000-8000-0000000000aa', %L, '   ')$$, (SELECT id FROM bb_test.r WHERE k = 'r1'))), 'BB053');
SELECT bb_test.eq('V4 an admin voids the receipt', bb_test.mem(:admin, format($$SELECT public.backbeat_receipt_void('a0000000-0000-4000-8000-0000000000aa', %L, 'wrong file')::text$$, (SELECT id FROM bb_test.r WHERE k = 'r1'))), '');
SELECT bb_test.eq('V5 the row is kept with who, why and the stored facts',
  (SELECT state || '|' || voided_by::text || '|' || void_reason || '|' || mime || '|' || (voided_at IS NOT NULL)::text FROM public.booking_payment_receipts WHERE id = (SELECT id FROM bb_test.r WHERE k = 'r1')),
  'voided|a0000000-0000-4000-8000-000000000002|wrong file|application/pdf|true');
SELECT bb_test.eq('V6 the paid date is kept: the app derives "date recorded, receipt missing"',
  (SELECT paid_on::text FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-0000000d0001') || '|' ||
  (SELECT count(*)::text FROM public.booking_payment_receipts WHERE payment_id = 'a0000000-0000-4000-8000-0000000d0001' AND state = 'stored'), '2030-01-10|0');
SELECT bb_test.eq('V7 a voided receipt cannot be voided again', bb_test.mem(:master, format($$SELECT public.backbeat_receipt_void('a0000000-0000-4000-8000-0000000000aa', %L, 'again')$$, (SELECT id FROM bb_test.r WHERE k = 'r1'))), 'BB053');

-- K: corrections (010) take stored receipts along; a voided payment takes no new receipt.
INSERT INTO bb_test.r SELECT 'r2', split_part(x, '|', 1)::uuid, split_part(x, '|', 2) FROM (SELECT bb_test.svc($$SELECT receipt_id || '|' || object_path FROM public.backbeat_receipt_reserve('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000d0001', 'second.png')$$) AS x) AS t;
SELECT bb_test.eq('K0 a second receipt is stored on the same payment', bb_test.svc(format($$SELECT public.backbeat_receipt_finalize(%L, %L, %L, 'image/png', 2000, repeat('c', 64))::text$$, 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', (SELECT id FROM bb_test.r WHERE k = 'r2'))), '');
SELECT bb_test.eq('K1 a correction of a paid payment with a receipt is accepted paid', bb_test.mem(:member, $$INSERT INTO public.booking_payments (id, workspace_id, booking_id, kind, amount_minor, currency, paid_on, replaces_payment_id) VALUES ('a0000000-0000-4000-8000-0000000d0011', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'deposit', 31000, 'EUR', '2030-01-10', 'a0000000-0000-4000-8000-0000000d0001') RETURNING 'ok'$$), 'ok');
SELECT bb_test.eq('K2 every receipt followed the live payment, voided ones included',
  (SELECT count(*)::text FROM public.booking_payment_receipts WHERE payment_id = 'a0000000-0000-4000-8000-0000000d0011') || '/' ||
  (SELECT count(*)::text FROM public.booking_payment_receipts WHERE payment_id = 'a0000000-0000-4000-8000-0000000d0001'), '2/0');
SELECT bb_test.eq('K3 a correction of a paid payment WITHOUT a receipt cannot stay paid', bb_test.mem(:member, $$INSERT INTO public.booking_payments (workspace_id, booking_id, kind, amount_minor, currency, paid_on, replaces_payment_id) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'balance', 21000, 'EUR', '2029-01-01', 'a0000000-0000-4000-8000-0000000d0002') RETURNING 'ok'$$), 'BB050');
SELECT bb_test.eq('K4 the refused correction left the legacy payment live', (SELECT coalesce(void_kind, 'live') FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-0000000d0002'), 'live');
SELECT bb_test.eq('K5 a payment is voided as before', bb_test.mem(:member, $$UPDATE public.booking_payments SET void_kind = 'void', void_reason = 'test' WHERE id = 'a0000000-0000-4000-8000-0000000d0003' RETURNING 'ok'$$), 'ok');
SELECT bb_test.eq('K6 a voided payment takes no receipt', bb_test.svc($$SELECT receipt_id FROM public.backbeat_receipt_reserve('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000d0003', 'r.pdf')$$), 'BB053');
SELECT bb_test.eq('K7 nobody deletes a receipt row', bb_test.mem(:master, $$DELETE FROM public.booking_payment_receipts RETURNING 'ok'$$) || '/' || bb_test.svc($$DELETE FROM public.booking_payment_receipts RETURNING 'ok'$$), '42501/42501');

\ir ../../ops/supabase/payment-receipts/postflight.sql

-- S: bucket provisioning against the stand-in catalog.
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/payment-receipts/storage-provision.sql
ROLLBACK;
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('S1 provisioning is refused without an explicit target', (SELECT count(*)::text FROM storage.buckets), '0');
SET backbeat.payment_receipts_storage_target = 'development';
\o /dev/null
\ir ../../ops/supabase/payment-receipts/storage-provision.sql
\ir ../../ops/supabase/payment-receipts/storage-provision.sql
\o
SELECT bb_test.eq('S2 one private bucket, 10 MB, five types, idempotent',
  (SELECT count(*) || '|' || bool_and(NOT public) || '|' || max(file_size_limit) || '|' || max(array_length(allowed_mime_types, 1)) FROM storage.buckets WHERE id = 'payment-receipts'), '1|true|10485760|5');
SELECT bb_test.eq('S3 one restrictive deny policy for anon and authenticated',
  (SELECT count(*) || '|' || max(permissive) || '|' || max(cmd) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'backbeat_payment_receipts_no_client_access'), '1|RESTRICTIVE|ALL');

-- W: removing a whole workspace still works.
SELECT bb_test.eq('W1 workspace removal is accepted', bb_test.q('postgres', NULL, $$DELETE FROM public.workspaces WHERE id = 'a0000000-0000-4000-8000-0000000000aa' RETURNING 'ok'$$), 'ok');
SELECT bb_test.eq('W2 and takes its receipts with it', (SELECT count(*)::text FROM public.booking_payment_receipts), '0');

-- R: rollback restores 010 behaviour and keeps the data.
\ir ../../ops/supabase/payment-receipts/rollback.sql
SELECT bb_test.eq('R1 after rollback a payment is marked paid by its date alone', bb_test.mem(:other, $$UPDATE public.booking_payments SET paid_on = '2030-01-10' WHERE id = 'b0000000-0000-4000-8000-0000000d00b1' RETURNING 'ok'$$), 'ok');
SELECT bb_test.eq('R2 after rollback members no longer read receipts and the server path is closed',
  bb_test.mem(:other, $$SELECT count(*) FROM public.booking_payment_receipts$$) || '/' ||
  bb_test.svc($$SELECT receipt_id FROM public.backbeat_receipt_reserve('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-0000000d00b1', 'r.pdf')$$), '42501/42501');
SELECT bb_test.eq('R3 the table is still there', (to_regclass('public.booking_payment_receipts') IS NOT NULL)::text, 'true');
\echo PAYMENT_RECEIPTS_SQL_PASS
