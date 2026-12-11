import { blake3 } from '@noble/hashes/blake3.js';
import { renderSVG } from 'uqr';

/** NPCI standard per-transaction QR/Intent cap: ₹1,00,000.00 (10,000,000 paise). */
export const UPI_NPCI_LIMIT_CENTS = 10_000_000;

const textEncoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function computeQuoteSignoffHash(params: {
  quoteId: string;
  clientGstin: string;
  lineItemsJson: string;
  totalCents: number;
  signedAt: string;
}): string {
  const canonical = `${params.quoteId}||${params.clientGstin || 'UNREGISTERED'}||${params.lineItemsJson}||${params.totalCents}||${params.signedAt}`;
  return toHex(blake3(textEncoder.encode(canonical)));
}

export function computeVerifiedReviewHash(params: {
  dealId: string;
  amountCents: number;
  outcome: 'won' | 'lost';
  timestamp: string;
  nonceHex: string;
}): string {
  const canonical = `${params.dealId}||${params.amountCents}||${params.outcome}||${params.timestamp}||${params.nonceHex}`;
  return toHex(blake3(textEncoder.encode(canonical)));
}

export function generateSecureTokenHex(byteLength = 32): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return toHex(buf);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function buildUpiPaymentUri(params: {
  vpa?: string | null;
  payeeName: string;
  amountCents: number;
  invoiceNumber: string;
  note?: string;
}): string | null {
  const vpa = params.vpa?.trim();
  if (!vpa) return null;
  if (!Number.isSafeInteger(params.amountCents) || params.amountCents <= 0) return null;
  if (params.amountCents > UPI_NPCI_LIMIT_CENTS) return null;

  const amountRupees = (params.amountCents / 100).toFixed(2);
  const cleanNote = (params.note || `Payment ${params.invoiceNumber}`)
    .replace(/[&=?]/g, ' ')
    .trim()
    .slice(0, 50);

  const query = new URLSearchParams({
    pa: vpa,
    pn: params.payeeName.trim().slice(0, 50),
    tr: params.invoiceNumber,
    tn: cleanNote,
    am: amountRupees,
    cu: 'INR',
  });

  return `upi://pay?${query.toString()}`;
}

export function renderUpiQrSvg(upiUri: string): string {
  return renderSVG(upiUri, {
    ecc: 'M',
    border: 2,
    pixelSize: 4,
  });
}
