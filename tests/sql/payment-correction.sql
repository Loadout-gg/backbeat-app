-- SQL contract test for migration 015 (BF01: a correction carries the original's updated_at and
-- the insert trigger checks it under the lock it already holds) and its rollback.
-- Shape under test: 001-011 applied, 013 and 014 ABSENT (the staging shape, Alberto 2026-12-11).
-- Requests are sent the way PostgREST sends them: a JSON body, the token as the STRING the API
-- returned for updated_at (offset and microseconds), never rebuilt from a JS Date.
-- Run through tests/sql/run-local.sh payment-correction on a throwaway local cluster;
-- never on a hosted database. The auth schema is a stub: not proof of hosted PostgREST behaviour.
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
-- Staging shape (catalog read 2026-12-17, PostgreSQL 17.11): 007-forward-payment-history.sql is
-- NOT applied there (no booking_payments_z_guard_history, no backbeat_guard_booking_payment_history()),
-- so this suite does not include it. Its guard restores updated_at on a paid replay, which would
-- mask the version 015 checks. The shared script and the other suites are unchanged.
SET backbeat.booking_payment_history_target = 'development';
\ir ../../migrations/010_booking_payment_history.sql
SET backbeat.booking_event_target = 'development';
\ir ../../migrations/008_booking_event.sql
SET backbeat.booking_travel_target = 'development';
\ir ../../migrations/009_booking_travel_stays.sql

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'a@example.test', now()),
  ('b0000000-0000-4000-8000-000000000001', 'b@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('a0000000-0000-4000-8000-0000000000aa', 'Workspace A', 'a0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-0000000000bb', 'Workspace B', 'b0000000-0000-4000-8000-000000000001');
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-000000000001', 'admin', 'active'),
  ('b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-000000000001', 'admin', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a471', 'a0000000-0000-4000-8000-0000000000aa', 'Artist A'),
  ('b0000000-0000-4000-8000-00000000b471', 'b0000000-0000-4000-8000-0000000000bb', 'Artist B');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time, fee_amount_minor, fee_currency) VALUES
  ('a0000000-0000-4000-8000-0000000b0001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00', 100000, 'EUR'),
  ('a0000000-0000-4000-8000-0000000b0002', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', '2030-05-02', '21:00', 100000, 'EUR'),
  ('b0000000-0000-4000-8000-0000000b0001', 'b0000000-0000-4000-8000-0000000000bb', 'b0000000-0000-4000-8000-00000000b471', '2030-05-01', '21:00', 100000, 'EUR');
SET backbeat.referente_target = 'development';
\ir ../../migrations/011_referente.sql

-- One request as PostgREST sends it: only the keys of the JSON body are inserted, each value
-- converted by the database from its JSON text to the column type.
CREATE FUNCTION bb_test.post(actor uuid, body json) RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.run_as(actor, format(
    'INSERT INTO public.booking_payments (%1$s) SELECT %1$s FROM json_populate_record(NULL::public.booking_payments, %2$L::json)',
    (SELECT string_agg(quote_ident(key), ', ') FROM json_object_keys(body) AS key), body))
$$;
-- The value the API returns for updated_at: JSON text, offset and microseconds.
CREATE FUNCTION bb_test.version_of(payment uuid) RETURNS text LANGUAGE sql AS $$
  SELECT to_json(updated_at) #>> '{}' FROM public.booking_payments WHERE id = payment
$$;
-- "Paid" as the app derives it: current rows with a paid date.
CREATE FUNCTION bb_test.paid_total(booking uuid) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(sum(amount_minor), 0)::text FROM public.booking_payments
  WHERE booking_id = booking AND void_kind IS NULL AND paid_on IS NOT NULL
$$;
-- Fixture only: gives a payment an updated_at with all six fractional digits in use.
CREATE FUNCTION bb_test.stamp(payment uuid, stamp timestamptz) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.booking_payments SET updated_at = stamp WHERE id = payment;
  SET LOCAL session_replication_role = origin;
END
$$;

-- Before 015: a payment, and a correction recorded by the current app (no token).
INSERT INTO public.booking_payments (id, workspace_id, booking_id, kind, amount_minor, currency) VALUES
  ('a0000000-0000-4000-8000-00000000c000', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0002', 'deposit', 30000, 'EUR');
SELECT bb_test.eq('before 015: a correction without a token is accepted (010 behaviour)',
  bb_test.post('a0000000-0000-4000-8000-000000000001', '{"id":"a0000000-0000-4000-8000-00000000c00f","workspace_id":"a0000000-0000-4000-8000-0000000000aa","booking_id":"a0000000-0000-4000-8000-0000000b0002","kind":"deposit","amount_minor":31000,"currency":"EUR","replaces_payment_id":"a0000000-0000-4000-8000-00000000c000"}'), 'OK:1');
CREATE TABLE bb_test.before AS SELECT id, to_jsonb(p) AS row FROM public.booking_payments AS p;
-- The staging trigger baseline: exactly five bindings, each with its function's security and
-- search path, and the SHA-256 of each function body (pg_proc.prosrc) as read on staging.
CREATE FUNCTION bb_test.payment_triggers() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(concat_ws('|', t.tgname, t.tgenabled, pg_get_triggerdef(t.oid), n.nspname || '.' || p.proname,
    CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END, array_to_string(p.proconfig, ',')), E'\n' ORDER BY t.tgname)
  FROM pg_trigger AS t JOIN pg_proc AS p ON p.oid = t.tgfoid JOIN pg_namespace AS n ON n.oid = p.pronamespace
  WHERE t.tgrelid = 'public.booking_payments'::regclass AND NOT t.tgisinternal
$$;
CREATE FUNCTION bb_test.payment_trigger_bodies() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(t.tgname || '|' || p.proname || '|' || encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex'), E'\n' ORDER BY t.tgname)
  FROM pg_trigger AS t JOIN pg_proc AS p ON p.oid = t.tgfoid
  WHERE t.tgrelid = 'public.booking_payments'::regclass AND NOT t.tgisinternal
$$;
\set staging_triggers 'booking_payments_enforce_currency|O|CREATE TRIGGER booking_payments_enforce_currency BEFORE INSERT OR UPDATE ON public.booking_payments FOR EACH ROW EXECUTE FUNCTION backbeat_enforce_payment_currency()|public.backbeat_enforce_payment_currency|invoker|search_path=""\nbooking_payments_history_insert|O|CREATE TRIGGER booking_payments_history_insert BEFORE INSERT ON public.booking_payments FOR EACH ROW EXECUTE FUNCTION backbeat_booking_payment_history_insert()|public.backbeat_booking_payment_history_insert|invoker|search_path=""\nbooking_payments_history_mark_corrected|O|CREATE TRIGGER booking_payments_history_mark_corrected AFTER INSERT ON public.booking_payments FOR EACH ROW WHEN ((new.replaces_payment_id IS NOT NULL)) EXECUTE FUNCTION backbeat_booking_payment_mark_corrected()|public.backbeat_booking_payment_mark_corrected|invoker|search_path=""\nbooking_payments_updated_at|O|CREATE TRIGGER booking_payments_updated_at BEFORE UPDATE ON public.booking_payments FOR EACH ROW EXECUTE FUNCTION backbeat_touch_updated_at()|public.backbeat_touch_updated_at|invoker|search_path=""\nbooking_payments_zz_guard_record|O|CREATE TRIGGER booking_payments_zz_guard_record BEFORE UPDATE ON public.booking_payments FOR EACH ROW EXECUTE FUNCTION backbeat_guard_booking_payment_record()|public.backbeat_guard_booking_payment_record|invoker|search_path=""'
\set staging_bodies 'booking_payments_enforce_currency|backbeat_enforce_payment_currency|8ddc8cd9b89ebc3e54dca40af5df9e4078fd7c0f45119a4d3a8b0287535873d4\nbooking_payments_history_insert|backbeat_booking_payment_history_insert|4534940a893fc5fb1f12decd6288fc56056d315faab27ed9d416aa466344a2ae\nbooking_payments_history_mark_corrected|backbeat_booking_payment_mark_corrected|8dafc86dc31494c8d1a241f7b463737b3c100d48934137cfe811de0d95fbc5e7\nbooking_payments_updated_at|backbeat_touch_updated_at|8cf3d1c1e38e477afed9d3bf3df0546d107b10ac99f7ad73e16e630e55db0729\nbooking_payments_zz_guard_record|backbeat_guard_booking_payment_record|be88339a1dfb47ea372d4b34f42ad5c5d3fead0bb4708f4284f60cea1cdda2d9'
SELECT bb_test.eq('before 015: exactly the five staging trigger bindings', bb_test.payment_triggers(), E:'staging_triggers');
SELECT bb_test.eq('before 015: the five function bodies match staging (SHA-256)', bb_test.payment_trigger_bodies(), E:'staging_bodies');
SELECT bb_test.eq('before 015: catalog fingerprint matches staging',
  encode(sha256(convert_to(bb_test.payment_trigger_bodies(), 'UTF8')), 'hex'), '98b94e3a70d7e1cbb1b8968fcca583fe700819ce041a09e9a8fd0269c53b9d52');
SELECT bb_test.eq('before 015: no z_guard_history trigger and no backbeat_guard_booking_payment_history function (any overload)',
  (SELECT count(*)::text FROM pg_trigger WHERE tgname = 'booking_payments_z_guard_history') || ':' ||
  (SELECT count(*)::text FROM pg_proc WHERE proname = 'backbeat_guard_booking_payment_history'), '0:0');
CREATE TABLE bb_test.fn010 AS SELECT oid::regprocedure::text AS name, prosrc, pg_get_functiondef(oid) AS def FROM pg_proc
  WHERE oid IN ('public.backbeat_booking_payment_history_insert()'::regprocedure, 'public.backbeat_guard_booking_payment_record()'::regprocedure);
SELECT bb_test.eq('shape: 011 present, 013 and 014 absent',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'referente_user_id' AND table_name = 'artists')
  || ':' || coalesce(to_regclass('public.booking_contracts')::text, 'none') || ':' || coalesce(to_regclass('public.booking_payment_receipts')::text, 'none'),
  '1:none:none');

-- Guard: no target, the production ref, and the staging target on a development marker are refused.
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/015_booking_payment_correction_version.sql
SET backbeat.booking_payment_correction_target = 'hosted:jttrznlbbjyufzyqmzzs';
\ir ../../migrations/015_booking_payment_correction_version.sql
SET backbeat.booking_payment_correction_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../migrations/015_booking_payment_correction_version.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: refused targets add nothing',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version'), '0');

-- Guard: a 010 function that is not the repository's is not replaced.
SET backbeat.booking_payment_correction_target = 'development';
CREATE OR REPLACE FUNCTION public.backbeat_booking_payment_history_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $function$ BEGIN RETURN NEW; END $function$;
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/015_booking_payment_correction_version.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('guard: a foreign insert function is refused',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version'), '0');
DO $$ BEGIN EXECUTE (SELECT def FROM bb_test.fn010 WHERE name LIKE '%history_insert()'); END $$;

-- Guard: a disabled touch trigger (no version source) is refused.
ALTER TABLE public.booking_payments DISABLE TRIGGER booking_payments_updated_at;
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/015_booking_payment_correction_version.sql
\o
\set ON_ERROR_STOP on
ALTER TABLE public.booking_payments ENABLE TRIGGER booking_payments_updated_at;
SELECT bb_test.eq('guard: no version source refused',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version'), '0');

\ir ../../migrations/015_booking_payment_correction_version.sql
SELECT bb_test.eq('apply: existing rows untouched, token null',
  (SELECT count(*)::text FROM public.booking_payments AS p JOIN bb_test.before AS o USING (id)
   WHERE to_jsonb(p) - 'replaces_version' = o.row AND p.replaces_version IS NULL), '2');
SELECT bb_test.eq('apply: grants unchanged',
  (SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'booking_payments' AND grantee = 'authenticated'), 'INSERT,SELECT,UPDATE');
SELECT bb_test.eq('apply: no column-level grant added',
  (SELECT count(*)::text FROM information_schema.column_privileges
   WHERE table_schema = 'public' AND table_name = 'booking_payments' AND column_name = 'replaces_version' AND grantee = 'anon'), '0');
SELECT bb_test.eq('apply: one policy, unchanged',
  (SELECT string_agg(polname || ':' || polcmd::text, ',') FROM pg_policy WHERE polrelid = 'public.booking_payments'::regclass),
  'booking_payment_access:*');
SELECT bb_test.eq('apply: functions keep their closed ACL',
  (SELECT string_agg(has_function_privilege(role, oid, 'EXECUTE')::text, ',') FROM pg_proc, unnest(ARRAY['anon', 'authenticated']) AS role
   WHERE oid IN ('public.backbeat_booking_payment_history_insert()'::regprocedure, 'public.backbeat_guard_booking_payment_record()'::regprocedure)),
  'false,false,false,false');
SELECT bb_test.eq('apply: the same five staging bindings, all enabled', bb_test.payment_triggers(), E:'staging_triggers');
SELECT bb_test.eq('apply: only the two bodies 015 replaces changed',
  (SELECT string_agg(split_part(line, '|', 1), ',' ORDER BY line) FROM unnest(string_to_array(bb_test.payment_trigger_bodies(), E'\n')) AS line
   WHERE line <> ALL (string_to_array(E:'staging_bodies', E'\n'))),
  'booking_payments_history_insert,booking_payments_zz_guard_record');
SELECT bb_test.eq('apply: still no z_guard_history trigger or function',
  (SELECT count(*)::text FROM pg_trigger WHERE tgname = 'booking_payments_z_guard_history') || ':' ||
  (SELECT count(*)::text FROM pg_proc WHERE proname = 'backbeat_guard_booking_payment_history'), '0:0');
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../migrations/015_booking_payment_correction_version.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('apply: a second run is refused and changes nothing',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version'), '1');

DO $test$
DECLARE
  ua uuid := 'a0000000-0000-4000-8000-000000000001';
  ub uuid := 'b0000000-0000-4000-8000-000000000001';
  bk text := 'a0000000-0000-4000-8000-0000000b0001';
  dep uuid := 'a0000000-0000-4000-8000-00000000d001';
  fix uuid := 'a0000000-0000-4000-8000-00000000d002';
  other uuid := 'a0000000-0000-4000-8000-00000000d003';
  base jsonb := jsonb_build_object('workspace_id', 'a0000000-0000-4000-8000-0000000000aa', 'booking_id', bk, 'currency', 'EUR');
  opened text;
  reloaded text;
  body json;
BEGIN
  -- BF01, section 3 of the request. Unpaid deposit of EUR 150; tab 1 opens Correct.
  PERFORM bb_test.eq('bf01: unpaid deposit', bb_test.post(ua, (base || jsonb_build_object('id', dep, 'kind', 'deposit', 'amount_minor', 15000))::json), 'OK:1');
  PERFORM bb_test.stamp(dep, '2030-03-04 05:06:07.123456+00');
  opened := bb_test.version_of(dep);
  PERFORM bb_test.eq('token: the API string has offset and microseconds', opened, '2030-03-04T05:06:07.123456+00:00');

  -- 3a: no token, refused; nothing written.
  PERFORM bb_test.eq('3a: a correction without a token is refused',
    bb_test.post(ua, (base || jsonb_build_object('id', fix, 'kind', 'deposit', 'amount_minor', 15000, 'note', 'x', 'replaces_payment_id', dep))::json), 'BB060');
  -- A token that went through a JS Date loses the microseconds and is refused, not rounded.
  PERFORM bb_test.eq('token: millisecond precision (JS Date) is a conflict',
    bb_test.post(ua, (base || jsonb_build_object('id', fix, 'kind', 'deposit', 'amount_minor', 15000, 'note', 'x', 'replaces_payment_id', dep, 'replaces_version', '2030-03-04T05:06:07.123Z'))::json), 'BB060');
  PERFORM bb_test.eq('token: only a correction carries one',
    bb_test.post(ua, (base || jsonb_build_object('id', fix, 'kind', 'deposit', 'amount_minor', 15000, 'replaces_version', opened))::json), '23514');
  PERFORM bb_test.eq('refused: nothing written, original open',
    (SELECT count(*) || ':' || coalesce(max(void_kind), 'open') FROM public.booking_payments WHERE booking_id = bk::uuid), '1:open');

  -- Tab 2: Mark as paid today (the #87 write: only while unpaid).
  PERFORM bb_test.eq('bf01: tab 2 marks the deposit as paid',
    bb_test.run_as(ua, format('UPDATE public.booking_payments SET paid_on = ''2030-03-05'' WHERE id = %L AND paid_on IS NULL', dep)), 'OK:1');
  PERFORM bb_test.eq('bf01: Paid is EUR 150', bb_test.paid_total(bk::uuid), '15000');
  PERFORM bb_test.eq('bf01: the version moved', (bb_test.version_of(dep) <> opened)::text, 'true');

  -- Tab 1: note-only correction from the stale draft (paid_on null, the version it was opened at).
  body := (base || jsonb_build_object('id', fix, 'kind', 'deposit', 'amount_minor', 15000, 'due_on', NULL, 'paid_on', NULL, 'note', 'bank ref 42',
    'replaces_payment_id', dep, 'replaces_version', opened))::json;
  PERFORM bb_test.eq('bf01: the stale note-only correction is a conflict', bb_test.post(ua, body), 'BB060');
  PERFORM bb_test.eq('bf01: no row added, original not corrected, still paid',
    (SELECT count(*) || ':' || coalesce(max(void_kind), 'open') || ':' || max(paid_on) FROM public.booking_payments WHERE booking_id = bk::uuid), '1:open:2030-03-05');
  PERFORM bb_test.eq('bf01: Paid stays EUR 150 after the conflict', bb_test.paid_total(bk::uuid), '15000');

  -- Tab 1 reloads the current payment: same note, the paid date and version now on the row.
  reloaded := bb_test.version_of(dep);
  body := (base || jsonb_build_object('id', fix, 'kind', 'deposit', 'amount_minor', 15000, 'due_on', NULL, 'paid_on', '2030-03-05', 'note', 'bank ref 42',
    'replaces_payment_id', dep, 'replaces_version', reloaded))::json;
  PERFORM bb_test.eq('bf01: first send of the rebased correction', bb_test.post(ua, body), 'OK:1');
  PERFORM bb_test.eq('bf01: original corrected, replacement paid with the note',
    (SELECT void_kind FROM public.booking_payments WHERE id = dep) || ':' ||
    (SELECT paid_on || ':' || note FROM public.booking_payments WHERE id = fix), 'corrected:2030-03-05:bank ref 42');
  PERFORM bb_test.eq('bf01: Paid stays EUR 150 after the correction', bb_test.paid_total(bk::uuid), '15000');

  -- Lost response: the SECOND send of the identical request, token string untouched.
  PERFORM bb_test.eq('retry: the second send is the replay signal, not a conflict', bb_test.post(ua, body), 'BB007');
  PERFORM bb_test.eq('retry: one replacement, no duplicate',
    (SELECT count(*)::text FROM public.booking_payments WHERE booking_id = bk::uuid), '2');
  -- The action then reads the row under its key and lets the database compare the token string.
  PERFORM bb_test.eq('retry: the row under the key carries exactly the token that was sent',
    bb_test.run_as(ua, format('UPDATE public.booking_payments SET paid_on = paid_on WHERE id = %L AND replaces_payment_id = %L AND replaces_version = %L', fix, dep, reloaded)), 'OK:1');
  PERFORM bb_test.eq('retry: a different token is not adopted',
    bb_test.run_as(ua, format('UPDATE public.booking_payments SET paid_on = paid_on WHERE id = %L AND replaces_version = %L', fix, opened)), 'OK:0');
  PERFORM bb_test.eq('retry: Paid still EUR 150', bb_test.paid_total(bk::uuid), '15000');

  -- The recorded token is history.
  PERFORM bb_test.eq('history: the token cannot be edited',
    bb_test.run_as(ua, format('UPDATE public.booking_payments SET replaces_version = ''2031-01-01T00:00:00+00:00'' WHERE id = %L', fix)), 'BB006');
  PERFORM bb_test.eq('history: the token cannot be cleared',
    bb_test.run_as(ua, format('UPDATE public.booking_payments SET replaces_version = NULL WHERE id = %L', fix)), 'BB006');

  -- AC3: a deliberate correction of a paid payment to unpaid, nobody else involved. The token is
  -- the same instant written with another offset: compared as a time, not as text.
  PERFORM bb_test.stamp(fix, '2030-03-06 10:00:00.000001+00');
  PERFORM bb_test.eq('ac3: paid to unpaid on purpose, token in another offset',
    bb_test.post(ua, (base || jsonb_build_object('id', other, 'kind', 'deposit', 'amount_minor', 15000, 'paid_on', NULL, 'note', 'bank ref 42',
      'replaces_payment_id', fix, 'replaces_version', '2030-03-06T12:00:00.000001+02:00'))::json), 'OK:1');
  PERFORM bb_test.eq('ac3: Paid is EUR 0 by choice', bb_test.paid_total(bk::uuid), '0');

  -- BB007 keeps precedence: a closed original, or one of another booking, is not a version conflict.
  PERFORM bb_test.eq('precedence: an already corrected original is BB007 even with its last version',
    bb_test.post(ua, (base || jsonb_build_object('id', 'a0000000-0000-4000-8000-00000000d004', 'kind', 'deposit', 'amount_minor', 1,
      'replaces_payment_id', fix, 'replaces_version', bb_test.version_of(fix)))::json), 'BB007');
  PERFORM bb_test.eq('precedence: an original of another booking is BB007',
    bb_test.post(ua, (base || jsonb_build_object('id', 'a0000000-0000-4000-8000-00000000d004', 'kind', 'deposit', 'amount_minor', 1,
      'booking_id', 'a0000000-0000-4000-8000-0000000b0002', 'replaces_payment_id', other, 'replaces_version', bb_test.version_of(other)))::json), 'BB007');
  PERFORM bb_test.eq('scope: another workspace cannot correct, with or without the version',
    bb_test.post(ub, (base || jsonb_build_object('id', 'b0000000-0000-4000-8000-00000000d009', 'kind', 'deposit', 'amount_minor', 1,
      'replaces_payment_id', other, 'replaces_version', bb_test.version_of(other)))::json), '42501');

  -- A void after the correction was opened closes the original: BB007, as before.
  PERFORM bb_test.eq('void: tab 2 voids', bb_test.run_as(ua, format('UPDATE public.booking_payments SET void_kind = ''void'', void_reason = ''Event cancelled'' WHERE id = %L', other)), 'OK:1');
  PERFORM bb_test.eq('void: the open correction is refused as closed',
    bb_test.post(ua, (base || jsonb_build_object('id', 'a0000000-0000-4000-8000-00000000d004', 'kind', 'deposit', 'amount_minor', 1,
      'replaces_payment_id', other, 'replaces_version', '2030-03-06T10:00:00.000001+00:00'))::json), 'BB007');

  -- AC7: a new payment needs no token; AC2: an untouched original is corrected and stays unpaid.
  PERFORM bb_test.eq('ac7: new payment', bb_test.post(ua, (base || jsonb_build_object('id', 'a0000000-0000-4000-8000-00000000d005', 'kind', 'balance', 'amount_minor', 70000))::json), 'OK:1');
  PERFORM bb_test.eq('ac2: note-only correction with nothing changed elsewhere',
    bb_test.post(ua, (base || jsonb_build_object('id', 'a0000000-0000-4000-8000-00000000d006', 'kind', 'balance', 'amount_minor', 70000, 'note', 'second half',
      'replaces_payment_id', 'a0000000-0000-4000-8000-00000000d005', 'replaces_version', bb_test.version_of('a0000000-0000-4000-8000-00000000d005')))::json), 'OK:1');
  PERFORM bb_test.eq('ac2: stays unpaid, original corrected',
    (SELECT coalesce(paid_on::text, 'unpaid') FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-00000000d006') || ':' ||
    (SELECT void_kind FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-00000000d005'), 'unpaid:corrected');
END
$test$;

-- Same database operation: a correction sent while "Mark as paid" is in flight WAITS for it on
-- the original's row lock, and is then judged against the committed row, in the same statement.
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA bb_test;
SELECT bb_test.dblink_connect('tab1', format('host=%s port=%s dbname=%s user=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
CREATE TABLE bb_test.race AS SELECT bb_test.version_of('a0000000-0000-4000-8000-00000000d006') AS opened;
BEGIN;
SELECT bb_test.eq('race: tab 2 marks as paid, not yet committed',
  bb_test.run_as('a0000000-0000-4000-8000-000000000001', 'UPDATE public.booking_payments SET paid_on = ''2030-03-07'' WHERE id = ''a0000000-0000-4000-8000-00000000d006'' AND paid_on IS NULL'), 'OK:1');
SELECT bb_test.dblink_send_query('tab1', format(
  'SELECT bb_test.post(''a0000000-0000-4000-8000-000000000001'', %L::json)',
  json_build_object('id', 'a0000000-0000-4000-8000-00000000d007', 'workspace_id', 'a0000000-0000-4000-8000-0000000000aa',
    'booking_id', 'a0000000-0000-4000-8000-0000000b0001', 'currency', 'EUR', 'kind', 'balance', 'amount_minor', 70000, 'note', 'typo fixed',
    'replaces_payment_id', 'a0000000-0000-4000-8000-00000000d006', 'replaces_version', (SELECT opened FROM bb_test.race))::text));
SELECT pg_sleep(0.5);
SELECT bb_test.eq('race: the correction is waiting on the original', bb_test.dblink_is_busy('tab1')::text, '1');
COMMIT;
SELECT bb_test.eq('race: once the paid date commits, the waiting correction is a conflict', outcome, 'BB060')
  FROM bb_test.dblink_get_result('tab1') AS t(outcome text);
SELECT bb_test.eq('race: nothing written, the payment is paid and current',
  (SELECT count(*)::text FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-00000000d007') || ':' ||
  (SELECT paid_on || ':' || coalesce(void_kind, 'open') FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-00000000d006'), '0:2030-03-07:open');
SELECT * FROM bb_test.dblink_get_result('tab1') AS t(outcome text);
-- Reverse order: the correction is first; "Mark as paid" waits and then meets a closed original.
BEGIN;
SELECT bb_test.eq('race: tab 1 corrects with the current version, not yet committed',
  bb_test.post('a0000000-0000-4000-8000-000000000001', json_build_object('id', 'a0000000-0000-4000-8000-00000000d008', 'workspace_id', 'a0000000-0000-4000-8000-0000000000aa',
    'booking_id', 'a0000000-0000-4000-8000-0000000b0001', 'currency', 'EUR', 'kind', 'deposit', 'amount_minor', 31000,
    'replaces_payment_id', 'a0000000-0000-4000-8000-00000000d006', 'replaces_version', bb_test.version_of('a0000000-0000-4000-8000-00000000d006'))), 'OK:1');
SELECT bb_test.dblink_send_query('tab1',
  'SELECT bb_test.run_as(''a0000000-0000-4000-8000-000000000001'', ''UPDATE public.booking_payments SET void_kind = ''''void'''', void_reason = ''''x'''' WHERE id = ''''a0000000-0000-4000-8000-00000000d006'''''')');
SELECT pg_sleep(0.5);
SELECT bb_test.eq('race: the void is waiting on the correction', bb_test.dblink_is_busy('tab1')::text, '1');
COMMIT;
SELECT bb_test.eq('race: once the correction commits, the void meets a closed payment', outcome, 'BB006')
  FROM bb_test.dblink_get_result('tab1') AS t(outcome text);
SELECT bb_test.dblink_disconnect('tab1');

-- Rollback: refused without a target; then restores the 010 functions and removes the shape.
CREATE TABLE bb_test.before_rollback AS SELECT id, to_jsonb(p) - 'replaces_version' AS row FROM public.booking_payments AS p;
RESET backbeat.booking_payment_correction_target;
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/booking-finance/015-rollback.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('rollback: refused without a target',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version'), '1');
SET backbeat.booking_payment_correction_target = 'development';
-- Refused when a migration after 015 replaced one of its two functions (slice 1 of
-- ARCH-20261221-booking-sale-fields will replace the guard): the later body stays installed.
CREATE TABLE bb_test.fn015 AS SELECT oid, proname::text AS name, prosrc, pg_get_functiondef(oid) AS def FROM pg_proc
  WHERE oid IN ('public.backbeat_booking_payment_history_insert()'::regprocedure, 'public.backbeat_guard_booking_payment_record()'::regprocedure);
DO $later$ BEGIN EXECUTE (SELECT replace(def, E'BEGIN\n', E'BEGIN\n  -- A later migration.\n') FROM bb_test.fn015 WHERE name = 'backbeat_guard_booking_payment_record'); END $later$;
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/booking-finance/015-rollback.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('rollback: refused over a later guard, nothing changed',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version') || ':' ||
  (SELECT string_agg((f.prosrc = o.prosrc)::text, ',' ORDER BY o.name) FROM pg_proc AS f JOIN bb_test.fn015 AS o ON o.oid = f.oid), '1:true,false');
DO $restore$ BEGIN EXECUTE (SELECT def FROM bb_test.fn015 WHERE name = 'backbeat_guard_booking_payment_record'); END $restore$;
DO $later$ BEGIN EXECUTE (SELECT replace(def, E'BEGIN\n', E'BEGIN\n  -- A later migration.\n') FROM bb_test.fn015 WHERE name = 'backbeat_booking_payment_history_insert'); END $later$;
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/booking-finance/015-rollback.sql
\o
\set ON_ERROR_STOP on
SELECT bb_test.eq('rollback: refused over a later insert check, nothing changed',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version') || ':' ||
  (SELECT string_agg((f.prosrc = o.prosrc)::text, ',' ORDER BY o.name) FROM pg_proc AS f JOIN bb_test.fn015 AS o ON o.oid = f.oid), '1:false,true');
DO $restore$ BEGIN EXECUTE (SELECT def FROM bb_test.fn015 WHERE name = 'backbeat_booking_payment_history_insert'); END $restore$;
SELECT bb_test.eq('rollback: both 015 bodies are back before the real run',
  (SELECT count(*)::text FROM pg_proc AS f JOIN bb_test.fn015 AS o ON o.oid = f.oid WHERE f.prosrc = o.prosrc), '2');
\ir ../../ops/supabase/booking-finance/015-rollback.sql
SELECT bb_test.eq('rollback: column and CHECK removed',
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public'
   AND table_name = 'booking_payments' AND column_name = 'replaces_version') || ':' ||
  (SELECT count(*)::text FROM pg_constraint WHERE conrelid = 'public.booking_payments'::regclass AND conname = 'booking_payments_replaces_version_check'), '0:0');
SELECT bb_test.eq('rollback: both functions are the 010 bodies again, byte for byte',
  (SELECT count(*)::text FROM pg_proc AS f JOIN bb_test.fn010 AS o ON o.name = f.oid::regprocedure::text WHERE f.prosrc = o.prosrc), '2');
SELECT bb_test.eq('rollback: the five staging bindings and the original bodies (SHA-256) again',
  bb_test.payment_triggers() || E'\n' || bb_test.payment_trigger_bodies(), E:'staging_triggers' || E'\n' || E:'staging_bodies');
SELECT bb_test.eq('rollback: catalog fingerprint matches staging again, no z_guard_history',
  encode(sha256(convert_to(bb_test.payment_trigger_bodies(), 'UTF8')), 'hex') || ':' ||
  (SELECT count(*)::text FROM pg_trigger WHERE tgname = 'booking_payments_z_guard_history') || ':' ||
  (SELECT count(*)::text FROM pg_proc WHERE proname = 'backbeat_guard_booking_payment_history'),
  '98b94e3a70d7e1cbb1b8968fcca583fe700819ce041a09e9a8fd0269c53b9d52:0:0');
SELECT bb_test.eq('rollback: every payment row kept (history included), only the token is gone',
  (SELECT count(*)::text FROM public.booking_payments AS p JOIN bb_test.before_rollback AS o USING (id) WHERE to_jsonb(p) = o.row)
  || ':' || (SELECT count(*)::text FROM public.booking_payments), '8:8');
SELECT bb_test.eq('rollback: grants, policy and closed function ACL unchanged',
  (SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'booking_payments' AND grantee = 'authenticated') || '|' ||
  (SELECT string_agg(polname || ':' || polcmd::text, ',') FROM pg_policy WHERE polrelid = 'public.booking_payments'::regclass) || '|' ||
  has_function_privilege('authenticated', 'public.backbeat_guard_booking_payment_record()', 'EXECUTE'),
  'INSERT,SELECT,UPDATE|booking_payment_access:*|false');
-- Final proof (Alberto, 2026-12-11): after the rollback "Mark as paid today" still works.
SELECT bb_test.eq('after rollback: new unpaid payment',
  bb_test.post('a0000000-0000-4000-8000-000000000001', '{"id":"a0000000-0000-4000-8000-00000000e001","workspace_id":"a0000000-0000-4000-8000-0000000000aa","booking_id":"a0000000-0000-4000-8000-0000000b0001","kind":"other","amount_minor":500,"currency":"EUR"}'), 'OK:1');
SELECT bb_test.eq('after rollback: Mark as paid today works',
  bb_test.run_as('a0000000-0000-4000-8000-000000000001', 'UPDATE public.booking_payments SET paid_on = ''2030-04-02'' WHERE id = ''a0000000-0000-4000-8000-00000000e001'' AND paid_on IS NULL'), 'OK:1');
SELECT bb_test.eq('after rollback: the paid date is recorded and still fixed',
  (SELECT paid_on::text FROM public.booking_payments WHERE id = 'a0000000-0000-4000-8000-00000000e001') || ':' ||
  bb_test.run_as('a0000000-0000-4000-8000-000000000001', 'UPDATE public.booking_payments SET paid_on = NULL WHERE id = ''a0000000-0000-4000-8000-00000000e001'''), '2030-04-02:BB006');
SELECT bb_test.eq('after rollback: void works',
  bb_test.run_as('a0000000-0000-4000-8000-000000000001', 'UPDATE public.booking_payments SET void_kind = ''void'', void_reason = ''x'' WHERE id = ''a0000000-0000-4000-8000-00000000d008'''), 'OK:1');
SELECT bb_test.eq('after rollback: a correction without a token is accepted again (010 behaviour)',
  bb_test.post('a0000000-0000-4000-8000-000000000001', '{"id":"a0000000-0000-4000-8000-00000000e002","workspace_id":"a0000000-0000-4000-8000-0000000000aa","booking_id":"a0000000-0000-4000-8000-0000000b0001","kind":"other","amount_minor":600,"currency":"EUR","paid_on":"2030-04-02","replaces_payment_id":"a0000000-0000-4000-8000-00000000e001"}'), 'OK:1');
\set ON_ERROR_STOP off
\o /dev/null
\ir ../../ops/supabase/booking-finance/015-rollback.sql
\o
\set ON_ERROR_STOP on

-- The cycle closes: 015 applies again on the rolled-back shape.
\ir ../../migrations/015_booking_payment_correction_version.sql
SELECT bb_test.eq('re-apply: 015 applies on the rolled-back shape and refuses a tokenless correction',
  bb_test.post('a0000000-0000-4000-8000-000000000001', '{"id":"a0000000-0000-4000-8000-00000000e003","workspace_id":"a0000000-0000-4000-8000-0000000000aa","booking_id":"a0000000-0000-4000-8000-0000000b0001","kind":"other","amount_minor":700,"currency":"EUR","replaces_payment_id":"a0000000-0000-4000-8000-00000000e002"}'), 'BB060');
\echo BOOKING_PAYMENT_CORRECTION_SQL_TESTS_PASSED
