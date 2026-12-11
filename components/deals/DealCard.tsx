'use client';

import React, { useState } from 'react';
import { DealBoardItem } from '@/types/deals';
import { formatCurrencyCents } from '@/lib/deals/gst-engine';
import {
  FileText,
  ExternalLink,
  Mail,
  MessageSquare,
  AlertTriangle,
  Receipt,
  Sparkles,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';

interface DealCardProps {
  deal: DealBoardItem;
  onOpenQuoteBuilder: (deal: DealBoardItem) => void;
  onOpenLossModal: (deal: DealBoardItem) => void;
  onOpenInvoice: (deal: DealBoardItem) => void;
  onQuickDownsell?: (deal: DealBoardItem) => void;
}

export function DealCard({
  deal,
  onOpenQuoteBuilder,
  onOpenLossModal,
  onOpenInvoice,
  onQuickDownsell,
}: DealCardProps) {
  const [copiedPortal, setCopiedPortal] = useState(false);

  const portalRelativeUrl =
    deal.quoteId && deal.portalToken
      ? `/portal/quote/${deal.quoteId}?token=${deal.portalToken}`
      : deal.quoteId
        ? `/portal/quote/${deal.quoteId}`
        : null;

  const getFullPortalUrl = () => {
    if (!portalRelativeUrl) return '';
    if (typeof window !== 'undefined') {
      return `${window.location.origin}${portalRelativeUrl}`;
    }
    return `https://winthread.vercel.app${portalRelativeUrl}`;
  };

  const handleCopyPortal = async () => {
    const url = getFullPortalUrl();
    if (!url || !navigator?.clipboard) return;
    await navigator.clipboard.writeText(url);
    setCopiedPortal(true);
    setTimeout(() => setCopiedPortal(false), 2500);
  };

  const whatsappUrl = (() => {
    if (!portalRelativeUrl) return null;
    const digits = (deal.clientPhone || '').replace(/[^\d]/g, '');
    const msg = encodeURIComponent(
      `Hi ${deal.clientName}, here is your custom 3-tier proposal for ${deal.companyName}: ${getFullPortalUrl()}`
    );
    return digits ? `https://wa.me/${digits}?text=${msg}` : `https://wa.me/?text=${msg}`;
  })();

  const emailUrl = (() => {
    if (!portalRelativeUrl) return null;
    const subject = encodeURIComponent(`Proposal for ${deal.companyName} — WinThread Partner`);
    const body = encodeURIComponent(
      `Hi ${deal.clientName},\n\nAs discussed regarding "${deal.signalTitle || deal.companyName}", please review and sign the interactive proposal options here:\n${getFullPortalUrl()}\n`
    );
    return `mailto:${deal.clientEmail || ''}?subject=${subject}&body=${body}`;
  })();

  const formattedValue =
    deal.dealValueCents > 0
      ? formatCurrencyCents(deal.dealValueCents, deal.currency)
      : 'Unquoted';

  const taxBadge = deal.taxBreakdown
    ? deal.taxBreakdown.supplyType === 'export_lut'
      ? 'LUT 0% Export'
      : deal.taxBreakdown.supplyType === 'intra_state'
        ? `CGST + ${deal.taxBreakdown.stateTaxLabel}`
        : 'IGST 18%'
    : deal.currency === 'USD'
      ? 'USD Export'
      : `POS ${deal.placeOfSupply}`;

  return (
    <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/60 hover:border-neutral-700 transition-colors space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-neutral-100 truncate">{deal.companyName}</p>
          <p className="text-xs text-neutral-400 truncate">{deal.clientName}</p>
        </div>
        <span
          className={`shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full border ${
            deal.source === 'winthread_signal'
              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/80'
              : 'bg-neutral-800 text-neutral-300 border-neutral-700'
          }`}
        >
          {deal.source === 'winthread_signal' ? 'WinThread Signal' : 'Manual Import'}
        </span>
      </div>

      {deal.signalTitle && (
        <p className="text-xs text-neutral-300 bg-neutral-950/70 border border-neutral-800/80 rounded-lg px-2.5 py-2 line-clamp-2">
          “{deal.signalTitle}”
        </p>
      )}

      <div className="flex items-center justify-between text-xs pt-1">
        <span className="font-mono font-semibold text-neutral-100 tabular-nums">{formattedValue}</span>
        <span className="text-[11px] text-neutral-400 px-1.5 py-0.5 rounded bg-neutral-800/70">
          {taxBadge}
        </span>
      </div>

      {/* Stage-Driven Option X Actions */}
      <div className="pt-2 border-t border-neutral-800/70 space-y-2">
        {deal.stage === 'qualified' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenQuoteBuilder(deal)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Generate 3-Tier Quote
            </button>
            <button
              type="button"
              onClick={() => onOpenLossModal(deal)}
              className="px-2.5 py-1.5 rounded-lg border border-neutral-700 hover:border-red-700/70 hover:text-red-300 text-neutral-400 text-xs transition-colors"
            >
              Mark Lost
            </button>
          </div>
        )}

        {deal.stage === 'quote_sent' && portalRelativeUrl && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <a
                href={portalRelativeUrl}
                target="_blank"
                rel="noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-100 text-xs font-medium transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Client Portal
              </a>
              <button
                type="button"
                onClick={handleCopyPortal}
                title="Copy Client Portal Link"
                className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs"
              >
                {copiedPortal ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-800/70 hover:bg-emerald-900/60 text-emerald-300 text-[11px] font-medium"
                >
                  <MessageSquare className="w-3 h-3" />
                  WhatsApp
                </a>
              )}
              {emailUrl && (
                <a
                  href={emailUrl}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-sky-950/50 border border-sky-800/70 hover:bg-sky-900/60 text-sky-300 text-[11px] font-medium"
                >
                  <Mail className="w-3 h-3" />
                  Email
                </a>
              )}
              <button
                type="button"
                onClick={() => onOpenLossModal(deal)}
                className="px-2 py-1.5 rounded-lg border border-neutral-800 hover:border-red-700/70 hover:text-red-300 text-neutral-400 text-[11px]"
              >
                Mark Lost
              </button>
            </div>
          </div>
        )}

        {deal.stage === 'won' && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onOpenInvoice(deal)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
            >
              <Receipt className="w-3.5 h-3.5" />
              {deal.invoiceNumber ? `Invoice ${deal.invoiceNumber}` : 'Generate GST Invoice'}
            </button>
            {deal.verifiedReviewHash && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                BLAKE3 Verified Review Sealed
              </div>
            )}
          </div>
        )}

        {deal.stage === 'lost' && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] text-amber-300/90">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                {deal.lossCategory === 'lead_fit_failure'
                  ? 'Lead Fit Failure (MDIE -15%)'
                  : 'Execution Failure (Weights Safe)'}
              </span>
            </div>
            {deal.downsellAvailable && onQuickDownsell && (
              <button
                type="button"
                onClick={() => onQuickDownsell(deal)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-xs font-medium"
              >
                <FileText className="w-3.5 h-3.5" />
                Launch Rescue Pilot
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
