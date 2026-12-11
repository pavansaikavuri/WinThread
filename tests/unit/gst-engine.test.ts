import { describe, it, expect } from 'vitest';
import {
  validateGstin,
  extractStateCodeFromGstin,
  calculateGstBreakdown,
  formatCurrencyCents,
  getIndianFiscalYear,
} from '@/lib/deals/gst-engine';

describe('India GSTIN Luhn-Mod-36 Validator', () => {
  it('validates official Maharashtra, Telangana, and Karnataka GSTINs', () => {
    const mh = validateGstin('27AAPFU0939F1ZV');
    expect(mh.valid).toBe(true);
    expect(mh.stateCode).toBe('27');
    expect(mh.stateName).toBe('Maharashtra');
    expect(mh.pan).toBe('AAPFU0939F');
    expect(mh.isUtWithoutLegislature).toBe(false);

    const ts = validateGstin('36AAAAA0000A1Z3');
    expect(ts.valid).toBe(true);
    expect(ts.stateCode).toBe('36');
    expect(ts.stateName).toBe('Telangana');

    const ka = validateGstin('29ABCDE1234F1ZW');
    expect(ka.valid).toBe(true);
    expect(ka.stateCode).toBe('29');
    expect(ka.stateName).toBe('Karnataka');
  });

  it('rejects bad checksum digit, bad pattern, and unknown state codes', () => {
    const badCheck = validateGstin('36AAAAA0000A1Z5');
    expect(badCheck.valid).toBe(false);
    expect(badCheck.error).toMatch(/checksum/i);

    const badFormat = validateGstin('INVALID123');
    expect(badFormat.valid).toBe(false);

    expect(extractStateCodeFromGstin('27AAPFU0939F1ZV')).toBe('27');
    expect(extractStateCodeFromGstin('bad')).toBeNull();
  });
});

describe('Deterministic BigInt GST / UTGST / IGST / LUT Engine', () => {
  it('splits intra-state INR supply equally into CGST 9% + SGST 9%', () => {
    const res = calculateGstBreakdown({
      supplierStateCode: '36',
      placeOfSupply: '36',
      currency: 'INR',
      subtotalCents: 1_000_000, // ₹10,000.00
    });

    expect(res.supplyType).toBe('intra_state');
    expect(res.stateTaxLabel).toBe('SGST');
    expect(res.cgstCents).toBe(90_000);
    expect(res.stateTaxCents).toBe(90_000);
    expect(res.igstCents).toBe(0);
    expect(res.totalTaxCents).toBe(180_000);
    expect(res.grandTotalCents).toBe(1_180_000);
    expect(res.cgstCents + res.stateTaxCents).toBe(res.totalTaxCents);
  });

  it('uses UTGST label for Union Territories without legislature (e.g. Chandigarh 04)', () => {
    const res = calculateGstBreakdown({
      supplierStateCode: '04',
      placeOfSupply: '04',
      currency: 'INR',
      subtotalCents: 1_000_000,
    });

    expect(res.supplyType).toBe('intra_state');
    expect(res.stateTaxLabel).toBe('UTGST');
    expect(res.cgstCents).toBe(90_000);
    expect(res.stateTaxCents).toBe(90_000);
  });

  it('maintains exact BigInt basis-point rounding consistency on odd paise', () => {
    const res = calculateGstBreakdown({
      supplierStateCode: '36',
      placeOfSupply: '36',
      currency: 'INR',
      subtotalCents: 105,
    });

    // 105 * 900 bps = 94500 -> (94500 + 5000) / 10000 = 9 each -> totalTax = 18
    expect(res.cgstCents).toBe(9);
    expect(res.stateTaxCents).toBe(9);
    expect(res.totalTaxCents).toBe(18);
    expect(res.grandTotalCents).toBe(123);
    expect(res.cgstCents + res.stateTaxCents).toBe(res.totalTaxCents);
  });

  it('computes IGST 18% for inter-state supplies using clientGstin precedence over placeOfSupply', () => {
    const res = calculateGstBreakdown({
      supplierStateCode: '36',
      clientGstin: '27AAPFU0939F1ZV',
      placeOfSupply: '36', // Client GSTIN state 27 wins
      currency: 'INR',
      subtotalCents: 1_000_000,
    });

    expect(res.supplyType).toBe('inter_state');
    expect(res.recipientStateCode).toBe('27');
    expect(res.cgstCents).toBe(0);
    expect(res.stateTaxCents).toBe(0);
    expect(res.igstCents).toBe(180_000);
    expect(res.totalTaxCents).toBe(180_000);
  });

  it('enforces LUT 0% export only on foreign currency USD and blocks INR export spoofing', () => {
    const exportRes = calculateGstBreakdown({
      supplierStateCode: '36',
      placeOfSupply: 'EXPORT',
      currency: 'USD',
      subtotalCents: 280_000, // $2,800.00
    });

    expect(exportRes.supplyType).toBe('export_lut');
    expect(exportRes.totalTaxCents).toBe(0);
    expect(exportRes.grandTotalCents).toBe(280_000);
    expect(exportRes.statutoryDisclaimer).toContain('LETTER OF UNDERTAKING');

    expect(() =>
      calculateGstBreakdown({
        supplierStateCode: '36',
        placeOfSupply: 'EXPORT',
        currency: 'INR',
        subtotalCents: 100_000,
      })
    ).toThrow(/Indian Place of Supply state code/i);
  });

  it('computes per-line-item HSN/SAC breakdowns and rejects negative or overflow values', () => {
    const res = calculateGstBreakdown({
      supplierStateCode: '29',
      placeOfSupply: '27',
      currency: 'INR',
      lineItems: [
        { id: '1', description: 'AI Agent', qty: 2, unitPriceCents: 2_500_000, hsnSac: '998314', gstRate: 18 },
        { id: '2', description: 'Setup', qty: 1, unitPriceCents: 1_000_000, hsnSac: '998313', gstRate: 18 },
      ],
    });

    expect(res.subtotalCents).toBe(6_000_000);
    expect(res.hsnSacPerItem).toHaveLength(2);
    expect(res.hsnSacPerItem[0].igstCents).toBe(900_000);
    expect(res.totalTaxCents).toBe(1_080_000);

    expect(() =>
      calculateGstBreakdown({ supplierStateCode: '36', placeOfSupply: '36', currency: 'INR', subtotalCents: -100 })
    ).toThrow(RangeError);
    expect(() =>
      calculateGstBreakdown({ supplierStateCode: '36', placeOfSupply: '36', currency: 'INR', subtotalCents: 3_000_000_000 })
    ).toThrow(RangeError);
  });

  it('formats INR and USD cents accurately and calculates Indian FY boundary at April 1', () => {
    expect(formatCurrencyCents(9_500_000, 'INR')).toContain('95,000');
    expect(formatCurrencyCents(280_000, 'USD')).toBe('$2,800.00');
    expect(getIndianFiscalYear(new Date('2026-03-31T10:00:00Z'))).toBe('2025-26');
    expect(getIndianFiscalYear(new Date('2026-04-01T10:00:00Z'))).toBe('2026-27');
  });
});
