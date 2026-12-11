'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  PublicQuoteDTO,
  PublicWorkspaceSummary,
  QuoteTierKey,
} from '@/types/deals';
import {
  calculateGstBreakdown,
  formatCurrencyCents,
  INDIAN_STATE_CODES,
  validateGstin,
} from '@/lib/deals/gst-engine';
import {
  buildUpiPaymentUri,
  computeQuoteSignoffHash,
  UPI_NPCI_LIMIT_CENTS,
} from '@/lib/deals/crypto-seal';
import { getPublicQuoteByToken, signClientQuote } from '@/lib/actions/deals';
import { QrMatrixSvg } from '@/components/deals/QrMatrixSvg';
import { ShieldCheck, CheckCircle2, AlertCircle, Printer, Lock } from 'lucide-react';

interface QuotePortalClientProps {
  quoteId: string;
}

export function QuotePortalClient({ quoteId }: QuotePortalClientProps) {
  const [token, setToken] = useState<string>('');
  const [quote, setQuote] = useState<PublicQuoteDTO | null>(null);
  const [workspace, setWorkspace] = useState<PublicWorkspaceSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedTierKey, setSelectedTierKey] = useState<QuoteTierKey>('recommended');
  const [clientGstin, setClientGstin] = useState('');
  const [placeOfSupply, setPlaceOfSupply] = useState('27');
  const [signerName, setSignerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const urlToken =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('token') || ''
          : '';
      if (active) setToken(urlToken);

      const res = await getPublicQuoteByToken(quoteId, urlToken || 'preview-token-123456');
      if (!active) return;

      if (!res.success || !res.quote) {
        setLoadError(res.error || 'Proposal link unavailable or expired');
        setLoading(false);
        return;
      }

      setQuote(res.quote);
      setWorkspace(res.workspace ?? null);
      setSelectedTierKey(res.quote.selectedTier);
      setClientGstin(res.quote.clientGstin || '');
      setPlaceOfSupply(res.quote.placeOfSupply || '36');
      setSignerName(res.quote.signerName || '');
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [quoteId]);

  const activeTier = useMemo(() => {
    if (!quote) return null;
    return quote.tiers.find((t) => t.key === selectedTierKey) ?? quote.tiers[0] ?? null;
  }, [quote, selectedTierKey]);

  const gstValidation = useMemo(() => {
    if (!clientGstin.trim()) return null;
    return validateGstin(clientGstin);
  }, [clientGstin]);

  const liveTaxBreakdown = useMemo(() => {
    if (!quote || !activeTier) return null;
    if (quote.status === 'signed') return quote.taxBreakdown;
    try {
      return calculateGstBreakdown({
        supplierStateCode: workspace?.stateCode || '36',
        clientGstin: gstValidation?.valid ? clientGstin : undefined,
        placeOfSupply: quote.currency === 'USD' ? 'EXPORT' : placeOfSupply,
        currency: quote.currency,
        lineItems: activeTier.lineItems,
      });
    } catch {
      return quote.taxBreakdown;
    }
  }, [quote, activeTier, workspace, gstValidation, clientGstin, placeOfSupply]);

  const upiSettlement = useMemo(() => {
    if (!quote || !liveTaxBreakdown || quote.currency !== 'INR') return null;
    const total = liveTaxBreakdown.grandTotalCents;
    const isDepositFallback = total > UPI_NPCI_LIMIT_CENTS;
    const payableAmount = isDepositFallback ? Math.floor(total / 2) : total;
    const uri = buildUpiPaymentUri({
      vpa: workspace?.upiVpa,
      payeeName: workspace?.name || 'WinThread Partner Agency',
      amountCents: payableAmount,
      invoiceNumber: `PRO-${quote.id.slice(0, 8).toUpperCase()}`,
      note: isDepositFallback ? '50% Booking Deposit' : 'Full Invoice Settlement',
    });
    return { uri, isDepositFallback, payableAmount };
  }, [quote, liveTaxBreakdown, workspace]);

  const handleSign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote || !activeTier || !liveTaxBreakdown) return;
    setSignError(null);

    if (clientGstin.trim() && gstValidation && !gstValidation.valid) {
      setSignError(gstValidation.error || 'Please fix Client GSTIN');
      return;
    }

    setSubmitting(true);
    const effectivePos =
      gstValidation?.valid && gstValidation.stateCode ? gstValidation.stateCode : placeOfSupply;

    if (quote.id.startsWith('sample-quote-')) {
      const signedAt = new Date().toISOString();
      const seal = computeQuoteSignoffHash({
        quoteId: quote.id,
        clientGstin: clientGstin.trim().toUpperCase() || 'UNREGISTERED',
        lineItemsJson: JSON.stringify(activeTier.lineItems),
        totalCents: liveTaxBreakdown.grandTotalCents,
        signedAt,
      });
      setQuote({
        ...quote,
        status: 'signed',
        selectedTier: selectedTierKey,
        clientGstin: clientGstin.trim() ? clientGstin.trim().toUpperCase() : null,
        placeOfSupply: effectivePos,
        lineItems: activeTier.lineItems,
        subtotalCents: liveTaxBreakdown.subtotalCents,
        totalCents: liveTaxBreakdown.grandTotalCents,
        taxBreakdown: liveTaxBreakdown,
        signoffHash: seal,
        signerName: signerName.trim(),
        signedAt,
      });
      setSubmitting(false);
      return;
    }

    const res = await signClientQuote({
      quoteId: quote.id,
      token,
      selectedTier: selectedTierKey,
      signerName: signerName.trim(),
      clientGstin: clientGstin.trim() || undefined,
      placeOfSupply: quote.currency === 'USD' ? 'EXPORT' : effectivePos,
    });

    if (!res.success || !res.quote) {
      setSignError(res.error || 'Could not sign proposal');
      setSubmitting(false);
      return;
    }

    setQuote(res.quote);
    setSubmitting(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-600">
        Loading cryptographically secured proposal...
      </div>
    );
  }

  if (loadError || !quote || !activeTier || !liveTaxBreakdown) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-2 shadow-sm">
          <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
          <h1 className="text-base font-semibold text-slate-900">Proposal Link Invalid or Expired</h1>
          <p className="text-xs text-slate-600">{loadError || 'Ask your agency contact for an updated quote link.'}</p>
        </div>
      </div>
    );
  }

  const isSigned = quote.status === 'signed';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4 sm:px-6 print:bg-white print:py-0">
      <div className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-10 space-y-8 print:border-none print:shadow-none">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-6">
          <div>
            <p className="text-xs uppercase tracking-wider font-semibold text-emerald-700">
              Interactive Proposal & Tax Settlement · Zero Login
            </p>
            <h1 className="text-2xl font-bold text-slate-950 mt-1">
              {workspace?.name || 'WinThread Partner Agency'} → {quote.companyName}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Prepared for {quote.clientName} · Supplier GSTIN: {workspace?.gstin || '36AAAAA0000A1Z3'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-xs font-semibold px-3 py-1 rounded-full ${
                isSigned
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : 'bg-sky-100 text-sky-800 border border-sky-200'
              }`}
            >
              {isSigned ? 'Signed & Verified' : 'Awaiting Approval'}
            </span>
            <button
              type="button"
              onClick={() => typeof window !== 'undefined' && window.print()}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 print:hidden"
              title="Print Proposal / Invoice"
            >
              <Printer className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* 3-Tier Interactive Selector */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-800">
            1. Select Engagement Scope (All deliverables under HSN/SAC 998314)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {quote.tiers.map((tier) => {
              const selected = tier.key === selectedTierKey;
              return (
                <button
                  key={tier.key}
                  type="button"
                  disabled={isSigned}
                  onClick={() => setSelectedTierKey(tier.key)}
                  className={`text-left p-4 rounded-xl border transition-all space-y-2 ${
                    selected
                      ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  } disabled:cursor-default`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{tier.label}</span>
                    {tier.badge && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-600 text-white">
                        {tier.badge}
                      </span>
                    )}
                  </div>
                  <p className="text-xl font-mono font-bold text-slate-950 tabular-nums">
                    {formatCurrencyCents(tier.subtotalCents, quote.currency)}
                  </p>
                  <p className="text-xs text-slate-600">{tier.tagline}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Itemized Deliverables & Tax Recalculation */}
        <section className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 space-y-3">
            <h2 className="text-sm font-semibold text-slate-800">2. Itemized Scope Breakdown</h2>
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5">Deliverable</th>
                    <th className="text-right px-4 py-2.5">SAC</th>
                    <th className="text-right px-4 py-2.5">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {activeTier.lineItems.map((item) => (
                    <tr key={item.id} className="border-b border-slate-100 last:border-none">
                      <td className="px-4 py-3 font-medium text-slate-900">{item.description}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-500">{item.hsnSac}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatCurrencyCents(item.qty * item.unitPriceCents, quote.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 h-fit">
            <h3 className="text-sm font-semibold text-slate-900">Tax & Total Summary</h3>
            {!isSigned && quote.currency === 'INR' && (
              <div className="space-y-2.5">
                <div>
                  <label htmlFor="portal-gstin" className="text-[11px] font-medium text-slate-700">
                    Your GSTIN (Optional · Auto-switches SGST/IGST)
                  </label>
                  <input
                    id="portal-gstin"
                    value={clientGstin}
                    onChange={(e) => setClientGstin(e.target.value)}
                    placeholder="e.g. 27AAPFU0939F1ZV"
                    className="mt-1 w-full px-3 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-lg"
                  />
                  {gstValidation && !gstValidation.valid && (
                    <p className="text-[11px] text-red-600 mt-1">{gstValidation.error}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="portal-pos" className="text-[11px] font-medium text-slate-700">
                    Billing State (Place of Supply)
                  </label>
                  <select
                    id="portal-pos"
                    value={gstValidation?.valid && gstValidation.stateCode ? gstValidation.stateCode : placeOfSupply}
                    onChange={(e) => setPlaceOfSupply(e.target.value)}
                    className="mt-1 w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {Object.entries(INDIAN_STATE_CODES).map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} · {name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="space-y-1.5 text-xs pt-2 border-t border-slate-200">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyCents(liveTaxBreakdown.subtotalCents, quote.currency)}
                </span>
              </div>
              {liveTaxBreakdown.supplyType === 'intra_state' && (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST ({liveTaxBreakdown.cgstRate}%)</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrencyCents(liveTaxBreakdown.cgstCents, quote.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {liveTaxBreakdown.stateTaxLabel} ({liveTaxBreakdown.stateTaxRate}%)
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatCurrencyCents(liveTaxBreakdown.stateTaxCents, quote.currency)}
                    </span>
                  </div>
                </>
              )}
              {liveTaxBreakdown.supplyType === 'inter_state' && (
                <div className="flex justify-between text-slate-600">
                  <span>IGST ({liveTaxBreakdown.igstRate}%)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrencyCents(liveTaxBreakdown.igstCents, quote.currency)}
                  </span>
                </div>
              )}
              {liveTaxBreakdown.supplyType === 'export_lut' && (
                <p className="text-[11px] text-slate-600 bg-white border border-slate-200 p-2 rounded">
                  {liveTaxBreakdown.statutoryDisclaimer}
                </p>
              )}
              <div className="flex justify-between text-base font-bold text-slate-950 pt-2 border-t border-slate-300">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyCents(liveTaxBreakdown.grandTotalCents, quote.currency)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* E-Signature OR Sealed Cryptographic Receipt + Instant UPI Bridge */}
        {!isSigned ? (
          <form
            onSubmit={handleSign}
            className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-5 space-y-4 print:hidden"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Lock className="w-4 h-4 text-emerald-700" />
              3. Electronic Acceptance & BLAKE3 Seal (IT Act 2000 §10A / E-SIGN)
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <label htmlFor="portal-signer" className="sr-only">
                  Authorized Signer Full Name
                </label>
                <input
                  id="portal-signer"
                  type="text"
                  required
                  placeholder="Type your full legal name to sign"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-emerald-600 outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {submitting ? 'Sealing...' : 'Accept & E-Sign Proposal'}
              </button>
            </div>
            {signError && <p className="text-xs text-red-600">{signError}</p>}
          </form>
        ) : (
          <section className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                Signed electronically by {quote.signerName}
              </div>
              <span className="text-xs font-mono text-emerald-800 bg-white border border-emerald-200 px-2.5 py-1 rounded">
                BLAKE3 Cryptographic Seal: {quote.signoffHash.slice(0, 16)}...
              </span>
            </div>

            {upiSettlement?.uri ? (
              <div className="flex flex-col sm:flex-row items-center gap-5 bg-white border border-emerald-200 rounded-xl p-4">
                <QrMatrixSvg value={upiSettlement.uri} sizePx={136} label="UPI Payment QR" />
                <div className="space-y-1.5 text-xs text-slate-700">
                  <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    {upiSettlement.isDepositFallback
                      ? '50% Instant Booking Deposit via UPI (NPCI ₹1L Cap)'
                      : 'Instant 1-Scan UPI Settlement'}
                  </p>
                  <p className="font-mono text-base font-bold text-slate-950 tabular-nums">
                    {formatCurrencyCents(upiSettlement.payableAmount, 'INR')}
                  </p>
                  <p>UPI VPA: {workspace?.upiVpa}</p>
                  <a
                    href={upiSettlement.uri}
                    className="inline-block mt-1 px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                  >
                    Open UPI App to Pay
                  </a>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-emerald-200 rounded-xl p-4 text-xs text-slate-700">
                <p className="font-semibold text-slate-900">Next Step: Tax Invoice & Wire Settlement</p>
                <p className="mt-1">
                  Your agency partner will now issue the final GST Tax Invoice (or International LUT Export invoice).
                </p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
