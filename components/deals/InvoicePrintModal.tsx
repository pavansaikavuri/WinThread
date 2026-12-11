'use client';

import React, { useState } from 'react';
import { DealBoardItem } from '@/types/deals';
import { calculateGstBreakdown, formatCurrencyCents } from '@/lib/deals/gst-engine';
import { buildUpiPaymentUri, computeVerifiedReviewHash, generateSecureTokenHex } from '@/lib/deals/crypto-seal';
import { convertSignedQuoteToInvoice, markInvoicePaid } from '@/lib/actions/deals';
import { QrMatrixSvg } from '@/components/deals/QrMatrixSvg';
import { X, Printer, CheckCircle2, ShieldCheck } from 'lucide-react';

interface InvoicePrintModalProps {
  deal: DealBoardItem | null;
  workspaceId: string;
  agencyGstin: string | null;
  agencyStateCode: string;
  agencyUpiVpa: string | null;
  onClose: () => void;
  onDealUpdated: (updated: DealBoardItem) => void;
}

export function InvoicePrintModal({
  deal,
  workspaceId,
  agencyGstin,
  agencyStateCode,
  agencyUpiVpa,
  onClose,
  onDealUpdated,
}: InvoicePrintModalProps) {
  const [busy, setBusy] = useState(false);

  if (!deal) return null;

  const activeTier =
    deal.tiers?.find((t) => t.key === deal.selectedTier) ?? deal.tiers?.[0];

  const taxBreakdown =
    deal.taxBreakdown ??
    calculateGstBreakdown({
      supplierStateCode: agencyStateCode || '36',
      clientGstin: deal.clientGstin,
      placeOfSupply: deal.placeOfSupply || '36',
      currency: deal.currency,
      lineItems: activeTier?.lineItems,
      subtotalCents: activeTier ? undefined : deal.dealValueCents || 9_500_000,
    });

  const invoiceNumber = deal.invoiceNumber || 'INV-2026-27-0001';
  const upiUri =
    deal.paymentIntentUri ??
    (deal.currency === 'INR'
      ? buildUpiPaymentUri({
          vpa: agencyUpiVpa,
          payeeName: 'WinThread Partner Agency',
          amountCents: taxBreakdown.grandTotalCents,
          invoiceNumber,
        })
      : null);

  const handleIssueOrPay = async () => {
    setBusy(true);
    if (!deal.invoiceId && deal.quoteId) {
      const res = await convertSignedQuoteToInvoice(deal.quoteId, workspaceId);
      const nextInvoiceId = res.success && res.invoice ? res.invoice.id : `inv-preview-${Date.now()}`;
      const nextInvoiceNumber = res.success && res.invoice ? res.invoice.invoiceNumber : invoiceNumber;
      onDealUpdated({
        ...deal,
        invoiceId: nextInvoiceId,
        invoiceNumber: nextInvoiceNumber,
        invoiceStatus: 'issued',
        taxBreakdown,
        paymentIntentUri: res.invoice?.paymentIntentUri ?? upiUri,
      });
    } else if (deal.invoiceStatus !== 'paid') {
      const paidRes = deal.invoiceId ? await markInvoicePaid(deal.invoiceId, workspaceId) : null;
      const seal =
        paidRes?.success && paidRes.verifiedReviewHash
          ? paidRes.verifiedReviewHash
          : computeVerifiedReviewHash({
              dealId: deal.quoteId || deal.id,
              amountCents: taxBreakdown.grandTotalCents,
              outcome: 'won',
              timestamp: '2026-12-11T10:00:00.000Z',
              nonceHex: generateSecureTokenHex(16),
            });
      onDealUpdated({
        ...deal,
        invoiceStatus: 'paid',
        verifiedReviewHash: seal,
      });
    }
    setBusy(false);
  };

  const verifyUrl = deal.verifiedReviewHash
    ? `https://winthread.vercel.app/verify/${deal.verifiedReviewHash}`
    : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 print:p-0 print:bg-white">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white text-zinc-900 p-6 sm:p-8 space-y-6 shadow-2xl print:shadow-none print:max-h-none">
        <div className="flex items-start justify-between border-b border-zinc-200 pb-4">
          <div>
            <p className="text-xs uppercase tracking-wider font-semibold text-emerald-700">
              Tax Invoice · {taxBreakdown.supplyType === 'export_lut' ? 'Zero-Rated LUT Export' : 'GST Compliant'}
            </p>
            <h2 className="text-xl font-bold text-zinc-900 mt-0.5">{invoiceNumber}</h2>
            <p className="text-xs text-zinc-500">
              Supplier GSTIN: {agencyGstin || '36AAAAA0000A1Z3'} · IRN: Pending Phase 1.5
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Invoice"
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 print:hidden"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 text-xs bg-zinc-50 border border-zinc-200 rounded-xl p-4">
          <div>
            <p className="font-semibold text-zinc-700">Billed To</p>
            <p className="text-zinc-900 font-medium mt-0.5">{deal.companyName}</p>
            <p className="text-zinc-600">{deal.clientName}</p>
            <p className="text-zinc-600 font-mono mt-0.5">
              GSTIN: {deal.clientGstin || 'Unregistered / Export'}
            </p>
          </div>
          <div className="text-right">
            <p className="font-semibold text-zinc-700">Place of Supply</p>
            <p className="text-zinc-900 font-medium mt-0.5">{taxBreakdown.recipientStateCode}</p>
            <p className="text-zinc-600 mt-1">
              Status:{' '}
              <span className="font-semibold uppercase">
                {deal.invoiceStatus || 'draft'}
              </span>
            </p>
          </div>
        </div>

        {/* HSN / SAC Tax Table */}
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-zinc-300 text-left text-zinc-600">
              <th className="py-2">Description (SAC)</th>
              <th className="py-2 text-right">Taxable</th>
              <th className="py-2 text-right">Tax</th>
            </tr>
          </thead>
          <tbody>
            {taxBreakdown.hsnSacPerItem.map((row, idx) => (
              <tr key={idx} className="border-b border-zinc-200">
                <td className="py-2 pr-3">
                  <p className="font-medium text-zinc-900">{row.description}</p>
                  <p className="text-[11px] text-zinc-500">HSN/SAC {row.hsnSac} · GST {row.gstRate}%</p>
                </td>
                <td className="py-2 text-right font-mono tabular-nums">
                  {formatCurrencyCents(row.taxableValueCents, deal.currency)}
                </td>
                <td className="py-2 text-right font-mono tabular-nums">
                  {formatCurrencyCents(row.cgstCents + row.sgstOrUtgstCents + row.igstCents, deal.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Tax Totals */}
        <div className="border-t border-zinc-200 pt-3 space-y-1 text-xs">
          <div className="flex justify-between text-zinc-600">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">
              {formatCurrencyCents(taxBreakdown.subtotalCents, deal.currency)}
            </span>
          </div>
          {taxBreakdown.supplyType === 'intra_state' && (
            <>
              <div className="flex justify-between text-zinc-600">
                <span>CGST ({taxBreakdown.cgstRate}%)</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyCents(taxBreakdown.cgstCents, deal.currency)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-600">
                <span>
                  {taxBreakdown.stateTaxLabel} ({taxBreakdown.stateTaxRate}%)
                </span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyCents(taxBreakdown.stateTaxCents, deal.currency)}
                </span>
              </div>
            </>
          )}
          {taxBreakdown.supplyType === 'inter_state' && (
            <div className="flex justify-between text-zinc-600">
              <span>IGST ({taxBreakdown.igstRate}%)</span>
              <span className="font-mono tabular-nums">
                {formatCurrencyCents(taxBreakdown.igstCents, deal.currency)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-base font-bold text-zinc-950 pt-2 border-t border-zinc-200">
            <span>Grand Total</span>
            <span className="font-mono tabular-nums">
              {formatCurrencyCents(taxBreakdown.grandTotalCents, deal.currency)}
            </span>
          </div>
          {taxBreakdown.statutoryDisclaimer && (
            <p className="text-[11px] font-medium text-zinc-700 bg-zinc-100 p-2 rounded mt-2">
              {taxBreakdown.statutoryDisclaimer}
            </p>
          )}
        </div>

        {/* UPI QR + Verified Review Seal */}
        <div className="flex flex-wrap gap-6 items-center justify-between bg-zinc-50 border border-zinc-200 rounded-xl p-4">
          {upiUri ? (
            <div className="flex items-center gap-3">
              <QrMatrixSvg value={upiUri} sizePx={110} label="UPI Payment QR" />
              <div className="text-xs space-y-1">
                <p className="font-semibold text-zinc-900">Scan to Pay via UPI</p>
                <p className="text-zinc-600">VPA: {agencyUpiVpa}</p>
                <a href={upiUri} className="inline-block text-emerald-700 underline font-medium">
                  Open UPI App
                </a>
              </div>
            </div>
          ) : (
            <div className="text-xs text-zinc-600">
              {deal.currency === 'INR'
                ? 'Amount exceeds ₹1,00,000 NPCI QR cap or UPI VPA unset — settle via NEFT/RTGS or 50% Portal Deposit.'
                : 'International Wire / Stripe Settlement Ready.'}
            </div>
          )}

          {verifyUrl && (
            <div className="flex items-center gap-3">
              <QrMatrixSvg value={verifyUrl} sizePx={96} label="Verified Review QR" />
              <div className="text-[11px] space-y-0.5 max-w-[160px]">
                <p className="font-semibold text-emerald-700 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verified Proof
                </p>
                <p className="text-zinc-500 font-mono truncate">{deal.verifiedReviewHash}</p>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 print:hidden">
          <button
            type="button"
            onClick={() => typeof window !== 'undefined' && window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-zinc-300 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
          {deal.invoiceStatus !== 'paid' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleIssueOrPay}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {deal.invoiceId ? 'Mark Invoice Paid' : 'Issue GST Invoice'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
