-- Artist and booking documents (BACKLOG F7), slice 1: database candidate.
-- Request ARCH-20261231-documents-storage r01, answered by Alberto on Telegram on 2026-12-31. Record
-- (it wins over r01): docs/agents/decisions/ARCH-20261231-DOCUMENTS-STORAGE-R01.md
-- Contract, choices and open points: docs/workspace-documents.md
--
-- What it adds:
--  * workspace_documents: one row per document of exactly one artist or booking. Content is either a
--    file (private bucket "workspace-documents", provisioned separately) or a Google Drive, Google
--    Docs or Dropbox link, never both. States: pending -> stored -> deleted -> purged; a restore
--    returns deleted to stored.
--  * Member functions (session user): add_link, delete, restore. Listing is a plain SELECT. Links
--    need only this file: no bucket, no server credential.
--  * Server functions (service_role, as 009 and 014) for files: reserve, pending_path, finalize,
--    authorize_download, each for a person the server verified and the database checks again.
--  * Permanent deletion after 30 days: purge_links (database only) and purge_claim / purge_finish /
--    purge_fail for files, which the caller removes through the Storage API. NOTHING STARTS THEM:
--    no job, extension or service is created here. Decided design (one daily run, from slice 2):
--    docs/workspace-documents-purge.md
-- Restore and purge never both win: a restore needs the clock before purge_after, a claim needs it
-- at or after, both under the same row lock, and a claimed row is never restorable again.
-- Access (RESERVED): active members read stored documents; a deleted one is listed only for who may
-- restore it. Storage key, digest and purge columns are not readable. No API role writes the table.
-- Existing rows, grants and policies are unchanged; artists.documents is untouched. New effect: an
-- artist or booking with a document that is not purged cannot be hard-deleted (23503).
-- NOT APPLIED ANYWHERE. Alberto approves these exact bytes, the staging target and the order.
-- Requires 001, 003 and 005. Independent of 006-018. Explicit target, in the same run:
--   SET backbeat.workspace_documents_target = 'development';                 -- synthetic local
--   SET backbeat.workspace_documents_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Checks (read-only) and rollback (keeps table, rows and files): ops/supabase/workspace-documents/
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
  -- Same-workspace keys of both parents (001, 005), the membership helper and the 003 role names.
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_constraint
      WHERE contype = 'u' AND pg_catalog.pg_get_constraintdef(oid) = 'UNIQUE (workspace_id, id)'
        AND conrelid IN (pg_catalog.to_regclass('public.artists'), pg_catalog.to_regclass('public.bookings'))) <> 2
     OR pg_catalog.to_regprocedure('public.backbeat_is_active_member(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid = pg_catalog.to_regclass('public.workspace_members') AND conname = 'workspace_members_role_check'
        AND pg_catalog.pg_get_constraintdef(oid) LIKE '%''master''%'
        AND pg_catalog.pg_get_constraintdef(oid) LIKE '%''admin''%') THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_019_PREREQUISITE_MISSING';
  END IF;
  IF pg_catalog.to_regclass('public.workspace_documents') IS NOT NULL OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE pronamespace = 'public'::pg_catalog.regnamespace AND proname LIKE 'backbeat\_document\_%') THEN
    RAISE EXCEPTION 'WORKSPACE_DOCUMENTS_019_ALREADY_PRESENT';
  END IF;
END
$guard$;

