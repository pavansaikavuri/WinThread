import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import { POST } from '@/app/api/webhooks/outcome/route';

vi.mock('@/lib/supabase/server', () => ({
  hasServiceRoleEnv: vi.fn(() => true),
  createServiceRoleClient: vi.fn(),
}));

import { createServiceRoleClient, hasServiceRoleEnv } from '@/lib/supabase/server';

const WS_ID = '11111111-1111-4111-8111-111111111111';
const SECRET = 'super-secret-winthread-webhook-key-32chars!';

function signBody(timestampSec: number, rawBody: string, secret = SECRET): string {
  const mac = crypto.createHmac('sha256', secret).update(`${timestampSec}.${rawBody}`).digest('hex');
  return `sha256=${mac}`;
}

describe('POST /api/webhooks/outcome (HMAC-SHA256 & Idempotency)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WINTHREAD_WEBHOOK_SECRET = SECRET;
    vi.mocked(hasServiceRoleEnv).mockReturnValue(true);
  });

  afterEach(() => {
    delete process.env.WINTHREAD_WEBHOOK_SECRET;
  });

  it('fails closed (503) when WINTHREAD_WEBHOOK_SECRET is missing or short', async () => {
    process.env.WINTHREAD_WEBHOOK_SECRET = 'too-short';
    const req = new Request('http://localhost/api/webhooks/outcome', { method: 'POST', body: '{}' });
    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  it('rejects missing/stale timestamp skew (>300s) and forged HMAC signatures with 401', async () => {
    const body = JSON.stringify({ workspaceId: WS_ID, eventType: 'deal.won', amountCents: 500000 });
    const staleTs = Math.floor(Date.now() / 1000) - 400;

    const staleReq = new Request('http://localhost/api/webhooks/outcome', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': 'evt-1',
        'X-WinThread-Timestamp': String(staleTs),
        'X-WinThread-Signature': signBody(staleTs, body),
      },
      body,
    });
    expect((await POST(staleReq)).status).toBe(401);

    const nowTs = Math.floor(Date.now() / 1000);
    const badSigReq = new Request('http://localhost/api/webhooks/outcome', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': 'evt-1',
        'X-WinThread-Timestamp': String(nowTs),
        'X-WinThread-Signature': `sha256=${'f'.repeat(64)}`,
      },
      body,
    });
    expect((await POST(badSigReq)).status).toBe(401);
  });

  it('enforces atomic per-workspace idempotency returning cached 200 on duplicate and 409 on mismatched hash', async () => {
    const body = JSON.stringify({
      workspaceId: WS_ID,
      eventType: 'invoice.paid',
      channel: 'reddit',
      keywords: ['chatbot'],
      amountCents: 9_500_000,
      currency: 'INR',
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = signBody(ts, body);
    const bodyHash = crypto.createHash('sha256').update(body).digest('hex');

    let receiptExists = false;
    const mockAdmin = {
      rpc: vi.fn().mockResolvedValue({ data: [{ old_weight: 1.0, new_weight: 1.48, was_pinned: false }], error: null }),
      from: vi.fn((table: string) => {
        if (table === 'workspaces') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ single: vi.fn().mockResolvedValue({ data: { id: WS_ID, status: 'active' }, error: null }) }),
              }),
            }),
          };
        }
        if (table === 'webhook_receipts') {
          return {
            insert: () => {
              if (!receiptExists) {
                receiptExists = true;
                return Promise.resolve({ error: null });
              }
              return Promise.resolve({ error: { code: '23505', message: 'duplicate' } });
            },
            select: () => ({
              eq: () => ({
                eq: () => ({
                  single: vi.fn().mockResolvedValue({
                    data: {
                      status: 'completed',
                      payload_hash: bodyHash,
                      response_json: { success: true, deduplicated: false, updated: 2 },
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: () => ({
              eq: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
            }),
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createServiceRoleClient).mockResolvedValue(mockAdmin as never);

    // 1. First request processes cleanly
    const res1 = await POST(
      new Request('http://localhost/api/webhooks/outcome', {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': 'evt-100',
          'X-WinThread-Timestamp': String(ts),
          'X-WinThread-Signature': sig,
        },
        body,
      })
    );
    expect(res1.status).toBe(200);
    expect(mockAdmin.rpc).toHaveBeenCalledTimes(2);

    // 2. Duplicate replay returns cached 200 without re-running RPC
    const res2 = await POST(
      new Request('http://localhost/api/webhooks/outcome', {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': 'evt-100',
          'X-WinThread-Timestamp': String(ts),
          'X-WinThread-Signature': sig,
        },
        body,
      })
    );
    expect(res2.status).toBe(200);
    const json2 = await res2.json();
    expect(json2.deduplicated).toBe(true);
    expect(mockAdmin.rpc).toHaveBeenCalledTimes(2); // still 2, not 4!

    // 3. Reusing key with altered body returns 409 Conflict
    const altBody = JSON.stringify({ workspaceId: WS_ID, eventType: 'deal.won', amountCents: 1000 });
    const res3 = await POST(
      new Request('http://localhost/api/webhooks/outcome', {
        method: 'POST',
        headers: {
          'X-Idempotency-Key': 'evt-100',
          'X-WinThread-Timestamp': String(ts),
          'X-WinThread-Signature': signBody(ts, altBody),
        },
        body: altBody,
      })
    );
    expect(res3.status).toBe(409);
  });
});
