import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getOutreachQueue, markContacted, logCallOutcome } from '@/lib/actions/outreach';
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

describe('Feature 03 End-to-End Outreach Flow', () => {
  let mockSupabase: SupabaseClient;

  // Workspace verification mocks
  const mockWorkspaceSelect = vi.fn().mockReturnThis();
  const mockWorkspaceEq = vi.fn().mockReturnThis();
  const mockWorkspaceSingle = vi.fn().mockResolvedValue({
    data: { id: 'ws-1', owner_id: 'usr-1' },
    error: null,
  });

  // Thread/outreach table mocks
  const mockThreadSelect = vi.fn().mockReturnThis();
  const mockThreadEq = vi.fn().mockReturnThis();
  const mockThreadSingle = vi.fn().mockResolvedValue({
    data: { id: 'thread-1', stage: 'approved', contacted_at: null, approved_at: new Date().toISOString() },
    error: null,
  });
  const mockThreadUpdate = vi.fn().mockReturnThis();
  const mockThreadEq2 = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });

  // Events table mocks
  const mockEventsInsert = vi.fn().mockResolvedValue({ error: null });

  // Communication consent mocks
  const mockConsentUpsert = vi.fn().mockResolvedValue({ error: null });

  // Auth getUser mock
  const mockAuthGetUser = vi.fn().mockResolvedValue({ data: { user: { id: 'usr-1' } }, error: null });

  const createMockSupabase = (overrides: Partial<SupabaseClient> = {}) => {
    const mockFrom = vi.fn((table: string) => {
      if (table === 'workspaces') {
        return {
          select: mockWorkspaceSelect,
          eq: mockWorkspaceEq,
          single: mockWorkspaceSingle,
        };
      }
      if (table === 'threads') {
        return {
          select: mockThreadSelect,
          eq: mockThreadEq,
          single: mockThreadSingle,
          update: mockThreadUpdate,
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
        ...overrides,
      };
    });

    return {
      auth: {
        getUser: mockAuthGetUser,
      },
      from: mockFrom,
      ...overrides,
    } as unknown as SupabaseClient;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabase = createMockSupabase();
    (createWorkspaceClient as vi.Mock).mockResolvedValue(mockSupabase);
  });

  it('completes the full approval to qualification cycle: approved -> contacted -> qualified', async () => {
    // 1. Queue query
    const mockOrder = vi.fn().mockResolvedValue({
      data: [{ id: 'th-1', author: 'Marcus', stage: 'approved' }],
      error: null,
    });

    mockThreadSelect.mockReturnValue({ eq: mockThreadEq });
    mockThreadEq.mockReturnValue({ eq: vi.fn().mockReturnValue({ order: mockOrder }) });

    const queueRes = await getOutreachQueue('ws-1');
    expect(queueRes.success).toBe(true);
    expect(queueRes.threads).toHaveLength(1);
    expect(queueRes.threads[0].id).toBe('th-1');

    // 2. Mark contacted via LinkedIn deep link
    mockThreadSingle.mockResolvedValueOnce({
      data: { id: 'th-1', stage: 'approved', contacted_at: null, approved_at: new Date().toISOString() },
      error: null,
    });
    mockThreadUpdate.mockReturnValue({ eq: mockThreadEq2 });

    const contactRes = await markContacted('th-1', 'ws-1', 'linkedin');
    expect(contactRes.success).toBe(true);
    expect(mockEventsInsert).toHaveBeenCalled();

    // 3. Log positive call outcome -> qualified
    mockThreadSingle.mockResolvedValueOnce({
      data: { id: 'th-1', stage: 'contacted', contacted_at: new Date().toISOString(), approved_at: new Date().toISOString() },
      error: null,
    });
    mockThreadUpdate.mockReturnValue({ eq: mockThreadEq2 });

    const callRes = await logCallOutcome({
      threadId: 'th-1',
      workspaceId: 'ws-1',
      outcome: 'interested',
      consentGranted: true,
      consentChannel: 'whatsapp',
      requestDnd: false,
    });
    expect(callRes.success).toBe(true);
    expect(mockConsentUpsert).toHaveBeenCalled();
    expect(mockEventsInsert).toHaveBeenCalled();
  });
});