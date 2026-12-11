import {
  GstCalculationInput,
  GstValidationResult,
  HsnItemTaxBreakdown,
  QuoteLineItem,
  SupportedCurrency,
  TaxBreakdown,
} from '@/types/deals';

const MAX_SAFE_PAISE = 2_147_483_647;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const BASE36_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const INDIAN_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman & Diu',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
  '99': 'Centre Jurisdiction',
};

/** Union Territories without legislature levy CGST + UTGST under UTGST Act 2017. */
export const UT_WITHOUT_LEGISLATURE: ReadonlySet<string> = new Set([
  '04',
  '25',
  '26',
  '31',
  '35',
  '38',
]);

export function validateGstin(rawGstin: string): GstValidationResult {
  const gstin = rawGstin.trim().toUpperCase();
  if (!GSTIN_REGEX.test(gstin)) {
    return { valid: false, error: 'GSTIN must match 15-character alphanumeric format' };
  }

  const stateCode = gstin.slice(0, 2);
  const stateName = INDIAN_STATE_CODES[stateCode];
  if (!stateName) {
    return { valid: false, error: `Unknown Indian GST state code "${stateCode}"` };
  }

  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = BASE36_CHARS.indexOf(gstin[i]);
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const checkDigit = BASE36_CHARS[(36 - (sum % 36)) % 36];

  if (gstin[14] !== checkDigit) {
    return { valid: false, error: 'Invalid GSTIN checksum digit' };
  }

  return {
    valid: true,
    stateCode,
    stateName,
    isUtWithoutLegislature: UT_WITHOUT_LEGISLATURE.has(stateCode),
    pan: gstin.slice(2, 12),
  };
}

export function extractStateCodeFromGstin(gstin?: string | null): string | null {
  if (!gstin) return null;
  const result = validateGstin(gstin);
  return result.valid && result.stateCode ? result.stateCode : null;
}

export function getIndianFiscalYear(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0-indexed: Jan=0, Mar=2, Apr=3
  const startYear = month >= 3 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

function assertValidMoney(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SAFE_PAISE) {
    throw new RangeError(`${label} must be a safe integer between 0 and ${MAX_SAFE_PAISE}`);
  }
  return value;
}

function roundBps(amountCents: number, bps: number): number {
  if (bps <= 0 || amountCents <= 0) return 0;
  return Math.floor((amountCents * bps + 5000) / 10000);
}

