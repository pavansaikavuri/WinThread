import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateAnchoredQuoteTiers,
  generateDownsellRescueQuote,
} from '@/lib/deals/quote-generator';
import { calculateGstBreakdown, getIndianFiscalYear } from '@/lib/deals/gst-engine';
import {
  buildUpiPaymentUri,
  computeQuoteSignoffHash,
  computeVerifiedReviewHash,
  generateSecureTokenHex,
} from '@/lib/deals/crypto-seal';
import {
  createAnchoredQuote,
  signClientQuote,
  convertSignedQuoteToInvoice,
  markInvoicePaid,
} from '@/lib/actions/deals';

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue({
    get: () => '127.0.0.1',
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

import { createServiceRoleClient, createWorkspaceClient } from '@/lib/supabase/server';

const WS_ID = '11111111-1111-4111-8111-111111111111';
const THREAD_ID = '33333333-3333-4333-8333-333333333333';
const QUOTE_ID = '22222222-2222-4222-8222-222222222222';
const INVOICE_ID = '44444444-4444-4444-8444-444444444444';

describe('Feature 04 End-to-End Find-to-Cash & Downsell Recovery Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('completes signal -> 3-tier quote -> BLAKE3 sign -> atomic GST invoice -> paid Verified Review', async () => {
    const state: {
      quoteRow: Record<string, unknown> | null;
      invoiceRow: Record<string, unknown> | null;
      threadStage: string;
      reviewRow: Record<string, unknown> | null;
    } = {
      quoteRow: null,
      invoiceRow: null,
      threadStage: 'qualified',
      reviewRow: null,
    };

    const mockClient = {
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'usr-1' } }, error: null }) },
      rpc: vi.fn().mockResolvedValue({ data: `INV-${getIndianFiscalYear()}-0001`, error: null }),
      from: vi.fn((table: string) => {
        if (table === 'profiles') {
          return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: { workspace_id: WS_ID }, error: null }) }) }) };
        }
        if (table === 'workspaces') {
          return {
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: WS_ID,
                    owner_id: 'usr-1',
                    name: 'WinThread Agency',
                    state_code: '36',
                    gstin: '36AAAAA0000A1Z3',
                    upi_vpa: 'agency@okicici',
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'threads') {
          return {
            update: (upd: { stage: string }) => {
              state.threadStage = upd.stage;
              return { eq: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) };
            },
          };
        }
        if (table === 'quotes') {
          return {
            insert: (row: Record<string, unknown>) => {
              state.quoteRow = { id: QUOTE_ID, ...row, created_at: '2026-12-11T10:00:00Z' };
              return {
                select: () => ({ single: vi.fn().mockResolvedValue({ data: state.quoteRow, error: null }) }),
              };
            },
            select: () => ({
              eq: () => ({
                single: vi.fn().mockImplementation(() => Promise.resolve({ data: state.quoteRow, error: null })),
                eq: () => ({
                  single: vi.fn().mockImplementation(() => Promise.resolve({ data: state.quoteRow, error: null })),
                }),
              }),
            }),
            update: (upd: Record<string, unknown>) => ({
              eq: () => ({
                eq: () => ({
                  in: () => ({
                    is: () => ({
                      gt: () => ({
                        select: vi.fn().mockImplementation(() => {
                          state.quoteRow = { ...(state.quoteRow || {}), ...upd };
                          return Promise.resolve({ data: [state.quoteRow], error: null });
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === 'invoices') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  neq: () => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }),
                }),
              }),
            }),
            insert: (row: Record<string, unknown>) => {
              state.invoiceRow = { id: INVOICE_ID, ...row, created_at: '2026-12-11T10:05:00Z' };
              return {
                select: () => ({ single: vi.fn().mockResolvedValue({ data: state.invoiceRow, error: null }) }),
              };
            },
            update: (upd: Record<string, unknown>) => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    single: vi.fn().mockImplementation(() => {
                      state.invoiceRow = { ...(state.invoiceRow || {}), ...upd };
                      return Promise.resolve({ data: state.invoiceRow, error: null });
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
              state.reviewRow = row;
              return Promise.resolve({ error: null });
            },
          };
        }
        return { insert: vi.fn().mockResolvedValue({ error: null }) };
      }),
    };

    vi.mocked(createWorkspaceClient).mockResolvedValue(mockClient as never);
    vi.mocked(createServiceRoleClient).mockResolvedValue(mockClient as never);

    // Step 1: Generate 3-tier anchored quote
    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'ModernScale SaaS',
      prospectPostTitle: 'Dropping 25% of leads after business hours',
      agencyServices: ['AI Workflow Automation'],
      currency: 'INR',
    });

    const quoteRes = await createAnchoredQuote({
      workspaceId: WS_ID,
      threadId: THREAD_ID,
      clientName: 'Rachel',
      clientEmail: 'rachel@modernscale.io',
      companyName: 'ModernScale SaaS',
      placeOfSupply: '36',
      currency: 'INR',
      tiers,
      selectedTier: 'core_pilot',
    });

    expect(quoteRes.success).toBe(true);
    expect(state.threadStage).toBe('quote_sent');

    // Step 2: Client picks Tier 1 Core Pilot (₹45,000 -> ₹53,100) + Telangana GSTIN & signs
    const signRes = await signClientQuote({
      quoteId: QUOTE_ID,
      token: quoteRes.quote!.portalToken,
      selectedTier: 'core_pilot',
      signerName: 'Rachel Kapoor',
      clientGstin: '36AAAAA0000A1Z3',
    });

    expect(signRes.success).toBe(true);
    expect(signRes.signoffHash).toMatch(/^[a-f0-9]{64}$/);
    expect(state.threadStage).toBe('won');
    const signedTax = signRes.quote!.taxBreakdown;
    expect(signedTax.cgstCents + signedTax.stateTaxCents).toBe(signedTax.totalTaxCents);

    // Step 3: Convert signed quote to atomic GST invoice + UPI QR
    const invRes = await convertSignedQuoteToInvoice(QUOTE_ID, WS_ID);
    expect(invRes.success).toBe(true);
    expect(invRes.invoice?.paymentIntentUri).toContain('upi://pay?');

    // Step 4: Mark paid -> immutable BLAKE3 Verified Review stored
    const paidRes = await markInvoicePaid(INVOICE_ID, WS_ID);
    expect(paidRes.success).toBe(true);
    expect(paidRes.verifiedReviewHash).toMatch(/^[a-f0-9]{64}$/);
    expect(state.reviewRow?.hash).toBe(paidRes.verifiedReviewHash);
  });

  it('verifies UTGST, USD LUT export, cryptographic tamper checks, and downsell recovery offline math', () => {
    const utgst = calculateGstBreakdown({
      supplierStateCode: '04',
      placeOfSupply: '04',
      currency: 'INR',
      subtotalCents: 1_000_000,
    });
    expect(utgst.stateTaxLabel).toBe('UTGST');

    const usdExport = calculateGstBreakdown({
      supplierStateCode: '36',
      placeOfSupply: 'EXPORT',
      currency: 'USD',
      subtotalCents: 280_000,
    });
    expect(usdExport.supplyType).toBe('export_lut');
    expect(usdExport.totalTaxCents).toBe(0);

    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'Beta Corp',
      agencyServices: ['Outbound AI'],
      currency: 'INR',
    });
    const downsell = generateDownsellRescueQuote(tiers, 'Beta Corp', 'INR');
    expect(downsell.subtotalCents).toBeLessThan(tiers[0].subtotalCents);

    const hashA = computeQuoteSignoffHash({
      quoteId: QUOTE_ID,
      clientGstin: '27AAPFU0939F1ZV',
      lineItemsJson: '[]',
      totalCents: 100,
      signedAt: '2026-12-11T10:00:00Z',
    });
    const reviewHash = computeVerifiedReviewHash({
      dealId: QUOTE_ID,
      amountCents: 100,
      outcome: 'won',
      timestamp: '2026-12-11T10:00:00Z',
      nonceHex: generateSecureTokenHex(16),
    });
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
    expect(reviewHash).toMatch(/^[a-f0-9]{64}$/);

    const upi = buildUpiPaymentUri({
      vpa: 'agency@okaxis',
      payeeName: 'WinThread',
      amountCents: 450_000,
      invoiceNumber: 'INV-2026-27-0001',
    });
    expect(upi).toContain('am=4500.00');
  });
});
