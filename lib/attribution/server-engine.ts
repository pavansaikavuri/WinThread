import { SupabaseClient } from '@supabase/supabase-js';
import { computeOutcomeDelta } from '@/lib/attribution/bayesian-tuner';
import { AttributionEventInput } from '@/types/attribution';

export interface AttributionApplyResult {
  updated: number;
  outcomeType: 'won' | 'lead_fit_failure' | 'execution_failure';
  changes: Array<{
    targetType: 'channel' | 'keyword';
    targetKey: string;
    oldWeight: number;
    newWeight: number;
    wasPinned: boolean;
  }>;
}

export async function applyAttributionEventInternal(
  supabase: SupabaseClient,
  input: AttributionEventInput
): Promise<AttributionApplyResult> {
  const delta = computeOutcomeDelta(input);
  const changes: AttributionApplyResult['changes'] = [];

  // 1. Always log execution_failure to event_log; NEVER touch keyword_weights
  if (delta.outcomeType === 'execution_failure') {
    await supabase.from('event_log').insert({
      workspace_id: input.workspaceId,
      thread_id: input.threadId ?? null,
      event_type: 'execution_failure',
      flagged_fields: input.flaggedFields || [
        input.subReason === 'price_too_high' ? 'pricing' : 'copy',
      ],
    });

    if (input.channel && typeof supabase.rpc === 'function') {
      const { data: rpcRows } = await supabase.rpc('apply_bayesian_weight_delta', {
        p_workspace_id: input.workspaceId,
        p_target_type: 'channel',
        p_target_key: input.channel,
        p_pos_delta: 0,
        p_fit_fail_delta: 0,
        p_exec_fail_delta: 1,
        p_outcome_type: delta.outcomeType,
      });
      const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
      if (row) {
        changes.push({
          targetType: 'channel',
          targetKey: input.channel,
          oldWeight: Number(row.old_weight ?? 1),
          newWeight: Number(row.new_weight ?? 1),
          wasPinned: Boolean(row.was_pinned),
        });
      }
    }

    return { updated: changes.length, outcomeType: delta.outcomeType, changes };
  }

  // 2. Positive or Lead Fit Failure updates via atomic SQL RPC
  if (input.channel && typeof supabase.rpc === 'function') {
    const { data: rpcRows } = await supabase.rpc('apply_bayesian_weight_delta', {
      p_workspace_id: input.workspaceId,
      p_target_type: 'channel',
      p_target_key: input.channel,
      p_pos_delta: delta.positiveDelta,
      p_fit_fail_delta: delta.fitFailureDelta,
      p_exec_fail_delta: 0,
      p_outcome_type: delta.outcomeType,
    });
    const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    if (row) {
      const oldW = Number(row.old_weight ?? 1);
      const newW = Number(row.new_weight ?? 1);
      changes.push({
        targetType: 'channel',
        targetKey: input.channel,
        oldWeight: oldW,
        newWeight: newW,
        wasPinned: Boolean(row.was_pinned),
      });
      if (!row.was_pinned) {
        await supabase.from('weight_change_log').insert({
          workspace_id: input.workspaceId,
          channel: input.channel,
          keyword: null,
          old_weight: oldW,
          new_weight: newW,
          outcome_count: 1,
          outcome_type: delta.outcomeType,
        });
      }
    }
  }

  const uniqueKeywords = Array.from(
    new Set((input.keywords || []).map((k) => k.trim()).filter(Boolean))
  );

  for (const kw of uniqueKeywords) {
    if (typeof supabase.rpc !== 'function') break;
    const { data: rpcRows } = await supabase.rpc('apply_bayesian_weight_delta', {
      p_workspace_id: input.workspaceId,
      p_target_type: 'keyword',
      p_target_key: kw,
      p_pos_delta: delta.positiveDelta,
      p_fit_fail_delta: delta.fitFailureDelta,
      p_exec_fail_delta: 0,
      p_outcome_type: delta.outcomeType,
    });
    const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    if (row) {
      const oldW = Number(row.old_weight ?? 1);
      const newW = Number(row.new_weight ?? 1);
      changes.push({
        targetType: 'keyword',
        targetKey: kw,
        oldWeight: oldW,
        newWeight: newW,
        wasPinned: Boolean(row.was_pinned),
      });
      if (!row.was_pinned) {
        await supabase.from('weight_change_log').insert({
          workspace_id: input.workspaceId,
          channel: null,
          keyword: kw,
          old_weight: oldW,
          new_weight: newW,
          outcome_count: 1,
          outcome_type: delta.outcomeType,
        });
      }
    }
  }

  return { updated: changes.length, outcomeType: delta.outcomeType, changes };
}
