-- Migration: 20261101_base_schema.sql
-- Description: Authoritative idempotent base schema for all 18 WinThread tables and analytics views
-- Matches docs/DATABASE.md, lib/actions/* runtime contracts, and downstream RLS/Option-X/Bayesian migrations.

-- ============================================================================
-- 1. Core Tables
-- ============================================================================
CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  domain TEXT UNIQUE,
  owner_id UUID,
  gstin TEXT,
  state_code TEXT,
  upi_vpa TEXT,
  legal_address TEXT,
  currency TEXT DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  timezone TEXT DEFAULT 'Asia/Kolkata',
  plan TEXT DEFAULT 'beta' CHECK (plan IN ('beta', 'pro', 'enterprise')),
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspaces_domain ON workspaces(domain);
CREATE INDEX IF NOT EXISTS idx_workspaces_status ON workspaces(status);
CREATE INDEX IF NOT EXISTS idx_workspaces_owner_id ON workspaces(owner_id);

CREATE TABLE IF NOT EXISTS icp_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  services TEXT[] NOT NULL DEFAULT '{}',
  buyer_titles TEXT[] NOT NULL DEFAULT '{}',
  pain_points TEXT[] NOT NULL DEFAULT '{}',
  buying_signals TEXT[] NOT NULL DEFAULT '{}',
  negative_keywords TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id)
);

CREATE TABLE IF NOT EXISTS raw_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT,
  content TEXT NOT NULL,
  author TEXT,
  thread_url TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  ingested_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT raw_signals_source_external_id_key UNIQUE (source, external_id)
);

CREATE TABLE IF NOT EXISTS threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  raw_signal_id UUID REFERENCES raw_signals(id) ON DELETE SET NULL,
  source_thread_id TEXT,
  source TEXT,
  source_channel TEXT DEFAULT 'other' CHECK (
    source_channel IN ('reddit', 'hackernews', 'bluesky', 'linkedin', 'twitter', 'email', 'other')
  ),
  external_id TEXT,
  post_text TEXT,
  url TEXT,
  title TEXT,
  content TEXT,
  thread_url TEXT,
  author TEXT,
  author_handle TEXT,
  author_name TEXT,
  author_email TEXT,
  author_phone TEXT,
  author_company TEXT,
  company_name TEXT,
  posted_at TIMESTAMPTZ DEFAULT NOW(),
  score INTEGER CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  match_score INTEGER CHECK (match_score IS NULL OR (match_score >= 0 AND match_score <= 100)),
  match_reason TEXT,
  matched_keywords TEXT[] NOT NULL DEFAULT '{}',
  weight_json JSONB NOT NULL DEFAULT '{}',
  stage TEXT NOT NULL DEFAULT 'discovered' CHECK (
    stage IN ('discovered', 'approved', 'contacted', 'qualified', 'quote_sent', 'won', 'lost')
  ),
  status TEXT DEFAULT 'new',
  dismissal_reason TEXT,
  client_gstin TEXT,
  place_of_supply TEXT,
  approved_at TIMESTAMPTZ,
  contacted_at TIMESTAMPTZ,
  contact_method TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (source_thread_id, workspace_id),
  UNIQUE (workspace_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_threads_workspace_stage ON threads(workspace_id, stage);
CREATE INDEX IF NOT EXISTS idx_threads_workspace_created ON threads(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_threads_workspace_score ON threads(workspace_id, score DESC);
CREATE INDEX IF NOT EXISTS idx_threads_workspace_match_score ON threads(workspace_id, match_score DESC);
CREATE INDEX IF NOT EXISTS idx_threads_source_thread_id ON threads(source_thread_id, workspace_id);

CREATE TABLE IF NOT EXISTS outcomes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID REFERENCES threads(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('won', 'lost')),
  loss_category TEXT CHECK (loss_category IN ('lead_fit_failure', 'execution_failure')),
  weight_delta JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outcomes_workspace_created ON outcomes(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outcomes_thread ON outcomes(thread_id);

CREATE TABLE IF NOT EXISTS quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID REFERENCES threads(id) ON DELETE SET NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pdf_url TEXT,
  signoff_hash CHAR(64) UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'signed', 'expired')),
  source TEXT NOT NULL DEFAULT 'winthread_signal' CHECK (source IN ('winthread_signal', 'manual_import', 'crm_sync')),
  client_gstin TEXT,
  place_of_supply TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD')),
  total_cents INTEGER NOT NULL DEFAULT 0,
  tax_breakdown JSONB NOT NULL DEFAULT '{}',
  line_items JSONB NOT NULL DEFAULT '[]',
  sent_at TIMESTAMPTZ,
  signed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_quotes_workspace_status ON quotes(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_quotes_thread ON quotes(thread_id);
CREATE INDEX IF NOT EXISTS idx_quotes_signoff_hash ON quotes(signoff_hash);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id UUID NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  gst_json JSONB NOT NULL DEFAULT '{}',
  pdf_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'cancelled')),
  irn TEXT,
  ack_no TEXT,
  issued_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_invoices_workspace_status ON invoices(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_quote ON invoices(quote_id);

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
-- 2. Supporting & Telemetry Tables
-- ============================================================================
CREATE TABLE IF NOT EXISTS keyword_weights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  keyword TEXT NOT NULL,
  weight NUMERIC(4,2) NOT NULL DEFAULT 1.00 CHECK (weight >= 0.25 AND weight <= 2.50),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id, keyword)
);

CREATE INDEX IF NOT EXISTS idx_keyword_weights_workspace ON keyword_weights(workspace_id);

CREATE TABLE IF NOT EXISTS weights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (
    channel IN ('reddit', 'hackernews', 'bluesky', 'linkedin', 'twitter', 'email', 'other')
  ),
  weight NUMERIC(4,2) NOT NULL DEFAULT 1.00 CHECK (weight >= 0.25 AND weight <= 2.50),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id, channel)
);

CREATE TABLE IF NOT EXISTS communication_consent (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'linkedin', 'phone')),
  consented BOOLEAN NOT NULL DEFAULT FALSE,
  consented_at TIMESTAMPTZ,
  withdrawn_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (thread_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_communication_consent_thread ON communication_consent(thread_id);

CREATE TABLE IF NOT EXISTS suppressions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  prospect_identifier TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'linkedin', 'phone', 'all')),
  reason TEXT NOT NULL,
  suppressed_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id, prospect_identifier, channel)
);

CREATE INDEX IF NOT EXISTS idx_suppressions_workspace_prospect ON suppressions(workspace_id, prospect_identifier);

CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES threads(id) ON DELETE SET NULL,
  user_id UUID,
  event_type TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}',
  timestamp TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_workspace_timestamp ON events(workspace_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_thread ON events(thread_id);
CREATE INDEX IF NOT EXISTS idx_events_type ON events(event_type);

CREATE TABLE IF NOT EXISTS event_log (
  id BIGSERIAL PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES threads(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  flagged_fields TEXT[] NOT NULL DEFAULT '{}',
  timestamp TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_event_log_workspace_timestamp ON event_log(workspace_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_event_log_thread ON event_log(thread_id);

CREATE TABLE IF NOT EXISTS job_failures (
  id BIGSERIAL PRIMARY KEY,
  job_name TEXT NOT NULL,
  workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
  payload_json JSONB NOT NULL DEFAULT '{}',
  error TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_failures_job_retry ON job_failures(job_name, next_retry_at) WHERE resolved_at IS NULL;

CREATE TABLE IF NOT EXISTS llm_usage (
  id BIGSERIAL PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  call_type TEXT NOT NULL CHECK (call_type IN ('icp_extraction', 'scoring', 'quote_gen', 'call_script')),
  provider TEXT NOT NULL CHECK (provider IN ('groq', 'together', 'openrouter')),
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (workspace_id, date, call_type, provider)
);

CREATE INDEX IF NOT EXISTS idx_llm_usage_workspace_date ON llm_usage(workspace_id, date DESC);

CREATE TABLE IF NOT EXISTS weight_change_log (
  id BIGSERIAL PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel TEXT,
  keyword TEXT,
  old_weight NUMERIC(4,2) NOT NULL,
  new_weight NUMERIC(4,2) NOT NULL,
  outcome_count INTEGER NOT NULL DEFAULT 1,
  outcome_type TEXT NOT NULL CHECK (outcome_type IN ('won', 'lead_fit_failure', 'execution_failure')),
  timestamp TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weight_change_log_workspace_timestamp ON weight_change_log(workspace_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_weight_change_log_channel_keyword ON weight_change_log(workspace_id, channel, keyword);

CREATE TABLE IF NOT EXISTS outreach_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('linkedin', 'email', 'whatsapp', 'phone')),
  message_text TEXT NOT NULL,
  sent_at TIMESTAMPTZ,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outreach_log_thread ON outreach_log(thread_id);
CREATE INDEX IF NOT EXISTS idx_outreach_log_idempotency ON outreach_log(idempotency_key);

-- ============================================================================
-- 3. Views & Materialized Views
-- ============================================================================
CREATE MATERIALIZED VIEW IF NOT EXISTS mv_precision_at_10 AS
SELECT
  t.workspace_id,
  date_trunc('week', t.created_at) AS week_start,
  COUNT(*) FILTER (WHERE t.stage IN ('approved', 'contacted', 'qualified', 'quote_sent', 'won')) AS approved_count,
  10 AS total_scored,
  (COUNT(*) FILTER (WHERE t.stage IN ('approved', 'contacted', 'qualified', 'quote_sent', 'won'))::numeric / 10) AS precision_at_10
FROM threads t
WHERE t.created_at >= NOW() - INTERVAL '8 weeks'
GROUP BY t.workspace_id, date_trunc('week', t.created_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mv_precision_at_10_unique ON mv_precision_at_10 (workspace_id, week_start);

CREATE OR REPLACE FUNCTION refresh_mv_precision_at_10()
RETURNS void
LANGUAGE sql
SECURITY INVOKER
AS $$
  REFRESH MATERIALIZED VIEW CONCURRENTLY mv_precision_at_10;
$$;

CREATE OR REPLACE VIEW v_execution_failures AS
SELECT
  el.workspace_id,
  el.thread_id,
  el.flagged_fields,
  el.timestamp
FROM event_log el
WHERE el.event_type = 'execution_failure'
  AND el.timestamp > NOW() - INTERVAL '7 days';

CREATE OR REPLACE VIEW v_activation_funnel AS
SELECT
  w.id AS workspace_id,
  w.name AS workspace_name,
  w.created_at AS workspace_created,
  COUNT(DISTINCT e_setup.workspace_id) FILTER (WHERE e_setup.event_type = 'setup_completed') AS setup_completed,
  COUNT(DISTINCT e_outreach.workspace_id) FILTER (WHERE e_outreach.event_type = 'outreach_approved') AS outreach_approved,
  COUNT(DISTINCT e_call.workspace_id) FILTER (WHERE e_call.event_type = 'call_logged') AS call_logged,
  COUNT(DISTINCT e_qualified.workspace_id) FILTER (WHERE e_qualified.event_type = 'thread_qualified') AS qualified,
  COUNT(DISTINCT e_won.workspace_id) FILTER (WHERE e_won.event_type = 'outcome_logged' AND e_won.payload_json->>'type' = 'won') AS won,
  COUNT(DISTINCT e_lost.workspace_id) FILTER (WHERE e_lost.event_type = 'outcome_logged' AND e_lost.payload_json->>'type' = 'lost') AS lost
FROM workspaces w
LEFT JOIN events e_setup ON e_setup.workspace_id = w.id AND e_setup.event_type = 'setup_completed'
LEFT JOIN events e_outreach ON e_outreach.workspace_id = w.id AND e_outreach.event_type = 'outreach_approved'
LEFT JOIN events e_call ON e_call.workspace_id = w.id AND e_call.event_type = 'call_logged'
LEFT JOIN events e_qualified ON e_qualified.workspace_id = w.id AND e_qualified.event_type = 'thread_qualified'
LEFT JOIN events e_won ON e_won.workspace_id = w.id AND e_won.event_type = 'outcome_logged' AND e_won.payload_json->>'type' = 'won'
LEFT JOIN events e_lost ON e_lost.workspace_id = w.id AND e_lost.event_type = 'outcome_logged' AND e_lost.payload_json->>'type' = 'lost'
GROUP BY w.id, w.name, w.created_at;
