import { describe, it, expect } from 'vitest';
import {
  computeQuoteSignoffHash,
  computeVerifiedReviewHash,
  generateSecureTokenHex,
  timingSafeEqualHex,
  buildUpiPaymentUri,
  renderUpiQrSvg,
  UPI_NPCI_LIMIT_CENTS,
} from '@/lib/deals/crypto-seal';

describe('Isomorphic BLAKE3 Seals & Security Tokens', () => {
  it('computes deterministic 64-char hex BLAKE3 digest for quote signoff and detects tampering', () => {
    const base = {
      quoteId: 'q-101',
      clientGstin: '27AAPFU0939F1ZV',
      lineItemsJson: '[{"id":"1","qty":1,"unitPriceCents":4500000}]',
      totalCents: 5310000,
      signedAt: '2026-12-11T10:00:00.000Z',
    };

    const h1 = computeQuoteSignoffHash(base);
    const h2 = computeQuoteSignoffHash(base);
    const tampered = computeQuoteSignoffHash({ ...base, totalCents: 5310001 });

    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(h1).toBe(h2);
    expect(tampered).not.toBe(h1);
  });

  it('computes deterministic 64-char hex BLAKE3 digest for verified reviews', () => {
    const nonce = generateSecureTokenHex(16);
    expect(nonce).toMatch(/^[a-f0-9]{32}$/);

    const h1 = computeVerifiedReviewHash({
      dealId: 'deal-1',
      amountCents: 9500000,
      outcome: 'won',
      timestamp: '2026-12-11T10:00:00.000Z',
      nonceHex: nonce,
    });
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('compares hex tokens in constant time', () => {
    const token = generateSecureTokenHex(32);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(timingSafeEqualHex(token, token)).toBe(true);
    expect(timingSafeEqualHex(token, '0'.repeat(64))).toBe(false);
    expect(timingSafeEqualHex('abcd', 'abc')).toBe(false);
  });
});

describe('UPI Dynamic Intent URI & QR SVG Generator', () => {
  it('builds valid sanitized UPI URI within NPCI limit and renders SVG QR', () => {
    const uri = buildUpiPaymentUri({
      vpa: 'agency@okaxis',
      payeeName: 'WinThread Digital',
      amountCents: 4500000, // ₹45,000.00
      invoiceNumber: 'INV-2026-27-0001',
      note: 'Tier=1 & Deposit? Test',
    });

    expect(uri).not.toBeNull();
    expect(uri!).toContain('upi://pay?');
    expect(uri!).toContain('pa=agency%40okaxis');
    expect(uri!).toContain('am=45000.00');
    expect(uri!).toContain('cu=INR');
    expect(uri!).toContain('tr=INV-2026-27-0001');

    const svg = renderUpiQrSvg(uri!);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
  });

  it('returns null when VPA is missing, amount <= 0, or amount exceeds NPCI ₹1,00,000 limit', () => {
    expect(
      buildUpiPaymentUri({ vpa: null, payeeName: 'A', amountCents: 10000, invoiceNumber: 'INV-1' })
    ).toBeNull();
    expect(
      buildUpiPaymentUri({ vpa: 'a@upi', payeeName: 'A', amountCents: 0, invoiceNumber: 'INV-1' })
    ).toBeNull();
    expect(
      buildUpiPaymentUri({
        vpa: 'a@upi',
        payeeName: 'A',
        amountCents: UPI_NPCI_LIMIT_CENTS + 1,
        invoiceNumber: 'INV-1',
      })
    ).toBeNull();
  });
});
