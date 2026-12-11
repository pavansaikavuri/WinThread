import {
  AttributionEventInput,
  CoachingInsight,
  ExecutionFailureAlert,
  WeightBadge,
  WeightCounters,
} from '@/types/attribution';

export const PRIOR_ALPHA = 4.0;
export const PRIOR_DENOMINATOR = 10.0;
export const MIN_WEIGHT = 0.25;
export const MAX_WEIGHT = 2.50;
export const USD_TO_INR_RATE = 85;

export function derivePriorAlpha(initialWeight: number): number {
  const clamped = Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, initialWeight));
  return Number(((clamped / 2.5) * PRIOR_DENOMINATOR).toFixed(2));
}

export function computeDampedBayesianWeight(
  positiveEvidence: number,
  fitFailureCount: number,
  priorAlpha: number = PRIOR_ALPHA
): number {
  const pos = Number.isFinite(positiveEvidence) ? Math.max(0, positiveEvidence) : 0;
  const fit = Number.isFinite(fitFailureCount) ? Math.max(0, fitFailureCount) : 0;
  const raw = ((priorAlpha + pos) / (PRIOR_DENOMINATOR + pos + fit)) * 2.5;
  const clamped = Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, raw));
  return Number(clamped.toFixed(2));
}

export function computeOutcomeDelta(
  input: Pick<AttributionEventInput, 'eventType' | 'amountCents' | 'currency' | 'lossCategory'>
): {
  positiveDelta: number;
  fitFailureDelta: number;
  executionFailDelta: number;
  outcomeType: 'won' | 'lead_fit_failure' | 'execution_failure';
} {
  if (input.eventType === 'outreach.replied' || input.eventType === 'call.completed') {
    return {
      positiveDelta: 0.5,
      fitFailureDelta: 0,
      executionFailDelta: 0,
      outcomeType: 'won',
    };
  }

  if (input.eventType === 'invoice.paid' || input.eventType === 'deal.won') {
    const rawCents = input.amountCents ?? 0;
    if (!Number.isFinite(rawCents) || rawCents < 0) {
      throw new RangeError('amountCents must be a non-negative finite integer');
    }
    if (rawCents === 0) {
      return {
        positiveDelta: 0.5,
        fitFailureDelta: 0,
        executionFailDelta: 0,
        outcomeType: 'won',
      };
    }
    const major = rawCents / 100;
    const inrNormalized = input.currency === 'USD' ? major * USD_TO_INR_RATE : major;
    const positiveDelta = Number((2.0 * Math.log10(Math.max(10, inrNormalized))).toFixed(4));
    return {
      positiveDelta,
      fitFailureDelta: 0,
      executionFailDelta: 0,
      outcomeType: 'won',
    };
  }

  if (
    input.eventType === 'signal.rejected' ||
    (input.eventType === 'deal.lost' && input.lossCategory === 'lead_fit_failure')
  ) {
    return {
      positiveDelta: 0,
      fitFailureDelta: 1.0,
      executionFailDelta: 0,
      outcomeType: 'lead_fit_failure',
    };
  }

  return {
    positiveDelta: 0,
    fitFailureDelta: 0,
    executionFailDelta: 1,
    outcomeType: 'execution_failure',
  };
}

export function applyOutcomeToCounters(
  counters: WeightCounters,
  input: Pick<AttributionEventInput, 'eventType' | 'amountCents' | 'currency' | 'lossCategory'>
): WeightCounters {
  const delta = computeOutcomeDelta(input);
  const nextPositive = Number((counters.positiveEvidence + delta.positiveDelta).toFixed(4));
  const nextFit = Number((counters.fitFailureCount + delta.fitFailureDelta).toFixed(4));
  const nextExec = counters.executionFailCount + delta.executionFailDelta;

  const nextWeight = counters.pinned
    ? counters.currentWeight
    : delta.executionFailDelta > 0 && delta.positiveDelta === 0 && delta.fitFailureDelta === 0
      ? counters.currentWeight
      : computeDampedBayesianWeight(nextPositive, nextFit, counters.priorAlpha);

  return {
    priorAlpha: counters.priorAlpha,
    positiveEvidence: nextPositive,
    fitFailureCount: nextFit,
    executionFailCount: nextExec,
    pinned: counters.pinned,
    currentWeight: nextWeight,
  };
}

export function classifyWeightBadge(weight: number): WeightBadge | null {
  if (!Number.isFinite(weight)) return null;
  const rounded = Number(weight.toFixed(2));
  if (rounded >= 1.2) {
    return {
      label: `${rounded.toFixed(2)}x High Win Rate`,
      tone: 'boosted',
      multiplier: rounded,
    };
  }
  if (rounded <= 0.85) {
    return {
      label: `${rounded.toFixed(2)}x Penalized Keyword`,
      tone: 'penalized',
      multiplier: rounded,
    };
  }
  return null;
}

export function buildCoachingInsights(alerts: ExecutionFailureAlert[]): CoachingInsight[] {
  const insights: CoachingInsight[] = [];
  let pricingCount = 0;
  let copyCount = 0;

  for (const a of alerts) {
    if (a.flaggedFields.includes('pricing') || a.flaggedFields.includes('both')) pricingCount++;
    if (a.flaggedFields.includes('copy') || a.flaggedFields.includes('both')) copyCount++;
  }

  if (pricingCount > 0) {
    insights.push({
      id: 'coach-pricing',
      severity: 'warning',
      title: `Pricing Objections (${pricingCount} deals) — Discovery Weights Protected`,
      detail:
        'Your lead signals matched well, but prospects balked at initial scope pricing. Use the 14-day Tier-1 Pilot or Downsell Rescue option on /deals.',
      actionHref: '/deals',
    });
  }

  if (copyCount > 0) {
    insights.push({
      id: 'coach-copy',
      severity: 'info',
      title: `Copy / Script Tuning (${copyCount} events)`,
      detail:
        'Review Step 3 Objection Battle-Cards in /outreach so prospects convert without diluting keyword scores.',
      actionHref: '/outreach',
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: 'coach-healthy',
      severity: 'positive',
      title: 'Signal Precision Healthy — Zero Execution Drift',
      detail:
        'Positive conversion signals and split-attribution losses are actively tuning tomorrow’s ranked lead feed.',
      actionHref: '/threads',
    });
  }

  return insights;
}
