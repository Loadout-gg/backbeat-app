-- Booking contracts, phase 1 (request ARCH-20261123-contracts-email r01, options A + E1).
-- Alberto's decision of 2026-12-05 on Telegram, point 2: dedicated tables, rules in the
-- database, generation and print from the browser only (no email, no integrated signature, no
-- stored PDF). Record: docs/agents/decisions/GOV-20261205-ALBERTO-TELEGRAM-DECISIONS.md
-- Product rules: Simone, request §1.2 (S1-S15) and his answers on PR #53 of 2026-12-05.
-- Spec, role matrix, retention and open points: docs/booking-contracts.md
--
-- Adds: workspace_legal_profiles, artist_bank_accounts (+ append-only change log),
-- contract_templates, contracts (+ per-year counter), and two nullable deal conditions on
-- bookings (hotel_by, ground_transport_by) with the 009 vocabulary promoter/artist/not_needed.
-- Access (RESERVED, first role rules on business data): every active member reads; only an
-- active master or admin writes legal profile, bank accounts and template; any active member
-- creates and moves contracts; nobody deletes bank accounts or contracts. The database, not the
-- client, numbers a contract and copies the bank account and legal data into it.
-- NOT APPLIED ANYWHERE. Alberto approves these exact bytes, the staging target and the order
-- and applies them, before the app version that reads the new objects. Requires 001-010;
-- independent of 011 (own role helper) and of 012. Prefix with an explicit target:
--   SET backbeat.booking_contracts_target = 'development';                 -- synthetic local
--   SET backbeat.booking_contracts_target = 'hosted:hupkygptbvnzrihrlcxv'; -- staging
-- Production has no marker table and is not an allowed target of this file.
-- Rollback (keeps every table and row): ops/supabase/booking-contracts/rollback.sql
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
  -- 005 gives bookings its (workspace_id, id) key; 009 gives transport_to_city.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'transport_to_city')
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
      WHERE oid = pg_catalog.to_regclass('public.bookings') AND relrowsecurity) THEN
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_PREREQUISITE_MISSING';
  END IF;
  -- The role rule relies on these role names existing in the membership CHECK.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
      WHERE conrelid = 'public.workspace_members'::pg_catalog.regclass AND contype = 'c'
        AND pg_catalog.pg_get_constraintdef(oid) LIKE '%admin%') THEN
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_ROLE_SET_UNEXPECTED';
  END IF;
  IF pg_catalog.to_regclass('public.contracts') IS NOT NULL
     OR pg_catalog.to_regclass('public.artist_bank_accounts') IS NOT NULL
     OR pg_catalog.to_regclass('public.workspace_legal_profiles') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'bookings'
         AND column_name IN ('hotel_by', 'ground_transport_by')) THEN
    RAISE EXCEPTION 'BOOKING_CONTRACTS_013_ALREADY_PRESENT';
  END IF;
END
$guard$;

