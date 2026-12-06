-- Non-destructive rollback of migrations/013_booking_contracts.sql. Redeploy the app version
-- that does not use contracts first. Closes the feature to members: revokes every member
-- privilege on the six new tables and EXECUTE on the role helper. KEEPS every table, row,
-- trigger and function, the two booking columns and their values: contracts, bank accounts and
-- the change log are financial records. Dropping them is a separate destructive operation that
-- Alberto authorizes on its own; no script for it is provided.
-- NOT APPLIED ANYWHERE. RESERVED: Alberto approves these exact bytes, target and order.
-- Same explicit target as 013: SET backbeat.booking_contracts_target = '...';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $guard$
DECLARE
  target text := pg_catalog.current_setting('backbeat.booking_contracts_target', true);
  expected_id text;
  expected_environment text;
BEGIN
  IF target = 'development' THEN
    expected_id := 'backbeat-dev'; expected_environment := 'development';
  ELSIF target = 'hosted:hupkygptbvnzrihrlcxv' THEN
    expected_id := 'backbeat-staging'; expected_environment := 'staging';
  ELSE
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_TARGET_NOT_EXPLICIT';
  END IF;
  IF pg_catalog.to_regclass('public.runtime_environment') IS NULL THEN
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_MARKER_MISSING';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM public.runtime_environment) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.runtime_environment
    WHERE id = expected_id AND environment = expected_environment AND synthetic_only IS TRUE
  ) THEN
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_MARKER_MISMATCH';
  END IF;
  IF pg_catalog.to_regclass('public.contracts') IS NULL THEN
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_NOT_PRESENT';
  END IF;
END
$guard$;

REVOKE ALL ON TABLE public.workspace_legal_profiles, public.artist_bank_accounts,
  public.artist_bank_account_changes, public.contract_templates, public.contract_counters,
  public.contracts FROM PUBLIC, anon, authenticated;
-- A table-level REVOKE leaves column-level grants in place: name them, exactly as 013 granted them.
REVOKE INSERT (workspace_id, legal_name, trading_name, address, vat_id, signatory_name, signatory_role,
  contact_email, governing_law, court_seat, contract_prefix, bank_holder, bank_name, bank_address,
  bank_iban, bank_account_number, bank_routing_code, bank_bic) ON public.workspace_legal_profiles FROM authenticated;
REVOKE UPDATE (legal_name, trading_name, address, vat_id, signatory_name, signatory_role,
  contact_email, governing_law, court_seat, contract_prefix, bank_holder, bank_name, bank_address,
  bank_iban, bank_account_number, bank_routing_code, bank_bic) ON public.workspace_legal_profiles FROM authenticated;
REVOKE INSERT (id, workspace_id, artist_id, label, currency, holder, bank_name, bank_address, iban,
  account_number, routing_code, bic, notes) ON public.artist_bank_accounts FROM authenticated;
REVOKE UPDATE (label, currency, holder, bank_name, bank_address, iban, account_number, routing_code,
  bic, notes, archived_at) ON public.artist_bank_accounts FROM authenticated;
REVOKE INSERT (workspace_id, template_version, parameters) ON public.contract_templates FROM authenticated;
REVOKE UPDATE (template_version, parameters) ON public.contract_templates FROM authenticated;
REVOKE INSERT (id, workspace_id, booking_id, template_version, terms, parameter_overrides, bank_account_id)
  ON public.contracts FROM authenticated;
REVOKE UPDATE (status, template_version, terms, parameter_overrides, bank_account_id)
  ON public.contracts FROM authenticated;
REVOKE ALL ON FUNCTION public.backbeat_contract_admin(uuid) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
