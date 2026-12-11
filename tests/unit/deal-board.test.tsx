import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { DealBoard } from '@/components/deals/DealBoard';
import { DealBoardItem } from '@/types/deals';
import { generateAnchoredQuoteTiers } from '@/lib/deals/quote-generator';

vi.mock('@/lib/actions/deals', () => ({
  createAnchoredQuote: vi.fn().mockResolvedValue({
    success: true,
    portalUrl: '/portal/quote/q-new?token=' + 'a'.repeat(64),
    quote: {
      id: 'q-new',
      portalToken: 'a'.repeat(64),
      signoffHash: 'b'.repeat(64),
      status: 'sent',
      totalCents: 11_210_000,
    },
  }),
  logDealLossAndResuscitate: vi.fn().mockResolvedValue({ success: true }),
  launchDownsellQuote: vi.fn().mockResolvedValue({
    success: true,
    portalUrl: '/portal/quote/q-rescue?token=' + 'c'.repeat(64),
  }),
  convertSignedQuoteToInvoice: vi.fn().mockResolvedValue({ success: true }),
  markInvoicePaid: vi.fn().mockResolvedValue({ success: true, verifiedReviewHash: 'd'.repeat(64) }),
}));

const sampleTiers = generateAnchoredQuoteTiers({
  prospectCompany: 'ModernScale SaaS',
  prospectPostTitle: 'Dropping 25% of after-hours leads',
  agencyServices: ['AI Automation'],
  currency: 'INR',
});

const MOCK_DEALS: DealBoardItem[] = [
  {
    id: 'deal-qual-1',
    threadId: 'th-1',
    workspaceId: 'default-workspace',
    clientName: 'Rachel',
    companyName: 'ModernScale SaaS',
    clientEmail: 'growth@modernscale.io',
    clientPhone: '+919876543210',
    clientGstin: null,
    placeOfSupply: '27',
    source: 'winthread_signal',
    stage: 'qualified',
    currency: 'INR',
    dealValueCents: 0,
    signalTitle: 'Dropping 25% of after-hours leads',
    signalExcerpt: 'Need an agency to automate booking and follow-up.',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'deal-quoted-1',
    threadId: 'th-2',
    workspaceId: 'default-workspace',
    clientName: 'Sam',
    companyName: 'NexusTech',
    clientEmail: 'sam@nexustech.co',
    clientPhone: '+919988776655',
    clientGstin: '36AAAAA0000A1Z3',
    placeOfSupply: '36',
    source: 'winthread_signal',
    stage: 'quote_sent',
    currency: 'INR',
    dealValueCents: 11_210_000,
    quoteId: 'sample-quote-1',
    portalToken: 'a'.repeat(64),
    quoteStatus: 'sent',
    selectedTier: 'recommended',
    tiers: sampleTiers,
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
];

describe('DealBoard & Option X Modals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders strict 4-stage pipeline columns, source badges, and static Mode B Phase 1.5 indicator', () => {
    render(
      <DealBoard
        deals={MOCK_DEALS}
        workspaceId="default-workspace"
        workspaceGstin="36AAAAA0000A1Z3"
        workspaceStateCode="36"
        workspaceUpiVpa="winthread@okicici"
        onDealsChange={vi.fn()}
      />
    );

    expect(screen.getByText('Qualified')).toBeInTheDocument();
    expect(screen.getByText('Quote Sent')).toBeInTheDocument();
    expect(screen.getByText('Won')).toBeInTheDocument();
    expect(screen.getByText('Lost')).toBeInTheDocument();
    expect(screen.getAllByText(/WinThread Signal/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Mode B CRM Sync.*Phase 1\.5/i)).toBeInTheDocument();
  });

  it('opens 3-tier AI Quote Builder modal and validates GSTIN Luhn-mod-36 live', () => {
    render(
      <DealBoard
        deals={MOCK_DEALS}
        workspaceId="default-workspace"
        workspaceGstin="36AAAAA0000A1Z3"
        workspaceStateCode="36"
        workspaceUpiVpa="winthread@okicici"
        onDealsChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Generate 3-Tier Quote/i }));
    expect(screen.getByText(/Tier 1 · Core Pilot/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Tier 2 · Growth System/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Tier 3 · Scale Partner/i)).toBeInTheDocument();

    const gstInput = screen.getByLabelText(/Client GSTIN/i);
    fireEvent.change(gstInput, { target: { value: '36AAAAA0000A1Z5' } });
    expect(screen.getByText(/Invalid GSTIN checksum digit/i)).toBeInTheDocument();

    fireEvent.change(gstInput, { target: { value: '27AAPFU0939F1ZV' } });
    expect(screen.getByText(/27 · Maharashtra.*IGST 18%/i)).toBeInTheDocument();
  });

  it('blocks confirming Lost until split category and sub-reason are chosen, and exposes Downsell CTA on price_too_high', () => {
    render(
      <DealBoard
        deals={MOCK_DEALS}
        workspaceId="default-workspace"
        workspaceGstin="36AAAAA0000A1Z3"
        workspaceStateCode="36"
        workspaceUpiVpa="winthread@okicici"
        onDealsChange={vi.fn()}
      />
    );

    const lostButtons = screen.getAllByRole('button', { name: /Mark Lost/i });
    fireEvent.click(lostButtons[1]); // NexusTech quoted deal

    const confirmBtn = screen.getByRole('button', { name: /Confirm Loss/i });
    expect(confirmBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Execution Failure/i }));
    expect(confirmBtn).toBeDisabled(); // Sub-reason still required!

    fireEvent.click(screen.getByRole('button', { name: /Price Too High/i }));
    expect(confirmBtn).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /Launch Tier-1 Downsell Rescue Quote/i })).toBeInTheDocument();
  });
});