-- ---------------------------------------------------------------------------------------------
-- Deal conditions on the booking (ordinary booking fields: any active member, 001 grants).
-- Same vocabulary as 009 transport_to_city, aligned with the promoter portal (#56).
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN hotel_by text,
  ADD COLUMN ground_transport_by text,
  ADD CONSTRAINT bookings_deal_conditions_check CHECK (
    (hotel_by IS NULL OR hotel_by IN ('promoter', 'artist', 'not_needed'))
    AND (ground_transport_by IS NULL OR ground_transport_by IN ('promoter', 'artist', 'not_needed')));

-- ---------------------------------------------------------------------------------------------
-- Role helper for this file only. Actor = auth.uid(); active membership with role master/admin.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.backbeat_contract_admin(target_workspace uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.workspace_members AS m
    WHERE m.workspace_id = target_workspace AND m.user_id = auth.uid()
      AND m.status = 'active' AND m.role IN ('master', 'admin'));
$$;
REVOKE ALL ON FUNCTION public.backbeat_contract_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backbeat_contract_admin(uuid) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- Agency legal data, one row per workspace (S5), with the agency's own bank account for a
-- booking fee paid on top (Simone, 2026-12-05) and the contract number prefix.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.workspace_legal_profiles (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  legal_name text NOT NULL,
  trading_name text,
  address text,
  vat_id text,
  signatory_name text,
  signatory_role text,
  contact_email text,
  governing_law text,
  court_seat text,
  contract_prefix text NOT NULL,
  bank_holder text,
  bank_name text,
  bank_address text,
  bank_iban text,
  bank_account_number text,
  bank_routing_code text,
  bank_bic text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT workspace_legal_profiles_prefix_check CHECK (contract_prefix ~ '^[A-Z0-9]{2,12}$'),
  CONSTRAINT workspace_legal_profiles_lengths CHECK (
    pg_catalog.char_length(legal_name) BETWEEN 1 AND 200
    AND coalesce(pg_catalog.char_length(trading_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(address), 0) <= 500
    AND coalesce(pg_catalog.char_length(vat_id), 0) <= 50
    AND coalesce(pg_catalog.char_length(signatory_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(signatory_role), 0) <= 200
    AND coalesce(pg_catalog.char_length(contact_email), 0) <= 254
    AND coalesce(pg_catalog.char_length(governing_law), 0) <= 200
    AND coalesce(pg_catalog.char_length(court_seat), 0) <= 200
    AND coalesce(pg_catalog.char_length(bank_holder), 0) <= 200
    AND coalesce(pg_catalog.char_length(bank_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(bank_address), 0) <= 500
    AND coalesce(pg_catalog.char_length(bank_iban), 0) <= 34
    AND coalesce(pg_catalog.char_length(bank_account_number), 0) <= 34
    AND coalesce(pg_catalog.char_length(bank_routing_code), 0) <= 34
    AND coalesce(pg_catalog.char_length(bank_bic), 0) <= 11)
);

-- ---------------------------------------------------------------------------------------------
-- Artist bank accounts (S1-S3): several per artist, archived instead of deleted. An artist with
-- accounts cannot be removed (financial records); removing the whole workspace still cascades.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.artist_bank_accounts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  artist_id uuid NOT NULL,
  label text,
  currency text NOT NULL,
  holder text NOT NULL,
  bank_name text,
  bank_address text,
  iban text,
  account_number text,
  routing_code text,
  bic text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT artist_bank_accounts_workspace_id_id_key UNIQUE (workspace_id, id),
  CONSTRAINT artist_bank_accounts_artist_fkey FOREIGN KEY (workspace_id, artist_id)
    REFERENCES public.artists(workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT artist_bank_accounts_currency_check CHECK (currency IN ('EUR', 'USD', 'GBP')),
  CONSTRAINT artist_bank_accounts_number_check CHECK (iban IS NOT NULL OR account_number IS NOT NULL),
  CONSTRAINT artist_bank_accounts_lengths CHECK (
    pg_catalog.char_length(holder) BETWEEN 1 AND 200
    AND coalesce(pg_catalog.char_length(label), 0) <= 100
    AND coalesce(pg_catalog.char_length(bank_name), 0) <= 200
    AND coalesce(pg_catalog.char_length(bank_address), 0) <= 500
    AND coalesce(pg_catalog.char_length(iban), 0) BETWEEN 0 AND 34
    AND coalesce(pg_catalog.char_length(account_number), 0) <= 34
    AND coalesce(pg_catalog.char_length(routing_code), 0) <= 34
    AND coalesce(pg_catalog.char_length(bic), 0) <= 11
    AND coalesce(pg_catalog.char_length(notes), 0) <= 1000)
);
CREATE INDEX artist_bank_accounts_artist_idx ON public.artist_bank_accounts (workspace_id, artist_id);

-- Append-only change log (S3: who, when, before, after). No foreign key to the account or the
-- user: the log outlives neither the workspace nor needs them to stay readable.
CREATE TABLE public.artist_bank_account_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  artist_id uuid NOT NULL,
  account_id uuid NOT NULL,
  actor_id uuid,
  action text NOT NULL CHECK (action IN ('insert', 'update', 'archive', 'unarchive')),
  before jsonb,
  after jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT pg_catalog.now()
);
CREATE INDEX artist_bank_account_changes_account_idx
  ON public.artist_bank_account_changes (workspace_id, account_id, id);

-- ---------------------------------------------------------------------------------------------
-- Workspace contract template (S6): parameter defaults. The agreement text itself is a code
-- module in phase 1; template_version says which text the defaults belong to.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.contract_templates (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  template_version text NOT NULL,
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT contract_templates_version_check CHECK (pg_catalog.char_length(template_version) BETWEEN 1 AND 50),
  CONSTRAINT contract_templates_parameters_check CHECK (
    pg_catalog.jsonb_typeof(parameters) = 'object' AND pg_catalog.pg_column_size(parameters) <= 16384)
);

-- ---------------------------------------------------------------------------------------------
-- Contracts. number, bank_snapshot and legal_snapshot are written by the database only.
-- A booking with a contract cannot be deleted (NO ACTION, checked at statement end, so removing
-- the whole workspace still cascades). At most one contract that is not cancelled per booking.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.contract_counters (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  year integer NOT NULL,
  last_seq integer NOT NULL CHECK (last_seq >= 1),
  PRIMARY KEY (workspace_id, year)
);

CREATE TABLE public.contracts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL,
  number text NOT NULL,
  number_year integer NOT NULL,
  number_seq integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  template_version text NOT NULL,
  terms jsonb NOT NULL DEFAULT '{}'::jsonb,
  parameter_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  bank_account_id uuid,
  bank_snapshot jsonb,
  legal_snapshot jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  sent_at timestamptz,
  signed_at timestamptz,
  cancelled_at timestamptz,
  CONSTRAINT contracts_workspace_id_id_key UNIQUE (workspace_id, id),
  CONSTRAINT contracts_number_key UNIQUE (workspace_id, number),
  CONSTRAINT contracts_sequence_key UNIQUE (workspace_id, number_year, number_seq),
  CONSTRAINT contracts_booking_fkey FOREIGN KEY (workspace_id, booking_id)
    REFERENCES public.bookings(workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT contracts_bank_account_fkey FOREIGN KEY (workspace_id, bank_account_id)
    REFERENCES public.artist_bank_accounts(workspace_id, id) ON DELETE NO ACTION,
  CONSTRAINT contracts_status_check CHECK (status IN ('draft', 'sent', 'signed', 'cancelled')),
  CONSTRAINT contracts_version_check CHECK (pg_catalog.char_length(template_version) BETWEEN 1 AND 50),
  CONSTRAINT contracts_json_check CHECK (
    pg_catalog.jsonb_typeof(terms) = 'object' AND pg_catalog.pg_column_size(terms) <= 32768
    AND pg_catalog.jsonb_typeof(parameter_overrides) = 'object'
    AND pg_catalog.pg_column_size(parameter_overrides) <= 16384),
  -- A contract that left draft always carries what was printed on it.
  CONSTRAINT contracts_frozen_check CHECK (
    status IN ('draft', 'cancelled') OR (bank_snapshot IS NOT NULL AND legal_snapshot IS NOT NULL))
);
CREATE UNIQUE INDEX contracts_one_open_per_booking
  ON public.contracts (workspace_id, booking_id) WHERE status <> 'cancelled';

-- ---------------------------------------------------------------------------------------------
-- Triggers.
-- ---------------------------------------------------------------------------------------------

-- Bank account rows: stamp, keep identity, and write exactly one log row per real change.
CREATE FUNCTION public.backbeat_bank_account_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  change text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    change := 'insert';
  ELSIF pg_catalog.to_jsonb(NEW) - 'updated_at' = pg_catalog.to_jsonb(OLD) - 'updated_at' THEN
    RETURN NULL;
  ELSIF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    change := 'archive';
  ELSIF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN
    change := 'unarchive';
  ELSE
    change := 'update';
  END IF;
  INSERT INTO public.artist_bank_account_changes (workspace_id, artist_id, account_id, actor_id, action, before, after)
  VALUES (NEW.workspace_id, NEW.artist_id, NEW.id, auth.uid(), change,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE pg_catalog.to_jsonb(OLD) END, pg_catalog.to_jsonb(NEW));
  RETURN NULL;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_bank_account_log() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER artist_bank_accounts_log AFTER INSERT OR UPDATE ON public.artist_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_bank_account_log();

CREATE FUNCTION public.backbeat_bank_account_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.artist_id IS DISTINCT FROM OLD.artist_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_IDENTITY_IS_FIXED' USING ERRCODE = 'BB044';
  END IF;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_bank_account_stamp() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER artist_bank_accounts_stamp BEFORE UPDATE ON public.artist_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_bank_account_stamp();

-- BB044: the change log is append-only for every role, the owner included.
CREATE FUNCTION public.backbeat_bank_log_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  -- Removing the whole workspace still removes its log (cascade, workspace row already gone).
  IF TG_OP = 'DELETE' AND pg_catalog.pg_trigger_depth() > 1
     AND NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'BANK_ACCOUNT_LOG_IS_APPEND_ONLY' USING ERRCODE = 'BB044';
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_bank_log_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER artist_bank_account_changes_append_only BEFORE UPDATE OR DELETE ON public.artist_bank_account_changes
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_bank_log_guard();
CREATE TRIGGER artist_bank_account_changes_no_truncate BEFORE TRUNCATE ON public.artist_bank_account_changes
  FOR EACH STATEMENT EXECUTE FUNCTION public.backbeat_bank_log_guard();

-- Legal profile and template: stamp who and when.
CREATE FUNCTION public.backbeat_contract_settings_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
      OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'CONTRACT_SETTINGS_IDENTITY_IS_FIXED' USING ERRCODE = 'BB044';
  END IF;
  NEW.updated_at := pg_catalog.now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_contract_settings_stamp() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER workspace_legal_profiles_stamp BEFORE INSERT OR UPDATE ON public.workspace_legal_profiles
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_contract_settings_stamp();
CREATE TRIGGER contract_templates_stamp BEFORE INSERT OR UPDATE ON public.contract_templates
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_contract_settings_stamp();

-- What is printed about the bank account and the agency. Read by the contract trigger only.
CREATE FUNCTION public.backbeat_contract_snapshots(
  p_workspace_id uuid, p_booking_id uuid, p_bank_account_id uuid,
  OUT bank jsonb, OUT legal jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  booking_artist uuid;
BEGIN
  SELECT pg_catalog.jsonb_build_object('legal_name', p.legal_name, 'trading_name', p.trading_name,
      'address', p.address, 'vat_id', p.vat_id, 'signatory_name', p.signatory_name,
      'signatory_role', p.signatory_role, 'contact_email', p.contact_email,
      'governing_law', p.governing_law, 'court_seat', p.court_seat,
      'bank_holder', p.bank_holder, 'bank_name', p.bank_name, 'bank_address', p.bank_address,
      'bank_iban', p.bank_iban, 'bank_account_number', p.bank_account_number,
      'bank_routing_code', p.bank_routing_code, 'bank_bic', p.bank_bic)
    INTO legal FROM public.workspace_legal_profiles AS p WHERE p.workspace_id = p_workspace_id;
  IF p_bank_account_id IS NULL THEN RETURN; END IF;
  SELECT b.artist_id INTO booking_artist FROM public.bookings AS b
    WHERE b.workspace_id = p_workspace_id AND b.id = p_booking_id;
  -- BB042: the account must be a current account of the booking's own artist.
  SELECT pg_catalog.jsonb_build_object('account_id', a.id, 'label', a.label, 'currency', a.currency,
      'holder', a.holder, 'bank_name', a.bank_name, 'bank_address', a.bank_address, 'iban', a.iban,
      'account_number', a.account_number, 'routing_code', a.routing_code, 'bic', a.bic)
    INTO bank FROM public.artist_bank_accounts AS a
    WHERE a.workspace_id = p_workspace_id AND a.id = p_bank_account_id
      AND a.artist_id = booking_artist AND a.archived_at IS NULL
    FOR KEY SHARE;
  IF bank IS NULL THEN
    RAISE EXCEPTION 'CONTRACT_BANK_ACCOUNT_NOT_USABLE' USING ERRCODE = 'BB042';
  END IF;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_contract_snapshots(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- One trigger owns the contract lifecycle.
--  INSERT: always a draft; number allocated under the per-year counter lock from the agency
--    prefix (BB043 without a legal profile); snapshots taken by the database.
--  UPDATE while draft: terms, overrides, account and template version may change; snapshots are
--    taken again on every draft write, including the write that sends it (Simone: a draft can be
--    regenerated with the new account).
--  After draft: only the status moves (BB041 for anything else). draft -> sent -> signed;
--    draft, sent or signed -> cancelled; cancelled is final (BB040).
CREATE FUNCTION public.backbeat_contract_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  prefix text;
  issue_year integer;
  next_seq integer;
  snap record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT p.contract_prefix INTO prefix FROM public.workspace_legal_profiles AS p
      WHERE p.workspace_id = NEW.workspace_id;
    IF prefix IS NULL THEN
      RAISE EXCEPTION 'CONTRACT_LEGAL_PROFILE_MISSING' USING ERRCODE = 'BB043';
    END IF;
    issue_year := pg_catalog.date_part('year', pg_catalog.now() AT TIME ZONE 'UTC')::integer;
    INSERT INTO public.contract_counters AS c (workspace_id, year, last_seq)
      VALUES (NEW.workspace_id, issue_year, 1)
      ON CONFLICT (workspace_id, year) DO UPDATE SET last_seq = c.last_seq + 1
      RETURNING c.last_seq INTO next_seq;
    NEW.status := 'draft';
    NEW.number_year := issue_year;
    NEW.number_seq := next_seq;
    -- Three digits is the minimum width: lpad would cut 1000 down to 100.
    NEW.number := prefix || '-' || issue_year::text || '-'
      || pg_catalog.lpad(next_seq::text, GREATEST(3, pg_catalog.char_length(next_seq::text)), '0');
    NEW.created_by := auth.uid();
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := NEW.created_at;
    NEW.sent_at := NULL; NEW.signed_at := NULL; NEW.cancelled_at := NULL;
    SELECT * INTO snap FROM public.backbeat_contract_snapshots(NEW.workspace_id, NEW.booking_id, NEW.bank_account_id);
    NEW.bank_snapshot := snap.bank; NEW.legal_snapshot := snap.legal;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.booking_id IS DISTINCT FROM OLD.booking_id OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.number_year IS DISTINCT FROM OLD.number_year OR NEW.number_seq IS DISTINCT FROM OLD.number_seq
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'CONTRACT_IS_FROZEN' USING ERRCODE = 'BB041';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'draft' AND NEW.status IN ('sent', 'cancelled'))
    OR (OLD.status = 'sent' AND NEW.status IN ('signed', 'cancelled'))
    OR (OLD.status = 'signed' AND NEW.status = 'cancelled')) THEN
    RAISE EXCEPTION 'CONTRACT_TRANSITION_NOT_ALLOWED' USING ERRCODE = 'BB040';
  END IF;
  IF OLD.status = 'draft' THEN
    IF NEW.status = 'cancelled' THEN
      -- A cancelled draft keeps whatever it held; nothing new is read.
      NEW.bank_snapshot := OLD.bank_snapshot; NEW.legal_snapshot := OLD.legal_snapshot;
    ELSE
      SELECT * INTO snap FROM public.backbeat_contract_snapshots(NEW.workspace_id, NEW.booking_id, NEW.bank_account_id);
      NEW.bank_snapshot := snap.bank; NEW.legal_snapshot := snap.legal;
    END IF;
  ELSIF NEW.terms IS DISTINCT FROM OLD.terms OR NEW.parameter_overrides IS DISTINCT FROM OLD.parameter_overrides
     OR NEW.bank_account_id IS DISTINCT FROM OLD.bank_account_id
     OR NEW.bank_snapshot IS DISTINCT FROM OLD.bank_snapshot
     OR NEW.legal_snapshot IS DISTINCT FROM OLD.legal_snapshot
     OR NEW.template_version IS DISTINCT FROM OLD.template_version THEN
    RAISE EXCEPTION 'CONTRACT_IS_FROZEN' USING ERRCODE = 'BB041';
  END IF;
  -- Transition instants come from the database, never from the client.
  NEW.sent_at := OLD.sent_at; NEW.signed_at := OLD.signed_at; NEW.cancelled_at := OLD.cancelled_at;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'sent' THEN NEW.sent_at := pg_catalog.clock_timestamp();
    ELSIF NEW.status = 'signed' THEN NEW.signed_at := pg_catalog.clock_timestamp();
    ELSE NEW.cancelled_at := pg_catalog.clock_timestamp();
    END IF;
  END IF;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.backbeat_contract_lifecycle() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER contracts_lifecycle BEFORE INSERT OR UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.backbeat_contract_lifecycle();

-- ---------------------------------------------------------------------------------------------
-- RLS and grants. Read: active member. Settings writes: active master/admin. Contracts: active
-- member. No DELETE anywhere; the counter has no grant at all.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.workspace_legal_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artist_bank_account_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_legal_profiles, public.artist_bank_accounts,
  public.artist_bank_account_changes, public.contract_templates, public.contract_counters,
  public.contracts FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.workspace_legal_profiles, public.artist_bank_accounts,
  public.artist_bank_account_changes, public.contract_templates, public.contracts TO authenticated;
GRANT INSERT (workspace_id, legal_name, trading_name, address, vat_id, signatory_name, signatory_role,
  contact_email, governing_law, court_seat, contract_prefix, bank_holder, bank_name, bank_address,
  bank_iban, bank_account_number, bank_routing_code, bank_bic) ON public.workspace_legal_profiles TO authenticated;
GRANT UPDATE (legal_name, trading_name, address, vat_id, signatory_name, signatory_role,
  contact_email, governing_law, court_seat, contract_prefix, bank_holder, bank_name, bank_address,
  bank_iban, bank_account_number, bank_routing_code, bank_bic) ON public.workspace_legal_profiles TO authenticated;
GRANT INSERT (id, workspace_id, artist_id, label, currency, holder, bank_name, bank_address, iban,
  account_number, routing_code, bic, notes) ON public.artist_bank_accounts TO authenticated;
GRANT UPDATE (label, currency, holder, bank_name, bank_address, iban, account_number, routing_code,
  bic, notes, archived_at) ON public.artist_bank_accounts TO authenticated;
GRANT INSERT (workspace_id, template_version, parameters) ON public.contract_templates TO authenticated;
GRANT UPDATE (template_version, parameters) ON public.contract_templates TO authenticated;
GRANT INSERT (id, workspace_id, booking_id, template_version, terms, parameter_overrides, bank_account_id)
  ON public.contracts TO authenticated;
GRANT UPDATE (status, template_version, terms, parameter_overrides, bank_account_id)
  ON public.contracts TO authenticated;

CREATE POLICY workspace_legal_profile_read ON public.workspace_legal_profiles FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));
CREATE POLICY workspace_legal_profile_insert ON public.workspace_legal_profiles FOR INSERT TO authenticated
  WITH CHECK (public.backbeat_contract_admin(workspace_id));
CREATE POLICY workspace_legal_profile_update ON public.workspace_legal_profiles FOR UPDATE TO authenticated
  USING (public.backbeat_contract_admin(workspace_id)) WITH CHECK (public.backbeat_contract_admin(workspace_id));

CREATE POLICY artist_bank_account_read ON public.artist_bank_accounts FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));
CREATE POLICY artist_bank_account_insert ON public.artist_bank_accounts FOR INSERT TO authenticated
  WITH CHECK (public.backbeat_contract_admin(workspace_id));
