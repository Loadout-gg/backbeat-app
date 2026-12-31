-- Non-destructive rollback of migrations/019_workspace_documents.sql. Switch off or redeploy the app
-- version without documents first, and stop whatever runs the automatic deletion.
-- Closes every 019 function to the API roles and withdraws the member read. KEEPS the table, every
-- row and every file, and also the two foreign keys: an artist or booking with documents still
-- cannot be hard-deleted, so no file loses its owner. Nothing is purged while this is in force:
-- deadlines keep passing, and rows past them are cleared once the feature is opened again.
-- Storage is never touched by SQL: the bucket stays private.
-- Opening again needs a forward file with the grants and policy of 019; 019 itself refuses to rerun.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as 019: SET backbeat.workspace_documents_target = '...';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.workspace_documents_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_019_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_019_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_019_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_documents') IS NULL THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_019_NOT_PRESENT';
  END IF;
END
$guard$;

REVOKE ALL ON FUNCTION
  public.backbeat_document_actor_role(uuid, uuid),
  public.backbeat_document_can_restore(uuid, uuid, uuid),
  public.backbeat_document_check_parent(uuid, uuid, uuid, uuid),
  public.backbeat_document_add_link(uuid, uuid, uuid, text, text, text),
  public.backbeat_document_delete(uuid, uuid),
  public.backbeat_document_restore(uuid, uuid),
  public.backbeat_document_reserve(uuid, uuid, uuid, uuid, text, text, text),
  public.backbeat_document_pending_path(uuid, uuid, uuid),
  public.backbeat_document_finalize(uuid, uuid, uuid, text, bigint, text),
  public.backbeat_document_authorize_download(uuid, uuid, uuid),
  public.backbeat_document_purge_links(integer),
  public.backbeat_document_purge_claim(integer),
  public.backbeat_document_purge_finish(uuid, uuid),
  public.backbeat_document_purge_fail(uuid, uuid, text),
  public.backbeat_document_purge_status()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.workspace_documents FROM PUBLIC, anon, authenticated, service_role;
-- Column grants are withdrawn by the table-level REVOKE above.
DROP POLICY workspace_document_read ON public.workspace_documents;

NOTIFY pgrst, 'reload schema';
COMMIT;
