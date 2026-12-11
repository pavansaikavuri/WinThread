'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AttributionEventInput,
  AttributionSnapshot,
  KeywordWeightRecord,
  WeightChangeEntry,
} from '@/types/attribution';
import {
  applyOutcomeToCounters,
  buildCoachingInsights,
  classifyWeightBadge,
} from '@/lib/attribution/bayesian-tuner';
import {
  recordAttributionOutcome,
  resetAttributeWeight,
  toggleWeightPin,
} from '@/lib/actions/attribution';
import {
  BrainCircuit,
  TrendingUp,
  Pin,
  PinOff,
  RotateCcw,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  Activity,
} from 'lucide-react';

interface AttributionDashboardProps {
  initialSnapshot: AttributionSnapshot;
}

export function AttributionDashboard({ initialSnapshot }: AttributionDashboardProps) {
  const [snapshot, setSnapshot] = useState<AttributionSnapshot>(initialSnapshot);
  const [targetKeyword, setTargetKeyword] = useState<string>(
    initialSnapshot.keywordWeights[0]?.keyword || 'chatbot'
  );

  const currentPrecision =
    snapshot.precisionHistory[snapshot.precisionHistory.length - 1]?.precisionAt10 ?? 0.4;
  const firstPrecision = snapshot.precisionHistory[0]?.precisionAt10 ?? 0.4;
  const liftPct = Math.round((currentPrecision - firstPrecision) * 100);

  const handleTogglePin = async (targetType: 'channel' | 'keyword', key: string, currentPinned: boolean) => {
    const nextPinned = !currentPinned;
    await toggleWeightPin({
      workspaceId: snapshot.workspaceId,
      targetType,
      targetKey: key,
      pinned: nextPinned,
    });

    setSnapshot((prev) => ({
      ...prev,
      sourceWeights:
        targetType === 'channel'
          ? prev.sourceWeights.map((s) => (s.channel === key ? { ...s, pinned: nextPinned } : s))
          : prev.sourceWeights,
      keywordWeights:
        targetType === 'keyword'
          ? prev.keywordWeights.map((k) => (k.keyword === key ? { ...k, pinned: nextPinned } : k))
          : prev.keywordWeights,
    }));
  };

  const handleReset = async (targetType: 'channel' | 'keyword', key: string) => {
    await resetAttributeWeight({
      workspaceId: snapshot.workspaceId,
      targetType,
      targetKey: key,
    });

    setSnapshot((prev) => ({
      ...prev,
      sourceWeights:
        targetType === 'channel'
          ? prev.sourceWeights.map((s) =>
              s.channel === key
                ? {
                    ...s,
                    priorAlpha: 4.0,
                    positiveEvidence: 0,
                    fitFailureCount: 0,
                    executionFailCount: 0,
                    pinned: false,
                    currentWeight: 1.0,
                  }
                : s
            )
          : prev.sourceWeights,
      keywordWeights:
        targetType === 'keyword'
          ? prev.keywordWeights.map((k) =>
              k.keyword === key
                ? {
                    ...k,
                    priorAlpha: 4.0,
                    positiveEvidence: 0,
                    fitFailureCount: 0,
                    executionFailCount: 0,
                    pinned: false,
                    currentWeight: 1.0,
                  }
                : k
            )
          : prev.keywordWeights,
    }));
  };

  const handleSimulateOutcome = async (
    kind: 'won_invoice' | 'wrong_persona' | 'price_too_high'
  ) => {
    const channel = snapshot.sourceWeights[0]?.channel || 'reddit';
    const eventInput: AttributionEventInput =
      kind === 'won_invoice'
        ? {
            workspaceId: snapshot.workspaceId,
            eventType: 'invoice.paid',
            channel,
            keywords: [targetKeyword],
            amountCents: 9_500_000,
            currency: 'INR',
          }
        : kind === 'wrong_persona'
          ? {
              workspaceId: snapshot.workspaceId,
              eventType: 'deal.lost',
              channel,
              keywords: [targetKeyword],
              lossCategory: 'lead_fit_failure',
              subReason: 'wrong_persona',
            }
          : {
              workspaceId: snapshot.workspaceId,
              eventType: 'deal.lost',
              channel,
              keywords: [targetKeyword],
              lossCategory: 'execution_failure',
              subReason: 'price_too_high',
              flaggedFields: ['pricing'],
            };

    await recordAttributionOutcome(eventInput);

    setSnapshot((prev) => {
      const nextKeywords: KeywordWeightRecord[] =
        kind === 'price_too_high'
          ? prev.keywordWeights
          : prev.keywordWeights.map((k) => {
              if (k.keyword !== targetKeyword) return k;
              const updated = applyOutcomeToCounters(k, eventInput);
              return { ...k, ...updated };
            });

      const oldKw = prev.keywordWeights.find((k) => k.keyword === targetKeyword);
      const newKw = nextKeywords.find((k) => k.keyword === targetKeyword);

      const nextSources = prev.sourceWeights.map((s) => {
        if (s.channel !== channel) return s;
        const updated = applyOutcomeToCounters(s, eventInput);
        return { ...s, ...updated };
      });

      const nextAlerts =
        kind === 'price_too_high'
          ? [
              {
                id: prev.executionAlerts.length + 10,
                threadId: null,
                flaggedFields: ['pricing'],
                timestamp: '2026-12-11T12:00:00.000Z',
              },
              ...prev.executionAlerts,
            ]
          : prev.executionAlerts;

      const outcomeType: WeightChangeEntry['outcomeType'] =
        eventInput.lossCategory || 'won';

      const nextLogs: WeightChangeEntry[] =
        oldKw && newKw && oldKw.currentWeight !== newKw.currentWeight
          ? [
              {
                id: prev.changeLog.length + 10,
                workspaceId: prev.workspaceId,
                channel: null,
                keyword: targetKeyword,
                oldWeight: oldKw.currentWeight,
                newWeight: newKw.currentWeight,
                outcomeCount: 1,
                outcomeType,
                timestamp: '2026-12-11T12:00:00.000Z',
              },
              ...prev.changeLog,
            ]
          : prev.changeLog;

      return {
        ...prev,
        sourceWeights: nextSources,
        keywordWeights: nextKeywords,
        executionAlerts: nextAlerts,
        coachingInsights: buildCoachingInsights(nextAlerts),
        changeLog: nextLogs,
        totalTerminalOutcomes: prev.totalTerminalOutcomes + 1,
      };
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Telemetry Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/50 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            Signal Precision@10
          </p>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold text-white tabular-nums">
              {Math.round(currentPrecision * 100)}%
            </span>
            <span className="text-xs font-mono text-emerald-400">
              {liftPct >= 0 ? `+${liftPct}%` : `${liftPct}%`} vs Week 1
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/50 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            Closed-Loop Outcomes
          </p>
          <p className="text-2xl font-mono font-bold text-white tabular-nums">
            {snapshot.totalTerminalOutcomes}
          </p>
          <p className="text-[11px] text-neutral-500">Bayesian prior α₀ = 4.0 · Bounds [0.25, 2.50]</p>
        </div>

        <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/50 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
            <BrainCircuit className="w-3.5 h-3.5 text-amber-400" />
            Execution Failure Guard
          </p>
          <p className="text-2xl font-mono font-bold text-amber-300 tabular-nums">
            {snapshot.executionAlerts.length}
          </p>
          <p className="text-[11px] text-neutral-500">Pricing/copy losses isolated from MDIE</p>
        </div>
      </div>

      {/* Interactive Bayesian Calibration Simulator */}
      <section className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/40 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              Interactive Bayesian Calibration Simulator
            </h2>
            <p className="text-xs text-neutral-400">
              Test live how commercial outcomes tune keyword discovery multipliers without corrupting pricing losses.
            </p>
          </div>
          <select
            aria-label="Target Keyword for Simulation"
            value={targetKeyword}
            onChange={(e) => setTargetKeyword(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-200"
          >
            {snapshot.keywordWeights.map((kw) => (
              <option key={kw.id} value={kw.keyword}>
                Keyword: {kw.keyword}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleSimulateOutcome('won_invoice')}
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
          >
            Simulate Won ₹95,000 Invoice
          </button>
          <button
            type="button"
            onClick={() => handleSimulateOutcome('wrong_persona')}
            className="px-3.5 py-2 rounded-lg bg-rose-950/80 border border-rose-800 hover:bg-rose-900 text-rose-200 text-xs font-semibold transition-colors"
          >
            Simulate Wrong Persona (Fit Loss)
          </button>
          <button
            type="button"
            onClick={() => handleSimulateOutcome('price_too_high')}
            className="px-3.5 py-2 rounded-lg bg-amber-950/80 border border-amber-800 hover:bg-amber-900 text-amber-200 text-xs font-semibold transition-colors"
          >
            Simulate Price Too High (Execution Loss)
          </button>
        </div>
      </section>

      {/* Coaching Insights + Execution Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {snapshot.coachingInsights.map((insight) => (
          <div
            key={insight.id}
            className={`p-4 rounded-xl border flex items-start justify-between gap-3 ${
              insight.severity === 'warning'
                ? 'border-amber-800/70 bg-amber-950/20'
                : insight.severity === 'positive'
                  ? 'border-emerald-800/70 bg-emerald-950/20'
                  : 'border-sky-800/70 bg-sky-950/20'
            }`}
          >
            <div className="space-y-1">
              <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                {insight.severity === 'warning' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
                {insight.title}
              </p>
              <p className="text-xs text-neutral-300">{insight.detail}</p>
            </div>
            {insight.actionHref && (
              <Link
                href={insight.actionHref}
                className="shrink-0 text-xs font-semibold text-emerald-400 hover:underline"
              >
                Review →
              </Link>
            )}
          </div>
        ))}
      </div>

      {/* Weights Tables: Channels & Keywords */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Source Channel Multipliers */}
        <section className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Source Channel ROI Weights</h2>
          <div className="space-y-2.5">
            {snapshot.sourceWeights.map((src) => {
              const badge = classifyWeightBadge(src.currentWeight);
              return (
                <div
                  key={src.id}
                  className="p-3 rounded-lg border border-neutral-800 bg-neutral-950/70 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase text-neutral-100">{src.channel}</span>
                      {badge && (
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                            badge.tone === 'boosted'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                              : 'bg-red-950 text-red-300 border border-red-800'
                          }`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-0.5 font-mono">
                      S+ {src.positiveEvidence.toFixed(1)} · FitLoss {src.fitFailureCount} · ExecLoss {src.executionFailCount}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-white tabular-nums mr-1">
                      {src.currentWeight.toFixed(2)}x
                    </span>
                    <button
                      type="button"
                      onClick={() => handleTogglePin('channel', src.channel, src.pinned)}
                      title={src.pinned ? 'Unpin weight' : 'Pin weight'}
                      className="p-1.5 rounded border border-neutral-800 text-neutral-400 hover:text-white"
                    >
                      {src.pinned ? <Pin className="w-3.5 h-3.5 text-amber-400" /> : <PinOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReset('channel', src.channel)}
                      title="Reset weight to 1.00x"
                      className="p-1.5 rounded border border-neutral-800 text-neutral-400 hover:text-white"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Keyword Signal Multipliers */}
        <section className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Keyword Discovery Weights</h2>
          <div className="space-y-2.5">
            {snapshot.keywordWeights.map((kw) => {
              const badge = classifyWeightBadge(kw.currentWeight);
              return (
                <div
                  key={kw.id}
                  className="p-3 rounded-lg border border-neutral-800 bg-neutral-950/70 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-neutral-100">{kw.keyword}</span>
                      {badge && (
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                            badge.tone === 'boosted'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                              : 'bg-red-950 text-red-300 border border-red-800'
                          }`}
                        >
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-0.5 font-mono">
                      S+ {kw.positiveEvidence.toFixed(1)} · FitLoss {kw.fitFailureCount} · ExecLoss {kw.executionFailCount}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-bold text-white tabular-nums mr-1">
                      {kw.currentWeight.toFixed(2)}x
                    </span>
                    <button
                      type="button"
                      onClick={() => handleTogglePin('keyword', kw.keyword, kw.pinned)}
                      title={kw.pinned ? 'Unpin keyword' : 'Pin keyword'}
                      className="p-1.5 rounded border border-neutral-800 text-neutral-400 hover:text-white"
                    >
                      {kw.pinned ? <Pin className="w-3.5 h-3.5 text-amber-400" /> : <PinOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReset('keyword', kw.keyword)}
                      title="Reset keyword to 1.00x"
                      className="p-1.5 rounded border border-neutral-800 text-neutral-400 hover:text-white"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Audit Stream */}
      <section className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Weight Change Audit Log</h2>
        <div className="space-y-2">
          {snapshot.changeLog.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between text-xs py-2 border-b border-neutral-800/70 last:border-none"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono px-2 py-0.5 rounded bg-neutral-800 text-neutral-300">
                  {entry.keyword || entry.channel}
                </span>
                <span className="text-neutral-400">{entry.outcomeType}</span>
              </div>
              <span className="font-mono font-semibold text-neutral-200 tabular-nums">
                {entry.oldWeight.toFixed(2)}x → {entry.newWeight.toFixed(2)}x
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
