-- Show-day details for the booking, its stays and the artist's team contacts.
-- BACKLOG F6 (secondary contact, line-up, event type, expected audience) and travel-sheet
-- ARCH-20261205 r03 option A1 (stay, venue and show fields; tour manager and manager contacts).
-- Alberto's decision of 2026-12-05 on Telegram, recorded in
-- docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md (points 3 and 6).
-- Additive only: nullable columns on public.bookings, public.booking_stays and public.artists,
-- with length, range and vocabulary CHECKs. No backfill: every existing row gets NULL.
-- Access: RLS policies, table grants, triggers and functions are unchanged. The only grant is
-- the column-scoped UPDATE on the new booking_stays columns (009 grants UPDATE on stays column
-- by column), for the same role and rows as the existing stay columns.
-- "Other acts" of the travel sheet is the line-up (lineup_open, other_acts, lineup_close): one
-- place, not two. capacity (venue) and expected_audience (this show) are different facts.
-- NOT APPLIED ANYWHERE. RESERVED (AGENTS.md, r03 point 3): Alberto approves these exact bytes,
-- the staging target and the order (after 001-010; independent of 011) and applies them, before
-- the app version that reads the columns. Prefix with an explicit target, in the same run:
--   SET backbeat.booking_show_details_target = 'development';                 -- synthetic local
--   SET backbeat.booking_show_details_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback (non-destructive): ops/supabase/booking-show-details/rollback.sql
-- (see docs/booking-show-details.md).
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.booking_show_details_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'SHOW_DETAILS_012_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'SHOW_DETAILS_012_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'SHOW_DETAILS_012_MARKER_MISMATCH';
  END IF;
  -- 009 created booking_stays; all three tables must already be protected by RLS.
  IF EXISTS (
    SELECT 1 FROM (VALUES ('public.bookings'), ('public.booking_stays'), ('public.artists')) AS t(name)
    WHERE pg_catalog.to_regclass(t.name) IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = pg_catalog.to_regclass(t.name) AND relrowsecurity)
  ) THEN
    RAISE EXCEPTION 'SHOW_DETAILS_012_RLS_REQUIRED';
  END IF;
  -- Refuse a repeat or a partial earlier run: none of the new columns may exist yet.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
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
  ) THEN
    RAISE EXCEPTION 'SHOW_DETAILS_012_ALREADY_PRESENT';
  END IF;
END
$guard$;

ALTER TABLE public.bookings
  ADD COLUMN contact_name_secondary text,
  ADD COLUMN contact_phone_secondary text,
  ADD COLUMN contact_email_secondary text,
  ADD COLUMN event_type text,
  ADD COLUMN expected_audience integer,
  ADD COLUMN lineup_open text,
  ADD COLUMN other_acts text,
  ADD COLUMN lineup_close text,
  ADD COLUMN billing text,
  ADD COLUMN venue_web text,
  ADD COLUMN doors_open time,
  ADD COLUMN doors_close time,
  ADD COLUMN capacity integer,
  ADD COLUMN stage text,
  ADD COLUMN visuals text,
  ADD COLUMN hospitality text,
  ADD COLUMN distance_airport_hotel text,
  ADD COLUMN distance_hotel_club text,
  ADD COLUMN emergency_contacts text,
  ADD CONSTRAINT bookings_show_details_lengths CHECK (
    coalesce(pg_catalog.char_length(contact_name_secondary), 0) <= 200
    AND coalesce(pg_catalog.char_length(contact_phone_secondary), 0) <= 100
    AND coalesce(pg_catalog.char_length(contact_email_secondary), 0) <= 254
    AND coalesce(pg_catalog.char_length(event_type), 0) <= 200
    AND coalesce(pg_catalog.char_length(lineup_open), 0) <= 200
    AND coalesce(pg_catalog.char_length(other_acts), 0) <= 2000
    AND coalesce(pg_catalog.char_length(lineup_close), 0) <= 200
    AND coalesce(pg_catalog.char_length(billing), 0) <= 200
    AND coalesce(pg_catalog.char_length(venue_web), 0) <= 500
    AND coalesce(pg_catalog.char_length(stage), 0) <= 200
    AND coalesce(pg_catalog.char_length(visuals), 0) <= 1000
    AND coalesce(pg_catalog.char_length(hospitality), 0) <= 2000
    AND coalesce(pg_catalog.char_length(distance_airport_hotel), 0) <= 200
    AND coalesce(pg_catalog.char_length(distance_hotel_club), 0) <= 200
    AND coalesce(pg_catalog.char_length(emergency_contacts), 0) <= 2000),
  ADD CONSTRAINT bookings_show_details_counts CHECK (
    (expected_audience IS NULL OR expected_audience BETWEEN 0 AND 10000000)
    AND (capacity IS NULL OR capacity BETWEEN 0 AND 10000000));

-- Local times as written by the hotel (009 convention: no time zone conversion).
-- Meals reuse the 009 transport_to_city vocabulary (Simone, QS4).
ALTER TABLE public.booking_stays
  ADD COLUMN phone text,
  ADD COLUMN web text,
  ADD COLUMN booking_name text,
  ADD COLUMN early_check_in time,
  ADD COLUMN late_check_out time,
  ADD COLUMN breakfast_by text,
  ADD COLUMN dinner_by text,
  ADD COLUMN room_credit text,
  ADD CONSTRAINT booking_stays_show_details_lengths CHECK (
    coalesce(pg_catalog.char_length(phone), 0) <= 100
    AND coalesce(pg_catalog.char_length(web), 0) <= 500
    AND coalesce(pg_catalog.char_length(booking_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(room_credit), 0) <= 200),
  ADD CONSTRAINT booking_stays_meals_check CHECK (
    (breakfast_by IS NULL OR breakfast_by IN ('promoter', 'artist', 'not_needed'))
    AND (dinner_by IS NULL OR dinner_by IN ('promoter', 'artist', 'not_needed')));

ALTER TABLE public.artists
  ADD COLUMN tour_manager_name text,
  ADD COLUMN tour_manager_phone text,
  ADD COLUMN tour_manager_email text,
  ADD COLUMN manager_name text,
  ADD COLUMN manager_phone text,
  ADD COLUMN manager_email text,
  ADD CONSTRAINT artists_team_contacts_lengths CHECK (
    coalesce(pg_catalog.char_length(tour_manager_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(tour_manager_phone), 0) <= 100
    AND coalesce(pg_catalog.char_length(tour_manager_email), 0) <= 254
    AND coalesce(pg_catalog.char_length(manager_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(manager_phone), 0) <= 100
    AND coalesce(pg_catalog.char_length(manager_email), 0) <= 254);

-- 009 grants UPDATE on booking_stays column by column. Same role, same RLS policy, new columns.
-- bookings and artists already have table-level grants (001); nothing to add there.
GRANT UPDATE (phone, web, booking_name, early_check_in, late_check_out, breakfast_by, dinner_by,
  room_credit) ON public.booking_stays TO authenticated;

-- App validation owns trim, blank-to-NULL and email format, as for the 002 contact fields.
NOTIFY pgrst, 'reload schema';
COMMIT;
