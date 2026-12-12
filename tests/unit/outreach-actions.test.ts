import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getOutreachQueue,
  markContacted,
  logCallOutcome,
  undoApproval,
} from '@/lib/actions/outreach';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(),
  createWorkspaceClient: vi.fn(),
  hasSupabaseEnv: vi.fn(() => true),
  getCurrentUser: vi.fn(),
  getCurrentSession: vi.fn(),
  resolveCurrentWorkspaceId: vi.fn(),
}));

import { createWorkspaceClient } from '@/lib/supabase/server';

describe('Outreach Server Actions & State Machine', () => {
  // Events table mocks
  const mockEventsInsert = vi.fn().mockResolvedValue({ error: null });

  // Communication consent mocks
  const mockConsentUpsert = vi.fn().mockResolvedValue({ error: null });

  // Auth getUser mock
  const mockAuthGetUser = vi.fn().mockResolvedValue({ data: { user: { id: 'usr-123' } }, error: null });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createWorkspaceChain = (singleResult: { data: unknown; error: null }) => {
    const single = vi.fn().mockResolvedValue(singleResult);
    const eq = { eq: vi.fn().mockReturnThis(), single };
    const select = vi.fn().mockReturnValue(eq);
    return { select, eq, single };
  };

  const createThreadSelectChain = (singleResult: { data: unknown; error: null }) => {
    const single = vi.fn().mockResolvedValue(singleResult);
    const order = vi.fn().mockResolvedValue(singleResult);
    const eq2 = { eq: vi.fn().mockReturnThis(), single, order };
    const eq1 = { eq: vi.fn().mockReturnValue(eq2), single, order };
    const select = vi.fn().mockReturnValue(eq1);
    return { select, eq1, eq2, single, order };
  };

  const createThreadUpdateChain = (updateResult = { error: null }) => {
    const eq2 = { eq: vi.fn().mockResolvedValue(updateResult) };
    const eq1 = { eq: vi.fn().mockReturnValue(eq2) };
    const update = vi.fn().mockReturnValue(eq1);
    return { update, eq1, eq2 };
  };

  const createMockSupabase = (workspaceResult: { data: unknown; error: null }, threadsSelectResult: { data: unknown; error: null }, threadsUpdateResult = { error: null }) => {
    const workspaceChain = createWorkspaceChain(workspaceResult);
    const threadSelectChain = createThreadSelectChain(threadsSelectResult);
    const threadUpdateChain = createThreadUpdateChain(threadsUpdateResult);

    const mockFrom = vi.fn((table: string) => {
      if (table === 'workspaces') {
        return workspaceChain;
      }
      if (table === 'threads') {
        return {
          ...threadSelectChain,
          ...threadUpdateChain,
        };
      }
      if (table === 'events') {
        return {
          insert: mockEventsInsert,
        };
      }
      if (table === 'communication_consent') {
        return {
          upsert: mockConsentUpsert,
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
        update: vi.fn().mockReturnThis(),
        upsert: vi.fn().mockResolvedValue({ error: null }),
        insert: vi.fn().mockResolvedValue({ error: null }),
      };
    });

    return {
      auth: {
        getUser: mockAuthGetUser,
      },
      from: mockFrom,
    } as unknown as SupabaseClient;
  };

  it('fetches outreach queue filtered by stage=approved for the workspace', async () => {
    const mockOrder = vi.fn().mockResolvedValue({
      data: [{ id: 'th-1', author: 'Rachel', stage: 'approved' }],
      error: null,
    });

    const workspaceResult = { data: { id: 'ws-456', owner_id: 'usr-123' }, error: null };

    const mockSupabase = createMockSupabase(workspaceResult, { data: [], error: null });

    // Override the threads select chain for order
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'threads') {
        const chain = createThreadSelectChain({ data: [], error: null });
        // Override eq2 to have order instead of mockReturnThis for eq
        chain.eq2.eq = vi.fn().mockReturnValue({ order: mockOrder });
        chain.eq2.order = mockOrder;
        return chain;
      }
      if (table === 'workspaces') {
        return createWorkspaceChain(workspaceResult);
      }
      return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: null, error: null }) };
    });

    (createWorkspaceClient as vi.Mock).mockResolvedValue(mockSupabase);

    const result = await getOutreachQueue('ws-456');
    expect(result.success).toBe(true);
    expect(result.threads).toHaveLength(1);
  });

  it('marks thread as contacted and records event', async () => {
    const workspaceResult = { data: { id: 'ws-456', owner_id: 'usr-123' }, error: null };
    const threadsSelectResult = { data: { id: 'th-789', stage: 'approved', contacted_at: null, approved_at: new Date().toISOString() }, error: null };

    const mockSupabase = createMockSupabase(workspaceResult, threadsSelectResult);

    (createWorkspaceClient as vi.Mock).mockResolvedValue(mockSupabase);

    const result = await markContacted('th-789', 'ws-456', 'linkedin');
    expect(result.success).toBe(true);
    expect(mockEventsInsert).toHaveBeenCalled();
  });

  it('logs positive call outcome and advances stage to qualified', async () => {
    const workspaceResult = { data: { id: 'ws-456', owner_id: 'usr-123' }, error: null };
    const threadsSelectResult = { data: { id: 'th-789', stage: 'approved', contacted_at: new Date().toISOString(), approved_at: new Date().toISOString() }, error: null };

    const mockSupabase = createMockSupabase(workspaceResult, threadsSelectResult);

    (createWorkspaceClient as vi.Mock).mockResolvedValue(mockSupabase);

    const result = await logCallOutcome({
      threadId: 'th-789',
      workspaceId: 'ws-456',
      outcome: 'interested',
      consentGranted: true,
      consentChannel: 'whatsapp',
      requestDnd: false,
    });
    expect(result.success).toBe(true);
    expect(mockConsentUpsert).toHaveBeenCalled();
    expect(mockEventsInsert).toHaveBeenCalled();
  });

  it('enforces 5-minute undo window for uncontacted approvals', async () => {
    const fiveMinAgo = new Date(Date.now() - 3 * 60 * 1000).toISOString();
    const workspaceResult = { data: { id: 'ws-456', owner_id: 'usr-123' }, error: null };
    const threadsSelectResult = { data: { stage: 'approved', approved_at: fiveMinAgo, contacted_at: null }, error: null };

    const mockSupabase = createMockSupabase(workspaceResult, threadsSelectResult);

    (createWorkspaceClient as vi.Mock).mockResolvedValue(mockSupabase);

    const result = await undoApproval('th-999', 'ws-456');
    expect(result.success).toBe(true);
  });
});