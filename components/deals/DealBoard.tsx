'use client';

import React, { useMemo, useState } from 'react';
import { DealBoardItem, DealStage } from '@/types/deals';
import { formatCurrencyCents } from '@/lib/deals/gst-engine';
import { generateDownsellRescueQuote } from '@/lib/deals/quote-generator';
import { launchDownsellQuote } from '@/lib/actions/deals';
import { DealCard } from '@/components/deals/DealCard';
import { AiQuoteBuilderModal } from '@/components/deals/AiQuoteBuilderModal';
import { LossReasonModal } from '@/components/deals/LossReasonModal';
import { InvoicePrintModal } from '@/components/deals/InvoicePrintModal';
import { Plus, IndianRupee, Layers, Webhook } from 'lucide-react';

interface DealBoardProps {
  deals: DealBoardItem[];
  workspaceId: string;
  workspaceGstin: string | null;
  workspaceStateCode: string;
  workspaceUpiVpa: string | null;
  onDealsChange: (nextDeals: DealBoardItem[]) => void;
}

const COLUMNS: Array<{ stage: DealStage; title: string; subtitle: string }> = [
  { stage: 'qualified', title: 'Qualified', subtitle: 'Ready for 3-tier quote' },
  { stage: 'quote_sent', title: 'Quote Sent', subtitle: 'Client BLAKE3 portal live' },
  { stage: 'won', title: 'Won', subtitle: 'Signed · Invoice ready' },
  { stage: 'lost', title: 'Lost', subtitle: 'Split-attributed & rescue' },
];

