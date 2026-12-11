import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { AttributionDashboard } from '@/components/attribution/AttributionDashboard';
import { AppShellNav } from '@/components/layout/AppShellNav';
import { ThreadCard } from '@/components/threads/ThreadCard';
import { classifyWeightBadge } from '@/lib/attribution/bayesian-tuner';
import { AttributionSnapshot } from '@/types/attribution';

vi.mock('@/lib/actions/attribution', () => ({
  getAttributionSnapshot: vi.fn().mockResolvedValue({ success: false }),
  recordAttributionOutcome: vi.fn().mockResolvedValue({ success: true }),
  toggleWeightPin: vi.fn().mockResolvedValue({ success: true }),
  resetAttributeWeight: vi.fn().mockResolvedValue({ success: true }),
}));

const INITIAL_SNAPSHOT: AttributionSnapshot = {
  workspaceId: 'default-workspace',
  totalTerminalOutcomes: 12,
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
      positiveEvidence: 4.5,
      fitFailureCount: 0,
      executionFailCount: 1,
      pinned: false,
      currentWeight: 1.6,
      lastEventAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
    {
      id: 'sw-2',
      workspaceId: 'default-workspace',
      channel: 'hackernews',
      priorAlpha: 4.0,
      positiveEvidence: 2.0,
      fitFailureCount: 1,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 1.15,
      lastEventAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
  ],
  keywordWeights: [
    {
      id: 'kw-1',
      workspaceId: 'default-workspace',
      keyword: 'chatbot',
      priorAlpha: 4.0,
      positiveEvidence: 5.5,
      fitFailureCount: 0,
      executionFailCount: 1,
      pinned: false,
      currentWeight: 1.53,
      lastEventAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
    {
      id: 'kw-2',
      workspaceId: 'default-workspace',
      keyword: 'generic sdr',
      priorAlpha: 4.0,
      positiveEvidence: 0,
      fitFailureCount: 4,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 0.71,
      lastEventAt: '2026-12-11T10:00:00Z',
      updatedAt: '2026-12-11T10:00:00Z',
    },
  ],
  executionAlerts: [
    {
      id: 1,
      threadId: 'th-1',
      flaggedFields: ['pricing'],
      timestamp: '2026-12-11T10:00:00Z',
    },
  ],
  coachingInsights: [
    {
      id: 'coach-pricing',
      severity: 'warning',
      title: 'Pricing Objections (1 deals) — Discovery Weights Protected',
      detail: 'Use Tier-1 Downsell rescue on /deals.',
      actionHref: '/deals',
    },
  ],
  changeLog: [
    {
      id: 1,
      workspaceId: 'default-workspace',
      channel: null,
      keyword: 'chatbot',
      oldWeight: 1.0,
      newWeight: 1.53,
      outcomeCount: 1,
      outcomeType: 'won',
      timestamp: '2026-12-11T10:00:00Z',
    },
  ],
};

describe('Feature 05 Closed-Loop Attribution Cockpit & AppShellNav', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders ordered 5-stage navigation bar on cockpit routes and hides on /portal/*', () => {
    const { container, rerender } = render(<AppShellNav currentPath="/attribution" />);
    expect(screen.getByText('ICP Setup')).toBeInTheDocument();
    expect(screen.getByText('Signal Feed')).toBeInTheDocument();
    expect(screen.getByText('Outreach')).toBeInTheDocument();
    expect(screen.getByText('Deal Ledger')).toBeInTheDocument();
    expect(screen.getByText('Learning Loop')).toBeInTheDocument();
    expect(container.firstChild).not.toBeNull();

    rerender(<AppShellNav currentPath="/portal/quote/sample-quote-1" />);
    expect(container.firstChild).toBeNull();
  });

  it('renders live Bayesian badges inside ThreadCard from updated weights', () => {
    const boosted = classifyWeightBadge(1.53);
    render(
      <ThreadCard
        thread={{
          id: 't-1',
          source_channel: 'reddit',
          author: 'alex',
          title: 'Need workflow chatbot automation',
          content: 'Looking for an agency.',
          thread_url: 'https://reddit.com/r/test',
          match_score: 94,
          match_reason: 'High intent',
          status: 'new',
        }}
        weightBadge={boosted}
        onApprove={vi.fn()}
        onDismiss={vi.fn()}
        onGenerateQuote={vi.fn()}
      />
    );

    expect(screen.getByText('1.53x High Win Rate')).toBeInTheDocument();
  });

  it('runs interactive live Bayesian outcome simulation on AttributionDashboard preserving execution_failure weight', async () => {
    render(<AttributionDashboard initialSnapshot={INITIAL_SNAPSHOT} />);

    expect(screen.getByText(/Precision@10/i)).toBeInTheDocument();
    expect(screen.getByText('1.53x High Win Rate')).toBeInTheDocument();
    expect(screen.getByText(/Pricing Objections/i)).toBeInTheDocument();

    // Simulate execution failure ("Price Too High"): chatbot weight MUST NOT drop!
    fireEvent.click(screen.getByRole('button', { name: /Simulate Price Too High/i }));
    await waitFor(() => {
      expect(screen.getByText('1.53x High Win Rate')).toBeInTheDocument();
    });

    // Simulate Lead Fit Failure ("Wrong Persona"): keyword weight drops from 1.53x -> 1.44x
    fireEvent.click(screen.getByRole('button', { name: /Simulate Wrong Persona/i }));
    await waitFor(() => {
      expect(screen.queryByText('1.53x High Win Rate')).toBeNull();
      expect(screen.getByText('1.44x High Win Rate')).toBeInTheDocument();
    });
  });
});
