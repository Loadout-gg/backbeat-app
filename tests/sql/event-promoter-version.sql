-- SQL contract test for migration 016 (events.updated_at and promoters.updated_at, EVENT-01 and
-- PROMOTER-01), its verify and its rollback: refused target and marker before any lock (a second
-- session holds conflicting locks), refusal on partial state, verify 11 of 11, the app's save
-- (UPDATE filtered on the token) as an ordinary member, the 008 cascade and the ON DELETE SET NULL
-- writers, the rollback, and the whole cycle again with 017 present.
-- Each file runs in its own psql session with ON_ERROR_STOP, as the operator runs it.
-- Run through tests/sql/run-local.sh event-promoter-version on a throwaway local cluster; never hosted.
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
SET backbeat.booking_payment_correction_target = 'development';
\ir ../../migrations/015_booking_payment_correction_version.sql

\set ua '''a0000000-0000-4000-8000-000000000001'''
\set ub '''b0000000-0000-4000-8000-000000000001'''
\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
\set art '''a0000000-0000-4000-8000-00000000a471'''
\set bk '''a0000000-0000-4000-8000-00000000b001'''
\set pr '''a0000000-0000-4000-8000-00000000c001'''
\set ev '''a0000000-0000-4000-8000-00000000e001'''
\set evb '''a0000000-0000-4000-8000-00000000e002'''
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  (:ua, 'a@example.test', now()), (:ub, 'b@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES (:wa, 'Workspace A', :ua), (:wb, 'Workspace B', :ub);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (:wa, :ua, 'admin', 'active'), (:wb, :ub, 'admin', 'active');
INSERT INTO public.artists (id, workspace_id, name) VALUES (:art, :wa, 'Artist A');
INSERT INTO public.promoters (id, workspace_id, name, phone) VALUES (:pr, :wa, 'Marta', '+39 1');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  (:bk, :wa, :art, '2030-05-01', '21:00');
UPDATE public.bookings SET status = 'confirmed' WHERE id = :bk;
INSERT INTO public.events (id, workspace_id, title, date, status, promoter_id, booking_id) VALUES
  (:ev, :wa, 'Standalone', '2030-05-01', 'confirmed', :pr, NULL),
  (:evb, :wa, 'From booking', '2030-05-01', 'confirmed', NULL, :bk);

-- run <target> <file>: the first error message, or OK plus the first line of any result.
\setenv SOCK :socket_dir
\setenv RUN 'run() { if out=$("$PG_BIN/psql" -X -q -At -v ON_ERROR_STOP=1 -h "$SOCK" -U postgres -d postgres -c "SET backbeat.event_promoter_version_target = ''$1''" -f "$2" 2>&1); then echo "OK $(echo "$out" | head -1 | cut -d, -f1)"; else echo "$out" | sed -n "s/^.*ERROR:  *//p" | head -1; fi; }'
\set up ../../migrations/016_event_promoter_version.sql
\set down ../../ops/supabase/event-promoter-version/rollback.sql
\set check ../../ops/supabase/event-promoter-version/verify.sql
\set staging hosted:hupkygptbvnzrihrlcxv

-- Shape of the two tables: columns, triggers, indexes, constraints, statistics, grants, policies, RLS.
CREATE FUNCTION bb_test.shape() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(item, E'\n' ORDER BY item) FROM (
    SELECT concat_ws('|', 'col', table_name, column_name, data_type, is_nullable, column_default) AS item FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('events', 'promoters')
    UNION ALL SELECT concat_ws('|', 'trg', tgenabled, pg_get_triggerdef(oid)) FROM pg_trigger
      WHERE NOT tgisinternal AND tgrelid IN ('public.events'::regclass, 'public.promoters'::regclass)
    UNION ALL SELECT 'idx|' || indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('events', 'promoters')
    UNION ALL SELECT concat_ws('|', 'con', conrelid::regclass, conname, pg_get_constraintdef(oid)) FROM pg_constraint
      WHERE conrelid IN ('public.events'::regclass, 'public.promoters'::regclass)
    UNION ALL SELECT concat_ws('|', 'acl', table_name, grantee, privilege_type) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name IN ('events', 'promoters')
    UNION ALL SELECT concat_ws('|', 'pol', tablename, policyname, cmd, roles::text, qual, with_check) FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('events', 'promoters')
    UNION ALL SELECT concat_ws('|', 'rls', relname, relrowsecurity) FROM pg_class
      WHERE oid IN ('public.events'::regclass, 'public.promoters'::regclass)
    UNION ALL SELECT concat_ws('|', 'fn', md5(prosrc), proacl::text) FROM pg_proc WHERE proname = 'backbeat_touch_updated_at'
  ) AS s
$$;
CREATE FUNCTION bb_test.data() RETURNS text LANGUAGE sql AS $$
  SELECT (SELECT string_agg((to_jsonb(e) - 'updated_at')::text, E'\n' ORDER BY id) FROM public.events AS e) || E'\n' ||
         (SELECT string_agg((to_jsonb(p) - 'updated_at')::text, E'\n' ORDER BY id) FROM public.promoters AS p)
$$;
-- The token as PostgREST returns it: JSON text with offset and microseconds.
CREATE FUNCTION bb_test.token(tbl regclass, row_id uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN EXECUTE format('SELECT to_json(updated_at) #>> ''{}'' FROM %s WHERE id = $1', tbl) INTO t USING row_id; RETURN t; END
$$;
CREATE TABLE bb_test.before AS SELECT bb_test.shape() AS shape, bb_test.data() AS data;
GRANT USAGE ON SCHEMA bb_test TO authenticated;

-- 1. A second session holds conflicting locks on both tables. A wrong target, a wrong marker and a
-- missing marker are refused with their own error, so no lock was waited for; the right target is
-- the control: it does wait, and stops at lock_timeout.
CREATE EXTENSION dblink SCHEMA bb_test;
SELECT bb_test.dblink_connect('holder', format('host=%s port=%s dbname=%s user=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
SELECT bb_test.dblink_exec('holder', 'BEGIN');
SELECT bb_test.dblink_exec('holder', 'LOCK TABLE public.promoters, public.events IN ACCESS EXCLUSIVE MODE');
\set r1 `eval "$RUN"; for f in :up :down :check; do run "" $f; run hosted:jttrznlbbjyufzyqmzzs $f; done | sort | uniq -c | sed "s/^ *//"`
SELECT bb_test.eq('locked: no target and the production ref are refused by all three files, before any lock', :'r1', '6 EVENT_PROMOTER_VERSION_TARGET_NOT_EXPLICIT');
\set r1 `eval "$RUN"; for f in :up :down :check; do run :staging $f; done | sort | uniq -c | sed "s/^ *//"`
SELECT bb_test.eq('locked: the staging target on a development marker is refused by all three files, before any lock', :'r1', '3 EVENT_PROMOTER_VERSION_MARKER_MISMATCH');
-- Verify (as in r04) has no message of its own for a missing marker table: PostgreSQL's 42P01 stops it.
ALTER TABLE public.runtime_environment RENAME TO runtime_environment_away;
\set r1 `eval "$RUN"; for f in :up :down :check; do run :staging $f; done`
SELECT bb_test.eq('locked: no marker table (production) is refused by all three files, before any lock', :'r1',
  E'EVENT_PROMOTER_VERSION_MARKER_MISSING\nEVENT_PROMOTER_VERSION_MARKER_MISSING\nrelation "public.runtime_environment" does not exist');
ALTER TABLE public.runtime_environment_away RENAME TO runtime_environment;
\set r1 `eval "$RUN"; for f in :up :down :check; do run development $f & done | sort | uniq -c | sed "s/^ *//"; wait`
SELECT bb_test.eq('locked, control: the right target reaches the locks and stops at lock_timeout', :'r1', '3 canceling statement due to lock timeout');
SELECT bb_test.dblink_exec('holder', 'ROLLBACK');
SELECT bb_test.eq('refused runs change nothing', bb_test.shape(), shape) FROM bb_test.before;

-- 2. Partial state: the migration refuses it and leaves it as it was.
ALTER TABLE public.promoters ADD COLUMN updated_at timestamptz;
\set r1 `eval "$RUN"; run development :up; run development :down; run development :check`
SELECT bb_test.eq('partial (one column): migration, rollback and verify refuse', :'r1',
  E'EVENT_PROMOTER_VERSION_ALREADY_PRESENT\nEVENT_PROMOTER_VERSION_COLUMN_SHAPE_MISMATCH: promoters\nEVENT_PROMOTER_VERSION_VERIFY_FAILED: shape: promoters_updated_at / events_updated_at missing or different');
ALTER TABLE public.promoters DROP COLUMN updated_at;
CREATE TRIGGER events_updated_at BEFORE UPDATE ON public.events FOR EACH ROW WHEN (false) EXECUTE FUNCTION public.backbeat_touch_updated_at();
\set r1 `eval "$RUN"; run development :up`
SELECT bb_test.eq('partial (one trigger): migration refuses', :'r1', 'EVENT_PROMOTER_VERSION_ALREADY_PRESENT');
DROP TRIGGER events_updated_at ON public.events;
SELECT pg_get_functiondef('public.backbeat_touch_updated_at()'::regprocedure) AS touch_def \gset
CREATE OR REPLACE FUNCTION public.backbeat_touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$ BEGIN RETURN NEW; END $$;
\set r1 `eval "$RUN"; run development :up`
SELECT bb_test.eq('a touch function that is not the 001 body: migration refuses', :'r1', 'EVENT_PROMOTER_VERSION_TOUCH_FUNCTION_NOT_001');
:touch_def;
SELECT bb_test.eq('refused partial states change nothing', bb_test.shape(), shape) FROM bb_test.before;

-- 3. Apply without 017, verify, use.
\set r1 `eval "$RUN"; run development :up; run development :up; run development :check`
SELECT bb_test.eq('without 017: applies once, a second run is refused, verify ALL PASS 11 of 11', :'r1',
  E'OK \nEVENT_PROMOTER_VERSION_ALREADY_PRESENT\nOK 0|SUMMARY|ALL PASS|pass=11 of 11');
SELECT bb_test.eq('only the two columns and the two triggers are added; grants, policies, RLS and function unchanged',
  (SELECT string_agg(line, E'\n' ORDER BY line) FROM regexp_split_to_table(bb_test.shape(), E'\n') AS line
   WHERE line <> ALL (SELECT regexp_split_to_table(shape, E'\n') FROM bb_test.before))
  || E'\nlost:' || (SELECT count(*) FROM bb_test.before, regexp_split_to_table(shape, E'\n') AS line
   WHERE line <> ALL (regexp_split_to_array(bb_test.shape(), E'\n'))),
  E'col|events|updated_at|timestamp with time zone|NO|now()\ncol|promoters|updated_at|timestamp with time zone|NO|now()\n'
  || E'trg|O|CREATE TRIGGER events_updated_at BEFORE INSERT OR UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION backbeat_touch_updated_at()\n'
  || E'trg|O|CREATE TRIGGER promoters_updated_at BEFORE INSERT OR UPDATE ON public.promoters FOR EACH ROW EXECUTE FUNCTION backbeat_touch_updated_at()\nlost:0');
SELECT bb_test.eq('rows unchanged by apply and verify', bb_test.data(), data) FROM bb_test.before;

-- EVENT-01: tab 1 opened the event; tab 2 reschedules it and cancels it.
SELECT bb_test.token('public.events', :ev) AS opened \gset
SELECT bb_test.eq('EVENT-01: tab 2 saves with the current token',
  bb_test.run_as(:ua, format('UPDATE public.events SET date = ''2030-06-01'', status = ''cancelled'' WHERE id = %L AND updated_at = %L', :ev, :'opened')), 'OK:1');
SELECT bb_test.eq('EVENT-01: the stale title save writes nothing',
  bb_test.run_as(:ua, format('UPDATE public.events SET title = ''Renamed'', date = ''2030-05-01'', status = ''confirmed'' WHERE id = %L AND updated_at = %L', :ev, :'opened')), 'OK:0');
SELECT bb_test.eq('EVENT-01: the new date and the cancellation stay', title || '|' || date || '|' || status, 'Standalone|2030-06-01|cancelled') FROM public.events WHERE id = :ev;
SELECT bb_test.token('public.events', :ev) AS current \gset
SELECT bb_test.eq('EVENT-01: with the current token the save writes',
  bb_test.run_as(:ua, format('UPDATE public.events SET title = ''Renamed'' WHERE id = %L AND updated_at = %L', :ev, :'current')), 'OK:1');
-- PROMOTER-01.
SELECT bb_test.token('public.promoters', :pr) AS opened \gset
SELECT bb_test.eq('PROMOTER-01: tab 2 changes the phone',
  bb_test.run_as(:ua, format('UPDATE public.promoters SET phone = ''+39 2'' WHERE id = %L AND updated_at = %L', :pr, :'opened')), 'OK:1');
SELECT bb_test.eq('PROMOTER-01: the stale name save writes nothing',
  bb_test.run_as(:ua, format('UPDATE public.promoters SET name = ''M.'', phone = ''+39 1'' WHERE id = %L AND updated_at = %L', :pr, :'opened')), 'OK:0');
SELECT bb_test.eq('PROMOTER-01: the new phone stays', name || '|' || phone, 'Marta|+39 2') FROM public.promoters WHERE id = :pr;
-- Isolation, and a member cannot choose the token.
SELECT bb_test.eq('another workspace cannot write even with the current token',
  bb_test.run_as(:ub, format('UPDATE public.events SET title = ''x'' WHERE id = %L AND updated_at = %L', :ev, bb_test.token('public.events', :ev))), 'OK:0');
SELECT bb_test.eq('a member insert that sends infinity', bb_test.run_as(:ua,
  format('INSERT INTO public.promoters (workspace_id, name, updated_at) VALUES (%L, ''Chosen token'', ''infinity'')', :wa)), 'OK:1');
SELECT bb_test.eq('stores a finite token instead', isfinite(updated_at)::text, 'true') FROM public.promoters WHERE name = 'Chosen token';
-- Other writers of the rows move the token too.
SELECT bb_test.token('public.events', :evb) AS opened \gset
SELECT bb_test.eq('cancelling the booking', bb_test.run_as(:ua, format('UPDATE public.bookings SET status = ''cancelled'' WHERE id = %L', :bk)), 'OK:1');
SELECT bb_test.eq('the 008 cascade cancels the event and moves its token',
  status || '|' || (bb_test.token('public.events', :evb) <> :'opened'), 'cancelled|true') FROM public.events WHERE id = :evb;
SELECT bb_test.token('public.events', :ev) AS opened \gset
SELECT bb_test.eq('deleting the promoter', bb_test.run_as(:ua, format('DELETE FROM public.promoters WHERE id = %L', :pr)), 'OK:1');
SELECT bb_test.eq('ON DELETE SET NULL clears the link and moves the event token',
  coalesce(promoter_id::text, 'none') || '|' || (bb_test.token('public.events', :ev) <> :'opened'), 'none|true') FROM public.events WHERE id = :ev;

-- Verify detects an UPDATE that keeps the old token.
CREATE OR REPLACE FUNCTION public.backbeat_touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = ''
  AS $$ BEGIN IF TG_OP = 'INSERT' THEN NEW.updated_at = pg_catalog.now(); END IF; RETURN NEW; END $$;
\set r1 `eval "$RUN"; run development :check | cut -d"(" -f1`
SELECT bb_test.eq('verify fails when UPDATE keeps the token', :'r1', 'EVENT_PROMOTER_VERSION_VERIFY_FAILED: promoters: update replaces the token ');
:touch_def;

-- 4. Rollback: refused on any other shape, then exact.
CREATE TABLE bb_test.used AS SELECT bb_test.shape() AS shape, bb_test.data() AS data;
CREATE INDEX bb_extra ON public.events (updated_at);
\set r1 `eval "$RUN"; run development :down`
DROP INDEX public.bb_extra;
SELECT bb_test.eq('rollback refuses an index on the column', :'r1', 'EVENT_PROMOTER_VERSION_COLUMN_HAS_DEPENDENTS: events');
ALTER TABLE public.promoters ADD COLUMN bb_extra timestamptz GENERATED ALWAYS AS (updated_at) STORED;
\set r1 `eval "$RUN"; run development :down`
ALTER TABLE public.promoters DROP COLUMN bb_extra;
SELECT bb_test.eq('rollback refuses a generated column on it', :'r1', 'EVENT_PROMOTER_VERSION_COLUMN_HAS_DEPENDENTS: promoters');
ALTER TABLE public.events DISABLE TRIGGER events_updated_at;
\set r1 `eval "$RUN"; run development :down`
ALTER TABLE public.events ENABLE TRIGGER events_updated_at;
SELECT bb_test.eq('rollback refuses a disabled trigger', :'r1', 'EVENT_PROMOTER_VERSION_TRIGGER_SHAPE_MISMATCH: events');
SELECT bb_test.eq('refused rollbacks change nothing', bb_test.shape() || bb_test.data(), shape || data) FROM bb_test.used;
\set r1 `eval "$RUN"; run development :down; run development :down`
SELECT bb_test.eq('rollback applies once', :'r1', E'OK \nEVENT_PROMOTER_VERSION_COLUMN_SHAPE_MISMATCH: promoters');
SELECT bb_test.eq('after the rollback the shape is the one before 016', bb_test.shape(), shape) FROM bb_test.before;
SELECT bb_test.eq('every row and edit is kept, only the tokens are gone', bb_test.data(), data) FROM bb_test.used;
SELECT bb_test.eq('rows can be written after the rollback', bb_test.run_as(:ua, format('UPDATE public.events SET title = ''After'' WHERE id = %L', :ev)), 'OK:1');

-- 5. The same with 017 present (the staging order: 017 first, then 016).
SET backbeat.workspace_invitations_target = 'development';
\ir ../../migrations/017_workspace_invitations.sql
CREATE TABLE bb_test.with017 AS SELECT bb_test.shape() AS shape, bb_test.data() AS data,
  (SELECT md5(string_agg(oid::regprocedure::text || prosrc || coalesce(proacl::text, ''), '' ORDER BY oid)) FROM pg_proc WHERE pronamespace = 'public'::regnamespace) AS functions;
\set r1 `eval "$RUN"; run development :up; run development :check; run development :down; run development :up; run development :check`
SELECT bb_test.eq('with 017: apply, verify 11 of 11, rollback, apply, verify 11 of 11', :'r1',
  E'OK \nOK 0|SUMMARY|ALL PASS|pass=11 of 11\nOK \nOK \nOK 0|SUMMARY|ALL PASS|pass=11 of 11');
\set r1 `eval "$RUN"; run development :down`
SELECT bb_test.eq('with 017: the rollback restores the shape; rows and every function unchanged',
  :'r1' || bb_test.shape() || bb_test.data() || (SELECT md5(string_agg(oid::regprocedure::text || prosrc || coalesce(proacl::text, ''), '' ORDER BY oid)) FROM pg_proc WHERE pronamespace = 'public'::regnamespace),
  'OK ' || shape || data || functions) FROM bb_test.with017;
SELECT bb_test.dblink_disconnect('holder');
\echo event-promoter-version: ALL PASS
