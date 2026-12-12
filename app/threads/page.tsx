'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { FeedToolbar } from '@/components/threads/FeedToolbar';
import { ThreadCard, ThreadItem } from '@/components/threads/ThreadCard';
import { QuoteDrawer } from '@/components/threads/QuoteDrawer';
import { getRankedThreads, scanLiveSignals, approveThread, dismissThread } from '@/lib/actions/threads';
import { classifyWeightBadge } from '@/lib/attribution/bayesian-tuner';
import { Loader2 } from 'lucide-react';

const INITIAL_SIGNAL_WEIGHTS: Record<string, number> = {
  chatbot: 1.48,
  'after-hours': 1.34,
  outbound: 1.24,
  'generic sdr': 0.72,
};

const DEMO_THREADS: ThreadItem[] = [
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
];

function ThreadsPageContent() {
  const searchParams = useSearchParams();
  const quoteParam = searchParams.get('quote');

  const [channel, setChannel] = useState('all');
  const [onlyHot, setOnlyHot] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('');

  const [threads, setThreads] = useState<ThreadItem[]>([]);

  // Derive counts from threads during render (no separate state/effect needed)
  const counts = {
    all: threads.length,
    reddit: threads.filter(t => t.source_channel === 'reddit').length,
    hackernews: threads.filter(t => t.source_channel === 'hackernews').length,
    bluesky: threads.filter(t => t.source_channel === 'bluesky').length,
  };

  // Initialize selectedQuoteThread from URL param to avoid setState in useEffect
  const [selectedQuoteThread, setSelectedQuoteThread] = useState<ThreadItem | null>(null);

  // Load threads on mount
  useEffect(() => {
    let active = true;

    async function loadThreads() {
      try {
        const res = await getRankedThreads('');
        if (!active) return;

        if (res.success) {
          if (res.workspaceId) setActiveWorkspaceId(res.workspaceId);
          setThreads(res.threads || []);
          setIsDemoMode(false);
          if (quoteParam === '1' && res.threads && res.threads.length > 0) {
            setSelectedQuoteThread(res.threads[0]);
          }
        } else {
          // Fallback to demo data for unauthenticated preview
          setThreads(DEMO_THREADS);
          setIsDemoMode(true);
          if (quoteParam === '1') {
            setSelectedQuoteThread(DEMO_THREADS[0]);
          }
        }
      } catch {
        setThreads(DEMO_THREADS);
        setIsDemoMode(true);
        if (quoteParam === '1') {
          setSelectedQuoteThread(DEMO_THREADS[0]);
        }
      }
    }

    loadThreads();

    return () => {
      active = false;
    };
  }, [quoteParam]);

  const handleScan = async () => {
    setIsScanning(true);
    try {
      const res = await scanLiveSignals(activeWorkspaceId);
      if (res.success && res.newCount > 0) {
        const res2 = await getRankedThreads(activeWorkspaceId);
        if (res2.success) {
          setThreads(res2.threads || []);
          setIsDemoMode(false);
        }
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleApprove = async (id: string) => {
    await approveThread(id, activeWorkspaceId);
    setThreads(prev => prev.map(t => (t.id === id ? { ...t, status: 'approved' } : t)));
  };

  const handleDismiss = async (id: string, reason: string) => {
    await dismissThread(id, activeWorkspaceId, reason as 'wrong_person' | 'no_budget' | 'competitor' | 'outdated');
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

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-neutral-950 text-neutral-100 py-8 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Ranked Signal Feed
            </h1>
            <p className="text-sm text-neutral-400 mt-1">
              {isDemoMode ? (
                <>
                  Demo preview —{' '}
                  <Link href="/login" className="text-emerald-400 underline">
                    Sign in
                  </Link>{' '}
                  to connect your workspace and persist data.
                </>
              ) : (
                'Real-time intent signals scored against your Ideal Customer Profile and live Bayesian outcome weights.'
              )}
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

        {isDemoMode && (
          <div className="p-4 bg-amber-950/30 border border-amber-800 rounded-lg text-amber-300 text-sm flex items-center justify-between">
            <span>
              Demo mode — data is not persisted.{' '}
              <Link href="/login" className="underline">
                Sign in
              </Link>{' '}
              to save signals.
            </span>
          </div>
        )}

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

export default function ThreadsPage() {
  return (
    <Suspense fallback={<div className="min-h-[calc(100vh-3.5rem)] bg-neutral-950 flex items-center justify-center"><Loader2 className="w-8 h-8 text-emerald-400 animate-spin" /></div>}>
      <ThreadsPageContent />
    </Suspense>
  )
}