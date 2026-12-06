-- Storage provisioning for payment receipts. SEPARATE from migration 014 and NOT applied by it,
-- by a deploy or by the app: running this file is Alberto's reserved operation (request
-- ARCH-20261123-promoter-portal r01, D2-A; his Telegram decision of 2026-12-05, point 4:
-- private Storage on the travel-document model). Run it only after 014 and its postflight.
-- What it does, idempotently:
--   1. private bucket "payment-receipts": 10 MB per object, PDF / JPEG / PNG / HEIC / WebP
--      (declared type at ingress; the app reads the stored bytes again before a receipt counts);
--   2. one RESTRICTIVE policy on storage.objects that denies anon and authenticated every
--      operation on that bucket, whatever permissive policy exists now or is added later.
--      No permissive policy is created: a browser session cannot list, read, sign, upload,
--      overwrite or remove. Only the server-side privileged client reaches the bucket.
-- It never deletes or rewrites an object or an existing policy of another bucket.
-- Undo: empty the bucket through the Storage API (never SQL DELETE on storage.objects), then
--   DROP POLICY backbeat_payment_receipts_no_client_access ON storage.objects;
--   and delete the bucket through the Storage API or dashboard.
-- Explicit target, in the same run (staging only; production is not an allowed target):
--   SET backbeat.payment_receipts_storage_target = 'hosted:hupkygptbvnzrihrlcxv';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.payment_receipts_storage_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_STORAGE_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_STORAGE_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_STORAGE_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('storage.buckets') IS NULL OR pg_catalog.to_regclass('storage.objects') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_STORAGE_SCHEMA_MISSING';
  END IF;
  IF pg_catalog.to_regclass('public.booking_payment_receipts') IS NULL THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_STORAGE_REQUIRES_014';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class
          WHERE oid = pg_catalog.to_regclass('storage.objects')) THEN
    RAISE EXCEPTION 'PAYMENT_RECEIPTS_STORAGE_OBJECTS_RLS_REQUIRED';
  END IF;
END
$guard$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('payment-receipts', 'payment-receipts', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = 10485760,
      allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'];

DROP POLICY IF EXISTS backbeat_payment_receipts_no_client_access ON storage.objects;
CREATE POLICY backbeat_payment_receipts_no_client_access ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'payment-receipts')
  WITH CHECK (bucket_id <> 'payment-receipts');
COMMIT;

-- Report: the bucket row and every policy on storage.objects for anon / authenticated.
SELECT 1 AS ord, 'bucket' AS item,
       pg_catalog.format('public=%s file_size_limit=%s allowed_mime_types=%s', b.public, b.file_size_limit, b.allowed_mime_types) AS detail
FROM storage.buckets AS b WHERE b.id = 'payment-receipts'
UNION ALL
SELECT 2, 'policy ' || p.policyname,
       pg_catalog.format('%s %s roles=%s using=%s check=%s', p.permissive, p.cmd, p.roles, p.qual, p.with_check)
FROM pg_catalog.pg_policies AS p
WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
ORDER BY 1, 2;
