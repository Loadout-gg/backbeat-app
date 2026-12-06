-- Read-only preflight for migrations/012_booking_show_details.sql. Changes nothing.
-- Expect: marker row of the intended target; rls = true three times; present_012_columns = 0;
-- stay_update_grants = the seven 009 columns only.
SELECT id, environment, synthetic_only FROM public.runtime_environment;
SELECT c.relname, c.relrowsecurity AS rls
FROM pg_catalog.pg_class AS c
WHERE c.oid IN ('public.bookings'::pg_catalog.regclass, 'public.booking_stays'::pg_catalog.regclass,
  'public.artists'::pg_catalog.regclass)
ORDER BY c.relname;
SELECT pg_catalog.count(*) AS present_012_columns
FROM information_schema.columns
WHERE table_schema = 'public' AND (
  (table_name = 'bookings' AND column_name IN (
    'contact_name_secondary', 'contact_phone_secondary', 'contact_email_secondary',
    'event_type', 'expected_audience', 'lineup_open', 'other_acts', 'lineup_close',
    'billing', 'venue_web', 'doors_open', 'doors_close', 'capacity', 'stage', 'visuals',
    'hospitality', 'distance_airport_hotel', 'distance_hotel_club', 'emergency_contacts'))
  OR (table_name = 'booking_stays' AND column_name IN (
    'phone', 'web', 'booking_name', 'early_check_in', 'late_check_out', 'breakfast_by',
    'dinner_by', 'room_credit'))
  OR (table_name = 'artists' AND column_name IN (
    'tour_manager_name', 'tour_manager_phone', 'tour_manager_email',
    'manager_name', 'manager_phone', 'manager_email')));
SELECT pg_catalog.string_agg(column_name::text, ', ' ORDER BY column_name::text) AS stay_update_grants
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'booking_stays'
  AND grantee = 'authenticated' AND privilege_type = 'UPDATE';
SELECT tablename, pg_catalog.count(*) AS policies
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename IN ('bookings', 'booking_stays', 'artists')
GROUP BY tablename ORDER BY tablename;
