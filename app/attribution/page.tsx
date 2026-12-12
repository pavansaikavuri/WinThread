'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AttributionSnapshot } from '@/types/attribution';
import { getAttributionSnapshot } from '@/lib/actions/attribution';
import { AttributionDashboard } from '@/components/attribution/AttributionDashboard';

const INITIAL_ATTRIBUTION_SNAPSHOT: AttributionSnapshot = {
  workspaceId: 'default-workspace',
  totalTerminalOutcomes: 14,
  precisionHistory: [
    { weekStart: 'Week 1', approvedCount: 4, totalScored: 10, precisionAt10: 0.4 },
    { weekStart: 'Current', approvedCount: 8, totalScored: 10, precisionAt10: 0.8 },
  ],
  sourceWeights: [
    {
      id: 'sw-1',
      workspaceId: 'default-workspace',
      channel: 'reddit',
      priorAlpha: 4.8,
      positiveEvidence: 5.5,
      fitFailureCount: 0,
      executionFailCount: 1,
      pinned: false,
      currentWeight: 1.66,
      lastEventAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'sw-2',
      workspaceId: 'default-workspace',
      channel: 'hackernews',
      priorAlpha: 4.0,
      positiveEvidence: 2.5,
      fitFailureCount: 1,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 1.2,
      lastEventAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'sw-3',
      workspaceId: 'default-workspace',
      channel: 'bluesky',
      priorAlpha: 3.6,
      positiveEvidence: 0.5,
      fitFailureCount: 2,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 0.82,
      lastEventAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  keywordWeights: [
    {
      id: 'kw-1',
      workspaceId: 'default-workspace',
      keyword: 'chatbot',
      priorAlpha: 4.0,
      positiveEvidence: 6.0,
      fitFailureCount: 0,
      executionFailCount: 1,
      pinned: false,
      currentWeight: 1.56,
      lastEventAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'kw-2',
      workspaceId: 'default-workspace',
      keyword: 'after-hours',
      priorAlpha: 4.0,
      positiveEvidence: 3.0,
      fitFailureCount: 0,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 1.35,
      lastEventAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'kw-3',
      workspaceId: 'default-workspace',
      keyword: 'generic sdr',
      priorAlpha: 4.0,
      positiveEvidence: 0,
      fitFailureCount: 4,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 0.71,
      lastEventAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  executionAlerts: [
    {
      id: 1,
      threadId: 'th-2',
      flaggedFields: ['pricing'],
      timestamp: '2026-12-01T10:00:00.000Z',
    },
  ],
  coachingInsights: [
    {
      id: 'coach-pricing',
      severity: 'warning',
      title: 'Pricing Objections (1 deals) — Discovery Weights Protected',
      detail:
        'Your lead signals matched well, but prospects balked at initial scope pricing. Use the 14-day Tier-1 Pilot or Downsell Rescue option on /deals.',
      actionHref: '/deals',
    },
  ],
  changeLog: [
    {
      id: 1,
      workspaceId: 'default-workspace',
      channel: 'reddit',
      keyword: null,
      oldWeight: 1.2,
      newWeight: 1.66,
      outcomeCount: 1,
      outcomeType: 'won',
      timestamp: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 2,
      workspaceId: 'default-workspace',
      channel: null,
      keyword: 'generic sdr',
      oldWeight: 1.0,
      newWeight: 0.71,
      outcomeCount: 1,
      outcomeType: 'lead_fit_failure',
      timestamp: '2026-12-01T09:00:00.000Z',
    },
  ],
};

export default function AttributionPage() {
  const [snapshot, setSnapshot] = useState<AttributionSnapshot>(INITIAL_ATTRIBUTION_SNAPSHOT);
  const [isDemoMode, setIsDemoMode] = useState(true);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        const res = await getAttributionSnapshot('');
        if (active && res.success && res.snapshot) {
          setSnapshot(res.snapshot);
          setIsDemoMode(false);
        }
      } catch {
        // Preview snapshot fallback preserved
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
            href="/deals"
            className="flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Deal Ledger
          </Link>
          <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800">
            Feature 05: Closed-Loop Bayesian Learning
          </span>
        </div>

        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Bayesian Revenue Intelligence &amp; Weight Tuner
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            Paid invoices and reply outcomes automatically boost discovery multipliers, while sales pricing objections remain isolated from MDIE scoring.
          </p>
        </div>

        {isDemoMode && (
          <div className="p-4 bg-amber-950/30 border border-amber-800 rounded-lg text-amber-300 text-sm flex items-center justify-between">
            <span>
              Demo mode — data is not persisted.{' '}
              <Link href="/login" className="underline">
                Sign in
              </Link>{' '}
              to track live attribution.
            </span>
          </div>
        )}

        <AttributionDashboard key={snapshot.workspaceId} initialSnapshot={snapshot} />
      </div>
    </div>
  );
}