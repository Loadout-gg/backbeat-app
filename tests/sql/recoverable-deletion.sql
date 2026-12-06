-- SQL contract test for ops/supabase/recoverable-deletion/proposal.sql (issue #49): guards,
-- eligibility, move and restore as an ordinary member, tenant isolation, protection of rows in
-- the trash, cutoff, purge, two-session races and the conservative rollback.
-- Run through tests/sql/run-local.sh recoverable-deletion on a throwaway local cluster; never hosted.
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
\if :{?with_contracts}
SET backbeat.booking_contracts_target = 'development';
\ir ../../migrations/013_booking_contracts.sql
\endif

\set ua '''a0000000-0000-4000-8000-000000000001'''
\set ub '''b0000000-0000-4000-8000-000000000001'''
\set wa '''a0000000-0000-4000-8000-0000000000aa'''
\set wb '''b0000000-0000-4000-8000-0000000000bb'''
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  (:ua, 'a@example.test', now()), (:ub, 'b@example.test', now()),
  ('c0000000-0000-4000-8000-000000000001', 'c@example.test', now());
INSERT INTO public.workspaces (id, name, created_by) VALUES (:wa, 'Workspace A', :ua), (:wb, 'Workspace B', :ub);
INSERT INTO public.workspace_members (workspace_id, user_id, role, status) VALUES
  (:wa, :ua, 'admin', 'active'), (:wb, :ub, 'admin', 'active'),
  (:wa, 'c0000000-0000-4000-8000-000000000001', 'member', 'inactive');
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a471', :wa, 'Artist A');
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a472', :wa, 'Artist with a trashed booking'),
  ('b0000000-0000-4000-8000-00000000b471', :wb, 'Artist B');
INSERT INTO public.promoters (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-0000000900f1', :wa, 'Free promoter'),
  ('a0000000-0000-4000-8000-0000000900f2', :wa, 'Promoter with booking'),
  ('a0000000-0000-4000-8000-0000000900f3', :wa, 'Promoter with event'),
  ('a0000000-0000-4000-8000-0000000900f4', :wa, 'Race promoter'),
  ('a0000000-0000-4000-8000-0000000900f5', :wa, 'Expiring promoter');
-- Bookings: b1 plain, b2 completed, b3 with event, b4 with payment, b5 with legs and stays, b6 linked to promoter f2.
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time, promoter_id) VALUES
  ('a0000000-0000-4000-8000-0000000b0001', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00', NULL),
  ('a0000000-0000-4000-8000-0000000b0002', :wa, 'a0000000-0000-4000-8000-00000000a471', '2020-05-02', '21:00', NULL),
  ('a0000000-0000-4000-8000-0000000b0003', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-03', '21:00', NULL),
  ('a0000000-0000-4000-8000-0000000b0004', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-04', '21:00', NULL),
  ('a0000000-0000-4000-8000-0000000b0005', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-05', '21:00', NULL),
  ('a0000000-0000-4000-8000-0000000b0006', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-05-06', '21:00', 'a0000000-0000-4000-8000-0000000900f2');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  ('a0000000-0000-4000-8000-0000000b0007', :wa, 'a0000000-0000-4000-8000-00000000a472', '2030-05-07', '21:00'),
  ('b0000000-0000-4000-8000-0000000b00b1', :wb, 'b0000000-0000-4000-8000-00000000b471', '2030-05-01', '21:00');
UPDATE public.bookings SET status = 'confirmed' WHERE id IN ('a0000000-0000-4000-8000-0000000b0002', 'a0000000-0000-4000-8000-0000000b0003');
UPDATE public.bookings SET status = 'completed' WHERE id = 'a0000000-0000-4000-8000-0000000b0002';
INSERT INTO public.events (id, workspace_id, title, date, status, booking_id, promoter_id) VALUES
  ('a0000000-0000-4000-8000-0000000e0001', :wa, 'Standalone', '2030-06-01', 'in_progress', NULL, NULL),
  ('a0000000-0000-4000-8000-0000000e0002', :wa, 'From booking', '2030-05-03', 'confirmed', 'a0000000-0000-4000-8000-0000000b0003', NULL),
  ('a0000000-0000-4000-8000-0000000e0003', :wa, 'With promoter', '2030-06-03', 'in_progress', NULL, 'a0000000-0000-4000-8000-0000000900f3'),
  ('a0000000-0000-4000-8000-0000000e0004', :wa, 'Deadline', '2030-06-04', 'in_progress', NULL, NULL),
  ('a0000000-0000-4000-8000-0000000e0005', :wa, 'Late move', '2030-06-05', 'in_progress', NULL, NULL);
UPDATE public.bookings SET fee_amount_minor = 100000, fee_currency = 'EUR'
  WHERE id IN ('a0000000-0000-4000-8000-0000000b0001', 'a0000000-0000-4000-8000-0000000b0004');
INSERT INTO public.booking_payments (workspace_id, booking_id, kind, amount_minor, currency) VALUES
  (:wa, 'a0000000-0000-4000-8000-0000000b0004', 'deposit', 10000, 'EUR');
INSERT INTO public.booking_stays (id, workspace_id, booking_id, name) VALUES
  ('a0000000-0000-4000-8000-0000000057a5', :wa, 'a0000000-0000-4000-8000-0000000b0005', 'Hotel');

-- Runs one statement at owner level; returns 'OK' or the SQLSTATE of the failure.
CREATE FUNCTION bb_test.apply(statement text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END
$$;
-- Evaluates one expression as an ordinary signed-in user; returns its text or the SQLSTATE.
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

CREATE TEMP TABLE policies_before AS
  SELECT string_agg(tablename || ':' || n, ',' ORDER BY tablename) AS v FROM (
    SELECT tablename, count(*) AS n FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN ('promoters', 'bookings', 'events') GROUP BY tablename) AS p;

-- G: target guards.
\set ON_ERROR_STOP off
RESET backbeat.recoverable_deletion_target;
\ir ../../ops/supabase/recoverable-deletion/proposal.sql
ROLLBACK;
SET backbeat.recoverable_deletion_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../ops/supabase/recoverable-deletion/proposal.sql
ROLLBACK;
\set ON_ERROR_STOP on
SELECT bb_test.eq('G1 refused runs created nothing', (to_regclass('public.recoverable_deletion_log') IS NULL)::text, 'true');
\ir ../../ops/supabase/recoverable-deletion/preflight.sql

SET backbeat.recoverable_deletion_target = 'development';
\ir ../../ops/supabase/recoverable-deletion/proposal.sql

SELECT bb_test.eq('S1 policies on the three tables unchanged',
  (SELECT string_agg(tablename || ':' || n, ',' ORDER BY tablename) FROM (
     SELECT tablename, count(*) AS n FROM pg_policies
     WHERE schemaname = 'public' AND tablename IN ('promoters', 'bookings', 'events') GROUP BY tablename) AS p),
  (SELECT v FROM policies_before));
SELECT bb_test.eq('S2 existing rows are operational', (SELECT count(*)::text FROM public.bookings WHERE trashed_at IS NOT NULL OR trash_generation <> 0), '0');

-- A: access. Hard delete is gone; entry points check membership; purge is not callable.
SELECT bb_test.eq('A1 member cannot hard-delete a promoter', bb_test.run_as(:ua, $$DELETE FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1'$$), '42501');
SELECT bb_test.eq('A2 member cannot hard-delete a booking', bb_test.run_as(:ua, $$DELETE FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0001'$$), '42501');
SELECT bb_test.eq('A3 member cannot hard-delete an event', bb_test.run_as(:ua, $$DELETE FROM public.events WHERE id = 'a0000000-0000-4000-8000-0000000e0001'$$), '42501');
SELECT bb_test.eq('A4 member cannot call the purge', bb_test.call_as(:ua, $$(SELECT count(*) FROM public.backbeat_trash_purge(10))$$), '42501');
SELECT bb_test.eq('A5 other workspace member gets not found', bb_test.call_as(:ub, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'BB030');
SELECT bb_test.eq('A6 inactive member gets not found', bb_test.call_as('c0000000-0000-4000-8000-000000000001', $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'BB030');
SELECT bb_test.eq('A7 own workspace id with a foreign record id is not found', bb_test.call_as(:ub, $$public.backbeat_trash_move('b0000000-0000-4000-8000-0000000000bb', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'BB030');
SELECT bb_test.eq('A8 unknown kind is not found', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'artist', 'a0000000-0000-4000-8000-00000000a471')$$), 'BB030');
SELECT bb_test.eq('A9 member cannot write retention columns directly', bb_test.run_as(:ua, $$UPDATE public.promoters SET trashed_at = now(), restore_until = now() + interval '1 day' WHERE id = 'a0000000-0000-4000-8000-0000000900f1'$$), 'BB031');
SELECT bb_test.eq('A10 member cannot insert a row already in the trash', bb_test.run_as(:ua, $$INSERT INTO public.promoters (workspace_id, name, trashed_at, restore_until) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'x', now(), now() + interval '1 day')$$), 'BB031');
SELECT bb_test.eq('A11 ordinary member writes still work', bb_test.run_as(:ua, $$UPDATE public.promoters SET notes = 'ok' WHERE id = 'a0000000-0000-4000-8000-0000000900f1'$$), 'OK:1');

-- E: eligibility.
SELECT bb_test.eq('E1 promoter with a booking is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f2')$$), 'blocked_linked');
SELECT bb_test.eq('E2 promoter with an event is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f3')$$), 'blocked_linked');
SELECT bb_test.eq('E3 completed booking is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0002')$$), 'blocked_completed');
SELECT bb_test.eq('E4 booking with an event is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0003')$$), 'blocked_event');
SELECT bb_test.eq('E5 booking with a payment is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0004')$$), 'blocked_payments');
SELECT bb_test.eq('E6 event created from a booking is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0002')$$), 'blocked_from_booking');
SELECT bb_test.eq('E7 blocked rows stay operational', (SELECT count(*)::text FROM public.bookings WHERE trashed_at IS NOT NULL), '0');

