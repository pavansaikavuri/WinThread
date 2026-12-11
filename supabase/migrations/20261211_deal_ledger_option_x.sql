-- Migration: 20261211_deal_ledger_option_x.sql
-- Description: Authoritative Feature 04 Option X schema migration (core tables + RLS + atomic invoice sequences + Option X extensions)

-- ============================================================================
-- 1. Workspaces: UPI settlement VPA and legal entity address
-- ============================================================================
ALTER TABLE IF EXISTS workspaces
  ADD COLUMN IF NOT EXISTS upi_vpa TEXT,
  ADD COLUMN IF NOT EXISTS legal_address TEXT;

-- ============================================================================
-- 2. Reconcile threads columns between setup/threads/outreach/deals
-- ============================================================================
ALTER TABLE IF EXISTS threads
  ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'discovered',
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS author TEXT,
  ADD COLUMN IF NOT EXISTS author_email TEXT,
  ADD COLUMN IF NOT EXISTS author_phone TEXT,
  ADD COLUMN IF NOT EXISTS author_company TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS content TEXT,
  ADD COLUMN IF NOT EXISTS thread_url TEXT,
  ADD COLUMN IF NOT EXISTS match_score INTEGER,
  ADD COLUMN IF NOT EXISTS match_reason TEXT,
  ADD COLUMN IF NOT EXISTS matched_keywords TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS client_gstin TEXT,
  ADD COLUMN IF NOT EXISTS place_of_supply TEXT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS contacted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS contact_method TEXT;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'threads') THEN
    UPDATE threads SET stage = 'approved' WHERE status = 'approved' AND stage = 'discovered';
  END IF;
END $$;

ALTER TABLE IF EXISTS weights DROP CONSTRAINT IF EXISTS weights_channel_check;
ALTER TABLE IF EXISTS weights ADD CONSTRAINT weights_channel_check
  CHECK (channel IN ('reddit', 'hackernews', 'bluesky', 'linkedin', 'twitter', 'email', 'other'));

-- ============================================================================
-- 3. Ensure core commercial tables exist idempotently (docs/DATABASE.md + Option X)
-- ============================================================================
CREATE TABLE IF NOT EXISTS quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID REFERENCES threads(id) ON DELETE SET NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pdf_url TEXT,
  signoff_hash CHAR(64) UNIQUE NOT NULL,
  portal_token TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'signed', 'expired')),
  source TEXT NOT NULL DEFAULT 'winthread_signal' CHECK (source IN ('winthread_signal', 'manual_import', 'crm_sync')),
  client_name TEXT,
  client_email TEXT,
  client_phone TEXT,
  company_name TEXT,
  client_gstin TEXT,
  place_of_supply TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  selected_tier TEXT DEFAULT 'recommended' CHECK (selected_tier IN ('core_pilot', 'recommended', 'full_retainer')),
  pricing_tiers JSONB NOT NULL DEFAULT '[]',
  total_cents INTEGER NOT NULL DEFAULT 0,
  tax_breakdown JSONB NOT NULL DEFAULT '{}',
  line_items JSONB NOT NULL DEFAULT '[]',
  signer_name TEXT,
  signer_ip TEXT,
  signer_user_agent TEXT,
  downsell_parent_quote_id UUID REFERENCES quotes(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ,
  signed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE IF EXISTS quotes
  ADD COLUMN IF NOT EXISTS portal_token TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS client_name TEXT,
  ADD COLUMN IF NOT EXISTS client_email TEXT,
  ADD COLUMN IF NOT EXISTS client_phone TEXT,
  ADD COLUMN IF NOT EXISTS company_name TEXT,
  ADD COLUMN IF NOT EXISTS selected_tier TEXT DEFAULT 'recommended',
  ADD COLUMN IF NOT EXISTS pricing_tiers JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS signer_name TEXT,
  ADD COLUMN IF NOT EXISTS signer_ip TEXT,
  ADD COLUMN IF NOT EXISTS signer_user_agent TEXT,
  ADD COLUMN IF NOT EXISTS downsell_parent_quote_id UUID REFERENCES quotes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_quotes_workspace_status ON quotes(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_quotes_thread ON quotes(thread_id);
CREATE INDEX IF NOT EXISTS idx_quotes_signoff_hash ON quotes(signoff_hash);
CREATE INDEX IF NOT EXISTS idx_quotes_portal_token ON quotes(portal_token);

-- ============================================================================
-- 4. Invoices + Race-Free Fiscal-Year Sequence RPC
-- ============================================================================
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id UUID NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  gst_json JSONB NOT NULL DEFAULT '{}',
  pdf_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'cancelled')),
  is_lut_export BOOLEAN NOT NULL DEFAULT FALSE,
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  payment_intent_uri TEXT,
  irn TEXT,
  ack_no TEXT,
  issued_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id, invoice_number)
);

