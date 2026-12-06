-- SQL contract test for migration 012: guards, additive nullable columns, CHECKs, the stay
-- column grant, tenant isolation unchanged, and the non-destructive rollback.
-- Run through tests/sql/run-local.sh booking-show-details on a throwaway local cluster; never hosted.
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
  ('a0000000-0000-4000-8000-00000000a471', 'a0000000-0000-4000-8000-0000000000aa', 'Artist A');
INSERT INTO public.bookings (id, workspace_id, artist_id, date, start_time, venue_name) VALUES
  ('a0000000-0000-4000-8000-00000000b00a', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000a471', '2030-05-01', '21:00', 'Old Hall');
INSERT INTO public.booking_stays (id, workspace_id, booking_id, name) VALUES
  ('a0000000-0000-4000-8000-0000000057a1', 'a0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-00000000b00a', 'Hotel A');
\set ua '''a0000000-0000-4000-8000-000000000001'''
\set ub '''b0000000-0000-4000-8000-000000000001'''

CREATE FUNCTION bb_test.expect(label text, actual text, expected text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL %: got %, expected %', label, actual, expected;
  END IF;
  RAISE NOTICE 'PASS %', label;
END
$$;
CREATE FUNCTION bb_test.apply_error(statement text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
  RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END
$$;

-- Counts before, to prove policies are unchanged.
CREATE TEMP TABLE policies_before AS
  SELECT tablename, count(*) AS n FROM pg_policies
  WHERE schemaname = 'public' AND tablename IN ('bookings', 'booking_stays', 'artists') GROUP BY tablename;

-- G1: no target, wrong target and production-like target are refused.
RESET backbeat.booking_show_details_target;
\set ON_ERROR_STOP off
\ir ../../migrations/012_booking_show_details.sql
ROLLBACK;
SET backbeat.booking_show_details_target = 'hosted:hupkygptbvnzrihrlcxv';
\ir ../../migrations/012_booking_show_details.sql
ROLLBACK;
\set ON_ERROR_STOP on
SELECT bb_test.expect('G1 refused runs added no column',
  (SELECT count(*)::text FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'booking_stays' AND column_name = 'room_credit'), '0');

-- Apply.
SET backbeat.booking_show_details_target = 'development';
\ir ../../migrations/012_booking_show_details.sql

SELECT bb_test.expect('S1 bookings has 19 new nullable columns',
  (SELECT count(*)::text FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'bookings' AND is_nullable = 'YES' AND column_default IS NULL
     AND column_name IN ('contact_name_secondary', 'contact_phone_secondary', 'contact_email_secondary',
       'event_type', 'expected_audience', 'lineup_open', 'other_acts', 'lineup_close', 'billing',
       'venue_web', 'doors_open', 'doors_close', 'capacity', 'stage', 'visuals', 'hospitality',
       'distance_airport_hotel', 'distance_hotel_club', 'emergency_contacts')), '19');
SELECT bb_test.expect('S2 booking_stays has 8 new nullable columns',
  (SELECT count(*)::text FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'booking_stays' AND is_nullable = 'YES' AND column_default IS NULL
     AND column_name IN ('phone', 'web', 'booking_name', 'early_check_in', 'late_check_out',
       'breakfast_by', 'dinner_by', 'room_credit')), '8');
SELECT bb_test.expect('S3 artists has 6 new nullable columns',
  (SELECT count(*)::text FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'artists' AND is_nullable = 'YES' AND column_default IS NULL
     AND column_name LIKE ANY (ARRAY['tour_manager_%', 'manager_%'])), '6');
SELECT bb_test.expect('S4 existing rows keep old values and get NULLs',
  (SELECT venue_name || '|' || coalesce(event_type, 'NULL') || '|' || coalesce(capacity::text, 'NULL')
   FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-00000000b00a'), 'Old Hall|NULL|NULL');
SELECT bb_test.expect('S5 policies unchanged',
  (SELECT string_agg(tablename || ':' || n, ',' ORDER BY tablename) FROM (
     SELECT tablename, count(*) AS n FROM pg_policies
     WHERE schemaname = 'public' AND tablename IN ('bookings', 'booking_stays', 'artists') GROUP BY tablename) AS now_),
  (SELECT string_agg(tablename || ':' || n, ',' ORDER BY tablename) FROM policies_before));

-- Member writes through the ordinary role.
SELECT bb_test.expect('W1 member updates booking show details',
  bb_test.run_as(:ua, $$UPDATE public.bookings SET event_type = 'Club night', expected_audience = 800,
    capacity = 1200, doors_open = '22:00', doors_close = '06:00', lineup_open = 'Opener',
    other_acts = 'Act 1', lineup_close = 'Closer', billing = 'Headliner',
    contact_name_secondary = 'Second', contact_email_secondary = 's@example.test',
    emergency_contacts = 'Promoter desk +00 000'
    WHERE id = 'a0000000-0000-4000-8000-00000000b00a'$$), 'OK:1');
SELECT bb_test.expect('W2 member updates the new stay columns',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET phone = '+00 000', web = 'https://hotel.example.test',
    booking_name = 'Artist A', early_check_in = '11:00', late_check_out = '15:00',
    breakfast_by = 'promoter', dinner_by = 'not_needed', room_credit = '50 EUR'
    WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), 'OK:1');
SELECT bb_test.expect('W3 member updates artist team contacts',
  bb_test.run_as(:ua, $$UPDATE public.artists SET tour_manager_name = 'TM', tour_manager_phone = '+00 1',
    manager_name = 'Manager', manager_email = 'm@example.test'
    WHERE id = 'a0000000-0000-4000-8000-00000000a471'$$), 'OK:1');
SELECT bb_test.expect('W4 capacity and expected audience are stored separately',
  (SELECT capacity::text || '/' || expected_audience::text FROM public.bookings
   WHERE id = 'a0000000-0000-4000-8000-00000000b00a'), '1200/800');

-- Tenant isolation is unchanged: another workspace's member changes nothing.
SELECT bb_test.expect('T1 other workspace cannot update the booking',
  bb_test.run_as(:ub, $$UPDATE public.bookings SET event_type = 'X' WHERE id = 'a0000000-0000-4000-8000-00000000b00a'$$), 'OK:0');
SELECT bb_test.expect('T2 other workspace cannot update the stay',
  bb_test.run_as(:ub, $$UPDATE public.booking_stays SET phone = 'X' WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), 'OK:0');
SELECT bb_test.expect('T3 other workspace cannot update the artist',
  bb_test.run_as(:ub, $$UPDATE public.artists SET manager_name = 'X' WHERE id = 'a0000000-0000-4000-8000-00000000a471'$$), 'OK:0');
SELECT bb_test.expect('T4 other workspace reads no stay row',
  bb_test.run_as(:ub, $$UPDATE public.booking_stays SET updated_at = updated_at WHERE booking_name IS NOT NULL$$), 'OK:0');

-- CHECKs.
SELECT bb_test.expect('C1 meal vocabulary is fixed',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET breakfast_by = 'hotel' WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), '23514');
SELECT bb_test.expect('C2 negative capacity refused',
  bb_test.run_as(:ua, $$UPDATE public.bookings SET capacity = -1 WHERE id = 'a0000000-0000-4000-8000-00000000b00a'$$), '23514');
SELECT bb_test.expect('C3 negative expected audience refused',
  bb_test.run_as(:ua, $$UPDATE public.bookings SET expected_audience = -1 WHERE id = 'a0000000-0000-4000-8000-00000000b00a'$$), '23514');
SELECT bb_test.expect('C4 over-long booking text refused',
  bb_test.run_as(:ua, $$UPDATE public.bookings SET stage = repeat('x', 201) WHERE id = 'a0000000-0000-4000-8000-00000000b00a'$$), '23514');
SELECT bb_test.expect('C5 over-long stay text refused',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET room_credit = repeat('x', 201) WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), '23514');
SELECT bb_test.expect('C6 over-long artist contact refused',
  bb_test.run_as(:ua, $$UPDATE public.artists SET manager_email = repeat('x', 255) WHERE id = 'a0000000-0000-4000-8000-00000000a471'$$), '23514');
SELECT bb_test.expect('C7 009 stay columns still not all updatable: id stays protected',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET booking_id = booking_id WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), '42501');

-- R1: a repeat run is refused and changes nothing.
\set ON_ERROR_STOP off
\ir ../../migrations/012_booking_show_details.sql
ROLLBACK;
\set ON_ERROR_STOP on
SELECT bb_test.expect('R1 repeat refused, values kept',
  (SELECT event_type FROM public.bookings WHERE id = 'a0000000-0000-4000-8000-00000000b00a'), 'Club night');

-- Read-only scripts run without error.
\ir ../../ops/supabase/booking-show-details/postflight.sql

-- Rollback: stay columns stop being writable, data and other tables stay as they are.
\ir ../../ops/supabase/booking-show-details/rollback.sql
SELECT bb_test.expect('B1 after rollback the new stay columns are not updatable',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET phone = 'Y' WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), '42501');
SELECT bb_test.expect('B2 after rollback the 009 stay columns still are',
  bb_test.run_as(:ua, $$UPDATE public.booking_stays SET address = 'Road 1' WHERE id = 'a0000000-0000-4000-8000-0000000057a1'$$), 'OK:1');
SELECT bb_test.expect('B3 after rollback stored values are kept',
  (SELECT phone || '|' || breakfast_by FROM public.booking_stays WHERE id = 'a0000000-0000-4000-8000-0000000057a1'), '+00 000|promoter');
\ir ../../ops/supabase/booking-show-details/preflight.sql
\echo BOOKING_SHOW_DETAILS_SQL_PASS
