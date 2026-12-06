-- Conservative rollback of ops/supabase/recoverable-deletion/proposal.sql. Loses nothing.
-- Redeploy the app version that deletes directly (and does not call the trash functions) first.
--  1. Every row still in the trash becomes an ordinary row again (same id, same relations),
--     logged as 'restored' with no actor. Nothing is purged by a rollback.
--  2. Members get DELETE back on promoters, bookings and events (the pre-trash behaviour, with
--     the 007 / 008 blocks still in force) and lose EXECUTE on the two entry points.
-- KEEPS the retention columns, the log, the guards and the functions.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as the proposal: SET backbeat.recoverable_deletion_target = '...';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.recoverable_deletion_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'RECOVERABLE_DELETION_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.recoverable_deletion_log') IS NULL THEN
    RAISE EXCEPTION 'RECOVERABLE_DELETION_NOT_PRESENT';
  END IF;
END
$guard$;

INSERT INTO public.recoverable_deletion_log (workspace_id, kind, record_id, action, actor_id, generation)
  SELECT workspace_id, 'promoter', id, 'restored', NULL::uuid, trash_generation + 1 FROM public.promoters WHERE trashed_at IS NOT NULL
  UNION ALL
  SELECT workspace_id, 'booking', id, 'restored', NULL::uuid, trash_generation + 1 FROM public.bookings WHERE trashed_at IS NOT NULL
  UNION ALL
  SELECT workspace_id, 'event', id, 'restored', NULL::uuid, trash_generation + 1 FROM public.events WHERE trashed_at IS NOT NULL;
UPDATE public.promoters SET trashed_at = NULL, trashed_by = NULL, restore_until = NULL,
  trash_generation = trash_generation + 1 WHERE trashed_at IS NOT NULL;
UPDATE public.bookings SET trashed_at = NULL, trashed_by = NULL, restore_until = NULL,
  trash_generation = trash_generation + 1 WHERE trashed_at IS NOT NULL;
UPDATE public.events SET trashed_at = NULL, trashed_by = NULL, restore_until = NULL,
  trash_generation = trash_generation + 1 WHERE trashed_at IS NOT NULL;

REVOKE EXECUTE ON FUNCTION public.backbeat_trash_move(uuid, text, uuid),
  public.backbeat_trash_restore(uuid, text, uuid) FROM authenticated;
GRANT DELETE ON public.promoters, public.bookings, public.events TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
