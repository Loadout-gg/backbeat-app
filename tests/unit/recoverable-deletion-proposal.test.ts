// STATIC source contracts only. These do not parse or execute PostgreSQL.
// Behavioral fixtures: tests/sql/recoverable-deletion.sql (manual, throwaway cluster, not CI).
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const dir = "ops/supabase/recoverable-deletion"
const proposal = read(`${dir}/proposal.sql`)
const rollback = read(`${dir}/rollback.sql`)
const code = (sql: string) => sql.replace(/--.*$/gm, "")
const functionBody = (name: string) => code(proposal).split(`CREATE FUNCTION public.${name}(`)[1]?.split("$function$;")[0] ?? ""

it("STATIC: the trash proposal is not a numbered migration and no app code calls it yet", () => {
  expect(readdirSync("migrations").filter(name => /trash|recoverable/i.test(name))).toEqual([])
  for (const path of ["lib/actions/promoters.ts", "lib/actions/bookings.ts", "lib/actions/events.ts"]) {
    expect(read(path), path).not.toMatch(/backbeat_trash_|trashed_at/)
  }
  expect(existsSync("docs/recoverable-deletion.md")).toBe(true)
})

it("STATIC: proposal and rollback need an explicit development or staging target, never production", () => {
  for (const sql of [proposal, rollback]) {
    expect(sql).toContain("current_setting('backbeat.recoverable_deletion_target', true)")
    expect(sql).toContain("ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN\n    expected_id := 'backbeat-staging'; expected_environment := 'staging';")
    for (const refusal of ["TARGET_NOT_EXPLICIT", "MARKER_MISSING", "MARKER_MISMATCH"]) expect(sql).toContain(`RECOVERABLE_DELETION_${refusal}`)
    expect(sql).toContain("SET LOCAL lock_timeout")
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1)
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true)
  }
})

it("STATIC: thirty periods of 24 hours, one place", () => {
  expect(proposal.match(/INTERVAL '[^']+'/g)).toEqual(["INTERVAL '720 hours'"])
  // The restore deadline is read from the clock after the row lock, not the transaction start.
  expect(proposal).toContain("IF NOT (pg_catalog.clock_timestamp() < cutoff) THEN")
  // And the window starts at the real move instant, read after the lock and the eligibility test.
  expect(proposal).toContain("moved := pg_catalog.clock_timestamp();\n  cutoff := public.backbeat_trash_cutoff(moved);")
  expect(proposal).not.toContain("moved timestamptz := pg_catalog.now()")
})

it("STATIC: members get move and restore only; purge and helpers stay closed; hard delete is revoked", () => {
  const sql = code(proposal)
  expect(sql).toContain("REVOKE DELETE ON public.promoters, public.bookings, public.events FROM authenticated;")
  expect(sql.match(/GRANT EXECUTE ON FUNCTION ([\s\S]*?) TO authenticated;/g)).toHaveLength(1)
  expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.backbeat_trash_move\(uuid, text, uuid\),\s+public\.backbeat_trash_restore\(uuid, text, uuid\) TO authenticated;/)
  expect(sql).not.toMatch(/GRANT[^;]*backbeat_trash_purge/)
  expect(sql.match(/GRANT [A-Z, ]+ ON public\.\w+ TO authenticated;/g)).toEqual(["GRANT SELECT ON public.recoverable_deletion_log TO authenticated;"])
  // The three tables keep their policies; the only new policy is the read policy of the log.
  expect(sql.match(/CREATE POLICY (\w+)/g)).toEqual(["CREATE POLICY recoverable_deletion_log_read"])
  expect(sql).not.toMatch(/(?:ALTER|DROP) POLICY/)
  // The actor is the session user, never a parameter.
  expect(sql).not.toMatch(/p_actor|p_user/)
  // No trashed value in the commercial status.
  expect(sql).not.toMatch(/status\s*=\s*'trashed'|'trashed'\s*\)\s*;\s*--\s*status/)
})

it("STATIC: nothing in the proposal deletes a row except the operator purge, and the rollback deletes nothing", () => {
  expect(code(proposal).match(/DELETE FROM/g)).toHaveLength(1)
  expect(code(proposal)).not.toMatch(/\bTRUNCATE\b|\bDROP (?:TABLE|COLUMN)\b|CASCADE;/)
  expect(code(rollback)).not.toMatch(/\bDELETE FROM\b|\bTRUNCATE\b|\bDROP\b/)
  expect(rollback).toContain("GRANT DELETE ON public.promoters, public.bookings, public.events TO authenticated;")
})

it("STATIC: optional 013 contracts of any status block both move and purge under the booking lock", () => {
  const blocker = functionBody("backbeat_trash_blocker")
  expect(blocker).toMatch(/IF pg_catalog\.to_regclass\('public\.contracts'\) IS NOT NULL THEN\s+IF EXISTS \(SELECT 1 FROM public\.contracts\s+WHERE workspace_id = p_workspace_id AND booking_id = p_id\) THEN\s+RETURN 'blocked_contracts';/)
  expect(functionBody("backbeat_trash_move")).toMatch(/FOR UPDATE[\s\S]+backbeat_trash_blocker\(p_kind, p_workspace_id, p_id\)/)
  expect(functionBody("backbeat_trash_purge")).toMatch(/FOR UPDATE SKIP LOCKED[\s\S]+backbeat_trash_blocker\(current_kind, item\.workspace_id, item\.id\)[\s\S]+left_in_place := left_in_place \+ 1;\s+CONTINUE;/)
})

it("STATIC: when 013 is present, new contract links take the workspace-scoped booking lock", () => {
  expect(code(proposal)).toMatch(/IF pg_catalog\.to_regclass\('public\.contracts'\) IS NOT NULL THEN\s+CREATE TRIGGER contracts_booking_not_trashed BEFORE INSERT OR UPDATE OF workspace_id, booking_id ON public\.contracts\s+FOR EACH ROW EXECUTE FUNCTION public\.backbeat_trash_block_link\('bookings', 'booking_id'\);/)
  expect(functionBody("backbeat_trash_block_link")).toMatch(/WHERE id = \$1 AND workspace_id = \$2 FOR KEY SHARE[\s\S]+PARENT_RECORD_IS_IN_TRASH/)
})

it("STATIC: composed booking eligibility refuses a transaction snapshot that cannot see newly committed links", () => {
  expect(functionBody("backbeat_trash_blocker")).toMatch(/current_setting\('transaction_isolation'\) IN \('repeatable read', 'serializable'\)[\s\S]+RECOVERABLE_DELETION_CONTRACTS_REQUIRE_READ_COMMITTED/)
})

it("STATIC: a nested artist FK update cannot strip a trashed event's artist in a surviving workspace", () => {
  const guard = functionBody("backbeat_trash_guard")
  expect(guard).toMatch(/IF OLD\.trashed_at IS NOT NULL AND NEW\.trashed_at IS NOT NULL THEN[\s\S]+ELSIF TG_RELID = 'public\.events'::pg_catalog\.regclass THEN\s+IF NEW\.artist_id IS DISTINCT FROM OLD\.artist_id\s+AND EXISTS \(SELECT 1 FROM public\.workspaces WHERE id = OLD\.workspace_id\) THEN\s+RAISE EXCEPTION 'RECORD_TRASH_STATE_IS_PROTECTED'/)
  expect(code(proposal)).toMatch(/CREATE TRIGGER events_trash_guard BEFORE INSERT OR UPDATE ON public\.events\s+FOR EACH ROW EXECUTE FUNCTION public\.backbeat_trash_guard\(\);/)
})
