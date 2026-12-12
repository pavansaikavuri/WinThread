import { describe, it, expect } from 'vitest';
import { ALLOWED_CHANNELS, isValidChannel } from '@/lib/constants/channels';
import fs from 'fs';
import path from 'path';

describe('Channel Constraints & Schema Validation', () => {
  it('validates supported social channels including reddit, hackernews, and bluesky', () => {
    expect(isValidChannel('hackernews')).toBe(true);
    expect(isValidChannel('reddit')).toBe(true);
    expect(isValidChannel('bluesky')).toBe(true);
    expect(isValidChannel('linkedin')).toBe(true);
    expect(isValidChannel('unsupported_platform')).toBe(false);
  });

  it('contains exactly 7 supported channels', () => {
    expect(ALLOWED_CHANNELS).toHaveLength(7);
  });
});

describe('Production RLS Migration (20261124_enable_rls_policies.sql)', () => {
  const migrationPath = path.resolve(process.cwd(), 'supabase/migrations/20261124_enable_rls_policies.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');

  const EXPECTED_18_TABLES = [
    'workspaces',
    'icp_profiles',
    'threads',
    'outcomes',
    'quotes',
    'invoices',
    'verified_reviews',
    'keyword_weights',
    'weights',
    'communication_consent',
    'suppressions',
    'events',
    'event_log',
    'job_failures',
    'llm_usage',
    'weight_change_log',
    'outreach_log',
    'raw_signals',
  ];

  it('covers all 18 tables with Row Level Security', () => {
    for (const table of EXPECTED_18_TABLES) {
      expect(sql).toMatch(new RegExp(`\\b${table}\\b`));
    }
  });

  it('uses column id (not workspace_id) for workspaces table policy', () => {
    expect(sql).toMatch(/CREATE POLICY workspace_isolation ON workspaces[\s\S]*?USING\s*\(id\s*=/);
  });

  it('strictly isolates job_failures without OR workspace_id IS NULL leak', () => {
    expect(sql).not.toContain('OR workspace_id IS NULL');
    expect(sql).toContain('CREATE POLICY workspace_isolation ON job_failures');
  });

  it('enforces RLS on raw_signals without leaking firehose to tenants', () => {
    expect(sql).toContain('ALTER TABLE raw_signals ENABLE ROW LEVEL SECURITY');
    expect(sql).not.toMatch(/CREATE POLICY [^\n]* ON raw_signals/);
  });

  it('uses safe NULLIF casting on JWT claims for UUIDs across all policies', () => {
    expect(sql).toContain("NULLIF(auth.jwt() ->> 'workspace_id', '')");
  });
});

describe('Feature 04 Option X Migration (20261211_deal_ledger_option_x.sql)', () => {
  const dealMigrationPath = path.resolve(process.cwd(), 'supabase/migrations/20261211_deal_ledger_option_x.sql');
  const dealSql = fs.readFileSync(dealMigrationPath, 'utf8');

  it('adds workspace UPI/legal address and Option X quote columns', () => {
    for (const col of [
      'upi_vpa',
      'legal_address',
      'portal_token',
      'pricing_tiers',
      'selected_tier',
      'downsell_parent_quote_id',
      'client_phone',
      'company_name',
    ]) {
      expect(dealSql).toContain(col);
    }
  });

  it('creates atomic fiscal-year invoice sequence RPC and partial active quote unique index', () => {
    expect(dealSql).toContain('CREATE TABLE IF NOT EXISTS invoice_sequences');
    expect(dealSql).toContain('CREATE OR REPLACE FUNCTION next_invoice_number');
    expect(dealSql).toContain('idx_invoices_unique_active_quote');
    expect(dealSql).toContain('is_lut_export');
    expect(dealSql).toContain('payment_intent_uri');
  });

  it('supports manual_import and downsell outcomes without thread_id NOT NULL crashes', () => {
    expect(dealSql).toContain('ALTER COLUMN thread_id DROP NOT NULL');
    expect(dealSql).toContain('sub_reason');
    expect(dealSql).toContain('downsell_triggered');
    expect(dealSql).toContain('idx_outcomes_quote_type');
  });

  it('reconciles threads stage compatibility and matched_keywords plus weights channels', () => {
    expect(dealSql).toContain('matched_keywords');
    expect(dealSql).toContain('weights_channel_check');
    expect(dealSql).toContain("UPDATE threads SET stage = 'approved'");
  });

  it('enforces tenant RLS using NULLIF across deal tables', () => {
    expect(dealSql).toContain("'invoice_sequences'");
    expect(dealSql).toContain("NULLIF(auth.jwt() ->> ''workspace_id'', '''')");
  });
});

describe('Feature 05 Attribution Migration (20261212_attribution_engine.sql)', () => {
  const attrMigrationPath = path.resolve(process.cwd(), 'supabase/migrations/20261212_attribution_engine.sql');
  const attrSql = fs.readFileSync(attrMigrationPath, 'utf8');

  it('adds Bayesian counters and pin lock columns to keyword_weights and weights', () => {
    for (const col of ['positive_evidence', 'fit_failure_count', 'execution_fail_count', 'pinned', 'last_event_at']) {
      expect(attrSql).toContain(col);
    }
  });

  it('creates composite-key webhook_receipts with read-only tenant RLS and atomic RPC', () => {
    expect(attrSql).toContain('PRIMARY KEY (workspace_id, idempotency_key)');
    expect(attrSql).toContain('webhook_receipts_read_only');
    expect(attrSql).toContain('FOR SELECT');
    expect(attrSql).toContain('CREATE OR REPLACE FUNCTION apply_bayesian_weight_delta');
    expect(attrSql).toContain('weight_change_log_outcome_type_check');
  });
});

describe('Auth Workspace Claims Migration (20261213_auth_workspace_claims.sql)', () => {
  const authClaimsPath = path.resolve(process.cwd(), 'supabase/migrations/20261213_auth_workspace_claims.sql');
  const authClaimsSql = fs.readFileSync(authClaimsPath, 'utf8');

  it('defines current_workspace_id helper reading workspace_id and app_metadata claims', () => {
    expect(authClaimsSql).toContain('CREATE OR REPLACE FUNCTION public.current_workspace_id()');
    expect(authClaimsSql).toContain("auth.jwt() ->> 'workspace_id'");
    expect(authClaimsSql).toContain("auth.jwt() -> 'app_metadata' ->> 'workspace_id'");
  });

  it('enforces owner_id fallback without breaking strict tenant isolation', () => {
    expect(authClaimsSql).toContain('owner_id = auth.uid()');
    expect(authClaimsSql).toContain('CREATE OR REPLACE FUNCTION public.custom_access_token_hook');
    expect(authClaimsSql).toContain('webhook_receipts_read_only');
  });
});
