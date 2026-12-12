'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { DealBoardItem } from '@/types/deals';
import { generateAnchoredQuoteTiers } from '@/lib/deals/quote-generator';
import { calculateGstBreakdown } from '@/lib/deals/gst-engine';
import { getDealsLedger } from '@/lib/actions/deals';
import { DealBoard } from '@/components/deals/DealBoard';

const previewTiers = generateAnchoredQuoteTiers({
  prospectCompany: 'NexusTech',
  prospectPostTitle: 'Predictable outbound pipeline setup',
  agencyServices: ['B2B Outbound Systems'],
  currency: 'INR',
});

const previewTax = calculateGstBreakdown({
  supplierStateCode: '36',
  placeOfSupply: '27',
  currency: 'INR',
  lineItems: previewTiers[1].lineItems,
});

const wonTiers = generateAnchoredQuoteTiers({
  prospectCompany: 'OnboardFlow',
  prospectPostTitle: 'Custom AI workflow chatbots for onboarding',
  agencyServices: ['AI Workflow Automation'],
  currency: 'INR',
});

const wonTax = calculateGstBreakdown({
  supplierStateCode: '36',
  clientGstin: '36AAAAA0000A1Z3',
  placeOfSupply: '36',
  currency: 'INR',
  lineItems: wonTiers[0].lineItems,
});

const INITIAL_DEAL_ITEMS: DealBoardItem[] = [
  {
    id: 'deal-sample-1',
    threadId: 'th-1',
    workspaceId: 'default-workspace',
    clientName: 'Growth Director',
    companyName: 'ModernScale SaaS',
    clientEmail: 'growth@modernscale.io',
    clientPhone: '+919876543210',
    clientGstin: null,
    placeOfSupply: '27',
    source: 'winthread_signal',
    stage: 'qualified',
    currency: 'INR',
    dealValueCents: 0,
    signalTitle: 'Looking for a reliable agency to handle automated after-hours leads',
    signalExcerpt: 'Dropping 25% of leads after business hours. Need automation immediately.',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'deal-sample-2',
    threadId: 'th-2',
    workspaceId: 'default-workspace',
    clientName: 'Sam Patel',
    companyName: 'NexusTech',
    clientEmail: 'sam@nexustech.co',
    clientPhone: '+919988776655',
    clientGstin: null,
    placeOfSupply: '27',
    source: 'winthread_signal',
    stage: 'quote_sent',
    currency: 'INR',
    dealValueCents: previewTax.grandTotalCents,
    signalTitle: 'Ask HN: Specialized B2B outbound agencies for early-stage SaaS',
    quoteId: 'sample-quote-1',
    portalToken: 'previewtoken'.padEnd(64, '0'),
    quoteStatus: 'sent',
    selectedTier: 'recommended',
    tiers: previewTiers,
    taxBreakdown: previewTax,
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'deal-sample-3',
    threadId: 'th-3',
    workspaceId: 'default-workspace',
    clientName: 'Alex Rivera',
    companyName: 'OnboardFlow',
    clientEmail: 'alex@onboardflow.dev',
    clientPhone: '+919811223344',
    clientGstin: '36AAAAA0000A1Z3',
    placeOfSupply: '36',
    source: 'winthread_signal',
    stage: 'won',
    currency: 'INR',
    dealValueCents: wonTax.grandTotalCents,
    signalTitle: 'Need an AI dev shop to build custom workflow chatbots',
    quoteId: 'sample-quote-won-1',
    quoteStatus: 'signed',
    selectedTier: 'core_pilot',
    tiers: wonTiers,
    taxBreakdown: wonTax,
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
];

export default function DealsPage() {
  const [deals, setDeals] = useState<DealBoardItem[]>(INITIAL_DEAL_ITEMS);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('default-workspace');
  const [workspaceGstin, setWorkspaceGstin] = useState<string | null>('36AAAAA0000A1Z3');
  const [workspaceStateCode, setWorkspaceStateCode] = useState<string>('36');
  const [workspaceUpiVpa, setWorkspaceUpiVpa] = useState<string | null>('winthread@okicici');
  const [isDemoMode, setIsDemoMode] = useState(true);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        const res = await getDealsLedger('');
        if (!active) return;
        if (res.success) {
          if (res.workspaceId) setActiveWorkspaceId(res.workspaceId);
          setDeals(res.deals || []);
          if (res.workspaceGstin !== undefined) setWorkspaceGstin(res.workspaceGstin);
          if (res.workspaceStateCode) setWorkspaceStateCode(res.workspaceStateCode);
          if (res.workspaceUpiVpa !== undefined) setWorkspaceUpiVpa(res.workspaceUpiVpa);
          setIsDemoMode(false);
        }
      } catch {
        // Resilient preview fallback preserved
      }
    }
    hydrate();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-neutral-950 text-neutral-100 py-8 px-4 sm:px-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <Link
            href="/outreach"
            className="flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Outreach Queue
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/attribution"
              className="text-xs px-3 py-1 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 hover:border-emerald-700 transition-colors"
            >
              Open Learning Loop →
            </Link>
            <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800">
              Feature 04: Deal &amp; GST Billing Ledger (Option X)
            </span>
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Find-to-Cash Deal Ledger
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            Event-driven 4-stage pipeline, 3-tier AI quotes grounded in post evidence, BLAKE3 e-sign portals, and Indian GST/LUT invoicing.
          </p>
        </div>

        {isDemoMode && (
          <div className="p-4 bg-amber-950/30 border border-amber-800 rounded-lg text-amber-300 text-sm flex items-center justify-between">
            <span>
              Demo mode — data is not persisted.{' '}
              <Link href="/login" className="underline">
                Sign in
              </Link>{' '}
              to save deals and quotes.
            </span>
          </div>
        )}

        <DealBoard
          deals={deals}
          workspaceId={activeWorkspaceId}
          workspaceGstin={workspaceGstin}
          workspaceStateCode={workspaceStateCode}
          workspaceUpiVpa={workspaceUpiVpa}
          onDealsChange={setDeals}
        />
      </div>
    </div>
  );
}