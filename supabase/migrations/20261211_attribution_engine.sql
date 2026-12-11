-- Migration: 20261211_attribution_engine.sql
-- Description: Feature 05 Closed-Loop Bayesian Attribution Engine, Atomic Weight RPC, and Idempotent Outcome Webhooks

-- ============================================================================
-- 1. Add Bayesian Accumulator, Prior & Pin Lock Columns to keyword_weights & weights
-- ============================================================================
ALTER TABLE IF EXISTS keyword_weights
  ADD COLUMN IF NOT EXISTS prior_alpha NUMERIC(6,2) NOT NULL DEFAULT 4.00,
  ADD COLUMN IF NOT EXISTS positive_evidence NUMERIC(10,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fit_failure_count NUMERIC(10,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS execution_fail_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS last_event_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS weights
  ADD COLUMN IF NOT EXISTS prior_alpha NUMERIC(6,2) NOT NULL DEFAULT 4.00,
  ADD COLUMN IF NOT EXISTS positive_evidence NUMERIC(10,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fit_failure_count NUMERIC(10,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS execution_fail_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS last_event_at TIMESTAMPTZ;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename = 'weights') THEN
    UPDATE weights
    SET prior_alpha = ROUND((weight / 2.5) * 10.0, 2)
    WHERE positive_evidence = 0 AND fit_failure_count = 0;
  END IF;
END $$;

-- ============================================================================
-- 2. Expand weight_change_log outcome_type constraint & add default count
-- ============================================================================
ALTER TABLE IF EXISTS weight_change_log
  ALTER COLUMN outcome_count SET DEFAULT 1;

ALTER TABLE IF EXISTS weight_change_log DROP CONSTRAINT IF EXISTS weight_change_log_outcome_type_check;
ALTER TABLE IF EXISTS weight_change_log ADD CONSTRAINT weight_change_log_outcome_type_check
  CHECK (outcome_type IN (
    'won', 'lead_fit_failure', 'execution_failure',
    'signal.rejected', 'outreach.replied', 'call.completed',
    'invoice.paid', 'deal.won', 'deal.lost', 'manual_reset', 'pin_toggle'
  ));

-- ============================================================================
-- 3. Composite-Key Webhook Idempotency Receipts (Service-Role Write Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS webhook_receipts (
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed')),
  payload_hash CHAR(64) NOT NULL,
  response_json JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (workspace_id, idempotency_key)
);

ALTER TABLE IF EXISTS webhook_receipts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation ON webhook_receipts;
DROP POLICY IF EXISTS webhook_receipts_read_only ON webhook_receipts;
-- Read-only for authenticated tenant inspection; zero authenticated write policies (service_role only).
CREATE POLICY webhook_receipts_read_only ON webhook_receipts
  FOR SELECT
  TO authenticated
  USING (workspace_id = (NULLIF(auth.jwt() ->> 'workspace_id', ''))::uuid);

-- ============================================================================
-- 4. Atomic Pinned-Aware Bayesian Weight Delta RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION apply_bayesian_weight_delta(
  p_workspace_id UUID,
  p_target_type TEXT,
  p_target_key TEXT,
  p_pos_delta NUMERIC,
  p_fit_fail_delta NUMERIC,
  p_exec_fail_delta INTEGER,
  p_outcome_type TEXT
)
RETURNS TABLE (old_weight NUMERIC, new_weight NUMERIC, was_pinned BOOLEAN)
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_old_weight NUMERIC := 1.00;
  v_new_weight NUMERIC := 1.00;
  v_pinned BOOLEAN := FALSE;
  v_pos NUMERIC;
  v_fit NUMERIC;
  v_alpha_0 NUMERIC;
  v_computed NUMERIC;
BEGIN
  IF p_target_type = 'keyword' THEN
    INSERT INTO keyword_weights (workspace_id, keyword, weight, prior_alpha, positive_evidence, fit_failure_count, execution_fail_count)
    VALUES (p_workspace_id, p_target_key, 1.00, 4.00, 0, 0, 0)
    ON CONFLICT (workspace_id, keyword) DO NOTHING;

    SELECT kw.weight, kw.pinned, kw.prior_alpha, kw.positive_evidence + p_pos_delta, kw.fit_failure_count + p_fit_fail_delta
    INTO v_old_weight, v_pinned, v_alpha_0, v_pos, v_fit
    FROM keyword_weights kw
    WHERE kw.workspace_id = p_workspace_id AND kw.keyword = p_target_key
    FOR UPDATE;

    IF v_pinned THEN
      v_new_weight := v_old_weight;
    ELSE
      v_computed := ((v_alpha_0 + v_pos) / (10.0 + v_pos + v_fit)) * 2.5;
      v_new_weight := ROUND(LEAST(2.50, GREATEST(0.25, v_computed))::numeric, 2);
    END IF;

    UPDATE keyword_weights
    SET positive_evidence = v_pos,
        fit_failure_count = v_fit,
        execution_fail_count = execution_fail_count + p_exec_fail_delta,
        weight = v_new_weight,
        last_event_at = NOW(),
        updated_at = NOW()
    WHERE workspace_id = p_workspace_id AND keyword = p_target_key;
  ELSE
    INSERT INTO weights (workspace_id, channel, weight, prior_alpha, positive_evidence, fit_failure_count, execution_fail_count)
    VALUES (p_workspace_id, p_target_key, 1.00, 4.00, 0, 0, 0)
    ON CONFLICT (workspace_id, channel) DO NOTHING;

    SELECT w.weight, w.pinned, w.prior_alpha, w.positive_evidence + p_pos_delta, w.fit_failure_count + p_fit_fail_delta
    INTO v_old_weight, v_pinned, v_alpha_0, v_pos, v_fit
    FROM weights w
    WHERE w.workspace_id = p_workspace_id AND w.channel = p_target_key
    FOR UPDATE;

    IF v_pinned THEN
      v_new_weight := v_old_weight;
    ELSE
      v_computed := ((v_alpha_0 + v_pos) / (10.0 + v_pos + v_fit)) * 2.5;
      v_new_weight := ROUND(LEAST(2.50, GREATEST(0.25, v_computed))::numeric, 2);
    END IF;

    UPDATE weights
    SET positive_evidence = v_pos,
        fit_failure_count = v_fit,
        execution_fail_count = execution_fail_count + p_exec_fail_delta,
        weight = v_new_weight,
        last_event_at = NOW(),
        updated_at = NOW()
    WHERE workspace_id = p_workspace_id AND channel = p_target_key;
  END IF;

  RETURN QUERY SELECT v_old_weight, v_new_weight, v_pinned;
END;
$$;