-- M: move.
SELECT bb_test.eq('M1 free promoter moves to the trash', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'trashed');
SELECT bb_test.eq('M2 cutoff is exactly 720 hours after the move, actor recorded',
  (SELECT extract(epoch FROM (restore_until - trashed_at))::bigint::text || '|' || trashed_by::text || '|' || trash_generation FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1'),
  '2592000|a0000000-0000-4000-8000-000000000001|1');
SELECT bb_test.eq('M3 a repeat changes nothing', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'already_trashed');
SELECT bb_test.eq('M4 the repeat kept generation and wrote no second log row',
  (SELECT trash_generation::text FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1') || '/' ||
  (SELECT count(*)::text FROM public.recoverable_deletion_log WHERE record_id = 'a0000000-0000-4000-8000-0000000900f1'), '1/1');
SELECT bb_test.eq('M5 plain booking moves to the trash', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0001')$$), 'trashed');
SELECT bb_test.eq('M6 booking with legs or stays moves too, children kept', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0005')$$) || '/' ||
  (SELECT count(*)::text FROM public.booking_stays WHERE booking_id = 'a0000000-0000-4000-8000-0000000b0005'), 'trashed/1');
SELECT bb_test.eq('M7 standalone event moves to the trash', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0001')$$), 'trashed');
SELECT bb_test.eq('M8 commercial status is untouched', (SELECT status FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0001'), 'in_progress');
SELECT bb_test.eq('M9 the row keeps its id and stays readable by its workspace',
  bb_test.call_as(:ua, $$(SELECT count(*) FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1' AND trashed_at IS NOT NULL)$$), '1');
SELECT bb_test.eq('M10 other workspace reads neither the row nor the log',
  bb_test.call_as(:ub, $$(SELECT count(*) FROM public.promoters)$$) || '/' || bb_test.call_as(:ub, $$(SELECT count(*) FROM public.recoverable_deletion_log)$$), '0/0');
SELECT bb_test.eq('M11 member reads the log of its workspace', bb_test.call_as(:ua, $$(SELECT count(*) FROM public.recoverable_deletion_log WHERE action = 'trashed')$$), '4');
SELECT bb_test.eq('M12 member cannot write the log', bb_test.run_as(:ua, $$DELETE FROM public.recoverable_deletion_log$$), '42501');

DO $$
DECLARE started timestamptz := pg_catalog.now(); outcome text; window_start timestamptz;
BEGIN
  PERFORM pg_catalog.pg_sleep(1.2);
  outcome := bb_test.call_as('a0000000-0000-4000-8000-000000000001', $x$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0005')$x$);
  SELECT trashed_at INTO window_start FROM public.events WHERE id = 'a0000000-0000-4000-8000-0000000e0005';
  PERFORM bb_test.eq('M13 the window starts at the real move instant, not at the transaction start',
    outcome || ':' || (window_start >= started + interval '1 second')::text, 'trashed:true');
END
$$;

-- P: a row in the trash is protected.
SELECT bb_test.eq('P1 member cannot edit a promoter in the trash', bb_test.run_as(:ua, $$UPDATE public.promoters SET name = 'x' WHERE id = 'a0000000-0000-4000-8000-0000000900f1'$$), 'BB031');
SELECT bb_test.eq('P2 member cannot edit a booking in the trash', bb_test.run_as(:ua, $$UPDATE public.bookings SET notes = 'x' WHERE id = 'a0000000-0000-4000-8000-0000000b0001'$$), 'BB031');
SELECT bb_test.eq('P3 an owner-level statement cannot change a row that stays in the trash',
  bb_test.apply($$UPDATE public.bookings SET status = 'confirmed' WHERE id = 'a0000000-0000-4000-8000-0000000b0001'$$), 'BB031');
SELECT bb_test.eq('P4 a trashed promoter cannot be assigned to a booking', bb_test.run_as(:ua, $$UPDATE public.bookings SET promoter_id = 'a0000000-0000-4000-8000-0000000900f1' WHERE id = 'a0000000-0000-4000-8000-0000000b0006'$$), 'BB033');
SELECT bb_test.eq('P5 a trashed promoter cannot be assigned to a new event', bb_test.run_as(:ua, $$INSERT INTO public.events (workspace_id, title, date, promoter_id) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'x', '2030-07-01', 'a0000000-0000-4000-8000-0000000900f1')$$), 'BB033');
SELECT bb_test.eq('P6 no payment is recorded on a trashed booking',
  bb_test.apply($$INSERT INTO public.booking_payments (workspace_id, booking_id, kind, amount_minor, currency) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0001', 'deposit', 100, 'EUR')$$), 'BB033');
SELECT bb_test.eq('P7 no stay is added to a trashed booking', bb_test.run_as(:ua, $$INSERT INTO public.booking_stays (workspace_id, booking_id, name) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b0005', 'x')$$), 'BB033');
SELECT bb_test.eq('P8 no stay of a trashed booking is edited or removed',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET name = 'x' WHERE id = 'a0000000-0000-4000-8000-0000000057a5'$$) || '/' ||
  bb_test.run_as(:ua, $$DELETE FROM public.booking_stays WHERE id = 'a0000000-0000-4000-8000-0000000057a5'$$), 'BB033/BB033');
SELECT bb_test.eq('P9 no event is created from a trashed booking',
  bb_test.apply($$INSERT INTO public.events (workspace_id, title, date, status, booking_id) VALUES ('a0000000-0000-4000-8000-0000000000aa', 'x', '2030-05-01', 'confirmed', 'a0000000-0000-4000-8000-0000000b0001')$$), 'BB033');

-- K: cascades. Deleting an artist never removes a booking that is in the trash; removing the
-- whole workspace still does.
SELECT bb_test.eq('K1 booking of a second artist moves to the trash', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0007')$$), 'trashed');
SELECT bb_test.eq('K2 member cannot delete the artist of a trashed booking', bb_test.run_as(:ua, $$DELETE FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a472'$$), 'BB031');
SELECT bb_test.eq('K3 artist and trashed booking are both still there',
  (SELECT count(*)::text FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a472') ||
  (SELECT count(*)::text FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0007'), '11');

-- Neither of these artists has a booking: the event FK is the deletion path in question.
INSERT INTO public.artists (id, workspace_id, name) VALUES
  ('a0000000-0000-4000-8000-00000000a473', :wa, 'Artist of a standalone event'),
  ('b0000000-0000-4000-8000-00000000b472', :wb, 'Artist of a workspace B event');
INSERT INTO public.events (id, workspace_id, title, date, artist_id) VALUES
  ('a0000000-0000-4000-8000-0000000e0006', :wa, 'Standalone with artist', '2030-07-01', 'a0000000-0000-4000-8000-00000000a473'),
  ('b0000000-0000-4000-8000-0000000e00b1', :wb, 'Standalone in B', '2030-07-01', 'b0000000-0000-4000-8000-00000000b472');
SELECT bb_test.eq('K7 standalone event with an artist can move to trash', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0006')$$), 'trashed');
SELECT bb_test.eq('K8 deleting that artist cannot clear the trashed event link', bb_test.run_as(:ua,
  $$DELETE FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a473'$$), 'BB031');
SELECT bb_test.eq('K9 the event can be restored', bb_test.call_as(:ua,
  $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0006')$$), 'restored');
SELECT bb_test.eq('K10 restored event keeps the original artist',
  (SELECT artist_id::text FROM public.events WHERE id = 'a0000000-0000-4000-8000-0000000e0006'), 'a0000000-0000-4000-8000-00000000a473');
SELECT bb_test.eq('K11 deletion of the artist of an active standalone event still works', bb_test.run_as(:ua,
  $$DELETE FROM public.artists WHERE id = 'a0000000-0000-4000-8000-00000000a473'$$), 'OK:1');
SELECT bb_test.eq('K12 the active event remains with its artist link cleared',
  (SELECT (artist_id IS NULL)::text FROM public.events WHERE id = 'a0000000-0000-4000-8000-0000000e0006'), 'true');
SELECT bb_test.eq('K13 workspace B has a trashed event linked to an artist', bb_test.call_as(:ub,
  $$public.backbeat_trash_move('b0000000-0000-4000-8000-0000000000bb', 'event', 'b0000000-0000-4000-8000-0000000e00b1')$$), 'trashed');
SELECT bb_test.eq('K4 booking in workspace B moves to the trash', bb_test.call_as(:ub, $$public.backbeat_trash_move('b0000000-0000-4000-8000-0000000000bb', 'booking', 'b0000000-0000-4000-8000-0000000b00b1')$$), 'trashed');
SELECT bb_test.eq('K5 removing the whole workspace still cascades', bb_test.apply($$DELETE FROM public.workspaces WHERE id = 'b0000000-0000-4000-8000-0000000000bb'$$), 'OK');
SELECT bb_test.eq('K6 its trashed booking went with it', (SELECT count(*)::text FROM public.bookings WHERE workspace_id = 'b0000000-0000-4000-8000-0000000000bb'), '0');
SELECT bb_test.eq('K14 its trashed event and artist also went with it',
  (SELECT count(*)::text FROM public.events WHERE workspace_id = :wb) || '/' ||
  (SELECT count(*)::text FROM public.artists WHERE workspace_id = :wb), '0/0');

-- R: restore.
SELECT bb_test.eq('R1 other workspace cannot restore', bb_test.call_as(:ub, $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'BB030');
SELECT bb_test.eq('R2 member restores the same promoter', bb_test.call_as(:ua, $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'restored');
SELECT bb_test.eq('R3 restored row is operational with its data',
  (SELECT name || '|' || coalesce(trashed_at::text, 'NULL') || '|' || coalesce(restore_until::text, 'NULL') || '|' || trash_generation FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1'),
  'Free promoter|NULL|NULL|2');
SELECT bb_test.eq('R4 a repeat restore changes nothing', bb_test.call_as(:ua, $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'already_active');
SELECT bb_test.eq('R5 restore does not change the commercial status',
  bb_test.call_as(:ua, $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b0001')$$) || '/' ||
  (SELECT status FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0001'), 'restored/in_progress');
SELECT bb_test.eq('R6 a new move after a restore is accepted', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'trashed');
SELECT bb_test.eq('R6b and starts a new episode', (SELECT trash_generation::text FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1'), '3');
SELECT bb_test.eq('R7 restored again for the following tests', bb_test.call_as(:ua, $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), 'restored');

-- C: cutoff and purge. Backdating is test-only (replica mode skips the guards).
SELECT bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f5')$$);
SELECT bb_test.eq('C1 nothing is due before the cutoff', (SELECT string_agg(kind || ':' || purged || ':' || skipped, ',' ORDER BY kind) FROM public.backbeat_trash_purge(10)), 'booking:0:0,event:0:0,promoter:0:0');
SET session_replication_role = replica;
UPDATE public.promoters SET trashed_at = now() - interval '721 hours', restore_until = now() - interval '1 hour' WHERE id = 'a0000000-0000-4000-8000-0000000900f5';
UPDATE public.events SET trashed_at = now() - interval '721 hours', restore_until = now() - interval '1 hour' WHERE id = 'a0000000-0000-4000-8000-0000000e0001';
UPDATE public.bookings SET trashed_at = now() - interval '721 hours', restore_until = now() - interval '1 hour' WHERE id = 'a0000000-0000-4000-8000-0000000b0005';
SET session_replication_role = origin;
SELECT bb_test.eq('C2 restore is refused at or after the cutoff', bb_test.call_as(:ua, $$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f5')$$), 'BB032');
SELECT bb_test.eq('C3 the expired row is still there until the purge runs', (SELECT count(*)::text FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f5'), '1');
SELECT bb_test.eq('C4 purge removes only expired rows', (SELECT string_agg(kind || ':' || purged || ':' || skipped, ',' ORDER BY kind) FROM public.backbeat_trash_purge(10)), 'booking:1:0,event:1:0,promoter:1:0');
SELECT bb_test.eq('C5 purged rows are gone, a booking takes its own stays with it',
  (SELECT count(*)::text FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f5') ||
  (SELECT count(*)::text FROM public.events WHERE id = 'a0000000-0000-4000-8000-0000000e0001') ||
  (SELECT count(*)::text FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0005') ||
  (SELECT count(*)::text FROM public.booking_stays WHERE booking_id = 'a0000000-0000-4000-8000-0000000b0005'), '0000');
SELECT bb_test.eq('C6 the other bookings are untouched by the purge', (SELECT count(*)::text FROM public.bookings), '6');
SELECT bb_test.eq('C7 the log keeps the purge, without an actor', (SELECT count(*)::text FROM public.recoverable_deletion_log WHERE action = 'purged' AND actor_id IS NULL), '3');
SELECT bb_test.eq('C8 a second purge finds nothing', (SELECT sum(purged)::text FROM public.backbeat_trash_purge(10)), '0');
SELECT bb_test.eq('C9 purge limit is validated', bb_test.apply($$SELECT * FROM public.backbeat_trash_purge(0)$$), 'P0001');

-- The restore deadline is read from the clock after the row lock, not from the transaction start.
SELECT bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0004')$$);
DO $$
DECLARE outcome text;
BEGIN
  SET LOCAL session_replication_role = replica;
  UPDATE public.events SET restore_until = pg_catalog.now() + interval '1 second' WHERE id = 'a0000000-0000-4000-8000-0000000e0004';
  SET LOCAL session_replication_role = origin;
  PERFORM pg_catalog.pg_sleep(1.3);
  outcome := bb_test.call_as('a0000000-0000-4000-8000-000000000001', $x$public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'event', 'a0000000-0000-4000-8000-0000000e0004')$x$);
  PERFORM bb_test.eq('C10 a restore that reaches the row after the cutoff is refused even in an older transaction', outcome, 'BB032');
END
$$;

SELECT bb_test.eq('C11 the purge then removes that expired event', (SELECT string_agg(kind || ':' || purged, ',' ORDER BY kind) FROM public.backbeat_trash_purge(10)), 'booking:0,event:1,promoter:0');

-- T: two sessions. A link in flight and a move to trash never both win.
CREATE EXTENSION IF NOT EXISTS dblink SCHEMA bb_test;
SELECT bb_test.dblink_connect('race', format('host=%s port=%s dbname=%s user=%s',
  split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
SELECT bb_test.dblink_exec('race', 'BEGIN');
SELECT bb_test.dblink_exec('race', 'UPDATE public.bookings SET promoter_id = ''a0000000-0000-4000-8000-0000000900f4'' WHERE id = ''a0000000-0000-4000-8000-0000000b0001''');
DO $$
DECLARE outcome text;
BEGIN
  BEGIN
    SET LOCAL lock_timeout = '300ms';
    PERFORM set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
    outcome := public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f4');
  EXCEPTION WHEN OTHERS THEN outcome := SQLSTATE;
  END;
  PERFORM bb_test.eq('T1 moving a promoter waits for an uncommitted link to it', outcome, '55P03');
END
$$;
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('T2 after the link commits the promoter is blocked', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f4')$$), 'blocked_linked');
-- The other order: move first, uncommitted; the link waits, then is refused.
UPDATE public.bookings SET promoter_id = NULL WHERE id = 'a0000000-0000-4000-8000-0000000b0001';
BEGIN;
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
SELECT public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f4');
SELECT bb_test.dblink_exec('race', 'SET lock_timeout = ''300ms''');
SELECT bb_test.eq('T3 a link waits for an uncommitted move of its promoter',
  (bb_test.dblink_exec('race', 'UPDATE public.bookings SET promoter_id = ''a0000000-0000-4000-8000-0000000900f4'' WHERE id = ''a0000000-0000-4000-8000-0000000b0001''', false)
   || ':' || (bb_test.dblink_error_message('race') LIKE '%lock timeout%')::text), 'ERROR:true');
COMMIT;
SELECT bb_test.eq('T4 after the move commits the link is refused',
  (bb_test.dblink_exec('race', 'UPDATE public.bookings SET promoter_id = ''a0000000-0000-4000-8000-0000000900f4'' WHERE id = ''a0000000-0000-4000-8000-0000000b0001''', false)
   || ':' || (bb_test.dblink_error_message('race') LIKE '%PARENT_RECORD_IS_IN_TRASH%')::text), 'ERROR:true');
-- Restore against purge on the same expired-or-not row: the purge waits for the restore's lock.
BEGIN;
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', true);
SELECT public.backbeat_trash_restore('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f4');
SELECT bb_test.eq('T5 a purge in another session skips the row a restore holds',
  (SELECT string_agg(r, ',') FROM bb_test.dblink('race', 'SELECT kind || '':'' || purged FROM public.backbeat_trash_purge(10) ORDER BY kind') AS t(r text)),
  'booking:0,event:0,promoter:0');
COMMIT;
SELECT bb_test.eq('T6 the restored promoter is operational', (SELECT (trashed_at IS NULL)::text FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f4'), 'true');

\if :{?with_contracts}
-- D: composition with the real 013 FK, lifecycle trigger, ACL and RLS (never run hosted).
INSERT INTO public.workspace_legal_profiles (workspace_id, legal_name, contract_prefix) VALUES (:wa, 'Test Agency', 'TEST');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time) VALUES
  ('a0000000-0000-4000-8000-0000000b00c1', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-08-01', '21:00'),
  ('a0000000-0000-4000-8000-0000000b00c2', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-08-02', '21:00'),
  ('a0000000-0000-4000-8000-0000000b00c3', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-08-03', '21:00'),
  ('a0000000-0000-4000-8000-0000000b00c4', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-08-04', '21:00'),
  ('a0000000-0000-4000-8000-0000000b00c5', :wa, 'a0000000-0000-4000-8000-00000000a471', '2030-08-05', '21:00');
CREATE FUNCTION bb_test.insert_contract(actor uuid, workspace uuid, booking uuid) RETURNS text
LANGUAGE sql AS $$
  SELECT bb_test.run_as(actor, format('INSERT INTO public.contracts (workspace_id, booking_id, template_version) VALUES (%L, %L, ''test-v1'')', workspace, booking));
$$;
SELECT bb_test.eq('D1 an active member can create a contract on an active booking',
  bb_test.insert_contract(:ua, :wa, 'a0000000-0000-4000-8000-0000000b00c1'), 'OK:1');
SELECT bb_test.eq('D2 a draft contract blocks move', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c1')$$), 'blocked_contracts');
SELECT bb_test.eq('D3 ordinary contract cancellation still works', bb_test.run_as(:ua,
  $$UPDATE public.contracts SET status = 'cancelled' WHERE booking_id = 'a0000000-0000-4000-8000-0000000b00c1'$$), 'OK:1');
SELECT bb_test.eq('D4 a cancelled contract still blocks move', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c1')$$), 'blocked_contracts');
SELECT bb_test.eq('D5 linked booking stayed operational',
  (SELECT (trashed_at IS NULL AND trash_generation = 0)::text FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b00c1'), 'true');
SELECT bb_test.eq('D6 unlinked booking can still move with 013 installed', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c2')$$), 'trashed');
SELECT bb_test.eq('D7 an active member cannot attach a contract to a trashed booking',
  bb_test.insert_contract(:ua, :wa, 'a0000000-0000-4000-8000-0000000b00c2'), 'BB033');

-- Seed an inconsistent linked trash row solely to exercise the defensive purge recheck.
SET session_replication_role = replica;
UPDATE public.bookings SET trashed_at = now() - interval '721 hours', restore_until = now() - interval '1 hour'
  WHERE id = 'a0000000-0000-4000-8000-0000000b00c1';
UPDATE public.bookings SET trashed_at = now() - interval '722 hours', restore_until = now() - interval '2 hours'
  WHERE id = 'a0000000-0000-4000-8000-0000000b00c2';
SET session_replication_role = origin;
SELECT bb_test.eq('D8 purge skips the linked booking without rolling back the batch',
  (SELECT string_agg(kind || ':' || purged || ':' || skipped, ',' ORDER BY kind) FROM public.backbeat_trash_purge(10)),
  'booking:1:1,event:0:0,promoter:0:0');
SELECT bb_test.eq('D9 the linked booking and contract remain, only the unlinked booking was purged',
  (SELECT count(*)::text FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b00c1' AND trashed_at IS NOT NULL) || '/' ||
  (SELECT count(*)::text FROM public.contracts WHERE booking_id = 'a0000000-0000-4000-8000-0000000b00c1' AND status = 'cancelled') || '/' ||
  (SELECT count(*)::text FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b00c2'), '1/1/0');
SELECT bb_test.eq('D10 the batch logged only the unlinked purge',
  (SELECT string_agg(record_id::text, ',') FROM public.recoverable_deletion_log WHERE action = 'purged'
    AND record_id IN ('a0000000-0000-4000-8000-0000000b00c1', 'a0000000-0000-4000-8000-0000000b00c2')),
  'a0000000-0000-4000-8000-0000000b00c2');

-- Contract first: the move waits, then sees the committed link.
SELECT bb_test.dblink_exec('race', 'BEGIN ISOLATION LEVEL READ COMMITTED');
SELECT bb_test.eq('D11 open transaction inserted a contract', (SELECT result FROM bb_test.dblink('race',
  $$SELECT bb_test.insert_contract('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b00c3')$$) AS t(result text)), 'OK:1');
BEGIN ISOLATION LEVEL READ COMMITTED;
SET LOCAL lock_timeout = '300ms';
SELECT bb_test.eq('D12 move waits for an uncommitted contract link', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c3')$$), '55P03');
COMMIT;
SELECT bb_test.dblink_exec('race', 'COMMIT');
SELECT bb_test.eq('D13 move sees the committed link', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c3')$$), 'blocked_contracts');

-- Move first: the link waits, then sees that the parent is trashed (even though the FK still exists).
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT bb_test.eq('D14 open transaction moved the unlinked booking to trash', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c4')$$), 'trashed');
SELECT bb_test.dblink_exec('race', 'SET lock_timeout = ''300ms''');
SELECT bb_test.eq('D15 contract insert waits for an uncommitted move', (SELECT result FROM bb_test.dblink('race',
  $$SELECT bb_test.insert_contract('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b00c4')$$) AS t(result text)), '55P03');
COMMIT;
SELECT bb_test.eq('D16 after the move commits, the contract is refused',
  bb_test.insert_contract(:ua, :wa, 'a0000000-0000-4000-8000-0000000b00c4'), 'BB033');
SELECT bb_test.eq('D17 neither attempted insert left a contract',
  (SELECT count(*)::text FROM public.contracts WHERE booking_id = 'a0000000-0000-4000-8000-0000000b00c4'), '0');

BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT bb_test.eq('D18 fixed snapshot starts without a contract',
  (SELECT count(*)::text FROM public.contracts WHERE booking_id = 'a0000000-0000-4000-8000-0000000b00c5'), '0');
SELECT bb_test.eq('D19 a contract commits after the fixed snapshot', (SELECT result FROM bb_test.dblink('race',
  $$SELECT bb_test.insert_contract('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-0000000b00c5')$$) AS t(result text)), 'OK:1');
SELECT bb_test.eq('D20 a move may not decide eligibility using the stale snapshot', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c5')$$), '0A000');
ROLLBACK;
SELECT bb_test.eq('D21 a fresh transaction sees the linked booking and blocks', bb_test.call_as(:ua,
  $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'booking', 'a0000000-0000-4000-8000-0000000b00c5')$$), 'blocked_contracts');
\endif

SELECT bb_test.dblink_disconnect('race');

\ir ../../ops/supabase/recoverable-deletion/postflight.sql

-- B: conservative rollback. Rows in the trash come back; members delete directly again.
SELECT bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$);
\ir ../../ops/supabase/recoverable-deletion/rollback.sql
SELECT bb_test.eq('B1 rollback returns every trashed row to operation', (SELECT count(*)::text FROM public.promoters WHERE trashed_at IS NOT NULL), '0');
SELECT bb_test.eq('B2 rollback kept the row and its data', (SELECT name FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1'), 'Free promoter');
SELECT bb_test.eq('B3 after rollback the entry points are closed', bb_test.call_as(:ua, $$public.backbeat_trash_move('a0000000-0000-4000-8000-0000000000aa', 'promoter', 'a0000000-0000-4000-8000-0000000900f1')$$), '42501');
SELECT bb_test.eq('B4 after rollback a member deletes directly again', bb_test.run_as(:ua, $$DELETE FROM public.promoters WHERE id = 'a0000000-0000-4000-8000-0000000900f1'$$), 'OK:1');
SELECT bb_test.eq('B5 after rollback the 007 block on payments still holds',
  (bb_test.run_as(:ua, $$DELETE FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-0000000b0004'$$) IN ('23503', '23001'))::text, 'true');
\echo RECOVERABLE_DELETION_SQL_PASS