CREATE POLICY artist_bank_account_update ON public.artist_bank_accounts FOR UPDATE TO authenticated
  USING (public.backbeat_contract_admin(workspace_id)) WITH CHECK (public.backbeat_contract_admin(workspace_id));
CREATE POLICY artist_bank_account_change_read ON public.artist_bank_account_changes FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));

CREATE POLICY contract_template_read ON public.contract_templates FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));
CREATE POLICY contract_template_insert ON public.contract_templates FOR INSERT TO authenticated
  WITH CHECK (public.backbeat_contract_admin(workspace_id));
CREATE POLICY contract_template_update ON public.contract_templates FOR UPDATE TO authenticated
  USING (public.backbeat_contract_admin(workspace_id)) WITH CHECK (public.backbeat_contract_admin(workspace_id));

CREATE POLICY contract_read ON public.contracts FOR SELECT TO authenticated
  USING (public.backbeat_is_active_member(workspace_id));
CREATE POLICY contract_insert ON public.contracts FOR INSERT TO authenticated
  WITH CHECK (public.backbeat_is_active_member(workspace_id));
CREATE POLICY contract_update ON public.contracts FOR UPDATE TO authenticated
  USING (public.backbeat_is_active_member(workspace_id)) WITH CHECK (public.backbeat_is_active_member(workspace_id));

NOTIFY pgrst, 'reload schema';
COMMIT;