export function calculateGstBreakdown(input: GstCalculationInput): TaxBreakdown {
  const items: QuoteLineItem[] =
    input.lineItems && input.lineItems.length > 0
      ? input.lineItems
      : [
          {
            id: 'aggregate',
            description: 'Consulting Services',
            qty: 1,
            unitPriceCents: assertValidMoney(input.subtotalCents ?? 0, 'subtotalCents'),
            hsnSac: '998314',
            gstRate: input.currency === 'USD' ? 0 : 18,
          },
        ];

  let subtotalCents = 0;
  for (const item of items) {
    if (!Number.isSafeInteger(item.qty) || item.qty < 1) {
      throw new RangeError('Line item qty must be an integer >= 1');
    }
    assertValidMoney(item.unitPriceCents, 'unitPriceCents');
    const lineTotal = item.qty * item.unitPriceCents;
    assertValidMoney(lineTotal, 'lineTotal');
    subtotalCents += lineTotal;
    assertValidMoney(subtotalCents, 'subtotalCents');
  }

  const supplierStateCode = (input.supplierStateCode || '36').trim();
  const gstinState = extractStateCodeFromGstin(input.clientGstin);
  if (input.clientGstin && input.clientGstin.trim().length > 0 && !gstinState) {
    throw new Error('Client GSTIN failed Luhn-mod-36 validation');
  }

  // Export LUT is strictly gated to foreign currency without domestic Indian GSTIN
  if (input.currency === 'USD') {
    if (gstinState) {
      throw new Error('Foreign export LUT cannot be combined with a domestic Indian GSTIN');
    }
    const hsnSacPerItem: HsnItemTaxBreakdown[] = items.map((item) => ({
      hsnSac: item.hsnSac,
      description: item.description,
      taxableValueCents: item.qty * item.unitPriceCents,
      cgstCents: 0,
      sgstOrUtgstCents: 0,
      igstCents: 0,
      gstRate: 0,
    }));

    return {
      supplyType: 'export_lut',
      stateTaxLabel: 'SGST',
      supplierStateCode,
      recipientStateCode: 'EXPORT',
      cgstRate: 0,
      stateTaxRate: 0,
      igstRate: 0,
      cgstCents: 0,
      stateTaxCents: 0,
      igstCents: 0,
      totalTaxCents: 0,
      subtotalCents,
      grandTotalCents: subtotalCents,
      hsnSacPerItem,
      statutoryDisclaimer:
        'SUPPLY MEANT FOR EXPORT UNDER LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX',
    };
  }

  // Domestic INR supply: block EXPORT spoofing
  const candidatePos = (input.placeOfSupply || '').trim().toUpperCase();
  const recipientStateCode = gstinState ?? (INDIAN_STATE_CODES[candidatePos] ? candidatePos : null);
  if (!recipientStateCode) {
    throw new Error('Valid 2-digit Indian Place of Supply state code required for INR invoices');
  }

  if (!INDIAN_STATE_CODES[supplierStateCode]) {
    throw new Error('Valid 2-digit Indian Supplier state code required for INR invoices');
  }

  const isIntraState = supplierStateCode === recipientStateCode;
  const stateTaxLabel = UT_WITHOUT_LEGISLATURE.has(recipientStateCode) ? 'UTGST' : 'SGST';

  let cgstCents = 0;
  let stateTaxCents = 0;
  let igstCents = 0;

  const hsnSacPerItem: HsnItemTaxBreakdown[] = items.map((item) => {
    const taxableValueCents = item.qty * item.unitPriceCents;
    const rate = Number.isSafeInteger(item.gstRate) && item.gstRate >= 0 ? item.gstRate : 18;
    if (isIntraState) {
      const halfBps = rate * 50;
      const itemCgst = roundBps(taxableValueCents, halfBps);
      const itemStateTax = roundBps(taxableValueCents, halfBps);
      cgstCents += itemCgst;
      stateTaxCents += itemStateTax;
      return {
        hsnSac: item.hsnSac,
        description: item.description,
        taxableValueCents,
        cgstCents: itemCgst,
        sgstOrUtgstCents: itemStateTax,
        igstCents: 0,
        gstRate: rate,
      };
    }
    const fullBps = rate * 100;
    const itemIgst = roundBps(taxableValueCents, fullBps);
    igstCents += itemIgst;
    return {
      hsnSac: item.hsnSac,
      description: item.description,
      taxableValueCents,
      cgstCents: 0,
      sgstOrUtgstCents: 0,
      igstCents: itemIgst,
      gstRate: rate,
    };
  });

  const totalTaxCents = cgstCents + stateTaxCents + igstCents;
  const grandTotalCents = subtotalCents + totalTaxCents;
  const primaryRate = items[0]?.gstRate ?? 18;

  return {
    supplyType: isIntraState ? 'intra_state' : 'inter_state',
    stateTaxLabel,
    supplierStateCode,
    recipientStateCode,
    cgstRate: isIntraState ? primaryRate / 2 : 0,
    stateTaxRate: isIntraState ? primaryRate / 2 : 0,
    igstRate: isIntraState ? 0 : primaryRate,
    cgstCents,
    stateTaxCents,
    igstCents,
    totalTaxCents,
    subtotalCents,
    grandTotalCents,
    hsnSacPerItem,
  };
}

export function formatCurrencyCents(cents: number, currency: SupportedCurrency): string {
  const amount = cents / 100;
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
