'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { FeedToolbar } from '@/components/threads/FeedToolbar';
import { ThreadCard, ThreadItem } from '@/components/threads/ThreadCard';
import { QuoteDrawer } from '@/components/threads/QuoteDrawer';
import { approveThread, dismissThread, scanLiveSignals } from '@/lib/actions/threads';
import { classifyWeightBadge } from '@/lib/attribution/bayesian-tuner';

const INITIAL_SIGNAL_WEIGHTS: Record<string, number> = {
  chatbot: 1.48,
  'after-hours': 1.34,
  outbound: 1.24,
  'generic sdr': 0.72,
};

export default function ThreadsPage() {
  const [channel, setChannel] = useState('all');
  const [onlyHot, setOnlyHot] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [selectedQuoteThread, setSelectedQuoteThread] = useState<ThreadItem | null>(null);

  const [threads, setThreads] = useState<ThreadItem[]>([
    {
      id: 't-1',
      source_channel: 'reddit',
      author: 'u/growth_director',
      title: 'Looking for a reliable agency to handle automated customer communication and follow-ups',
      content: 'Our team is dropping 25% of leads after business hours. Need an agency or tool to automate booking and follow-up immediately.',
      thread_url: 'https://reddit.com/r/smallbusiness/comments/sample1',
      match_score: 94,
      match_reason: 'Prospect has acute pain with dropped after-hours leads and asks for immediate agency automation assistance.',
      status: 'new',
      matched_keywords: ['after-hours'],
    },
    {
      id: 't-2',
      source_channel: 'hackernews',
      author: 'startup_sam',
      title: 'Ask HN: Any specialized B2B outbound agencies recommended for early-stage SaaS?',
      content: 'We need predictable sales pipeline. Would rather hire a proven specialized agency than spend 3 months recruiting SDRs.',
      thread_url: 'https://news.ycombinator.com/item?id=sample2',
      match_score: 91,
      match_reason: 'Founder actively seeking agency partnership for predictable outbound pipeline.',
      status: 'new',
      matched_keywords: ['outbound'],
    },
    {
      id: 't-3',
      source_channel: 'bluesky',
      author: 'alex.bsky.social',
      title: 'Need an AI dev shop to build custom workflow chatbots',
      content: 'Struggling with Zapier limits, looking to hire an agency to build a custom solution.',
      thread_url: 'https://bsky.app/profile/alex.bsky.social',
      match_score: 86,
      match_reason: 'Explicit buying signal for custom AI chatbots.',
      status: 'new',
      matched_keywords: ['chatbot'],
    },
  ]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('quote') === '1') {
        setSelectedQuoteThread((prev) => prev ?? threads[0] ?? null);
      }
    }
    // Intentionally run once on mount for ?quote=1 deep linking
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScan = async () => {
    setIsScanning(true);
    try {
      await scanLiveSignals('mock-workspace-id');
    } finally {
      setIsScanning(false);
    }
  };

  const handleApprove = async (id: string) => {
    await approveThread(id, 'mock-workspace-id');
    setThreads(prev => prev.map(t => (t.id === id ? { ...t, status: 'approved' } : t)));
  };

  const handleDismiss = async (id: string, reason: string) => {
    await dismissThread(id, 'mock-workspace-id', reason as 'wrong_person' | 'no_budget' | 'competitor' | 'outdated');
    setThreads(prev => prev.filter(t => t.id !== id));
  };

  const filteredThreads = threads.filter(t => {
    if (channel !== 'all' && t.source_channel !== channel) return false;
    if (onlyHot && t.match_score < 85) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return t.title.toLowerCase().includes(q) || t.content.toLowerCase().includes(q) || t.author.toLowerCase().includes(q);
    }
    return true;
  });

  const counts = {
    all: threads.length,
    reddit: threads.filter(t => t.source_channel === 'reddit').length,
    hackernews: threads.filter(t => t.source_channel === 'hackernews').length,
    bluesky: threads.filter(t => t.source_channel === 'bluesky').length,
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-neutral-950 text-neutral-100 py-8 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Ranked Signal Feed
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              Real-time intent signals scored against your Ideal Customer Profile and live Bayesian outcome weights.
            </p>
          </div>
          <Link
            href="/outreach"
            className="inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 hover:border-emerald-700 transition-colors"
          >
            Open Outreach Queue
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <FeedToolbar
          activeChannel={channel}
          onSelectChannel={setChannel}
          onlyHot={onlyHot}
          onToggleHot={() => setOnlyHot(p => !p)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onScanNow={handleScan}
          isScanning={isScanning}
          counts={counts}
        />

        <div className="space-y-4">
          {filteredThreads.length === 0 ? (
            <div className="text-center py-12 bg-neutral-900/40 border border-neutral-800 rounded-xl">
              <p className="text-sm text-neutral-400">No leads found matching your active filters.</p>
            </div>
          ) : (
            filteredThreads.map(thread => {
              const primaryKw = thread.matched_keywords?.[0];
              const kwWeight = primaryKw ? INITIAL_SIGNAL_WEIGHTS[primaryKw] : undefined;
              const weightBadge = kwWeight !== undefined ? classifyWeightBadge(kwWeight) : null;
              return (
                <ThreadCard
                  key={thread.id}
                  thread={thread}
                  weightBadge={weightBadge}
                  onApprove={handleApprove}
                  onDismiss={handleDismiss}
                  onGenerateQuote={t => setSelectedQuoteThread(t)}
                />
              );
            })
          )}
        </div>

        <QuoteDrawer
          isOpen={!!selectedQuoteThread}
          onClose={() => setSelectedQuoteThread(null)}
          thread={selectedQuoteThread}
        />
      </div>
    </div>
  );
}
