'use server';

import { createWorkspaceClient } from '@/lib/supabase/server';
import { CallOutcomePayload, CommunicationChannel, OutreachThread } from '@/types/outreach';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

async function resolveWorkspaceTarget(
  supabase: NonNullable<Awaited<ReturnType<typeof createWorkspaceClient>>>,
  workspaceId?: string | null
): Promise<string> {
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

async function verifyWorkspaceAccess(supabase: Awaited<ReturnType<typeof createWorkspaceClient>>, workspaceId: string): Promise<boolean> {
  if (!supabase || !workspaceId) return false;
  const { data: workspace } = await supabase
    .from('workspaces')
    .select('id')
    .eq('id', workspaceId)
    .single();
  return !!workspace;
}

export async function getOutreachQueue(workspaceId: string): Promise<{ success: boolean; workspaceId?: string; threads: OutreachThread[]; error?: string }> {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, threads: [], error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, threads: [], error: 'Access denied' };

  try {
    const { data, error } = await supabase
      .from('threads')
      .select('*')
      .eq('workspace_id', targetWorkspaceId)
      .eq('stage', 'approved')
      .order('match_score', { ascending: false });

    if (error) return { success: false, threads: [], error: error.message };
    return { success: true, workspaceId: targetWorkspaceId, threads: (data as OutreachThread[]) || [] };
  } catch (err) {
    return { success: false, threads: [], error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function markContacted(
  threadId: string,
  workspaceId: string,
  channel: CommunicationChannel
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const now = new Date().toISOString();
    const { error: updateErr } = await supabase
      .from('threads')
      .update({
        stage: 'contacted',
        contact_method: channel,
        contacted_at: now,
      })
      .eq('id', threadId)
      .eq('workspace_id', targetWorkspaceId);

    if (updateErr) return { success: false, error: updateErr.message };

    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from('events').insert({
      workspace_id: targetWorkspaceId,
      thread_id: threadId,
      user_id: user?.id,
      event_type: 'outreach_sent',
      payload_json: { channel, contacted_at: now },
    });

    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function logCallOutcome(payload: CallOutcomePayload): Promise<{ success: boolean; error?: string }> {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, payload.workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const now = new Date().toISOString();
    let nextStage: string = 'contacted';

    if (payload.outcome === 'interested' || payload.outcome === 'send_quote') {
      nextStage = 'qualified';
    } else if (payload.outcome === 'callback') {
      nextStage = 'approved';
    } else if (payload.outcome === 'not_interested' || payload.outcome === 'wrong_number') {
      nextStage = 'lost';
    }

    const { error: updateErr } = await supabase
      .from('threads')
      .update({
        stage: nextStage,
        contacted_at: now,
        contact_method: 'phone',
      })
      .eq('id', payload.threadId)
      .eq('workspace_id', targetWorkspaceId);

    if (updateErr) return { success: false, error: updateErr.message };

    // Record consent if verbal permission granted
    if (payload.consentGranted && payload.consentChannel) {
      await supabase.from('communication_consent').upsert({
        thread_id: payload.threadId,
        workspace_id: targetWorkspaceId,
        channel: payload.consentChannel,
        consented: true,
        consented_at: now,
      }, { onConflict: 'thread_id,channel' });
    }

    // Record DND suppression if requested
    if (payload.requestDnd) {
      await supabase.from('suppressions').upsert({
        workspace_id: targetWorkspaceId,
        prospect_identifier: payload.threadId,
        channel: 'all',
        reason: 'explicit_request',
        suppressed_at: now,
      }, { onConflict: 'workspace_id,prospect_identifier,channel' });
    }

    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from('events').insert({
      workspace_id: targetWorkspaceId,
      thread_id: payload.threadId,
      user_id: user?.id,
      event_type: 'call_completed',
      payload_json: {
        outcome: payload.outcome,
        notes: payload.notes || '',
        scheduled_callback: payload.scheduledCallback || null,
        next_stage: nextStage,
      },
    });

    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function undoApproval(threadId: string, workspaceId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const { data: thread, error: fetchErr } = await supabase
      .from('threads')
      .select('stage, approved_at, contacted_at')
      .eq('id', threadId)
      .eq('workspace_id', targetWorkspaceId)
      .single();

    if (fetchErr || !thread) return { success: false, error: 'Thread not found' };
    if (thread.contacted_at) return { success: false, error: 'Cannot undo approval after outreach dispatched' };

    const approvedAt = thread.approved_at ? new Date(thread.approved_at).getTime() : 0;
    if (Date.now() - approvedAt > FIVE_MINUTES_MS) {
      return { success: false, error: 'Undo window expired (5 minutes)' };
    }

    const { error: updateErr } = await supabase
      .from('threads')
      .update({ stage: 'discovered', approved_at: null })
      .eq('id', threadId)
      .eq('workspace_id', targetWorkspaceId);

    if (updateErr) return { success: false, error: updateErr.message };

    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}