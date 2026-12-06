-- Read-only postflight for migrations/012_booking_show_details.sql. Changes nothing.
-- Expect: bookings 19, booking_stays 8, artists 6 new columns, all nullable with no default;
-- five new CHECK constraints; stay_update_grants = the seven 009 columns plus the eight 012
-- columns; policy counts unchanged from the preflight of the same database.
SELECT table_name, pg_catalog.count(*) AS new_columns,
  pg_catalog.bool_and(is_nullable = 'YES' AND column_default IS NULL) AS nullable_no_default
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
    'manager_name', 'manager_phone', 'manager_email')))
GROUP BY table_name ORDER BY table_name;
SELECT conrelid::pg_catalog.regclass AS table_name, conname
FROM pg_catalog.pg_constraint
WHERE conname IN ('bookings_show_details_lengths', 'bookings_show_details_counts',
  'booking_stays_show_details_lengths', 'booking_stays_meals_check', 'artists_team_contacts_lengths')
ORDER BY conname;
SELECT pg_catalog.string_agg(column_name::text, ', ' ORDER BY column_name::text) AS stay_update_grants
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'booking_stays'
  AND grantee = 'authenticated' AND privilege_type = 'UPDATE';
SELECT tablename, pg_catalog.count(*) AS policies
FROM pg_catalog.pg_policies
WHERE schemaname = 'public' AND tablename IN ('bookings', 'booking_stays', 'artists')
GROUP BY tablename ORDER BY tablename;