export function DealBoard({
  deals,
  workspaceId,
  workspaceGstin,
  workspaceStateCode,
  workspaceUpiVpa,
  onDealsChange,
}: DealBoardProps) {
  const [quoteModalDeal, setQuoteModalDeal] = useState<DealBoardItem | null>(null);
  const [lossModalDeal, setLossModalDeal] = useState<DealBoardItem | null>(null);
  const [invoiceModalDeal, setInvoiceModalDeal] = useState<DealBoardItem | null>(null);

  const pipelineMetrics = useMemo(() => {
    const activeInrCents = deals
      .filter((d) => d.currency === 'INR' && d.stage !== 'lost')
      .reduce((sum, d) => sum + d.dealValueCents, 0);
    const wonCount = deals.filter((d) => d.stage === 'won').length;
    return { activeInrCents, wonCount };
  }, [deals]);

  const upsertDeal = (updated: DealBoardItem) => {
    const exists = deals.some((d) => d.id === updated.id);
    if (exists) {
      onDealsChange(deals.map((d) => (d.id === updated.id ? updated : d)));
    } else {
      onDealsChange([updated, ...deals]);
    }
  };

  const handleCreateManualQuote = () => {
    const manualSeed: DealBoardItem = {
      id: `manual-${Date.now()}`,
      threadId: null,
      workspaceId,
      clientName: 'Direct Prospect',
      companyName: 'Inbound Referral Co',
      clientEmail: 'founder@inbound.co',
      clientPhone: '+919800000000',
      clientGstin: null,
      placeOfSupply: workspaceStateCode || '36',
      source: 'manual_import',
      stage: 'qualified',
      currency: 'INR',
      dealValueCents: 0,
      updatedAt: '2026-12-11T10:00:00.000Z',
    };
    setQuoteModalDeal(manualSeed);
  };

  const handleQuickDownsell = async (deal: DealBoardItem) => {
    const downsellTier = generateDownsellRescueQuote(
      deal.tiers || [],
      deal.companyName,
      deal.currency
    );
    const res = await launchDownsellQuote({
      workspaceId,
      parentQuoteId: deal.quoteId,
      threadId: deal.threadId,
      downsellTier,
      clientName: deal.clientName,
      clientEmail: deal.clientEmail || 'client@example.com',
      companyName: deal.companyName,
      clientPhone: deal.clientPhone,
      clientGstin: deal.clientGstin,
      placeOfSupply: deal.placeOfSupply,
      currency: deal.currency,
    });

    upsertDeal({
      ...deal,
      stage: 'quote_sent',
      quoteId: res.quote?.id ?? `sample-quote-rescue-${Date.now()}`,
      portalToken: res.quote?.portalToken ?? 'rescuetoken'.padEnd(64, '0'),
      quoteStatus: 'sent',
      selectedTier: 'core_pilot',
      tiers: [downsellTier],
      dealValueCents: downsellTier.subtotalCents,
      downsellAvailable: false,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-6">
      {/* Cockpit Liquidity Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl border border-neutral-800 bg-neutral-900/50">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1">
              <IndianRupee className="w-3.5 h-3.5 text-emerald-400" />
              Active Pipeline Liquidity
            </p>
            <p className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
              {formatCurrencyCents(pipelineMetrics.activeInrCents, 'INR')}
            </p>
          </div>
          <div className="h-8 w-px bg-neutral-800 hidden sm:block" />
          <div>
            <p className="text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              Closed Won
            </p>
            <p className="text-xl font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
              {pipelineMetrics.wonCount}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            title="Mode A built-in quote & GST invoice ledger is active. External CRM sync arrives in Phase 1.5."
            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-neutral-800 bg-neutral-950 text-neutral-400"
          >
            <Webhook className="w-3.5 h-3.5 text-neutral-500" />
            Mode A Active · Mode B CRM Sync (Phase 1.5)
          </span>
          <button
            type="button"
            onClick={handleCreateManualQuote}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Quote
          </button>
        </div>
      </div>

      {/* Strict 4-Stage Self-Driving Pipeline */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {COLUMNS.map((col) => {
          const columnDeals = deals.filter((d) => d.stage === col.stage);
          return (
            <section
              key={col.stage}
              aria-label={col.title}
              className="rounded-xl border border-neutral-800/90 bg-neutral-900/25 p-3 space-y-3 min-h-[260px]"
            >
              <header className="flex items-center justify-between px-1 pb-2 border-b border-neutral-800/70">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-100">{col.title}</h2>
                  <p className="text-[11px] text-neutral-500">{col.subtitle}</p>
                </div>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-neutral-800 text-neutral-300 tabular-nums">
                  {columnDeals.length}
                </span>
              </header>

              {columnDeals.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-neutral-800 text-center text-xs text-neutral-500">
                  No deals in {col.title}
                </div>
              ) : (
                <div className="space-y-3">
                  {columnDeals.map((deal) => (
                    <DealCard
                      key={deal.id}
                      deal={deal}
                      onOpenQuoteBuilder={(d) => setQuoteModalDeal(d)}
                      onOpenLossModal={(d) => setLossModalDeal(d)}
                      onOpenInvoice={(d) => setInvoiceModalDeal(d)}
                      onQuickDownsell={handleQuickDownsell}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {quoteModalDeal && (
        <AiQuoteBuilderModal
          deal={quoteModalDeal}
          workspaceId={workspaceId}
          supplierStateCode={workspaceStateCode}
          onClose={() => setQuoteModalDeal(null)}
          onQuotePublished={upsertDeal}
        />
      )}

      {lossModalDeal && (
        <LossReasonModal
          deal={lossModalDeal}
          workspaceId={workspaceId}
          onClose={() => setLossModalDeal(null)}
          onLossConfirmed={upsertDeal}
          onDownsellLaunched={upsertDeal}
        />
      )}

      {invoiceModalDeal && (
        <InvoicePrintModal
          deal={invoiceModalDeal}
          workspaceId={workspaceId}
          agencyGstin={workspaceGstin}
          agencyStateCode={workspaceStateCode}
          agencyUpiVpa={workspaceUpiVpa}
          onClose={() => setInvoiceModalDeal(null)}
          onDealUpdated={upsertDeal}
        />
      )}
    </div>
  );
}
