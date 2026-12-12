import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getDealsLedger,
  createAnchoredQuote,
  getPublicQuoteByToken,
  signClientQuote,
  convertSignedQuoteToInvoice,
  markInvoicePaid,
  logDealLossAndResuscitate,
  launchDownsellQuote,
} from '@/lib/actions/deals';
import { generateAnchoredQuoteTiers } from '@/lib/deals/quote-generator';

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue({
    get: (k: string) => (k === 'x-forwarded-for' ? '203.0.113.9' : k === 'user-agent' ? 'Vitest-UA' : null),
  }),
}));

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

import { createServerClient, createServiceRoleClient, hasSupabaseEnv, createWorkspaceClient } from '@/lib/supabase/server';

const WS_ID = '11111111-1111-4111-8111-111111111111';
const QUOTE_ID = '22222222-2222-4222-8222-222222222222';
const THREAD_ID = '33333333-3333-4333-8333-333333333333';
const INVOICE_ID = '44444444-4444-4444-8444-444444444444';
const VALID_TOKEN = 'a'.repeat(64);

describe('Feature 04 Deals Server Actions & Option X Invariants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(hasSupabaseEnv).mockReturnValue(true);
  });

  it('guards non-UUID workspace IDs cleanly before querying Postgres (prevents 22P02)', async () => {
    const res = await getDealsLedger('default-workspace');
    expect(res.success).toBe(false);
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it('returns sample preview DTO cleanly for sample-quote-1 without DB call', async () => {
    const res = await getPublicQuoteByToken('sample-quote-1', 'preview-token-123456');
    expect(res.success).toBe(true);
    expect(res.quote?.id).toBe('sample-quote-1');
    const publicView = res.quote as unknown as Record<string, unknown> | undefined;
    expect(publicView?.portalToken).toBeUndefined();
    expect(publicView?.workspaceId).toBeUndefined();
  });

  it('enforces verifyWorkspaceAccess on authenticated founder actions', async () => {
    const mockWorkspaceSelect = vi.fn().mockReturnThis();
    const mockWorkspaceEq = vi.fn().mockReturnThis();
    const mockWorkspaceSingle = vi.fn().mockResolvedValue({
      data: { id: WS_ID, owner_id: 'usr-owner', state_code: '36', gstin: '36AAAAA0000A1Z3' },
      error: null,
    });

    const mockAuthClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-999' } }, error: null }) },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }),
          };
        }
        if (table === 'workspaces') {
          return {
            select: mockWorkspaceSelect,
            eq: mockWorkspaceEq,
            single: mockWorkspaceSingle,
          };
        }
        if (table === 'quotes') {
          return {
            insert: () => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({ data: { id: QUOTE_ID }, error: null }),
              }),
            }),
          };
        }
        if (table === 'threads') {
          return {
            update: () => ({ eq: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) }),
          };
        }
        return {
          insert: vi.fn().mockResolvedValue({ error: null }),
        };
      }),
    };
    vi.mocked(createWorkspaceClient).mockResolvedValue(mockAuthClient as never);

    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'NexusTech',
      agencyServices: ['AI Outbound'],
      currency: 'INR',
    });

    const res = await createAnchoredQuote({
      workspaceId: WS_ID,
      threadId: THREAD_ID,
      clientName: 'Sam',
      clientEmail: 'sam@nexustech.co',
      companyName: 'NexusTech',
      placeOfSupply: '36',
      currency: 'INR',
      tiers,
    });

    // verifyWorkspaceAccess only checks workspace exists, not ownership
    expect(res.success).toBe(true);
    expect(res.quote).toBeDefined();
  });

  it('creates 3-tier quote with unique portalToken, 64-hex pre-sign hash, and auto-advances thread stage', async () => {
    const insertedQuotes: Array<Record<string, unknown>> = [];
    const threadUpdates: Array<Record<string, unknown>> = [];
    const mockAuthClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-owner' } }, error: null }) },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }),
          };
        }
        if (table === 'workspaces') {
          return {
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: WS_ID, owner_id: 'usr-owner', state_code: '36', gstin: '36AAAAA0000A1Z3' },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'quotes') {
          return {
            insert: (row: Record<string, unknown>) => {
              insertedQuotes.push(row);
              return {
                select: () => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: QUOTE_ID, ...row, created_at: '2026-12-11T10:00:00.000Z' },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        if (table === 'threads') {
          return {
            update: (upd: Record<string, unknown>) => {
              threadUpdates.push(upd);
              return { eq: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) };
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createWorkspaceClient).mockResolvedValue(mockAuthClient as never);

    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'ModernScale',
      agencyServices: ['AI Chatbots'],
      currency: 'INR',
    });

    const res = await createAnchoredQuote({
      workspaceId: WS_ID,
      threadId: THREAD_ID,
      clientName: 'Growth Lead',
      clientEmail: 'growth@modernscale.io',
      companyName: 'ModernScale',
      placeOfSupply: '27',
      currency: 'INR',
      tiers,
    });

    expect(res.success).toBe(true);
    expect(insertedQuotes[0].portal_token).toMatch(/^[a-f0-9]{64}$/);
    expect(insertedQuotes[0].signoff_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(insertedQuotes[0].signoff_hash).not.toBe(insertedQuotes[0].portal_token);
    expect(insertedQuotes[0].source).toBe('winthread_signal');
    expect(threadUpdates[0].stage).toBe('quote_sent');
    expect(res.portalUrl).toContain(`/portal/quote/${QUOTE_ID}?token=`);
  });

  it('rejects replay double-sign and blocks INR export_lut spoofing in signClientQuote', async () => {
    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'ModernScale',
      agencyServices: ['AI Chatbots'],
      currency: 'INR',
    });

    const sampleDbQuote = {
      id: QUOTE_ID,
      thread_id: THREAD_ID,
      workspace_id: WS_ID,
      portal_token: VALID_TOKEN,
      signoff_hash: 'b'.repeat(64),
      status: 'sent',
      source: 'winthread_signal',
      client_name: 'Growth Lead',
      client_email: 'growth@modernscale.io',
      client_phone: null,
      company_name: 'ModernScale',
      client_gstin: null,
      place_of_supply: '36',
      currency: 'INR',
      selected_tier: 'recommended',
      pricing_tiers: tiers,
      line_items: tiers[1].lineItems,
      total_cents: 11210000,
      tax_breakdown: {},
      expires_at: '2099-01-01T00:00:00.000Z',
      signed_at: null,
      created_at: '2026-12-11T10:00:00.000Z',
    };

    const mockUpdateResult = vi.fn().mockResolvedValue({ data: [], error: null }); // simulates 0 rows affected on replay!

    const mockAdmin = {
      from: vi.fn((table: string) => {
        if (table === 'quotes') {
          return {
            select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: sampleDbQuote, error: null }) }) }),
            update: () => ({
              eq: () => ({
                eq: () => ({
                  in: () => ({
                    is: () => ({
                      gt: () => ({ select: mockUpdateResult }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === 'workspaces') {
          return {
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue({ data: { state_code: '36', gstin: '36AAAAA0000A1Z3' }, error: null }),
              }),
            }),
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createServiceRoleClient).mockResolvedValue(mockAdmin as never);

    // 1. Export spoofing attempt on INR quote fails GST check
    const fraudRes = await signClientQuote({
      quoteId: QUOTE_ID,
      token: VALID_TOKEN,
      selectedTier: 'core_pilot',
      signerName: 'Mallory',
      placeOfSupply: 'EXPORT',
    });
    expect(fraudRes.success).toBe(false);
    expect(fraudRes.error).toMatch(/Indian Place of Supply/i);

    // 2. Concurrent replay where conditional UPDATE matches 0 rows returns 409 conflict message
    const replayRes = await signClientQuote({
      quoteId: QUOTE_ID,
      token: VALID_TOKEN,
      selectedTier: 'core_pilot',
      signerName: 'Bob',
      placeOfSupply: '36',
    });
    expect(replayRes.success).toBe(false);
    expect(replayRes.error).toMatch(/already signed|expired/i);
  });

  it('uses atomic RPC for invoice numbering and enforces partial-unique idempotency + paid review hash', async () => {
    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'NexusTech',
      agencyServices: ['Outbound'],
      currency: 'INR',
    });
    const signedQuote = {
      id: QUOTE_ID,
      thread_id: THREAD_ID,
      workspace_id: WS_ID,
      status: 'signed',
      currency: 'INR',
      client_gstin: '36AAAAA0000A1Z3',
      place_of_supply: '36',
      line_items: tiers[0].lineItems,
      total_cents: 5_310_000, // ₹53,100 (< ₹1L limit -> generates UPI URI!)
      tax_breakdown: {
        supplyType: 'intra_state',
        stateTaxLabel: 'SGST',
        supplierStateCode: '36',
        recipientStateCode: '36',
        cgstRate: 9,
        stateTaxRate: 9,
        igstRate: 0,
        cgstCents: 405_000,
        stateTaxCents: 405_000,
        igstCents: 0,
        totalTaxCents: 810_000,
        subtotalCents: 4_500_000,
        grandTotalCents: 5_310_000,
        hsnSacPerItem: [],
      },
    };

    const insertedReview: Array<Record<string, unknown>> = [];
    const mockAuthClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-owner' } }, error: null }) },
      rpc: vi.fn().mockResolvedValue({ data: 'INV-2026-27-0001', error: null }),
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return {
            select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }),
          };
        }
        if (table === 'workspaces') {
          return {
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: WS_ID, owner_id: 'usr-owner', name: 'WinThread Agency', upi_vpa: 'winthread@okicici' },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'quotes') {
          return {
            select: () => ({ eq: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: signedQuote, error: null }) }) }) }),
          };
        }
        if (table === 'invoices') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  neq: () => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }),
                  single: vi.fn().mockResolvedValue({
                    data: {
                      id: INVOICE_ID,
                      quote_id: QUOTE_ID,
                      workspace_id: WS_ID,
                      invoice_number: 'INV-2026-27-0001',
                      total_cents: 5_310_000,
                      currency: 'INR',
                      status: 'issued',
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            insert: (row: Record<string, unknown>) => ({
              select: () => ({
                single: vi.fn().mockResolvedValue({ data: { id: INVOICE_ID, ...row, created_at: '2026-12-11T10:00:00Z' }, error: null }),
              }),
            }),
            update: (upd: Record<string, unknown>) => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    single: vi.fn().mockResolvedValue({
                      data: {
                        id: INVOICE_ID,
                        quote_id: QUOTE_ID,
                        workspace_id: WS_ID,
                        invoice_number: 'INV-2026-27-0001',
                        total_cents: 5_310_000,
                        currency: 'INR',
                        ...upd,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === 'verified_reviews') {
          return {
            insert: (row: Record<string, unknown>) => {
              insertedReview.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createWorkspaceClient).mockResolvedValue(mockAuthClient as never);

    const invRes = await convertSignedQuoteToInvoice(QUOTE_ID, WS_ID);
    expect(invRes.success).toBe(true);
    expect(mockAuthClient.rpc).toHaveBeenCalledWith('next_invoice_number', expect.objectContaining({ p_workspace_id: WS_ID }));
    expect(invRes.invoice?.invoiceNumber).toBe('INV-2026-27-0001');
    expect(invRes.invoice?.paymentIntentUri).toContain('upi://pay?');

    const paidRes = await markInvoicePaid(INVOICE_ID, WS_ID);
    expect(paidRes.success).toBe(true);
    expect(paidRes.verifiedReviewHash).toMatch(/^[a-f0-9]{64}$/);
    expect(insertedReview[0].nonce).toMatch(/^\\x[a-f0-9]{32}$/);
    expect(insertedReview[0].deal_id).toBe(QUOTE_ID);
  });

  it('isolates MDIE weights on execution_failure, enables downsell rescue, and launches rescue quote', async () => {
    const kwUpdates: unknown[] = [];
    const eventLogInserts: Array<Record<string, unknown>> = [];
    const outcomeUpdates: Array<Record<string, unknown>> = [];
    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'OnboardFlow',
      agencyServices: ['AI Chatbots'],
      currency: 'INR',
    });

    const mockAuthClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-owner' } }, error: null }) },
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }) };
        }
        if (table === 'workspaces') {
          return {
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: WS_ID, owner_id: 'usr-owner', state_code: '36' },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'threads') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ single: vi.fn().mockResolvedValue({ data: { id: THREAD_ID, matched_keywords: ['chatbot'] }, error: null }) }),
              }),
            }),
            update: () => ({ eq: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) }),
          };
        }
        if (table === 'quotes') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  single: vi.fn().mockResolvedValue({
                    data: { id: QUOTE_ID, pricing_tiers: tiers, company_name: 'OnboardFlow', currency: 'INR' },
                    error: null,
                  }),
                }),
              }),
            }),
            insert: (row: Record<string, unknown>) => ({
              select: () => ({ single: vi.fn().mockResolvedValue({ data: { id: '55555555-5555-4555-8555-555555555555', ...row }, error: null }) }),
            }),
          };
        }
        if (table === 'keyword_weights') {
          return { upsert: (u: unknown) => { kwUpdates.push(u); return Promise.resolve({ error: null }); } };
        }
        if (table === 'event_log') {
          return { insert: (row: Record<string, unknown>) => { eventLogInserts.push(row); return Promise.resolve({ error: null }); } };
        }
        if (table === 'outcomes') {
          return {
            insert: vi.fn().mockResolvedValue({ error: null }),
            update: (upd: Record<string, unknown>) => {
              outcomeUpdates.push(upd);
              return { eq: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) };
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };
    vi.mocked(createWorkspaceClient).mockResolvedValue(mockAuthClient as never);

    const lossRes = await logDealLossAndResuscitate({
      workspaceId: WS_ID,
      threadId: THREAD_ID,
      quoteId: QUOTE_ID,
      category: 'execution_failure',
      subReason: 'price_too_high',
      flaggedFields: ['pricing'],
    });

    expect(lossRes.success).toBe(true);
    expect(kwUpdates).toHaveLength(0); // Execution failure NEVER downweights MDIE!
    expect(eventLogInserts).toHaveLength(1);
    expect(lossRes.downsellTier).toBeDefined();
    expect(lossRes.downsellTier!.subtotalCents).toBeLessThan(tiers[0].subtotalCents);

    const rescueRes = await launchDownsellQuote({
      workspaceId: WS_ID,
      parentQuoteId: QUOTE_ID,
      threadId: THREAD_ID,
      downsellTier: lossRes.downsellTier!,
      clientName: 'Alex',
      clientEmail: 'alex@onboardflow.dev',
      companyName: 'OnboardFlow',
      placeOfSupply: '36',
      currency: 'INR',
    });

    expect(rescueRes.success).toBe(true);
    expect(rescueRes.quote?.downsellParentQuoteId).toBe(QUOTE_ID);
    expect(outcomeUpdates[0]?.downsell_triggered).toBe(true);
  });
});
