-- Non-destructive rollback of migrations/012_booking_show_details.sql. Redeploy the app version
-- that does not read or write the 012 columns first. Removes the only access change of 012: the
-- column-scoped UPDATE grant on the new booking_stays columns. KEEPS every 012 column, its
-- CHECKs and every stored value (bookings and artists keep their 001 table-level grants, so
-- their 012 columns stay writable by members exactly like the older columns).
-- A destructive rollback (dropping columns or data) is not provided.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as 012: SET backbeat.booking_show_details_target = '...';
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
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'booking_stays' AND column_name = 'room_credit') THEN
    RAISE EXCEPTION 'SHOW_DETAILS_012_NOT_PRESENT';
  END IF;
END
$guard$;

REVOKE UPDATE (phone, web, booking_name, early_check_in, late_check_out, breakfast_by, dinner_by,
  room_credit) ON public.booking_stays FROM authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
