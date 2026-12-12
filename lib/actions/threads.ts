'use server';

import { SupabaseClient } from '@supabase/supabase-js';
import { fetchHackerNewsSignals } from '@/lib/scraper/hackernews';
import { fetchBlueskySignals } from '@/lib/scraper/bluesky';
import { calculateMDIE } from '@/lib/scoring/mdie';
import { createWorkspaceClient, hasSupabaseEnv } from '@/lib/supabase/server';
import { applyAttributionEventInternal } from '@/lib/attribution/server-engine';
import { SupportedChannel } from '@/lib/constants/channels';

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
  if (!workspaceId) return false;
  const { data: workspace } = await supabase
    .from('workspaces')
    .select('id')
    .eq('id', workspaceId)
    .single();

  return !!workspace;
}

export async function approveThread(threadId: string, workspaceId: string) {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) {
    return { success: false, error: 'Access denied to this workspace' };
  }

  try {
    const { data: thread, error: fetchErr } = await supabase
      .from('threads')
      .select('id, match_score')
      .eq('id', threadId)
      .eq('workspace_id', targetWorkspaceId)
      .single();

    if (fetchErr || !thread) return { success: false, error: 'Thread not found' };

    const now = new Date().toISOString();
    await supabase
      .from('threads')
      .update({ status: 'approved', stage: 'approved', approved_at: now })
      .eq('id', threadId);

    await supabase.from('events').insert({
      workspace_id: targetWorkspaceId,
      event_type: 'thread_approved',
      payload_json: { thread_id: threadId },
    });

    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function dismissThread(
  threadId: string,
  workspaceId: string,
  reason: 'wrong_person' | 'no_budget' | 'competitor' | 'outdated'
) {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) {
    return { success: false, error: 'Access denied to this workspace' };
  }

  try {
    const { data: thread, error: fetchErr } = await supabase
      .from('threads')
      .select('id, source_channel, matched_keywords')
      .eq('id', threadId)
      .eq('workspace_id', targetWorkspaceId)
      .single();

    if (fetchErr || !thread) return { success: false, error: 'Thread not found' };

    await supabase.from('threads').update({
      status: 'dismissed',
      stage: reason === 'wrong_person' || reason === 'no_budget' ? 'lost' : 'discovered',
      dismissal_reason: reason,
    }).eq('id', threadId);

    if (reason === 'wrong_person' || reason === 'no_budget') {
      const { data: icp } = await supabase.from('icp_profiles').select('buying_signals').eq('workspace_id', targetWorkspaceId).single();
      const matchedKeywords: string[] = thread.matched_keywords || icp?.buying_signals || [];
      if (matchedKeywords.length > 0) {
        await applyAttributionEventInternal(supabase, {
          workspaceId: targetWorkspaceId,
          eventType: 'signal.rejected',
          threadId,
          channel: thread.source_channel as SupportedChannel,
          keywords: matchedKeywords,
          lossCategory: 'lead_fit_failure',
        });
      } else if (icp?.buying_signals && reason === 'wrong_person') {
        const updates = icp.buying_signals.map((kw: string) => ({
          workspace_id: targetWorkspaceId,
          keyword: kw,
          weight: 0.90,
        }));
        await supabase.from('keyword_weights').upsert(updates, { onConflict: 'workspace_id,keyword' });
      }
    }

    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function scanLiveSignals(workspaceId: string) {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, newCount: 0, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) {
    return { success: false, newCount: 0, error: 'Access denied to this workspace' };
  }

  try {
    const { data: icp } = await supabase.from('icp_profiles').select('*').eq('workspace_id', targetWorkspaceId).single();
    if (!icp) return { success: false, newCount: 0, error: 'ICP not configured' };

    const queryTerm = icp.buying_signals?.[0] || icp.services?.[0] || 'agency';

    const [hnSignals, bskySignals] = await Promise.all([
      fetchHackerNewsSignals(queryTerm, 15),
      fetchBlueskySignals(queryTerm, 15),
    ]);
    const rawSignals = [...hnSignals, ...bskySignals];

    let newCount = 0;
    for (const signal of rawSignals) {
      const { data: rawRecord } = await supabase
        .from('raw_signals')
        .upsert({
          source: signal.source,
          external_id: signal.external_id,
          title: signal.title,
          content: signal.content,
          author: signal.author,
          thread_url: signal.thread_url,
          published_at: signal.published_at,
        }, { onConflict: 'source,external_id' })
        .select('id')
        .single();

      const score = calculateMDIE(signal, {
        services: icp.services || [],
        buyerTitles: icp.buyer_titles || [],
        painPoints: icp.pain_points || [],
        buyingSignals: icp.buying_signals || [],
        negativeKeywords: icp.negative_keywords || [],
      });

      if (score.matchScore >= 60) {
        await supabase.from('threads').upsert({
          workspace_id: targetWorkspaceId,
          raw_signal_id: rawRecord?.id || null,
          source_channel: signal.source,
          external_id: signal.external_id,
          author: signal.author,
          title: signal.title,
          content: signal.content,
          thread_url: signal.thread_url,
          match_score: score.matchScore,
          match_reason: score.matchReason,
          matched_keywords: score.matchedKeywords,
          stage: 'discovered',
          status: 'new',
        }, { onConflict: 'workspace_id,external_id' });
        newCount++;
      }
    }

    return { success: true, newCount };
  } catch (err) {
    return { success: false, newCount: 0, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function getRankedThreads(workspaceId: string) {
  if (!hasSupabaseEnv()) return { success: false, threads: [], error: 'Not configured' };
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, threads: [], error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, threads: [], error: 'Access denied' };

  try {
    const [{ data: threads }, { data: keywordWeights }] = await Promise.all([
      supabase
        .from('threads')
        .select('*')
        .eq('workspace_id', targetWorkspaceId)
        .in('stage', ['discovered', 'approved'])
        .order('match_score', { ascending: false }),
      supabase
        .from('keyword_weights')
        .select('keyword, weight')
        .eq('workspace_id', targetWorkspaceId),
    ]);

    return {
      success: true,
      workspaceId: targetWorkspaceId,
      threads: threads || [],
      keywordWeights: keywordWeights || [],
    };
  } catch (err) {
    return { success: false, threads: [], error: err instanceof Error ? err.message : 'Unknown error' };
  }
}