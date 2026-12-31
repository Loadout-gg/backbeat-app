-- Storage provisioning for artist and booking documents. SEPARATE from migration 019 and NOT applied
-- by it, by a deploy or by the app: running this file is Alberto's reserved operation (decision
-- record ARCH-20261231-DOCUMENTS-STORAGE-R01). The links slice does not need it. Run it only after
-- 019 and its postflight, before the slice that uploads files.
-- Before it: the project's global file size limit must be 25 MB or more (dashboard; a bucket cannot
-- raise it). Object versioning and lifecycle policies stay off for this bucket (QA6): with
-- versioning on, removing a file would keep its earlier version.
-- What it does, idempotently:
--   1. private bucket "workspace-documents": 25 MB per object, PDF / JPEG / PNG / HEIC / WebP
--      (declared type at ingress; the server reads the stored bytes again before a file counts);
--   2. one RESTRICTIVE policy on storage.objects that denies anon and authenticated every
--      operation on that bucket, whatever permissive policy exists now or is added later.
--      No permissive policy is created: only the server-side privileged client reaches the bucket.
-- It never deletes or rewrites an object, or a policy of another bucket.
-- Undo: empty the bucket through the Storage API (never SQL DELETE on storage.objects), then
--   DROP POLICY backbeat_workspace_documents_no_client_access ON storage.objects;
--   and delete the bucket through the Storage API or dashboard.
-- Explicit target, in the same run (staging only; production is not an allowed target):
--   SET backbeat.workspace_documents_storage_target = 'hosted:hupkygptbvnzrihrlcxv';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.workspace_documents_storage_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_STORAGE_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_STORAGE_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_STORAGE_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('storage.buckets') IS NULL OR pg_catalog.to_regclass('storage.objects') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_STORAGE_SCHEMA_MISSING';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_documents') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_STORAGE_REQUIRES_019';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class
          WHERE oid = pg_catalog.to_regclass('storage.objects')) THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_STORAGE_OBJECTS_RLS_REQUIRED';
  END IF;
END
$guard$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('workspace-documents', 'workspace-documents', false, 26214400,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = 26214400,
      allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'];

DROP POLICY IF EXISTS backbeat_workspace_documents_no_client_access ON storage.objects;
CREATE POLICY backbeat_workspace_documents_no_client_access ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'workspace-documents')
  WITH CHECK (bucket_id <> 'workspace-documents');
COMMIT;

-- Report: the bucket row and every policy on storage.objects for anon / authenticated.
SELECT 1 AS ord, 'bucket' AS item,
       pg_catalog.format('public=%s file_size_limit=%s allowed_mime_types=%s', b.public, b.file_size_limit, b.allowed_mime_types) AS detail
FROM storage.buckets AS b WHERE b.id = 'workspace-documents'
UNION ALL
SELECT 2, 'policy ' || p.policyname,
       pg_catalog.format('%s %s roles=%s using=%s check=%s', p.permissive, p.cmd, p.roles, p.qual, p.with_check)
FROM pg_catalog.pg_policies AS p
WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
ORDER BY 1, 2;