CREATE TABLE public.workspace_documents (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  artist_id uuid,
  booking_id uuid,
  -- The parent while the document still counts. A purged row keeps the id above as history, but it
  -- no longer holds its artist or booking in place.
  live_artist_id uuid GENERATED ALWAYS AS (CASE WHEN state <> 'purged' THEN artist_id END) STORED,
  live_booking_id uuid GENERATED ALWAYS AS (CASE WHEN state <> 'purged' THEN booking_id END) STORED,
  kind text NOT NULL,
  label text,
  source text NOT NULL,
  state text NOT NULL,
  -- File.
  object_path text UNIQUE,
  original_name text,
  mime text,
  size_bytes bigint,
  sha256 text,
  -- Link.
  link_url text,
  link_title text,
  -- People have no foreign key, as in 014: removing a user neither fails nor erases who did it.
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  stored_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid,
  -- Deleted: the restore deadline. Pending: when an unfinished upload expires. Otherwise NULL.
  purge_after timestamptz,
  purge_started_at timestamptz,
  purge_claim uuid,
  purge_lease_until timestamptz,
  purge_attempts integer NOT NULL DEFAULT 0,
  purge_error text,
  purged_at timestamptz,
  -- NO ACTION: a parent with documents is not removed; removing the whole workspace still cascades.
  CONSTRAINT workspace_documents_artist_fkey FOREIGN KEY (workspace_id, live_artist_id)
    REFERENCES public.artists(workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT workspace_documents_booking_fkey FOREIGN KEY (workspace_id, live_booking_id)
    REFERENCES public.bookings(workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT workspace_documents_parent_check CHECK (pg_catalog.num_nonnulls(artist_id, booking_id) = 1),
  CONSTRAINT workspace_documents_kind_check CHECK (
    kind IN ('signed_contract', 'technical_rider', 'hospitality_rider', 'press_kit', 'photo', 'other')),
  CONSTRAINT workspace_documents_source_check CHECK (source IN ('file', 'link')),
  CONSTRAINT workspace_documents_state_check CHECK (state IN ('pending', 'stored', 'deleted', 'purged')),
  CONSTRAINT workspace_documents_contract_check CHECK (
    kind <> 'signed_contract' OR (booking_id IS NOT NULL AND source = 'file')),
  CONSTRAINT workspace_documents_link_kind_check CHECK (
    source <> 'link' OR kind IN ('technical_rider', 'hospitality_rider', 'press_kit')),
  CONSTRAINT workspace_documents_label_check CHECK (CASE
    WHEN state = 'purged' OR kind <> 'other' THEN label IS NULL
    ELSE label IS NOT NULL AND pg_catalog.char_length(label) BETWEEN 1 AND 80
      AND label = pg_catalog.btrim(label) AND label !~ '[[:cntrl:]]' END),
  -- Every branch tests IS NOT NULL first: a CHECK accepts an unknown result.
  CONSTRAINT workspace_documents_content_check CHECK (CASE
    WHEN state = 'purged' THEN
      pg_catalog.num_nonnulls(object_path, original_name, mime, size_bytes, sha256, link_url, link_title) = 0
    WHEN source = 'link' THEN
      state <> 'pending' AND pg_catalog.num_nonnulls(object_path, original_name, mime, size_bytes, sha256) = 0
      AND link_url IS NOT NULL AND pg_catalog.char_length(link_url) <= 2048
      -- https, exactly these hosts, no user, no port, printable ASCII without quotes or backslash.
      AND link_url ~ '^https://(drive\.google\.com|docs\.google\.com|(www\.)?dropbox\.com)/[]!#$%&()*+,./0-9:;=?@A-Z[_a-z~-]+$'
      AND link_title IS NOT NULL AND pg_catalog.char_length(link_title) BETWEEN 1 AND 200
      AND link_title = pg_catalog.btrim(link_title) AND link_title !~ '[[:cntrl:]]'
    ELSE
      pg_catalog.num_nonnulls(link_url, link_title) = 0 AND object_path IS NOT NULL
      AND original_name IS NOT NULL AND pg_catalog.char_length(original_name) BETWEEN 1 AND 200
      AND CASE WHEN state = 'pending' THEN pg_catalog.num_nonnulls(mime, size_bytes, sha256) = 0
        ELSE mime IS NOT NULL AND size_bytes IS NOT NULL AND sha256 IS NOT NULL
          AND mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp')
          AND size_bytes BETWEEN 1 AND 26214400 AND sha256 ~ '^[0-9a-f]{64}$' END
    END),
  CONSTRAINT workspace_documents_times_check CHECK (CASE state
    WHEN 'pending' THEN pg_catalog.num_nonnulls(stored_at, deleted_at, deleted_by, purged_at) = 0 AND purge_after IS NOT NULL
    WHEN 'stored' THEN stored_at IS NOT NULL
      AND pg_catalog.num_nonnulls(deleted_at, deleted_by, purge_after, purge_started_at, purged_at) = 0
    WHEN 'deleted' THEN pg_catalog.num_nonnulls(stored_at, deleted_at, deleted_by, purge_after) = 4
      AND purge_after > deleted_at AND purged_at IS NULL
    ELSE purged_at IS NOT NULL AND purge_after IS NULL END),
  CONSTRAINT workspace_documents_purge_check CHECK (
    (purge_claim IS NULL) = (purge_lease_until IS NULL)
    AND (purge_claim IS NULL OR (purge_started_at IS NOT NULL AND source = 'file' AND state IN ('pending', 'deleted')))
    AND (purge_error IS NULL OR purge_error ~ '^[a-z_]{1,40}$'))
);
CREATE INDEX workspace_documents_artist_idx ON public.workspace_documents (workspace_id, live_artist_id);
CREATE INDEX workspace_documents_booking_idx ON public.workspace_documents (workspace_id, live_booking_id);
CREATE INDEX workspace_documents_purge_idx ON public.workspace_documents (purge_after) WHERE purge_after IS NOT NULL;

-- ---------------------------------------------------------------------------------------------
-- Who may do what. BB080 = not an active member, or not allowed on this document. BB081 = no such
-- artist, booking or document in this workspace. BB082 = its state does not allow it.
-- BB083 = the restore window is closed. BB084 = the values are not accepted. BB085 = Storage does
-- not confirm that the file is gone.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_document_actor_role(p_actor uuid, p_workspace_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT m.role FROM public.workspace_members AS m
  WHERE p_actor IS NOT NULL AND m.workspace_id = p_workspace_id AND m.user_id = p_actor
    AND m.status = 'active';
$function$;

-- The one restore rule, used by the restore and by the read policy: an active Master or admin, or
-- the active uploader who made the deletion. It answers only about the session user.
CREATE FUNCTION public.backbeat_document_can_restore(p_workspace_id uuid, p_uploaded_by uuid, p_deleted_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(r.role IN ('master', 'admin')
    OR (r.role IS NOT NULL AND p_uploaded_by = auth.uid() AND p_deleted_by = auth.uid()), false)
  FROM (SELECT public.backbeat_document_actor_role(auth.uid(), p_workspace_id) AS role) AS r;
$function$;

-- Checks the actor and the parent, and holds the parent until the row is inserted.
CREATE FUNCTION public.backbeat_document_check_parent(
  p_actor uuid, p_workspace_id uuid, p_artist_id uuid, p_booking_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  parent_found boolean;
BEGIN
  -- First check: a non-member learns nothing about the parent and takes no lock.
  IF public.backbeat_document_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  IF pg_catalog.num_nonnulls(p_artist_id, p_booking_id) <> 1 THEN
    RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
  END IF;
  IF p_artist_id IS NOT NULL THEN
    PERFORM 1 FROM public.artists WHERE workspace_id = p_workspace_id AND id = p_artist_id FOR KEY SHARE;
  ELSE
    PERFORM 1 FROM public.bookings WHERE workspace_id = p_workspace_id AND id = p_booking_id FOR KEY SHARE;
  END IF;
  parent_found := FOUND;
  -- Read again after the lock, so a deactivation committed while this call waited counts.
  IF public.backbeat_document_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  IF NOT parent_found THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'BB081';
  END IF;
END
$function$;

-- ---------------------------------------------------------------------------------------------
-- Member entry points (EXECUTE: authenticated). The actor is auth.uid(), never a parameter.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_document_add_link(
  p_workspace_id uuid, p_artist_id uuid, p_booking_id uuid, p_kind text, p_url text, p_title text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  new_id uuid;
BEGIN
  PERFORM public.backbeat_document_check_parent(auth.uid(), p_workspace_id, p_artist_id, p_booking_id);
  INSERT INTO public.workspace_documents (workspace_id, artist_id, booking_id, kind, source, state,
      link_url, link_title, uploaded_by, stored_at)
    VALUES (p_workspace_id, p_artist_id, p_booking_id, p_kind, 'link', 'stored',
      p_url, pg_catalog.btrim(p_title), auth.uid(), pg_catalog.now())
    RETURNING id INTO new_id;
  RETURN new_id;
EXCEPTION WHEN check_violation OR not_null_violation THEN
  RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
END
$function$;

-- Hides the document at once. Uploader, Master or admin. A repeat changes nothing: who deleted it
-- and the deadline stay those of the first deletion.
CREATE FUNCTION public.backbeat_document_delete(p_workspace_id uuid, p_document_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  actor_role text;
  doc public.workspace_documents%ROWTYPE;
  moment timestamptz;
BEGIN
  SELECT * INTO doc FROM public.workspace_documents
    WHERE workspace_id = p_workspace_id AND id = p_document_id FOR UPDATE;
  -- Membership is read after the lock, so a deactivation committed meanwhile counts.
  actor_role := public.backbeat_document_actor_role(auth.uid(), p_workspace_id);
  IF actor_role IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  IF doc.id IS NULL OR doc.state NOT IN ('stored', 'deleted') THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'BB081';
  END IF;
  IF actor_role NOT IN ('master', 'admin') AND doc.uploaded_by <> auth.uid() THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  IF doc.state = 'deleted' THEN RETURN 'already_deleted'; END IF;
  -- Read after the row lock: a delete that waited still gets its full 30 periods of 24 hours.
  moment := pg_catalog.clock_timestamp();
  UPDATE public.workspace_documents
    SET state = 'deleted', deleted_at = moment, deleted_by = auth.uid(), purge_after = moment + INTERVAL '720 hours'
    WHERE id = doc.id;
  RETURN 'deleted';
END
$function$;

CREATE FUNCTION public.backbeat_document_restore(p_workspace_id uuid, p_document_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  doc public.workspace_documents%ROWTYPE;
BEGIN
  IF public.backbeat_document_actor_role(auth.uid(), p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  SELECT * INTO doc FROM public.workspace_documents
    WHERE workspace_id = p_workspace_id AND id = p_document_id FOR UPDATE;
  IF NOT FOUND OR doc.state NOT IN ('stored', 'deleted') THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'BB081';
  END IF;
  IF doc.state = 'stored' THEN RETURN 'already_stored'; END IF;
  IF NOT public.backbeat_document_can_restore(p_workspace_id, doc.uploaded_by, doc.deleted_by) THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  -- The clock is read after the row lock. A claimed row is refused whatever the clock says: its
  -- file may already be gone.
  IF doc.purge_started_at IS NOT NULL OR NOT (pg_catalog.clock_timestamp() < doc.purge_after) THEN
    RAISE EXCEPTION 'DOCUMENT_RESTORE_WINDOW_CLOSED' USING ERRCODE = 'BB083';
  END IF;
  UPDATE public.workspace_documents
    SET state = 'stored', deleted_at = NULL, deleted_by = NULL, purge_after = NULL WHERE id = doc.id;
  RETURN 'restored';
END
$function$;

-- ---------------------------------------------------------------------------------------------
-- Files: trusted server path (EXECUTE: service_role only; not callable from a browser session).
-- p_actor is the user the server verified from the session; membership is read again here.
-- ---------------------------------------------------------------------------------------------

-- Reserves a private key for a file that is not visible yet. The key holds ids and a random part,
-- never the file name. An upload that is not finished within 48 hours expires (an upload address
-- lasts 2 hours, a resumable upload 24).
CREATE FUNCTION public.backbeat_document_reserve(
  p_actor uuid, p_workspace_id uuid, p_artist_id uuid, p_booking_id uuid, p_kind text, p_label text, p_original_name text)
RETURNS TABLE (document_id uuid, object_path text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  new_id uuid := pg_catalog.gen_random_uuid();
  new_path text;
  moment timestamptz;
BEGIN
  PERFORM public.backbeat_document_check_parent(p_actor, p_workspace_id, p_artist_id, p_booking_id);
  moment := pg_catalog.clock_timestamp();
  new_path := p_workspace_id::text || '/' || coalesce(p_artist_id, p_booking_id)::text || '/' || new_id::text
    || '/' || pg_catalog.gen_random_uuid()::text;
  INSERT INTO public.workspace_documents (id, workspace_id, artist_id, booking_id, kind, label, source, state,
      object_path, original_name, uploaded_by, created_at, purge_after)
    VALUES (new_id, p_workspace_id, p_artist_id, p_booking_id, p_kind, pg_catalog.btrim(p_label), 'file', 'pending',
      new_path, pg_catalog.left(pg_catalog.btrim(pg_catalog.regexp_replace(p_original_name, '[[:cntrl:]]', '', 'g')), 200),
      p_actor, moment, moment + INTERVAL '48 hours');
  RETURN QUERY SELECT new_id, new_path;
EXCEPTION WHEN check_violation OR not_null_violation THEN
  RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
END
$function$;

-- Key of an unfinished upload, for the server's check of the stored bytes before finalize.
CREATE FUNCTION public.backbeat_document_pending_path(p_actor uuid, p_workspace_id uuid, p_document_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  doc public.workspace_documents%ROWTYPE;
BEGIN
  IF public.backbeat_document_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  SELECT * INTO doc FROM public.workspace_documents WHERE workspace_id = p_workspace_id AND id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'BB081';
  END IF;
  IF doc.state <> 'pending' OR doc.uploaded_by IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'DOCUMENT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB082';
  END IF;
  RETURN doc.object_path;
END
$function$;

-- Publishes a file whose stored bytes the server has read: type observed from the content, size and
-- digest. Only the person who reserved it, still an active member, within the 48 hours.
CREATE FUNCTION public.backbeat_document_finalize(
  p_actor uuid, p_workspace_id uuid, p_document_id uuid, p_mime text, p_size_bytes bigint, p_sha256 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  doc public.workspace_documents%ROWTYPE;
BEGIN
  SELECT * INTO doc FROM public.workspace_documents
    WHERE workspace_id = p_workspace_id AND id = p_document_id FOR UPDATE;
  -- Membership is read after the lock, so a deactivation committed meanwhile counts.
  IF public.backbeat_document_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  IF doc.id IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'BB081';
  END IF;
  IF doc.state <> 'pending' OR doc.uploaded_by IS DISTINCT FROM p_actor OR doc.purge_started_at IS NOT NULL
     OR NOT (pg_catalog.clock_timestamp() < doc.purge_after) THEN
    RAISE EXCEPTION 'DOCUMENT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB082';
  END IF;
  UPDATE public.workspace_documents
    SET state = 'stored', mime = p_mime, size_bytes = p_size_bytes, sha256 = p_sha256,
        stored_at = pg_catalog.clock_timestamp(), purge_after = NULL
    WHERE id = doc.id;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
END
$function$;

-- Checked before every download link: a stored file, for an active member. No download record (QA10).
CREATE FUNCTION public.backbeat_document_authorize_download(p_actor uuid, p_workspace_id uuid, p_document_id uuid)
RETURNS TABLE (object_path text, mime text, kind text) LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  doc public.workspace_documents%ROWTYPE;
BEGIN
  IF public.backbeat_document_actor_role(p_actor, p_workspace_id) IS NULL THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_ALLOWED' USING ERRCODE = 'BB080';
  END IF;
  SELECT * INTO doc FROM public.workspace_documents WHERE workspace_id = p_workspace_id AND id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'BB081';
  END IF;
  IF doc.state <> 'stored' OR doc.source <> 'file' THEN
    RAISE EXCEPTION 'DOCUMENT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB082';
  END IF;
  RETURN QUERY SELECT doc.object_path, doc.mime, doc.kind;
END
$function$;

-- ---------------------------------------------------------------------------------------------
-- Permanent deletion (EXECUTE: service_role only). Nothing here starts it. No function touches a
-- row of storage.objects: files are removed by the caller, through the Storage API.
-- ---------------------------------------------------------------------------------------------

-- Links: the entry is cleared here, in one step. The file in Drive or Dropbox is never touched.
CREATE FUNCTION public.backbeat_document_purge_links(p_limit integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  moment timestamptz := pg_catalog.clock_timestamp();
  cleared integer;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
  END IF;
  WITH due AS MATERIALIZED (
    SELECT d.id FROM public.workspace_documents AS d
    WHERE d.source = 'link' AND d.state = 'deleted' AND d.purge_after <= moment
    ORDER BY d.purge_after, d.id LIMIT p_limit FOR UPDATE SKIP LOCKED)
  UPDATE public.workspace_documents AS d
    SET state = 'purged', purged_at = moment, purge_started_at = moment, purge_after = NULL,
        link_url = NULL, link_title = NULL
    FROM due WHERE d.id = due.id;
  GET DIAGNOSTICS cleared = ROW_COUNT;
  RETURN cleared;
END
$function$;

-- Files: takes up to p_limit due documents (deleted past their deadline, or uploads never finished)
-- for 10 minutes. A row locked by a restore or by another worker is skipped. When the lease ends
-- without finish or fail (the worker died), the next claim takes the row again with a new token.
CREATE FUNCTION public.backbeat_document_purge_claim(p_limit integer DEFAULT 20)
RETURNS TABLE (document_id uuid, object_path text, claim uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  moment timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
  END IF;
  RETURN QUERY
  WITH due AS MATERIALIZED (
    SELECT d.id FROM public.workspace_documents AS d
    WHERE d.source = 'file' AND d.state IN ('pending', 'deleted') AND d.purge_after <= moment
      AND (d.purge_lease_until IS NULL OR d.purge_lease_until <= moment)
    -- Files that keep failing go last, so they never hold back the others.
    ORDER BY d.purge_attempts, d.purge_after, d.id LIMIT p_limit FOR UPDATE SKIP LOCKED)
  UPDATE public.workspace_documents AS d
    SET purge_started_at = coalesce(d.purge_started_at, moment), purge_claim = pg_catalog.gen_random_uuid(),
        purge_lease_until = moment + INTERVAL '10 minutes', purge_attempts = d.purge_attempts + 1
    FROM due WHERE d.id = due.id
    RETURNING d.id, d.object_path, d.purge_claim;
END
$function$;

-- Confirms one removed file. Refused (BB085) while the Storage catalog still lists the key, and also
-- when the catalog is absent or filtered by row-level security for this owner: "not visible" is
-- never taken for "removed". The row keeps ids and times only.
CREATE FUNCTION public.backbeat_document_purge_finish(p_document_id uuid, p_claim uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  doc public.workspace_documents%ROWTYPE;
  catalog pg_catalog.regclass := pg_catalog.to_regclass('storage.objects');
  still_there boolean := true;
BEGIN
  SELECT * INTO doc FROM public.workspace_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND OR p_claim IS NULL OR doc.purge_claim IS DISTINCT FROM p_claim THEN
    RAISE EXCEPTION 'DOCUMENT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB082';
  END IF;
  IF catalog IS NOT NULL AND NOT pg_catalog.row_security_active(catalog) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2)'
      INTO still_there USING 'workspace-documents', doc.object_path;
  END IF;
  IF still_there THEN
    RAISE EXCEPTION 'DOCUMENT_FILE_NOT_CONFIRMED_REMOVED' USING ERRCODE = 'BB085';
  END IF;
  UPDATE public.workspace_documents
    SET state = 'purged', purged_at = pg_catalog.clock_timestamp(), purge_after = NULL, purge_claim = NULL,
        purge_lease_until = NULL, purge_error = NULL, label = NULL, object_path = NULL, original_name = NULL,
        mime = NULL, size_bytes = NULL, sha256 = NULL
    WHERE id = doc.id;
END
$function$;

-- Records a failed removal as a short code (never a key or a file name) and delays the retry:
-- 15 minutes, doubling up to 12 hours, so the next daily run always finds the file free. It never
-- gives up; purge_status shows what keeps failing.
CREATE FUNCTION public.backbeat_document_purge_fail(p_document_id uuid, p_claim uuid, p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_error IS NULL OR p_error !~ '^[a-z_]{1,40}$' THEN
    RAISE EXCEPTION 'DOCUMENT_VALUES_NOT_ACCEPTED' USING ERRCODE = 'BB084';
  END IF;
  UPDATE public.workspace_documents
    SET purge_error = p_error, purge_lease_until = pg_catalog.clock_timestamp()
      + least(INTERVAL '15 minutes' * pg_catalog.power(2, least(purge_attempts, 8) - 1), INTERVAL '12 hours')
    WHERE id = p_document_id AND purge_claim = p_claim;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_STATE_NOT_ALLOWED' USING ERRCODE = 'BB082';
  END IF;
END
$function$;

-- Counts for monitoring: no id, key or name. failing_files = claimed three times or more.
CREATE FUNCTION public.backbeat_document_purge_status()
RETURNS TABLE (due_links bigint, due_files bigint, claimed_files bigint, failing_files bigint, oldest_due timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT pg_catalog.count(*) FILTER (WHERE d.source = 'link'), pg_catalog.count(*) FILTER (WHERE d.source = 'file'),
    pg_catalog.count(*) FILTER (WHERE d.purge_claim IS NOT NULL), pg_catalog.count(*) FILTER (WHERE d.purge_attempts >= 3),
    pg_catalog.min(d.purge_after)
  FROM public.workspace_documents AS d WHERE d.purge_after <= pg_catalog.now();
$function$;

-- ---------------------------------------------------------------------------------------------
-- Access. Explicit revocation first, then the minimum.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.workspace_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_documents FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (id, workspace_id, artist_id, booking_id, live_artist_id, live_booking_id, kind, label, source, state,
  original_name, mime, size_bytes, link_url, link_title, uploaded_by, created_at, stored_at, deleted_at, deleted_by,
  purge_after) ON public.workspace_documents TO authenticated;
CREATE POLICY workspace_document_read ON public.workspace_documents FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id) AND (state = 'stored'
    OR (state = 'deleted' AND purge_started_at IS NULL AND purge_after > pg_catalog.now()
      AND public.backbeat_document_can_restore(workspace_id, uploaded_by, deleted_by))));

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
GRANT EXECUTE ON FUNCTION
  public.backbeat_document_can_restore(uuid, uuid, uuid),
  public.backbeat_document_add_link(uuid, uuid, uuid, text, text, text),
  public.backbeat_document_delete(uuid, uuid),
  public.backbeat_document_restore(uuid, uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION
  public.backbeat_document_reserve(uuid, uuid, uuid, uuid, text, text, text),
  public.backbeat_document_pending_path(uuid, uuid, uuid),
  public.backbeat_document_finalize(uuid, uuid, uuid, text, bigint, text),
  public.backbeat_document_authorize_download(uuid, uuid, uuid),
  public.backbeat_document_purge_links(integer),
  public.backbeat_document_purge_claim(integer),
  public.backbeat_document_purge_finish(uuid, uuid),
  public.backbeat_document_purge_fail(uuid, uuid, text),
  public.backbeat_document_purge_status()
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
