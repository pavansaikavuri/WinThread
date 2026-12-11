import { describe, it, expect } from 'vitest';
import {
  PRIOR_ALPHA,
  MIN_WEIGHT,
  MAX_WEIGHT,
  derivePriorAlpha,
  computeDampedBayesianWeight,
  computeOutcomeDelta,
  applyOutcomeToCounters,
  classifyWeightBadge,
  buildCoachingInsights,
} from '@/lib/attribution/bayesian-tuner';

describe('Damped Bayesian Attribution Engine', () => {
  it('reconciles initial priors cleanly including reddit 1.20 and bluesky 0.90', () => {
    expect(PRIOR_ALPHA).toBe(4.0);
    expect(computeDampedBayesianWeight(0, 0, derivePriorAlpha(1.0))).toBe(1.0);
    expect(computeDampedBayesianWeight(0, 0, derivePriorAlpha(1.2))).toBe(1.2);
    expect(computeDampedBayesianWeight(0, 0, derivePriorAlpha(0.9))).toBe(0.9);
  });

  it('strictly boosts seeded reddit 1.20 on positive reply and strictly lowers bluesky 0.90 on fit failure', () => {
    const redditStart = {
      priorAlpha: derivePriorAlpha(1.2),
      positiveEvidence: 0,
      fitFailureCount: 0,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 1.2,
    };
    const redditAfterReply = applyOutcomeToCounters(redditStart, {
      eventType: 'outreach.replied',
    });
    expect(redditAfterReply.currentWeight).toBeGreaterThan(1.2);

    const blueskyStart = {
      priorAlpha: derivePriorAlpha(0.9),
      positiveEvidence: 0,
      fitFailureCount: 0,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 0.9,
    };
    const blueskyAfterLoss = applyOutcomeToCounters(blueskyStart, {
      eventType: 'deal.lost',
      lossCategory: 'lead_fit_failure',
    });
    expect(blueskyAfterLoss.currentWeight).toBeLessThan(0.9);
  });

  it('applies zero weight penalty on execution_failure while tracking executionFailCount', () => {
    const base = {
      priorAlpha: 4.0,
      positiveEvidence: 2.5,
      fitFailureCount: 0,
      executionFailCount: 0,
      pinned: false,
      currentWeight: 1.3,
    };
    const next = applyOutcomeToCounters(base, {
      eventType: 'deal.lost',
      lossCategory: 'execution_failure',
    });

    expect(next.fitFailureCount).toBe(0);
    expect(next.currentWeight).toBe(1.3);
    expect(next.executionFailCount).toBe(1);
  });

  it('normalizes USD and INR invoice values fairly and respects [0.25, 2.50] bounds and pin locks', () => {
    const inrDelta = computeOutcomeDelta({
      eventType: 'invoice.paid',
      amountCents: 8_500_000, // ₹85,000
      currency: 'INR',
    });
    const usdDelta = computeOutcomeDelta({
      eventType: 'invoice.paid',
      amountCents: 100_000, // $1,000 (~₹85,000)
      currency: 'USD',
    });
    expect(Math.abs(inrDelta.positiveDelta - usdDelta.positiveDelta)).toBeLessThan(0.01);

    // Zero-value won deal falls back cleanly to +0.5 non-revenue win
    expect(
      computeOutcomeDelta({ eventType: 'deal.won', amountCents: 0, currency: 'INR' }).positiveDelta
    ).toBe(0.5);

    // Extreme clamping
    expect(computeDampedBayesianWeight(10_000, 0, 4.0)).toBeLessThanOrEqual(MAX_WEIGHT);
    expect(computeDampedBayesianWeight(0, 500, 4.0)).toBe(MIN_WEIGHT);

    // Pin lock immunity
    const pinned = applyOutcomeToCounters(
      {
        priorAlpha: 4.0,
        positiveEvidence: 0,
        fitFailureCount: 0,
        executionFailCount: 0,
        pinned: true,
        currentWeight: 1.65,
      },
      { eventType: 'deal.lost', lossCategory: 'lead_fit_failure' }
    );
    expect(pinned.currentWeight).toBe(1.65);
  });

  it('classifies inline ThreadCard weight badges and surfaces execution coaching insights', () => {
    expect(classifyWeightBadge(1.45)).toEqual({
      label: '1.45x High Win Rate',
      tone: 'boosted',
      multiplier: 1.45,
    });
    expect(classifyWeightBadge(0.7)).toEqual({
      label: '0.70x Penalized Keyword',
      tone: 'penalized',
      multiplier: 0.7,
    });
    expect(classifyWeightBadge(1.05)).toBeNull();

    const insights = buildCoachingInsights([
      { id: 1, threadId: 't-1', flaggedFields: ['pricing'], timestamp: '2026-12-11T10:00:00Z' },
      { id: 2, threadId: 't-2', flaggedFields: ['pricing'], timestamp: '2026-12-11T11:00:00Z' },
    ]);
    expect(insights.some((i) => /pricing/i.test(i.title))).toBe(true);
  });
});