ALTER TABLE IF EXISTS invoices
  ADD COLUMN IF NOT EXISTS is_lut_export BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS subtotal_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS payment_intent_uri TEXT;

CREATE INDEX IF NOT EXISTS idx_invoices_workspace_status ON invoices(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_quote ON invoices(quote_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_unique_active_quote ON invoices (quote_id) WHERE status <> 'cancelled';

CREATE TABLE IF NOT EXISTS invoice_sequences (
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  fiscal_year TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, fiscal_year)
);

CREATE OR REPLACE FUNCTION next_invoice_number(p_workspace_id UUID, p_fiscal_year TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_seq INTEGER;
BEGIN
  INSERT INTO invoice_sequences (workspace_id, fiscal_year, last_seq)
  VALUES (p_workspace_id, p_fiscal_year, 1)
  ON CONFLICT (workspace_id, fiscal_year)
  DO UPDATE SET last_seq = invoice_sequences.last_seq + 1
  RETURNING last_seq INTO v_seq;

  RETURN 'INV-' || p_fiscal_year || '-' || LPAD(v_seq::TEXT, 4, '0');
END;
$$;

-- ============================================================================
-- 5. Outcomes (manual_import & downsell compatible) + Verified Reviews
-- ============================================================================
CREATE TABLE IF NOT EXISTS outcomes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID REFERENCES threads(id) ON DELETE CASCADE,
  quote_id UUID REFERENCES quotes(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('won', 'lost')),
  loss_category TEXT CHECK (loss_category IN ('lead_fit_failure', 'execution_failure')),
  sub_reason TEXT,
  downsell_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  weight_delta JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE IF EXISTS outcomes
  ALTER COLUMN thread_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS quote_id UUID REFERENCES quotes(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS sub_reason TEXT,
  ADD COLUMN IF NOT EXISTS downsell_triggered BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE IF EXISTS outcomes DROP CONSTRAINT IF EXISTS outcomes_thread_id_type_key;
CREATE INDEX IF NOT EXISTS idx_outcomes_workspace_created ON outcomes(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outcomes_thread ON outcomes(thread_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outcomes_quote_type ON outcomes(quote_id, type) WHERE quote_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS verified_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id UUID NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  hash CHAR(64) UNIQUE NOT NULL,
  algorithm TEXT DEFAULT 'BLAKE3',
  nonce BYTEA NOT NULL,
  signed_at TIMESTAMPTZ DEFAULT NOW(),
  revoked BOOLEAN DEFAULT FALSE,
  token TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verified_reviews_workspace ON verified_reviews(workspace_id);
CREATE INDEX IF NOT EXISTS idx_verified_reviews_hash ON verified_reviews(hash);

-- ============================================================================
-- 6. Consolidated Row Level Security Policies
-- ============================================================================
DO $$
DECLARE
  t TEXT;
  deal_tables TEXT[] := ARRAY['quotes', 'invoices', 'invoice_sequences', 'outcomes', 'verified_reviews'];
BEGIN
  FOREACH t IN ARRAY deal_tables LOOP
    IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', t);
      EXECUTE format('DROP POLICY IF EXISTS workspace_isolation ON %I;', t);
      EXECUTE format('
        CREATE POLICY workspace_isolation ON %I
          FOR ALL
          TO authenticated
          USING (workspace_id = (NULLIF(auth.jwt() ->> ''workspace_id'', ''''))::uuid)
          WITH CHECK (workspace_id = (NULLIF(auth.jwt() ->> ''workspace_id'', ''''))::uuid);
      ', t);
    END IF;
  END LOOP;
END $$;
