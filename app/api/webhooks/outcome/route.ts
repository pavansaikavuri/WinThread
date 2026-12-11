import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { createServiceRoleClient, hasServiceRoleEnv } from '@/lib/supabase/server';
import { webhookOutcomeSchema } from '@/lib/validations/attribution';
import { applyAttributionEventInternal } from '@/lib/attribution/server-engine';

const MAX_TIMESTAMP_SKEW_SECONDS = 300;
const SIG_HEX_REGEX = /^sha256=([0-9a-f]{64})$/i;
const EPOCH_SEC_REGEX = /^\d{10}$/;

export async function POST(req: Request) {
  const secret = process.env.WINTHREAD_WEBHOOK_SECRET;
  if (!secret || secret.length < 32 || !hasServiceRoleEnv()) {
    return NextResponse.json(
      { success: false, error: 'Webhook verification secret or database service unavailable' },
      { status: 503 }
    );
  }

  const rawBody = await req.text();

  const idempotencyKey = req.headers.get('x-idempotency-key')?.trim();
  if (!idempotencyKey) {
    return NextResponse.json(
      { success: false, error: 'Missing X-Idempotency-Key header' },
      { status: 400 }
    );
  }

  const tsHeader = req.headers.get('x-winthread-timestamp')?.trim() || '';
  if (!EPOCH_SEC_REGEX.test(tsHeader)) {
    return NextResponse.json(
      { success: false, error: 'Invalid or missing X-WinThread-Timestamp header' },
      { status: 401 }
    );
  }

  const timestampSec = Number(tsHeader);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(timestampSec) || Math.abs(nowSec - timestampSec) > MAX_TIMESTAMP_SKEW_SECONDS) {
    return NextResponse.json(
      { success: false, error: 'Webhook timestamp outside 5-minute replay window' },
      { status: 401 }
    );
  }

  const sigHeader = req.headers.get('x-winthread-signature')?.trim() || '';
  const sigMatch = SIG_HEX_REGEX.exec(sigHeader);
  if (!sigMatch) {
    return NextResponse.json(
      { success: false, error: 'Invalid or missing X-WinThread-Signature header' },
      { status: 401 }
    );
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(sigMatch[1].toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return NextResponse.json(
      { success: false, error: 'Webhook signature verification failed' },
      { status: 401 }
    );
  }

  let jsonPayload: unknown;
  try {
    jsonPayload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, error: 'Malformed JSON body' }, { status: 400 });
  }

  const parsed = webhookOutcomeSchema.safeParse(jsonPayload);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Invalid webhook payload' },
      { status: 400 }
    );
  }

  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const admin = await createServiceRoleClient();

  const { data: workspace, error: wsErr } = await admin
    .from('workspaces')
    .select('id, status')
    .eq('id', parsed.data.workspaceId)
    .eq('status', 'active')
    .single();

  if (wsErr || !workspace) {
    return NextResponse.json({ success: false, error: 'Active workspace not found' }, { status: 404 });
  }

  // Atomic composite idempotency claim BEFORE mutating Bayesian weights
  const { error: insertErr } = await admin.from('webhook_receipts').insert({
    workspace_id: parsed.data.workspaceId,
    idempotency_key: idempotencyKey,
    event_type: parsed.data.eventType,
    status: 'processing',
    payload_hash: payloadHash,
  });

  if (insertErr) {
    const { data: existing } = await admin
      .from('webhook_receipts')
      .select('status, payload_hash, response_json')
      .eq('workspace_id', parsed.data.workspaceId)
      .eq('idempotency_key', idempotencyKey)
      .single();

    if (existing && existing.payload_hash !== payloadHash) {
      return NextResponse.json(
        { success: false, error: 'Idempotency key reused with mismatched payload' },
        { status: 409 }
      );
    }

    if (existing && existing.status === 'completed') {
      return NextResponse.json({
        ...(existing.response_json as Record<string, unknown>),
        deduplicated: true,
      });
    }

    return NextResponse.json(
      { success: false, error: 'Webhook event is currently processing' },
      { status: 409 }
    );
  }

  try {
    const result = await applyAttributionEventInternal(admin, parsed.data);
    const responseBody = {
      success: true,
      deduplicated: false,
      updated: result.updated,
      outcomeType: result.outcomeType,
    };

    await admin
      .from('webhook_receipts')
      .update({ status: 'completed', response_json: responseBody })
      .eq('workspace_id', parsed.data.workspaceId)
      .eq('idempotency_key', idempotencyKey);

    return NextResponse.json(responseBody);
  } catch (err: unknown) {
    await admin
      .from('webhook_receipts')
      .update({ status: 'failed' })
      .eq('workspace_id', parsed.data.workspaceId)
      .eq('idempotency_key', idempotencyKey);

    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Webhook execution error' },
      { status: 500 }
    );
  }
}
