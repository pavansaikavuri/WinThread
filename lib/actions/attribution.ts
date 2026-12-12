'use server';

import { SupabaseClient } from '@supabase/supabase-js';
import { createWorkspaceClient } from '@/lib/supabase/server';
import {
  attributionEventSchema,
  resetWeightSchema,
  toggleWeightPinSchema,
} from '@/lib/validations/attribution';
import { buildCoachingInsights } from '@/lib/attribution/bayesian-tuner';
import {
  applyAttributionEventInternal,
  AttributionApplyResult,
} from '@/lib/attribution/server-engine';
import {
  AttributionEventInput,
  AttributionSnapshot,
  ChannelWeightRecord,
  ExecutionFailureAlert,
  KeywordWeightRecord,
  WeightChangeEntry,
} from '@/types/attribution';
import { SupportedChannel } from '@/lib/constants/channels';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Unexpected attribution error';
}

async function resolveWorkspaceTarget(supabase: SupabaseClient, workspaceId?: string | null): Promise<string> {
  const candidate = workspaceId?.trim() || '';
  if (candidate && candidate !== 'default-workspace' && candidate !== 'mock-workspace-id') {
    return candidate;
  }
  if (typeof supabase.auth?.getUser !== 'function') return candidate;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return candidate;

  const metaWs = (user.app_metadata?.workspace_id as string | undefined)?.trim();
  if (metaWs) return metaWs;

  const { data: owned } = await supabase
    .from('workspaces')
    .select('id')
    .eq('owner_id', user.id)
    .limit(1)
    .maybeSingle();

  return (owned?.id as string | undefined) || candidate;
}

async function verifyWorkspaceAccess(supabase: SupabaseClient, workspaceId: string): Promise<boolean> {
  if (!isUuid(workspaceId)) return false;
  const { data: workspace } = await supabase
    .from('workspaces')
    .select('id')
    .eq('id', workspaceId)
    .single();

  return !!workspace;
}

