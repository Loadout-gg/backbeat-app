-- SQL contract test for migration 018 (payment method and payee, ARCH-20261221-booking-sale-fields
-- r02 slice 1), its preflight and postflight, and the refusal of 015-rollback.sql over it.
-- Two shapes, both with 001-012, 015 and 017 and without 013 and 014 (staging):
--   run-local.sh payment-method-payee       016 absent
--   run-local.sh payment-method-payee-016   016 present
-- Throwaway local cluster only, never a hosted database. The auth schema is a stub.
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
SET backbeat.booking_payment_history_target = 'development';
\ir ../../migrations/010_booking_payment_history.sql
SET backbeat.booking_event_target = 'development';
\ir ../../migrations/008_booking_event.sql
SET backbeat.booking_travel_target = 'development';
\ir ../../migrations/009_booking_travel_stays.sql
SET backbeat.referente_target = 'development';
\ir ../../migrations/011_referente.sql
SET backbeat.booking_show_details_target = 'development';
\ir ../../migrations/012_booking_show_details.sql

\set ua '''a0000000-0000-4000-8000-000000000001'''
\set ub '''b0000000-0000-4000-8000-000000000001'''
\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
\set bk '''a0000000-0000-4000-8000-0000000b0001'''
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES (:ua, 'a@example.test', now()), (:ub, 'b@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES (:wa, 'Workspace A', :ua), (:wb, 'Workspace B', :ub);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES (:wa, :ua, 'admin', 'active'), (:wb, :ub, 'admin', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES ('a0000000-0000-4000-8000-00000000a471', :wa, 'Artist A');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time, fee_amount_minor, fee_currency, commission_type, commission_value, commission_mode) VALUES
  (:bk, :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00', 100000, 'EUR', 'fixed', 15000, 'on_top');

CREATE FUNCTION bb_test.pid(n text) RETURNS uuid LANGUAGE sql AS $$ SELECT ('a0000000-0000-4000-8000-00000000' || n)::uuid $$;
-- One request as PostgREST sends it: only the keys of the JSON body are inserted.
CREATE FUNCTION bb_test.post(n text, body jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.run_as('a0000000-0000-4000-8000-000000000001', format(
    'INSERT INTO public.booking_payments (%1$s) SELECT %1$s FROM json_populate_record(NULL::public.booking_payments, %2$L::json)',
    (SELECT string_agg(quote_ident(key), ', ') FROM jsonb_object_keys(b.full_body) AS key), b.full_body))
  FROM (SELECT jsonb_build_object('id', bb_test.pid(n), 'workspace_id', 'a0000000-0000-4000-8000-0000000000aa',
    'booking_id', 'a0000000-0000-4000-8000-0000000b0001', 'kind', 'deposit', 'amount_minor', 10000, 'currency', 'EUR') || body AS full_body) AS b
$$;
-- An ordinary member's UPDATE of one payment; `filter` is what the app adds to the WHERE.
CREATE FUNCTION bb_test.upd(n text, assignments text, filter text DEFAULT 'true') RETURNS text LANGUAGE sql AS $$
  SELECT bb_test.run_as('a0000000-0000-4000-8000-000000000001',
    format('UPDATE public.booking_payments SET %s WHERE id = %L AND %s', assignments, bb_test.pid(n), filter))
$$;
CREATE FUNCTION bb_test.version_of(n text) RETURNS text LANGUAGE sql AS $$
  SELECT to_json(updated_at) #>> '{}' FROM public.booking_payments WHERE id = bb_test.pid(n)
$$;
CREATE FUNCTION bb_test.has_columns() RETURNS text LANGUAGE sql AS $$
  SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'booking_payments' AND column_name IN ('method', 'payee')
$$;
-- run <setting> <target> <file>: the first error message, or OK.
\setenv SOCK :socket_dir
\setenv RUN 'run() { if out=$("$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres -d postgres -c "SET backbeat.$1 = ''$2''" -f "$3" 2>&1); then echo OK; else echo "$out" | sed -n "s/^.*ERROR:  *//p" | head -1; fi; }'
-- report <file> <item prefix>: result|detail of one row of a read-only report.
\setenv REPORT 'report() { "$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres -d postgres -f "$1" | grep "|$2" | cut -d"|" -f3-; }'

-- Without 015 there is nothing to extend: refused, and the preflight says so.
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: refused without 015', :'out', 'PAYMENT_METHOD_PAYEE_018_REQUIRES_015');
\set out `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-preflight.sql SUMMARY`
SELECT bb_test.eq('preflight: not ready without 015', split_part(:'out', '|', 1), 'NOT_READY');

SET backbeat.booking_payment_correction_target = 'development';
\ir ../../migrations/015_booking_payment_correction_version.sql
\if :{?with_016}
SET backbeat.event_promoter_version_target = 'development';
\ir ../../migrations/016_event_promoter_version.sql
\endif
SET backbeat.workspace_invitations_target = 'development';
\ir ../../migrations/017_workspace_invitations.sql
SELECT bb_test.eq('shape: 013 and 014 absent, 016 as asked',
  coalesce(to_regclass('public.contracts')::text, 'none') || ':' || coalesce(to_regclass('public.booking_payment_receipts')::text, 'none') || ':' ||
  (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'events' AND column_name = 'updated_at'),
\if :{?with_016}
  'none:none:1');
\else
  'none:none:0');
\endif

-- Payments recorded before 018: unpaid, paid, voided, and a corrected pair.
SELECT bb_test.eq('before: unpaid', bb_test.post('0001', '{"amount_minor":30000}'), 'OK:1');
SELECT bb_test.eq('before: paid', bb_test.post('0002', '{"amount_minor":20000,"paid_on":"2030-01-02"}'), 'OK:1');
SELECT bb_test.eq('before: to void', bb_test.post('0003', '{}') || bb_test.upd('0003', 'void_kind = ''void'', void_reason = ''cancelled'''), 'OK:1OK:1');
SELECT bb_test.eq('before: corrected', bb_test.post('0004', '{}') ||
  bb_test.post('0005', jsonb_build_object('replaces_payment_id', bb_test.pid('0004'), 'replaces_version', bb_test.version_of('0004'))), 'OK:1OK:1');
CREATE TABLE bb_test.before AS SELECT id, to_jsonb(p) AS row FROM public.booking_payments AS p;
CREATE TABLE bb_test.fn015 AS SELECT oid, proname::text AS name, prosrc, pg_get_functiondef(oid) AS def FROM pg_proc
  WHERE oid IN ('public.backbeat_booking_payment_history_insert()'::regprocedure, 'public.backbeat_guard_booking_payment_record()'::regprocedure);
CREATE FUNCTION bb_test.bindings() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(concat_ws('|', tgenabled, pg_get_triggerdef(oid)), E'\n' ORDER BY tgname) FROM pg_trigger
  WHERE tgrelid = 'public.booking_payments'::regclass AND NOT tgisinternal
$$;
CREATE TABLE bb_test.bindings_before AS SELECT bb_test.bindings() AS v;

-- Refused targets, marker and shape: each names its reason and adds nothing.
\set out `eval "$RUN"; run booking_payment_method_payee_target '' ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: no target', :'out', 'PAYMENT_METHOD_PAYEE_018_TARGET_NOT_EXPLICIT');
\set out `eval "$RUN"; run booking_payment_method_payee_target hosted:jttrznlbbjyufzyqmzzs ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: production refused', :'out', 'PAYMENT_METHOD_PAYEE_018_TARGET_NOT_EXPLICIT');
\set out `eval "$RUN"; run booking_payment_method_payee_target hosted:hupkygptbvnzrihrlcxv ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: staging target on a development marker', :'out', 'PAYMENT_METHOD_PAYEE_018_MARKER_MISMATCH');
ALTER TABLE public.runtime_environment RENAME TO runtime_environment_away;
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: no marker table (production)', :'out', 'PAYMENT_METHOD_PAYEE_018_MARKER_MISSING');
ALTER TABLE public.runtime_environment_away RENAME TO runtime_environment;
ALTER TABLE public.booking_payments DISABLE TRIGGER booking_payments_updated_at;
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: a disabled touch trigger is refused', :'out', 'PAYMENT_METHOD_PAYEE_018_REQUIRES_015');
ALTER TABLE public.booking_payments ENABLE TRIGGER booking_payments_updated_at;
DO $x$ BEGIN EXECUTE (SELECT replace(def, E'BEGIN\n', E'BEGIN\n  -- foreign\n') FROM bb_test.fn015 WHERE name = 'backbeat_booking_payment_history_insert'); END $x$;
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: a foreign insert function is refused', :'out', 'PAYMENT_METHOD_PAYEE_018_FUNCTIONS_NOT_015');
DO $x$ BEGIN EXECUTE (SELECT def FROM bb_test.fn015 WHERE name = 'backbeat_booking_payment_history_insert'); END $x$;
DO $x$ BEGIN EXECUTE (SELECT replace(def, E'BEGIN\n', E'BEGIN\n  -- foreign\n') FROM bb_test.fn015 WHERE name = 'backbeat_guard_booking_payment_record'); END $x$;
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('guard: a foreign update guard is refused', :'out', 'PAYMENT_METHOD_PAYEE_018_FUNCTIONS_NOT_015');
DO $x$ BEGIN EXECUTE (SELECT def FROM bb_test.fn015 WHERE name = 'backbeat_guard_booking_payment_record'); END $x$;
SELECT bb_test.eq('guard: refused runs added nothing', bb_test.has_columns(), '0');

-- Apply, between preflight and postflight.
\set out `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-preflight.sql SUMMARY`
SELECT bb_test.eq('preflight: ready', :'out', 'READY_FOR_018|5/5');
\set fp_before `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-preflight.sql "access fingerprint"`
\set out `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-postflight.sql SUMMARY`
SELECT bb_test.eq('postflight: fails before 018', split_part(:'out', '|', 1), 'FAILED');
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('apply: 018 applies', :'out', 'OK');
\set out `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-postflight.sql SUMMARY`
SELECT bb_test.eq('postflight: all pass', :'out', 'ALL PASS|10/10');
\set fp_after `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-postflight.sql "access fingerprint"`
SELECT bb_test.eq('postflight: same access fingerprint (RLS, grants, policies, function ACL)', :'fp_after', :'fp_before');
SELECT bb_test.eq('postflight: the fingerprint is a real value', (:'fp_after' ~ '^INFO\|[0-9a-f]{32}$')::text, 'true');
SELECT bb_test.eq('apply: existing rows untouched, both fields empty',
  (SELECT count(*)::text FROM public.booking_payments AS p JOIN bb_test.before AS o USING (id)
   WHERE to_jsonb(p) - 'method' - 'payee' = o.row AND p.method IS NULL AND p.payee IS NULL), '5');
SELECT bb_test.eq('apply: same trigger bindings', bb_test.bindings(), (SELECT v FROM bb_test.bindings_before));
SELECT bb_test.eq('apply: only the update guard changed',
  (SELECT string_agg(f.proname, ',') FROM pg_proc AS f JOIN bb_test.fn015 AS o ON o.oid = f.oid WHERE f.prosrc <> o.prosrc), 'backbeat_guard_booking_payment_record');
\set out `eval "$RUN"; run booking_payment_method_payee_target development ../../migrations/018_booking_payment_method_payee.sql`
SELECT bb_test.eq('apply: a second run is refused', :'out', 'PAYMENT_METHOD_PAYEE_018_ALREADY_PRESENT');
\set out `eval "$REPORT"; report ../../ops/supabase/booking-finance/018-preflight.sql SUMMARY`
SELECT bb_test.eq('preflight: not ready once applied', split_part(:'out', '|', 1), 'NOT_READY');

DO $test$
DECLARE
  v text;
  opened text;
BEGIN
  -- AC1: vocabulary.
  FOREACH v IN ARRAY ARRAY['bank_transfer', 'cash', 'other'] LOOP
    PERFORM bb_test.eq('ac1: method ' || v, bb_test.post('10' || substr(md5(v), 1, 2), jsonb_build_object('method', v)), 'OK:1');
  END LOOP;
  FOREACH v IN ARRAY ARRAY['artist', 'agency'] LOOP
    PERFORM bb_test.eq('ac1: payee ' || v, bb_test.post('11' || substr(md5(v), 1, 2), jsonb_build_object('payee', v)), 'OK:1');
  END LOOP;
  FOREACH v IN ARRAY ARRAY['card', '', 'Cash'] LOOP
    PERFORM bb_test.eq('ac1: method refused: ' || v, bb_test.post('1200', jsonb_build_object('method', v)), '23514');
  END LOOP;
  PERFORM bb_test.eq('ac1: payee refused: promoter', bb_test.post('1200', '{"payee":"promoter"}'), '23514');
  PERFORM bb_test.eq('ac1: both empty allowed', bb_test.post('1201', '{"method":null,"payee":null}'), 'OK:1');
  PERFORM bb_test.eq('ac1: an invalid fill is refused', bb_test.upd('1201', 'method = ''card'''), '23514');

  -- AC2: fill once, each field on its own, on an unpaid and on a paid payment.
  FOREACH v IN ARRAY ARRAY['0001', '0002'] LOOP
    opened := bb_test.version_of(v);
    PERFORM bb_test.eq('fill: method on ' || v, bb_test.upd(v, 'method = ''cash''', 'method IS NULL'), 'OK:1');
    PERFORM bb_test.eq('fill: updated_at moved', (bb_test.version_of(v) <> opened)::text, 'true');
    PERFORM bb_test.eq('fill: payee still empty, then filled',
      (SELECT coalesce(payee, 'empty') FROM public.booking_payments WHERE id = bb_test.pid(v)) || bb_test.upd(v, 'payee = ''agency''', 'payee IS NULL'), 'emptyOK:1');
    PERFORM bb_test.eq('written: method cannot change', bb_test.upd(v, 'method = ''other'''), 'BB006');
    PERFORM bb_test.eq('written: method cannot be cleared', bb_test.upd(v, 'method = NULL'), 'BB006');
    PERFORM bb_test.eq('written: payee cannot change', bb_test.upd(v, 'payee = ''artist'''), 'BB006');
    PERFORM bb_test.eq('written: payee cannot be cleared', bb_test.upd(v, 'payee = NULL'), 'BB006');
    PERFORM bb_test.eq('written: the same value is a no-op', bb_test.upd(v, 'method = ''cash'', payee = ''agency'''), 'OK:1');
    PERFORM bb_test.eq('written: the app''s fill matches no row', bb_test.upd(v, 'method = ''other''', 'method IS NULL'), 'OK:0');
    PERFORM bb_test.eq('written: values kept', (SELECT method || ':' || payee FROM public.booking_payments WHERE id = bb_test.pid(v)), 'cash:agency');
  END LOOP;
  PERFORM bb_test.eq('fill: rest of the row is still history', bb_test.upd('1201', 'method = ''cash'', amount_minor = 1'), 'BB006');
  PERFORM bb_test.eq('fill: together with the first paid date', bb_test.upd('1201', 'method = ''cash'', paid_on = ''2030-01-03'''), 'OK:1');
  PERFORM bb_test.eq('mark as paid still works with both fields written', bb_test.upd('0001', 'paid_on = ''2030-01-04''', 'paid_on IS NULL'), 'OK:1');

  -- Voided and corrected rows are final, for empty fields too.
  FOREACH v IN ARRAY ARRAY['0003', '0004'] LOOP
    PERFORM bb_test.eq('closed: empty method not filled on ' || v, bb_test.upd(v, 'method = ''cash''', 'method IS NULL'), 'BB006');
    PERFORM bb_test.eq('closed: empty payee not filled on ' || v, bb_test.upd(v, 'payee = ''artist''', 'payee IS NULL'), 'BB006');
  END LOOP;
  PERFORM bb_test.eq('voiding: method not filled in the same statement',
    bb_test.post('1300', '{}') || bb_test.upd('1300', 'void_kind = ''void'', void_reason = ''x'', method = ''cash'''), 'OK:1BB006');
  PERFORM bb_test.eq('voiding: payee not filled in the same statement', bb_test.upd('1300', 'void_kind = ''void'', void_reason = ''x'', payee = ''artist'''), 'BB006');
  PERFORM bb_test.eq('voiding: allowed with written values, which then stay',
    bb_test.upd('1300', 'method = ''cash''') || bb_test.upd('1300', 'void_kind = ''void'', void_reason = ''x''') || bb_test.upd('1300', 'method = ''other''') || bb_test.upd('1300', 'method = NULL'),
    'OK:1OK:1BB006BB006');

  -- A correction carries its own values; the original keeps its own.
  PERFORM bb_test.eq('correction: other values', bb_test.post('1400', '{"method":"cash","payee":"artist"}') ||
    bb_test.post('1401', jsonb_build_object('method', 'bank_transfer', 'payee', 'agency', 'replaces_payment_id', bb_test.pid('1400'), 'replaces_version', bb_test.version_of('1400'))), 'OK:1OK:1');
  PERFORM bb_test.eq('correction: both rows',
    (SELECT string_agg(concat_ws(':', method, payee, coalesce(void_kind, 'open')), ' ' ORDER BY id) FROM public.booking_payments WHERE id IN (bb_test.pid('1400'), bb_test.pid('1401'))),
    'cash:artist:corrected bank_transfer:agency:open');
  -- The previous app after an app-only rollback: it sends neither field.
  PERFORM bb_test.eq('app rollback: a correction without the fields is accepted',
    bb_test.post('1402', jsonb_build_object('replaces_payment_id', bb_test.pid('1401'), 'replaces_version', bb_test.version_of('1401'))), 'OK:1');
  PERFORM bb_test.eq('app rollback: it is empty and can be filled later',
    (SELECT coalesce(method, 'empty') || coalesce(payee, 'empty') FROM public.booking_payments WHERE id = bb_test.pid('1402')) || bb_test.upd('1402', 'method = ''bank_transfer'''),
    'emptyemptyOK:1');

  -- A correction opened before the fill is refused as changed elsewhere (015).
  PERFORM bb_test.eq('version: new payment', bb_test.post('1500', '{}'), 'OK:1');
  -- One DO block is one transaction and now() does not move in it: age the row first.
  SET LOCAL session_replication_role = replica;
  UPDATE public.booking_payments SET updated_at = '2030-01-01 00:00:00.123456+00' WHERE id = bb_test.pid('1500');
  SET LOCAL session_replication_role = origin;
  opened := bb_test.version_of('1500');
  PERFORM bb_test.eq('version: filled elsewhere, the open correction is a conflict', bb_test.upd('1500', 'payee = ''artist''') ||
    bb_test.post('1501', jsonb_build_object('replaces_payment_id', bb_test.pid('1500'), 'replaces_version', opened)), 'OK:1BB060');

  -- Tenant isolation is the existing policy.
  PERFORM bb_test.eq('scope: another workspace fills nothing', bb_test.run_as('b0000000-0000-4000-8000-000000000001',
    format('UPDATE public.booking_payments SET method = ''cash'' WHERE id = %L', bb_test.pid('0005'))), 'OK:0');
END
$test$;

-- AC3/AC4: the four deals of D2. Per-payee sums count current payments, paid or not, and add up to
-- all current payments; Paid does not depend on the payee.
CREATE FUNCTION bb_test.sums(only_ids uuid[]) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws(':', coalesce(sum(amount_minor) FILTER (WHERE payee = 'artist'), 0), coalesce(sum(amount_minor) FILTER (WHERE payee = 'agency'), 0),
    coalesce(sum(amount_minor) FILTER (WHERE payee IS NULL), 0), sum(amount_minor), coalesce(sum(amount_minor) FILTER (WHERE paid_on IS NOT NULL), 0))
  FROM public.booking_payments WHERE id = ANY (only_ids) AND void_kind IS NULL
$$;
SELECT bb_test.eq('totals: setup', string_agg(bb_test.post(n, body::jsonb), ''), repeat('OK:1', 7)) FROM (VALUES
  ('2001', '{"amount_minor":115000,"payee":"agency"}'),
  ('2002', '{"amount_minor":100000,"payee":"artist","paid_on":"2030-02-01","method":"cash"}'), ('2003', '{"amount_minor":15000,"payee":"agency"}'),
  ('2004', '{"amount_minor":100000,"payee":"agency"}'),
  ('2005', '{"amount_minor":85000,"payee":"artist"}'), ('2006', '{"amount_minor":15000,"payee":"agency"}'), ('2007', '{"amount_minor":500}')) AS deal(n, body);
SELECT bb_test.eq('totals: on top, agency collects all', bb_test.sums(ARRAY[bb_test.pid('2001')]), '0:115000:0:115000:0');
SELECT bb_test.eq('totals: on top, each its share, one paid', bb_test.sums(ARRAY[bb_test.pid('2002'), bb_test.pid('2003')]), '100000:15000:0:115000:100000');
SELECT bb_test.eq('totals: included, agency collects all', bb_test.sums(ARRAY[bb_test.pid('2004')]), '0:100000:0:100000:0');
SELECT bb_test.eq('totals: included, each its share, plus one without payee', bb_test.sums(ARRAY[bb_test.pid('2005'), bb_test.pid('2006'), bb_test.pid('2007')]), '85000:15000:500:100500:0');

-- Two sessions on one row: the second writer waits on the row lock and is judged on the committed row.
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA bb_test;
SELECT bb_test.dblink_connect('tab1', format('host=%s port=%s dbname=%s user=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
-- race(label, first statement here, second statement in the other session, expected outcome of the second).
SELECT bb_test.eq('race: setup', string_agg(bb_test.post(n, '{}'), ''), repeat('OK:1', 4)) FROM unnest(ARRAY['3001', '3002', '3003', '3004']) AS n;
CREATE PROCEDURE bb_test.race(label text, first text, second text, expected text) LANGUAGE plpgsql AS $$
DECLARE outcome text; waited boolean := false;
BEGIN
  EXECUTE 'SELECT ' || first INTO outcome;
  PERFORM bb_test.eq(label || ': first write, not yet committed', outcome, 'OK:1');
  PERFORM bb_test.dblink_send_query('tab1', 'SELECT ' || second);
  -- Until the other backend is seen waiting on a lock (5 s at most), so the order is proven.
  FOR i IN 1..100 LOOP
    PERFORM pg_stat_clear_snapshot();
    waited := EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock');
    EXIT WHEN waited;
    PERFORM pg_sleep(0.05);
  END LOOP;
  PERFORM bb_test.eq(label || ': the second waits', waited::text, 'true');
  COMMIT;
  SELECT r.o INTO outcome FROM bb_test.dblink_get_result('tab1') AS r(o text);
  PERFORM bb_test.eq(label || ': outcome of the second', outcome, expected);
  PERFORM * FROM bb_test.dblink_get_result('tab1') AS r(o text);
END
$$;
CALL bb_test.race('two different fills', $$bb_test.upd('3001', 'method = ''cash''', 'method IS NULL')$$, $$bb_test.upd('3001', 'method = ''other''', 'method IS NULL')$$, 'OK:0');
SELECT bb_test.eq('two different fills: the first value stays', (SELECT method FROM public.booking_payments WHERE id = bb_test.pid('3001')), 'cash');
CALL bb_test.race('method and payee together', $$bb_test.upd('3002', 'method = ''cash''', 'method IS NULL')$$, $$bb_test.upd('3002', 'payee = ''artist''', 'payee IS NULL')$$, 'OK:1');
SELECT bb_test.eq('method and payee together: both kept', (SELECT method || ':' || payee FROM public.booking_payments WHERE id = bb_test.pid('3002')), 'cash:artist');
CALL bb_test.race('void, then fill', $$bb_test.upd('3003', 'void_kind = ''void'', void_reason = ''x''')$$, $$bb_test.upd('3003', 'method = ''cash''', 'method IS NULL')$$, 'BB006');
SELECT bb_test.version_of('3004') AS opened \gset
SELECT format($$bb_test.post('3005', '{"replaces_payment_id":"%s","replaces_version":"%s"}')$$, bb_test.pid('3004'), :'opened') AS correction \gset
CALL bb_test.race('fill, then a correction opened before it', $$bb_test.upd('3004', 'payee = ''agency''', 'payee IS NULL')$$, :'correction', 'BB060');
SELECT bb_test.eq('fill, then a correction opened before it: nothing written, still current',
  (SELECT count(*)::text FROM public.booking_payments WHERE id = bb_test.pid('3005')) || ':' ||
  (SELECT payee || ':' || coalesce(void_kind, 'open') FROM public.booking_payments WHERE id = bb_test.pid('3004')), '0:agency:open');
SELECT bb_test.dblink_disconnect('tab1');

-- App-only rollback: the 015 rollback refuses over this guard and changes nothing.
\set out `eval "$RUN"; run booking_payment_correction_target development ../../ops/supabase/booking-finance/015-rollback.sql`
SELECT bb_test.eq('015-rollback: refused over 018', :'out', 'PAYMENT_CORRECTION_015_FUNCTIONS_NOT_015');
SELECT bb_test.eq('015-rollback: the write rule still holds', bb_test.has_columns() || ':' || bb_test.upd('3001', 'method = ''other'''), '2:BB006');
\echo PAYMENT_METHOD_PAYEE_SQL_TESTS_PASSED
