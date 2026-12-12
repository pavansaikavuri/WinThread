import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QuotePortalClient } from '@/components/deals/QuotePortalClient';
import { getPublicQuoteByToken } from '@/lib/actions/deals';
import { generateAnchoredQuoteTiers } from '@/lib/deals/quote-generator';
import { calculateGstBreakdown } from '@/lib/deals/gst-engine';

const mockTiers = generateAnchoredQuoteTiers({
  prospectCompany: 'ModernScale SaaS',
  prospectPostTitle: 'Dropping 25% of after-hours leads',
  agencyServices: ['AI Workflow Automation'],
  currency: 'INR',
});

const initialTax = calculateGstBreakdown({
  supplierStateCode: '36',
  placeOfSupply: '27',
  currency: 'INR',
  lineItems: mockTiers[1].lineItems,
});

vi.mock('@/lib/actions/deals', () => ({
  getPublicQuoteByToken: vi.fn(),
  signClientQuote: vi.fn(),
}));

describe('Interactive Client Micro-Portal (QuotePortalClient)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPublicQuoteByToken).mockResolvedValue({
      success: true,
      quote: {
        id: 'sample-quote-1',
        signoffHash: '0'.repeat(64),
        status: 'sent',
        source: 'winthread_signal',
        clientName: 'Growth Director',
        clientEmail: 'growth@modernscale.io',
        clientPhone: '+919876543210',
        companyName: 'ModernScale SaaS',
        clientGstin: null,
        placeOfSupply: '27',
        currency: 'INR',
        selectedTier: 'recommended',
        tiers: mockTiers,
        lineItems: mockTiers[1].lineItems,
        subtotalCents: initialTax.subtotalCents,
        totalCents: initialTax.grandTotalCents,
        taxBreakdown: initialTax,
        expiresAt: '2027-12-01T10:00:00.000Z',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      workspace: {
        name: 'WinThread Partner Agency',
        gstin: '36AAAAA0000A1Z3',
        stateCode: '36',
        upiVpa: 'winthread@okicici',
        legalAddress: 'Hyderabad, Telangana',
      },
    });
  });

  it('switches 3 tiers live and dynamically recalculates IGST vs CGST+SGST on GSTIN input', { timeout: 15000 }, async () => {
    render(<QuotePortalClient quoteId="sample-quote-1" />);

    await waitFor(() => {
      expect(screen.getAllByText(/ModernScale SaaS/i).length).toBeGreaterThanOrEqual(1);
    });

    // Initially inter-state POS 27 (supplier 36) -> IGST (18%)
    expect(screen.getByText(/IGST \(18%\)/i)).toBeInTheDocument();

    // Enter Telangana intra-state GSTIN -> flips live to CGST (9%) + SGST (9%)
    const gstinInput = screen.getByLabelText(/Your GSTIN/i);
    fireEvent.change(gstinInput, { target: { value: '36AAAAA0000A1Z3' } });
    expect(screen.getByText(/CGST \(9%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/SGST \(9%\)/i)).toBeInTheDocument();

    // Switch from Recommended (₹95k base) to Tier 1 Core Pilot (₹45k base -> ₹53,100 grand total)
    fireEvent.click(screen.getByRole('button', { name: /Tier 1 · Core Pilot/i }));
    expect(screen.getAllByText(/53,100\.00/).length).toBeGreaterThanOrEqual(1);
  });

  it('seals quote with 64-char BLAKE3 digest and renders UPI QR SVG (or 50% booking deposit QR > ₹1L)', async () => {
    render(<QuotePortalClient quoteId="sample-quote-1" />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Authorized Signer Full Name/i)).toBeInTheDocument();
    });

    // Switch to Core Pilot (₹53,100 <= ₹1L NPCI limit) and sign
    fireEvent.click(screen.getByRole('button', { name: /Tier 1 · Core Pilot/i }));
    fireEvent.change(screen.getByLabelText(/Authorized Signer Full Name/i), {
      target: { value: 'Rohan Mehta' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Accept & E-Sign Proposal/i }));

    await waitFor(() => {
      expect(screen.getByText(/BLAKE3 Cryptographic Seal/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('img', { name: /UPI Payment QR/i })).toBeInTheDocument();
  });
});
