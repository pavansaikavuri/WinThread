import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  recordAttributionOutcome,
  toggleWeightPin,
  resetAttributeWeight,
  getAttributionSnapshot,
} from '@/lib/actions/attribution';

vi.mock('@/lib/supabase/server', () => ({
  hasSupabaseEnv: vi.fn(() => true),
  hasServiceRoleEnv: vi.fn(() => true),
  createServerClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  createWorkspaceClient: vi.fn(),
  getCurrentUser: vi.fn(),
  getCurrentSession: vi.fn(),
  resolveCurrentWorkspaceId: vi.fn(),
}));

import { createServerClient, hasSupabaseEnv, createWorkspaceClient } from '@/lib/supabase/server';

const WS_ID = '11111111-1111-4111-8111-111111111111';

describe('Feature 05 Attribution Server Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasSupabaseEnv).mockReturnValue(true);
  });

  it('guards non-UUID workspace IDs cleanly before Postgres calls', async () => {
    const res = await getAttributionSnapshot('default-workspace');
    expect(res.success).toBe(false);
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it('applies Bayesian RPC delta for invoice.paid and logs immutable weight_change_log entry', async () => {
    const changeLogs: Array<Record<string, unknown>> = [];
    const mockClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-1' } }, error: null }) },
      rpc: vi.fn().mockResolvedValue({
        data: [{ old_weight: 1.0, new_weight: 1.45, was_pinned: false }],
        error: null,
      }),
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }),
          };
        }
        if (table === 'workspaces') {
          return {
            select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { id: WS_ID, owner_id: 'usr-1' }, error: null }) }) }),
          };
        }
        if (table === 'weight_change_log') {
          return {
            insert: (row: Record<string, unknown>) => {
              changeLogs.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };

    vi.mocked(createWorkspaceClient).mockResolvedValue(mockClient as never);

    const res = await recordAttributionOutcome({
      workspaceId: WS_ID,
      eventType: 'invoice.paid',
      channel: 'reddit',
      keywords: ['chatbot'],
      amountCents: 9_500_000,
      currency: 'INR',
    });

    expect(res.success).toBe(true);
    expect(mockClient.rpc).toHaveBeenCalledTimes(2); // 1 channel + 1 keyword
    expect(changeLogs).toHaveLength(2);
    expect(changeLogs[0].outcome_type).toBe('won');
  });

  it('never touches keyword_weights on execution_failure and logs execution alert instead', async () => {
    const eventLogs: Array<Record<string, unknown>> = [];
    const mockClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-1' } }, error: null }) },
      rpc: vi.fn().mockResolvedValue({
        data: [{ old_weight: 1.2, new_weight: 1.2, was_pinned: false }],
        error: null,
      }),
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }) };
        }
        if (table === 'workspaces') {
          return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { id: WS_ID, owner_id: 'usr-1' }, error: null }) }) }) };
        }
        if (table === 'event_log') {
          return {
            insert: (row: Record<string, unknown>) => {
              eventLogs.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createWorkspaceClient).mockResolvedValue(mockClient as never);

    const res = await recordAttributionOutcome({
      workspaceId: WS_ID,
      eventType: 'deal.lost',
      lossCategory: 'execution_failure',
      channel: 'reddit',
      keywords: ['chatbot'],
      flaggedFields: ['pricing'],
    });

    expect(res.success).toBe(true);
    expect(eventLogs).toHaveLength(1);
    // Only updates channel counter (with 0 penalty), never keyword_weights
    expect(mockClient.rpc).toHaveBeenCalledTimes(1);
    expect(mockClient.rpc).toHaveBeenCalledWith(
      'apply_bayesian_weight_delta',
      expect.objectContaining({ p_target_type: 'channel', p_fit_fail_delta: 0, p_exec_fail_delta: 1 })
    );
  });

  it('supports pinning and zeroing counters on resetAttributeWeight', async () => {
    const updatedRows: Array<Record<string, unknown>> = [];
    const mockClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-1' } }, error: null }) },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }) };
        }
        if (table === 'workspaces') {
          return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { id: WS_ID, owner_id: 'usr-1' }, error: null }) }) }) };
        }
        if (table === 'keyword_weights') {
          return {
            update: (upd: Record<string, unknown>) => {
              updatedRows.push(upd);
              return {
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      single: vi.fn().mockResolvedValue({ data: { weight: 1.35 }, error: null }),
                    }),
                  }),
                }),
              };
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createWorkspaceClient).mockResolvedValue(mockClient as never);

    const pinRes = await toggleWeightPin({
      workspaceId: WS_ID,
      targetType: 'keyword',
      targetKey: 'chatbot',
      pinned: true,
    });
    expect(pinRes.success).toBe(true);
    expect(updatedRows[0].pinned).toBe(true);

    const resetRes = await resetAttributeWeight({
      workspaceId: WS_ID,
      targetType: 'keyword',
      targetKey: 'chatbot',
    });
    expect(resetRes.success).toBe(true);
    expect(updatedRows[1]).toEqual(
      expect.objectContaining({
        weight: 1.0,
        positive_evidence: 0,
        fit_failure_count: 0,
        execution_fail_count: 0,
        pinned: false,
      })
    );
  });
});
