'use client';

import React, { useMemo, useState } from 'react';
import {
  DealBoardItem,
  ExecutionSubReason,
  LeadFitSubReason,
  LossCategory,
} from '@/types/deals';
import { generateDownsellRescueQuote } from '@/lib/deals/quote-generator';
import { formatCurrencyCents } from '@/lib/deals/gst-engine';
import { launchDownsellQuote, logDealLossAndResuscitate } from '@/lib/actions/deals';
import { X, AlertTriangle, TrendingDown, Shield, Sparkles } from 'lucide-react';

interface LossReasonModalProps {
  deal: DealBoardItem | null;
  workspaceId: string;
  onClose: () => void;
  onLossConfirmed: (updatedDeal: DealBoardItem) => void;
  onDownsellLaunched: (updatedDeal: DealBoardItem) => void;
}

const LEAD_FIT_REASONS: Array<{ id: LeadFitSubReason; label: string }> = [
  { id: 'wrong_persona', label: 'Wrong Persona' },
  { id: 'no_budget', label: 'No Budget / Out of Business' },
  { id: 'invalid_contact', label: 'Invalid Contact Data' },
  { id: 'not_in_market', label: 'Not in Market' },
];

const EXECUTION_REASONS: Array<{ id: ExecutionSubReason; label: string }> = [
  { id: 'price_too_high', label: 'Price Too High' },
  { id: 'slow_followup', label: 'Slow Follow-up / Competitor Won' },
  { id: 'scope_mismatch', label: 'Scope Mismatch' },
];

export function LossReasonModal({
  deal,
  workspaceId,
  onClose,
  onLossConfirmed,
  onDownsellLaunched,
}: LossReasonModalProps) {
  const [category, setCategory] = useState<LossCategory | null>(null);
  const [subReason, setSubReason] = useState<LeadFitSubReason | ExecutionSubReason | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const downsellPreview = useMemo(() => {
    if (!deal || category !== 'execution_failure' || subReason !== 'price_too_high') return null;
    return generateDownsellRescueQuote(deal.tiers || [], deal.companyName, deal.currency);
  }, [deal, category, subReason]);

  if (!deal) return null;

  const handleSelectCategory = (next: LossCategory) => {
    setCategory(next);
    setSubReason(null);
  };

  const handleConfirmLoss = async () => {
    if (!category || !subReason) return;
    setSubmitting(true);
    await logDealLossAndResuscitate({
      workspaceId,
      threadId: deal.threadId,
      quoteId: deal.quoteId,
      category,
      subReason,
    });

    onLossConfirmed({
      ...deal,
      stage: 'lost',
      lossCategory: category,
      lossSubReason: subReason,
      downsellAvailable: category === 'execution_failure' && subReason === 'price_too_high',
      updatedAt: new Date().toISOString(),
    });
    setSubmitting(false);
    onClose();
  };

  const handleLaunchDownsell = async () => {
    if (!downsellPreview) return;
    setSubmitting(true);
    await logDealLossAndResuscitate({
      workspaceId,
      threadId: deal.threadId,
      quoteId: deal.quoteId,
      category: 'execution_failure',
      subReason: 'price_too_high',
    });

    const rescueRes = await launchDownsellQuote({
      workspaceId,
      parentQuoteId: deal.quoteId,
      threadId: deal.threadId,
      downsellTier: downsellPreview,
      clientName: deal.clientName,
      clientEmail: deal.clientEmail || 'client@example.com',
      companyName: deal.companyName,
      clientPhone: deal.clientPhone,
      clientGstin: deal.clientGstin,
      placeOfSupply: deal.placeOfSupply,
      currency: deal.currency,
    });

    const rescueId = rescueRes.success && rescueRes.quote ? rescueRes.quote.id : `sample-quote-rescue-${Date.now()}`;
    const rescueToken = rescueRes.success && rescueRes.quote ? rescueRes.quote.portalToken : 'rescuetoken'.padEnd(64, '0');

    onDownsellLaunched({
      ...deal,
      stage: 'quote_sent',
      quoteId: rescueId,
      portalToken: rescueToken,
      quoteStatus: 'sent',
      selectedTier: 'core_pilot',
      tiers: [downsellPreview],
      dealValueCents: downsellPreview.subtotalCents,
      lossCategory: null,
      lossSubReason: null,
      downsellAvailable: false,
      updatedAt: new Date().toISOString(),
    });
    setSubmitting(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-neutral-800 bg-neutral-950 text-neutral-100 p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between border-b border-neutral-800 pb-4">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2 text-amber-300">
              <AlertTriangle className="w-4 h-4" />
              Mandatory Split-Attribution Loss Log
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {deal.companyName} · Protects MDIE discovery weights from sales execution noise
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Loss Modal"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step 1: Binary Pathway Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleSelectCategory('lead_fit_failure')}
            className={`p-3.5 rounded-xl border text-left transition-all space-y-1 ${
              category === 'lead_fit_failure'
                ? 'border-red-500 bg-red-950/30'
                : 'border-neutral-800 bg-neutral-900/50 hover:border-neutral-700'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-red-300">
              <TrendingDown className="w-3.5 h-3.5" />
              Lead Fit Failure
            </div>
            <p className="text-[11px] text-neutral-400">
              Bad ICP match. Downweights matched MDIE keywords by 0.85x.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleSelectCategory('execution_failure')}
            className={`p-3.5 rounded-xl border text-left transition-all space-y-1 ${
              category === 'execution_failure'
                ? 'border-amber-500 bg-amber-950/30'
                : 'border-neutral-800 bg-neutral-900/50 hover:border-neutral-700'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Shield className="w-3.5 h-3.5" />
              Execution Failure
            </div>
            <p className="text-[11px] text-neutral-400">
              Good lead, deal slipped. Preserves MDIE weights & flags process.
            </p>
          </button>
        </div>

        {/* Step 2: Sub-Reason Selection */}
        {category && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-neutral-300">Select Specific Attribution:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(category === 'lead_fit_failure' ? LEAD_FIT_REASONS : EXECUTION_REASONS).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSubReason(r.id)}
                  className={`px-3 py-2 rounded-lg border text-xs text-left transition-colors ${
                    subReason === r.id
                      ? 'border-emerald-500 bg-emerald-950/30 text-white'
                      : 'border-neutral-800 bg-neutral-900/40 text-neutral-300 hover:border-neutral-700'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Option X Downsell Resuscitation Offer */}
        {downsellPreview && (
          <div className="p-4 rounded-xl border border-amber-700/60 bg-amber-950/20 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Option X Rescue Opportunity
              </span>
              <span className="text-xs font-mono font-bold text-white tabular-nums">
                {formatCurrencyCents(downsellPreview.subtotalCents, deal.currency)}
              </span>
            </div>
            <p className="text-[11px] text-neutral-300">
              Recover this deal with a 14-day low-risk diagnostic pilot instead of closing dead.
            </p>
            <button
              type="button"
              onClick={handleLaunchDownsell}
              disabled={submitting}
              className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
            >
              Launch Tier-1 Downsell Rescue Quote
            </button>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-neutral-800 text-xs text-neutral-300 hover:bg-neutral-900"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!category || !subReason || submitting}
            onClick={handleConfirmLoss}
            className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Confirm Loss
          </button>
        </div>
      </div>
    </div>
  );
}