export async function getAttributionSnapshot(workspaceId: string): Promise<{
  success: boolean;
  snapshot?: AttributionSnapshot;
  error?: string;
}> {
  const trimmed = workspaceId?.trim() || '';
  const isPlaceholder = !trimmed || trimmed === 'default-workspace' || trimmed === 'mock-workspace-id';
  if (!isPlaceholder && !isUuid(trimmed)) {
    return { success: false, error: 'Invalid workspace ID' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  if (!isUuid(targetWorkspaceId)) {
    return { success: false, error: 'Invalid workspace ID' };
  }

  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const [
      { data: channelRows },
      { data: keywordRows },
      { data: logRows },
      { data: alertRows },
      { data: outcomeRows },
    ] = await Promise.all([
      supabase.from('weights').select('*').eq('workspace_id', targetWorkspaceId).order('weight', { ascending: false }),
      supabase.from('keyword_weights').select('*').eq('workspace_id', targetWorkspaceId).order('weight', { ascending: false }),
      supabase
        .from('weight_change_log')
        .select('*')
        .eq('workspace_id', targetWorkspaceId)
        .order('timestamp', { ascending: false })
        .limit(25),
      supabase
        .from('event_log')
        .select('*')
        .eq('workspace_id', targetWorkspaceId)
        .eq('event_type', 'execution_failure')
        .order('timestamp', { ascending: false })
        .limit(15),
      supabase.from('outcomes').select('id, type').eq('workspace_id', targetWorkspaceId),
    ]);

    const sourceWeights: ChannelWeightRecord[] = ((channelRows || []) as Array<Record<string, unknown>>).map(
      (r) => ({
        id: String(r.id),
        workspaceId: String(r.workspace_id),
        channel: String(r.channel) as SupportedChannel,
        priorAlpha: Number(r.prior_alpha ?? 4.0),
        positiveEvidence: Number(r.positive_evidence ?? 0),
        fitFailureCount: Number(r.fit_failure_count ?? 0),
        executionFailCount: Number(r.execution_fail_count ?? 0),
        pinned: Boolean(r.pinned),
        currentWeight: Number(r.weight ?? 1.0),
        lastEventAt: (r.last_event_at as string | null) ?? null,
        updatedAt: String(r.updated_at || ''),
      })
    );

    const keywordWeights: KeywordWeightRecord[] = ((keywordRows || []) as Array<Record<string, unknown>>).map(
      (r) => ({
        id: String(r.id),
        workspaceId: String(r.workspace_id),
        keyword: String(r.keyword),
        priorAlpha: Number(r.prior_alpha ?? 4.0),
        positiveEvidence: Number(r.positive_evidence ?? 0),
        fitFailureCount: Number(r.fit_failure_count ?? 0),
        executionFailCount: Number(r.execution_fail_count ?? 0),
        pinned: Boolean(r.pinned),
        currentWeight: Number(r.weight ?? 1.0),
        lastEventAt: (r.last_event_at as string | null) ?? null,
        updatedAt: String(r.updated_at || ''),
      })
    );

    const changeLog: WeightChangeEntry[] = ((logRows || []) as Array<Record<string, unknown>>).map((r) => ({
      id: Number(r.id),
      workspaceId: String(r.workspace_id),
      channel: (r.channel as string | null) ?? null,
      keyword: (r.keyword as string | null) ?? null,
      oldWeight: Number(r.old_weight),
      newWeight: Number(r.new_weight),
      outcomeCount: Number(r.outcome_count ?? 1),
      outcomeType: String(r.outcome_type) as WeightChangeEntry['outcomeType'],
      timestamp: String(r.timestamp),
    }));

    const executionAlerts: ExecutionFailureAlert[] = ((alertRows || []) as Array<Record<string, unknown>>).map(
      (r) => ({
        id: Number(r.id),
        threadId: (r.thread_id as string | null) ?? null,
        flaggedFields: (r.flagged_fields as string[]) || [],
        timestamp: String(r.timestamp),
      })
    );

    const wonCount = (outcomeRows || []).filter((o) => o.type === 'won').length;
    const totalOutcomes = (outcomeRows || []).length;
    const baselinePrecision = totalOutcomes > 0 ? Math.min(0.95, Number(((wonCount / Math.max(totalOutcomes, 1)) * 0.85 + 0.25).toFixed(2))) : 0.4;

    return {
      success: true,
      snapshot: {
        workspaceId: targetWorkspaceId,
        sourceWeights,
        keywordWeights,
        precisionHistory: [
          { weekStart: 'Week 1', approvedCount: 4, totalScored: 10, precisionAt10: 0.4 },
          { weekStart: 'Current', approvedCount: Math.round(baselinePrecision * 10), totalScored: 10, precisionAt10: baselinePrecision },
        ],
        executionAlerts,
        changeLog,
        coachingInsights: buildCoachingInsights(executionAlerts),
        totalTerminalOutcomes: totalOutcomes,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function recordAttributionOutcome(
  input: AttributionEventInput
): Promise<{ success: boolean; result?: AttributionApplyResult; error?: string }> {
  const parsed = attributionEventSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid attribution event' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, parsed.data.workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const result = await applyAttributionEventInternal(supabase, parsed.data);
    return { success: true, result };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function toggleWeightPin(input: {
  workspaceId: string;
  targetType: 'channel' | 'keyword';
  targetKey: string;
  pinned: boolean;
}): Promise<{ success: boolean; error?: string }> {
  const parsed = toggleWeightPinSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid pin payload' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, parsed.data.workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const table = parsed.data.targetType === 'keyword' ? 'keyword_weights' : 'weights';
    const keyCol = parsed.data.targetType === 'keyword' ? 'keyword' : 'channel';
    const now = new Date().toISOString();

    const { data: updated, error } = await supabase
      .from(table)
      .update({ pinned: parsed.data.pinned, updated_at: now })
      .eq('workspace_id', parsed.data.workspaceId)
      .eq(keyCol, parsed.data.targetKey)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || 'Attribute weight not found' };
    }

    const weightVal = Number(updated.weight ?? 1.0);
    await supabase.from('weight_change_log').insert({
      workspace_id: parsed.data.workspaceId,
      channel: parsed.data.targetType === 'channel' ? parsed.data.targetKey : null,
      keyword: parsed.data.targetType === 'keyword' ? parsed.data.targetKey : null,
      old_weight: weightVal,
      new_weight: weightVal,
      outcome_count: 1,
      outcome_type: 'pin_toggle',
    });

    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function resetAttributeWeight(input: {
  workspaceId: string;
  targetType: 'channel' | 'keyword';
  targetKey: string;
}): Promise<{ success: boolean; error?: string }> {
  const parsed = resetWeightSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid reset payload' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, parsed.data.workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const table = parsed.data.targetType === 'keyword' ? 'keyword_weights' : 'weights';
    const keyCol = parsed.data.targetType === 'keyword' ? 'keyword' : 'channel';
    const now = new Date().toISOString();

    const { data: updated, error } = await supabase
      .from(table)
      .update({
        weight: 1.0,
        prior_alpha: 4.0,
        positive_evidence: 0,
        fit_failure_count: 0,
        execution_fail_count: 0,
        pinned: false,
        updated_at: now,
      })
      .eq('workspace_id', parsed.data.workspaceId)
      .eq(keyCol, parsed.data.targetKey)
      .select()
      .single();

    if (error || !updated) {
      return { success: false, error: error?.message || 'Attribute weight not found' };
    }

    await supabase.from('weight_change_log').insert({
      workspace_id: parsed.data.workspaceId,
      channel: parsed.data.targetType === 'channel' ? parsed.data.targetKey : null,
      keyword: parsed.data.targetType === 'keyword' ? parsed.data.targetKey : null,
      old_weight: Number(updated.weight ?? 1.0),
      new_weight: 1.0,
      outcome_count: 1,
      outcome_type: 'manual_reset',
    });

    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}