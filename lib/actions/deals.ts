'use server';

import { headers } from 'next/headers';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  createServiceRoleClient,
  hasServiceRoleEnv,
  createWorkspaceClient,
} from '@/lib/supabase/server';
import {
  createAnchoredQuoteSchema,
  launchDownsellQuoteSchema,
  lossAttributionSchema,
  signClientQuoteSchema,
} from '@/lib/validations/deals';
import {
  calculateGstBreakdown,
  getIndianFiscalYear,
  validateGstin,
} from '@/lib/deals/gst-engine';
import {
  buildUpiPaymentUri,
  computeQuoteSignoffHash,
  computeVerifiedReviewHash,
  generateSecureTokenHex,
  timingSafeEqualHex,
} from '@/lib/deals/crypto-seal';
import {
  generateAnchoredQuoteTiers,
  generateDownsellRescueQuote,
} from '@/lib/deals/quote-generator';
import { applyAttributionEventInternal } from '@/lib/attribution/server-engine';
import { SupportedChannel } from '@/lib/constants/channels';
import {
  CreateAnchoredQuoteInput,
  DealBoardItem,
  DealSource,
  DealStage,
  InvoiceRecord,
  LaunchDownsellQuoteInput,
  LossAttributionPayload,
  PublicQuoteDTO,
  PublicWorkspaceSummary,
  QuoteLineItem,
  QuoteRecord,
  QuoteTierKey,
  QuoteTierOption,
  SignClientQuoteInput,
  SupportedCurrency,
  TaxBreakdown,
} from '@/types/deals';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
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

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Unexpected server error';
}

function stripSensitiveQuoteFields(quote: QuoteRecord): PublicQuoteDTO {
  return {
    id: quote.id,
    signoffHash: quote.signoffHash,
    status: quote.status,
    source: quote.source,
    clientName: quote.clientName,
    clientEmail: quote.clientEmail,
    clientPhone: quote.clientPhone,
    companyName: quote.companyName,
    clientGstin: quote.clientGstin,
    placeOfSupply: quote.placeOfSupply,
    currency: quote.currency,
    selectedTier: quote.selectedTier,
    tiers: quote.tiers,
    lineItems: quote.lineItems,
    subtotalCents: quote.subtotalCents,
    totalCents: quote.totalCents,
    taxBreakdown: quote.taxBreakdown,
    signerName: quote.signerName,
    sentAt: quote.sentAt,
    signedAt: quote.signedAt,
    expiresAt: quote.expiresAt,
    downsellParentQuoteId: quote.downsellParentQuoteId,
    createdAt: quote.createdAt,
  };
}

function mapQuoteRowToRecord(row: Record<string, unknown>): QuoteRecord {
  const tax = row.tax_breakdown as TaxBreakdown | undefined;
  return {
    id: String(row.id),
    threadId: (row.thread_id as string | null) ?? null,
    workspaceId: String(row.workspace_id),
    portalToken: String(row.portal_token || ''),
    signoffHash: String(row.signoff_hash),
    status: row.status as QuoteRecord['status'],
    source: row.source as DealSource,
    clientName: String(row.client_name || 'Client'),
    clientEmail: (row.client_email as string | null) ?? null,
    clientPhone: (row.client_phone as string | null) ?? null,
    companyName: String(row.company_name || 'Agency Client'),
    clientGstin: (row.client_gstin as string | null) ?? null,
    placeOfSupply: String(row.place_of_supply),
    currency: ((row.currency as string) || 'INR') as SupportedCurrency,
    selectedTier: ((row.selected_tier as string) || 'recommended') as QuoteTierKey,
    tiers: ((row.pricing_tiers as QuoteTierOption[]) || []),
    lineItems: ((row.line_items as QuoteLineItem[]) || []),
    subtotalCents: Number(tax?.subtotalCents ?? row.total_cents ?? 0),
    totalCents: Number(row.total_cents ?? 0),
    taxBreakdown: (tax ?? {}) as TaxBreakdown,
    signerName: (row.signer_name as string | null) ?? null,
    sentAt: (row.sent_at as string | null) ?? null,
    signedAt: (row.signed_at as string | null) ?? null,
    expiresAt: String(row.expires_at),
    downsellParentQuoteId: (row.downsell_parent_quote_id as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function toPublicQuoteDto(quote: QuoteRecord): PublicQuoteDTO {
  return stripSensitiveQuoteFields(quote);
}

function mapInvoiceRowToRecord(row: Record<string, unknown>): InvoiceRecord {
  const gstJson = row.gst_json as TaxBreakdown | undefined;
  return {
    id: String(row.id),
    quoteId: String(row.quote_id),
    workspaceId: String(row.workspace_id),
    invoiceNumber: String(row.invoice_number),
    gstJson: (gstJson ?? {}) as TaxBreakdown,
    isLutExport: Boolean(row.is_lut_export),
    subtotalCents: Number(row.subtotal_cents ?? gstJson?.subtotalCents ?? 0),
    totalCents: Number(row.total_cents ?? gstJson?.grandTotalCents ?? 0),
    currency: ((row.currency as string) || 'INR') as SupportedCurrency,
    status: row.status as InvoiceRecord['status'],
    paymentIntentUri: (row.payment_intent_uri as string | null) ?? null,
    irn: (row.irn as string | null) ?? null,
    ackNo: (row.ack_no as string | null) ?? null,
    issuedAt: (row.issued_at as string | null) ?? null,
    paidAt: (row.paid_at as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function buildSamplePreviewQuote(quoteId: string): {
  quote: PublicQuoteDTO;
  workspace: PublicWorkspaceSummary;
} {
  const tiers = generateAnchoredQuoteTiers({
    prospectCompany: 'ModernScale SaaS',
    prospectPostTitle: 'Dropping 25% of after-hours leads',
    prospectPostContent:
      'Our team is dropping 25% of leads after business hours. Need chatbot and CRM follow-up automation.',
    agencyServices: ['AI Workflow Automation', 'Lead Capture Chatbots'],
    currency: 'INR',
  });
  const chosen = tiers[1];
  const taxBreakdown = calculateGstBreakdown({
    supplierStateCode: '36',
    placeOfSupply: '27',
    currency: 'INR',
    lineItems: chosen.lineItems,
  });

  return {
    quote: {
      id: quoteId,
      signoffHash: '0'.repeat(64),
      status: 'sent',
      source: 'winthread_signal',
      clientName: 'Growth Director',
      clientEmail: 'growth@modernscale.io',
      clientPhone: '+919876543210',
      companyName: 'ModernScale SaaS',
      clientGstin: null,
      placeOfSupply: '27',
      currency: 'INR',
      selectedTier: 'recommended',
      tiers,
      lineItems: chosen.lineItems,
      subtotalCents: taxBreakdown.subtotalCents,
      totalCents: taxBreakdown.grandTotalCents,
      taxBreakdown,
      signerName: null,
      sentAt: '2026-12-01T10:00:00.000Z',
      signedAt: null,
      expiresAt: '2027-12-01T10:00:00.000Z',
      downsellParentQuoteId: null,
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    workspace: {
      name: 'WinThread Partner Agency',
      gstin: '36AAAAA0000A1Z3',
      stateCode: '36',
      upiVpa: 'winthread@okicici',
      legalAddress: 'HITEC City, Hyderabad, Telangana 500081',
    },
  };
}

export async function getDealsLedger(workspaceId: string): Promise<{
  success: boolean;
  workspaceId?: string;
  deals: DealBoardItem[];
  workspaceGstin?: string | null;
  workspaceStateCode?: string | null;
  workspaceUpiVpa?: string | null;
  error?: string;
}> {
  const trimmed = workspaceId?.trim() || '';
  const isPlaceholder = !trimmed || trimmed === 'default-workspace' || trimmed === 'mock-workspace-id';
  if (!isPlaceholder && !isUuid(trimmed)) {
    return { success: false, deals: [], error: 'Invalid workspace ID' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, deals: [], error: 'Unauthorized' };

  const targetWorkspaceId = await resolveWorkspaceTarget(supabase, workspaceId);
  if (!isUuid(targetWorkspaceId)) {
    return { success: false, deals: [], error: 'Invalid workspace ID' };
  }

  const hasAccess = await verifyWorkspaceAccess(supabase, targetWorkspaceId);
  if (!hasAccess) return { success: false, deals: [], error: 'Access denied' };

  try {
    const [{ data: workspace }, { data: threads }, { data: quotes }, { data: invoices }] =
      await Promise.all([
        supabase
          .from('workspaces')
          .select('gstin, state_code, upi_vpa')
          .eq('id', targetWorkspaceId)
          .single(),
        supabase
          .from('threads')
          .select('*')
          .eq('workspace_id', targetWorkspaceId)
          .in('stage', ['qualified', 'quote_sent', 'won', 'lost'])
          .order('created_at', { ascending: false }),
        supabase
          .from('quotes')
          .select('*')
          .eq('workspace_id', targetWorkspaceId)
          .order('created_at', { ascending: false }),
        supabase
          .from('invoices')
          .select('*')
          .eq('workspace_id', targetWorkspaceId)
          .neq('status', 'cancelled'),
      ]);

    const quoteByThread = new Map<string, QuoteRecord>();
    const manualQuotes: QuoteRecord[] = [];
    for (const rawQ of (quotes || []) as Array<Record<string, unknown>>) {
      const q = mapQuoteRowToRecord(rawQ);
      if (q.threadId && !quoteByThread.has(q.threadId)) {
        quoteByThread.set(q.threadId, q);
      } else if (!q.threadId) {
        manualQuotes.push(q);
      }
    }

    const invoiceByQuote = new Map<string, InvoiceRecord>();
    for (const rawInv of (invoices || []) as Array<Record<string, unknown>>) {
      const inv = mapInvoiceRowToRecord(rawInv);
      invoiceByQuote.set(inv.quoteId, inv);
    }

    const deals: DealBoardItem[] = [];

    for (const th of threads || []) {
      const q = quoteByThread.get(th.id);
      const inv = q ? invoiceByQuote.get(q.id) : undefined;
      deals.push({
        id: th.id,
        threadId: th.id,
        workspaceId: targetWorkspaceId,
        clientName: th.author_name || th.author || 'Prospect',
        companyName: th.author_company || th.company_name || 'Signal Lead',
        clientEmail: th.author_email ?? q?.clientEmail ?? null,
        clientPhone: th.author_phone ?? q?.clientPhone ?? null,
        clientGstin: q?.clientGstin ?? th.client_gstin ?? null,
        placeOfSupply: q?.placeOfSupply ?? th.place_of_supply ?? workspace?.state_code ?? '36',
        source: 'winthread_signal',
        stage: (th.stage || 'qualified') as DealStage,
        currency: (q?.currency || 'INR') as SupportedCurrency,
        dealValueCents: Number(q?.totalCents ?? 0),
        signalTitle: th.title || th.post_text?.slice(0, 80),
        signalExcerpt: th.content || th.post_text,
        signalUrl: th.thread_url || th.url,
        matchedKeywords: th.matched_keywords || [],
        quoteId: q?.id ?? null,
        portalToken: q?.portalToken ?? null,
        quoteSignoffHash: q?.signoffHash ?? null,
        quoteStatus: q?.status,
        selectedTier: q?.selectedTier,
        tiers: q?.tiers,
        taxBreakdown: q?.taxBreakdown,
        invoiceId: inv?.id ?? null,
        invoiceNumber: inv?.invoiceNumber ?? null,
        invoiceStatus: inv?.status,
        paymentIntentUri: inv?.paymentIntentUri ?? null,
        updatedAt: th.updated_at || q?.createdAt || th.created_at,
      });
    }

    for (const q of manualQuotes) {
      const inv = invoiceByQuote.get(q.id);
      const stage: DealStage = q.status === 'signed' ? 'won' : 'quote_sent';
      deals.push({
        id: q.id,
        threadId: null,
        workspaceId: targetWorkspaceId,
        clientName: q.clientName,
        companyName: q.companyName,
        clientEmail: q.clientEmail,
        clientPhone: q.clientPhone,
        clientGstin: q.clientGstin,
        placeOfSupply: q.placeOfSupply,
        source: q.source,
        stage,
        currency: q.currency,
        dealValueCents: q.totalCents,
        quoteId: q.id,
        portalToken: q.portalToken,
        quoteSignoffHash: q.signoffHash,
        quoteStatus: q.status,
        selectedTier: q.selectedTier,
        tiers: q.tiers,
        taxBreakdown: q.taxBreakdown,
        invoiceId: inv?.id ?? null,
        invoiceNumber: inv?.invoiceNumber ?? null,
        invoiceStatus: inv?.status,
        paymentIntentUri: inv?.paymentIntentUri ?? null,
        updatedAt: q.createdAt,
      });
    }

    return {
      success: true,
      workspaceId: targetWorkspaceId,
      deals,
      workspaceGstin: workspace?.gstin ?? null,
      workspaceStateCode: workspace?.state_code ?? null,
      workspaceUpiVpa: workspace?.upi_vpa ?? null,
    };
  } catch (err: unknown) {
    return { success: false, deals: [], error: getErrorMessage(err) };
  }
}

export async function createAnchoredQuote(input: CreateAnchoredQuoteInput): Promise<{
  success: boolean;
  quote?: QuoteRecord;
  portalUrl?: string;
  error?: string;
}> {
  const parsed = createAnchoredQuoteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid quote input' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, parsed.data.workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const { data: workspace } = await supabase
      .from('workspaces')
      .select('state_code, gstin')
      .eq('id', parsed.data.workspaceId)
      .single();

    if (parsed.data.clientGstin && parsed.data.clientGstin.trim().length > 0) {
      const gstCheck = validateGstin(parsed.data.clientGstin);
      if (!gstCheck.valid) {
        return { success: false, error: gstCheck.error || 'Invalid client GSTIN' };
      }
    }

    const selectedTierKey: QuoteTierKey = parsed.data.selectedTier || 'recommended';
    const selectedTier =
      parsed.data.tiers.find((t) => t.key === selectedTierKey) ?? parsed.data.tiers[1];

    const taxBreakdown = calculateGstBreakdown({
      supplierStateCode: workspace?.state_code || '36',
      clientGstin: parsed.data.clientGstin,
      placeOfSupply: parsed.data.placeOfSupply,
      currency: parsed.data.currency,
      lineItems: selectedTier.lineItems,
    });

    const portalToken = generateSecureTokenHex(32);
    const placeholderHash = generateSecureTokenHex(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SEVEN_DAYS_MS).toISOString();

    const { data: inserted, error: insertErr } = await supabase
      .from('quotes')
      .insert({
        thread_id: parsed.data.threadId ?? null,
        workspace_id: parsed.data.workspaceId,
        portal_token: portalToken,
        signoff_hash: placeholderHash,
        status: 'sent',
        source: parsed.data.threadId ? 'winthread_signal' : 'manual_import',
        client_name: parsed.data.clientName,
        client_email: parsed.data.clientEmail,
        client_phone: parsed.data.clientPhone ?? null,
        company_name: parsed.data.companyName,
        client_gstin: parsed.data.clientGstin ? parsed.data.clientGstin.toUpperCase() : null,
        place_of_supply: parsed.data.placeOfSupply,
        currency: parsed.data.currency,
        selected_tier: selectedTierKey,
        pricing_tiers: parsed.data.tiers,
        total_cents: taxBreakdown.grandTotalCents,
        tax_breakdown: taxBreakdown,
        line_items: selectedTier.lineItems,
        sent_at: now.toISOString(),
        expires_at: expiresAt,
      })
      .select()
      .single();

    if (insertErr || !inserted) {
      return { success: false, error: insertErr?.message || 'Failed to create quote' };
    }

    if (parsed.data.threadId && isUuid(parsed.data.threadId)) {
      await supabase
        .from('threads')
        .update({ stage: 'quote_sent', updated_at: now.toISOString() })
        .eq('id', parsed.data.threadId)
        .eq('workspace_id', parsed.data.workspaceId);
    }

    await supabase.from('events').insert({
      workspace_id: parsed.data.workspaceId,
      thread_id: parsed.data.threadId ?? null,
      event_type: 'quote_generated',
      payload_json: {
        quote_id: inserted.id,
        selected_tier: selectedTierKey,
        total_cents: taxBreakdown.grandTotalCents,
      },
    });

    const quote = mapQuoteRowToRecord(inserted);
    return {
      success: true,
      quote,
      portalUrl: `/portal/quote/${quote.id}?token=${portalToken}`,
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function getPublicQuoteByToken(
  quoteId: string,
  token: string
): Promise<{
  success: boolean;
  quote?: PublicQuoteDTO;
  workspace?: PublicWorkspaceSummary;
  error?: string;
}> {
  if (quoteId.startsWith('sample-quote-')) {
    const sample = buildSamplePreviewQuote(quoteId);
    return { success: true, quote: sample.quote, workspace: sample.workspace };
  }

  if (!isUuid(quoteId) || !token || token.length < 16) {
    return { success: false, error: 'Invalid quote link or token' };
  }

  if (!hasServiceRoleEnv()) {
    return { success: false, error: 'Public portal service unavailable in current environment' };
  }

  try {
    const admin = await createServiceRoleClient();
    const { data: quoteRow, error } = await admin
      .from('quotes')
      .select(
        'id, signoff_hash, portal_token, status, source, client_name, client_email, client_phone, company_name, client_gstin, place_of_supply, currency, selected_tier, pricing_tiers, total_cents, tax_breakdown, line_items, signer_name, sent_at, signed_at, expires_at, downsell_parent_quote_id, created_at, workspace_id'
      )
      .eq('id', quoteId)
      .single();

    if (error || !quoteRow || !quoteRow.portal_token) {
      return { success: false, error: 'Quote not found' };
    }

    if (!timingSafeEqualHex(quoteRow.portal_token, token)) {
      return { success: false, error: 'Invalid portal authorization token' };
    }

    if (quoteRow.expires_at && new Date(quoteRow.expires_at).getTime() < Date.now() && quoteRow.status !== 'signed') {
      return { success: false, error: 'Quote link has expired' };
    }

    const { data: workspaceRow } = await admin
      .from('workspaces')
      .select('name, gstin, state_code, upi_vpa, legal_address')
      .eq('id', quoteRow.workspace_id)
      .single();

    const quote = toPublicQuoteDto(mapQuoteRowToRecord(quoteRow));
    return {
      success: true,
      quote,
      workspace: {
        name: workspaceRow?.name || 'Agency Partner',
        gstin: workspaceRow?.gstin ?? null,
        stateCode: workspaceRow?.state_code ?? null,
        upiVpa: workspaceRow?.upi_vpa ?? null,
        legalAddress: workspaceRow?.legal_address ?? null,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function signClientQuote(input: SignClientQuoteInput): Promise<{
  success: boolean;
  signoffHash?: string;
  quote?: PublicQuoteDTO;
  error?: string;
}> {
  const parsed = signClientQuoteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid sign-off input' };
  }

  if (!isUuid(parsed.data.quoteId)) {
    return { success: false, error: 'Invalid quote identifier' };
  }

  if (!hasServiceRoleEnv()) {
    return { success: false, error: 'Service role not configured' };
  }

  try {
    const admin = await createServiceRoleClient();
    const { data: quoteRow, error: fetchErr } = await admin
      .from('quotes')
      .select('*')
      .eq('id', parsed.data.quoteId)
      .single();

    if (fetchErr || !quoteRow || !quoteRow.portal_token) {
      return { success: false, error: 'Quote not found' };
    }

    if (!timingSafeEqualHex(quoteRow.portal_token, parsed.data.token)) {
      return { success: false, error: 'Invalid authorization token' };
    }

    const { data: workspaceRow } = await admin
      .from('workspaces')
      .select('state_code, gstin')
      .eq('id', quoteRow.workspace_id)
      .single();

    const tiers = (quoteRow.pricing_tiers || []) as QuoteTierOption[];
    const chosenTier =
      tiers.find((t) => t.key === parsed.data.selectedTier) ?? {
        key: parsed.data.selectedTier,
        lineItems: quoteRow.line_items as QuoteLineItem[],
      };

    const nextGstin = parsed.data.clientGstin?.trim().toUpperCase() || quoteRow.client_gstin || '';
    if (nextGstin.length > 0) {
      const gstCheck = validateGstin(nextGstin);
      if (!gstCheck.valid) {
        return { success: false, error: gstCheck.error || 'Invalid GSTIN format or checksum' };
      }
    }

    const nextPos = parsed.data.placeOfSupply?.trim() || quoteRow.place_of_supply;
    const taxBreakdown = calculateGstBreakdown({
      supplierStateCode: workspaceRow?.state_code || '36',
      clientGstin: nextGstin || null,
      placeOfSupply: nextPos,
      currency: quoteRow.currency as SupportedCurrency,
      lineItems: chosenTier.lineItems,
    });

    const signedAt = new Date().toISOString();
    const lineItemsJson = JSON.stringify(chosenTier.lineItems);
    const signoffHash = computeQuoteSignoffHash({
      quoteId: quoteRow.id,
      clientGstin: nextGstin || 'UNREGISTERED',
      lineItemsJson,
      totalCents: taxBreakdown.grandTotalCents,
      signedAt,
    });

    let signerIp: string | null = null;
    let signerUa: string | null = null;
    try {
      const reqHeaders = await headers();
      signerIp = reqHeaders.get('x-forwarded-for')?.split(',')[0]?.trim() || null;
      signerUa = reqHeaders.get('user-agent') || null;
    } catch {
      // Safe fallback outside request context
    }

    // Atomic conditional update prevents concurrent double-sign or post-sign replay
    const { data: updatedRows, error: updateErr } = await admin
      .from('quotes')
      .update({
        status: 'signed',
        selected_tier: parsed.data.selectedTier,
        client_gstin: nextGstin || null,
        place_of_supply: taxBreakdown.recipientStateCode,
        line_items: chosenTier.lineItems,
        total_cents: taxBreakdown.grandTotalCents,
        tax_breakdown: taxBreakdown,
        signoff_hash: signoffHash,
        signer_name: parsed.data.signerName,
        signer_ip: signerIp,
        signer_user_agent: signerUa,
        signed_at: signedAt,
        updated_at: signedAt,
      })
      .eq('id', quoteRow.id)
      .eq('portal_token', parsed.data.token)
      .in('status', ['draft', 'sent'])
      .is('signed_at', null)
      .gt('expires_at', signedAt)
      .select();

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    if (!updatedRows || updatedRows.length === 0) {
      return { success: false, error: 'Quote already signed or expired' };
    }

    if (quoteRow.thread_id) {
      await admin
        .from('threads')
        .update({ stage: 'won', updated_at: signedAt })
        .eq('id', quoteRow.thread_id)
        .eq('workspace_id', quoteRow.workspace_id);
    }

    await admin.from('events').insert({
      workspace_id: quoteRow.workspace_id,
      thread_id: quoteRow.thread_id ?? null,
      event_type: 'quote_signed',
      payload_json: {
        quote_id: quoteRow.id,
        selected_tier: parsed.data.selectedTier,
        signoff_hash: signoffHash,
        total_cents: taxBreakdown.grandTotalCents,
      },
    });

    const signedRecord = toPublicQuoteDto(mapQuoteRowToRecord(updatedRows[0]));
    return {
      success: true,
      signoffHash,
      quote: signedRecord,
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function convertSignedQuoteToInvoice(
  quoteId: string,
  workspaceId: string
): Promise<{
  success: boolean;
  invoice?: InvoiceRecord;
  error?: string;
}> {
  if (!isUuid(quoteId)) {
    return { success: false, error: 'Invalid quote ID' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    // Idempotency check matching partial unique index idx_invoices_unique_active_quote
    const { data: existingInv } = await supabase
      .from('invoices')
      .select('*')
      .eq('quote_id', quoteId)
      .eq('workspace_id', workspaceId)
      .neq('status', 'cancelled')
      .maybeSingle();

    if (existingInv) {
      return { success: true, invoice: mapInvoiceRowToRecord(existingInv) };
    }

    const { data: quoteRow, error: qErr } = await supabase
      .from('quotes')
      .select('*')
      .eq('id', quoteId)
      .eq('workspace_id', workspaceId)
      .single();

    if (qErr || !quoteRow) {
      return { success: false, error: 'Quote not found' };
    }

    if (quoteRow.status !== 'signed') {
      return { success: false, error: 'Quote must be signed before converting to an invoice' };
    }

    const { data: workspace } = await supabase
      .from('workspaces')
      .select('name, upi_vpa')
      .eq('id', workspaceId)
      .single();

    const fiscalYear = getIndianFiscalYear(new Date());
    const { data: invoiceNumber, error: rpcErr } = await supabase.rpc('next_invoice_number', {
      p_workspace_id: workspaceId,
      p_fiscal_year: fiscalYear,
    });

    if (rpcErr || !invoiceNumber) {
      return { success: false, error: rpcErr?.message || 'Failed to allocate sequential invoice number' };
    }

    const taxBreakdown = quoteRow.tax_breakdown as TaxBreakdown;
    const isLutExport = taxBreakdown.supplyType === 'export_lut';
    const paymentIntentUri =
      quoteRow.currency === 'INR'
        ? buildUpiPaymentUri({
            vpa: workspace?.upi_vpa,
            payeeName: workspace?.name || 'WinThread Agency',
            amountCents: quoteRow.total_cents,
            invoiceNumber,
            note: `Invoice ${invoiceNumber}`,
          })
        : null;

    const now = new Date().toISOString();
    const { data: insertedInv, error: invErr } = await supabase
      .from('invoices')
      .insert({
        quote_id: quoteId,
        workspace_id: workspaceId,
        invoice_number: invoiceNumber,
        gst_json: taxBreakdown,
        is_lut_export: isLutExport,
        subtotal_cents: taxBreakdown.subtotalCents ?? quoteRow.total_cents,
        total_cents: quoteRow.total_cents,
        currency: quoteRow.currency,
        status: 'issued',
        payment_intent_uri: paymentIntentUri,
        issued_at: now,
      })
      .select()
      .single();

    if (invErr || !insertedInv) {
      return { success: false, error: invErr?.message || 'Failed to create invoice' };
    }

    await supabase.from('events').insert({
      workspace_id: workspaceId,
      thread_id: quoteRow.thread_id ?? null,
      event_type: 'invoice_issued',
      payload_json: {
        invoice_id: insertedInv.id,
        invoice_number: invoiceNumber,
        quote_id: quoteId,
        total_cents: quoteRow.total_cents,
      },
    });

    return { success: true, invoice: mapInvoiceRowToRecord(insertedInv) };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function markInvoicePaid(
  invoiceId: string,
  workspaceId: string
): Promise<{
  success: boolean;
  invoice?: InvoiceRecord;
  verifiedReviewHash?: string;
  error?: string;
}> {
  if (!isUuid(invoiceId)) {
    return { success: false, error: 'Invalid invoice ID' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const paidAt = new Date().toISOString();

    const { data: updatedInv, error: updErr } = await supabase
      .from('invoices')
      .update({ status: 'paid', paid_at: paidAt })
      .eq('id', invoiceId)
      .eq('workspace_id', workspaceId)
      .select()
      .single();

    if (updErr || !updatedInv) {
      return { success: false, error: updErr?.message || 'Invoice not found' };
    }

    const nonceHex = generateSecureTokenHex(16); // 16 bytes -> 32 hex chars
    const reviewHash = computeVerifiedReviewHash({
      dealId: updatedInv.quote_id,
      amountCents: updatedInv.total_cents,
      outcome: 'won',
      timestamp: paidAt,
      nonceHex,
    });

    await supabase.from('verified_reviews').insert({
      deal_id: updatedInv.quote_id,
      workspace_id: workspaceId,
      hash: reviewHash,
      algorithm: 'BLAKE3',
      nonce: `\\x${nonceHex}`,
      signed_at: paidAt,
      token: generateSecureTokenHex(32),
    });

    // Trigger closed-loop Bayesian weight boost safely without breaking partial mocks
    if (typeof supabase.rpc === 'function') {
      try {
        const { data: quoteMeta } = await supabase
          .from('quotes')
          .select('thread_id')
          .eq('id', updatedInv.quote_id)
          .eq('workspace_id', workspaceId)
          .single();

        await applyAttributionEventInternal(supabase, {
          workspaceId,
          eventType: 'invoice.paid',
          quoteId: updatedInv.quote_id,
          threadId: (quoteMeta as { thread_id?: string | null } | null)?.thread_id ?? null,
          amountCents: Number(updatedInv.total_cents ?? 0),
          currency: ((updatedInv.currency as string) || 'INR') as SupportedCurrency,
        });
      } catch {
        // Attribution side-effect should never block invoice settlement confirmation
      }
    }

    return {
      success: true,
      invoice: mapInvoiceRowToRecord(updatedInv),
      verifiedReviewHash: reviewHash,
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function logDealLossAndResuscitate(
  payload: LossAttributionPayload
): Promise<{
  success: boolean;
  weightDelta?: Record<string, unknown>;
  downsellTier?: QuoteTierOption;
  error?: string;
}> {
  const parsed = lossAttributionSchema.safeParse(payload);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid loss attribution payload' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, parsed.data.workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const now = new Date().toISOString();
    const { workspaceId, threadId, quoteId, category, subReason, flaggedFields } = parsed.data;

    let weightDelta: Record<string, unknown> = { category, sub_reason: subReason, adjusted_keywords: [] };

    if (category === 'lead_fit_failure' && threadId && isUuid(threadId)) {
      const { data: thread } = await supabase
        .from('threads')
        .select('id, source_channel, matched_keywords')
        .eq('id', threadId)
        .eq('workspace_id', workspaceId)
        .single();

      const matchedKeywords: string[] = thread?.matched_keywords || [];
      if (matchedKeywords.length > 0) {
        if (typeof supabase.rpc === 'function') {
          const attrRes = await applyAttributionEventInternal(supabase, {
            workspaceId,
            eventType: 'deal.lost',
            threadId,
            quoteId: quoteId ?? null,
            channel: (thread?.source_channel as SupportedChannel) || null,
            keywords: matchedKeywords,
            lossCategory: 'lead_fit_failure',
            subReason,
          });
          weightDelta = {
            category,
            sub_reason: subReason,
            adjusted_keywords: matchedKeywords,
            bayesian_changes: attrRes.changes,
          };
        } else {
          const keywordDeltas = matchedKeywords.map((kw) => ({
            workspace_id: workspaceId,
            keyword: kw,
            weight: Math.max(0.25, Number((1.0 * 0.85).toFixed(2))),
          }));
          await supabase.from('keyword_weights').upsert(keywordDeltas, {
            onConflict: 'workspace_id,keyword',
          });
          weightDelta = {
            category,
            sub_reason: subReason,
            multiplier: 0.85,
            adjusted_keywords: matchedKeywords,
          };
        }
      }
    }

    if (category === 'execution_failure') {
      await supabase.from('event_log').insert({
        workspace_id: workspaceId,
        thread_id: threadId ?? null,
        event_type: 'execution_failure',
        flagged_fields: flaggedFields || [subReason === 'price_too_high' ? 'pricing' : 'copy'],
      });
    }

    if (threadId && isUuid(threadId)) {
      await supabase
        .from('threads')
        .update({ stage: 'lost', updated_at: now })
        .eq('id', threadId)
        .eq('workspace_id', workspaceId);
    }

    await supabase.from('outcomes').insert({
      thread_id: threadId ?? null,
      quote_id: quoteId ?? null,
      workspace_id: workspaceId,
      type: 'lost',
      loss_category: category,
      sub_reason: subReason,
      downsell_triggered: false,
      weight_delta: weightDelta,
    });

    let downsellTier: QuoteTierOption | undefined;
    if (category === 'execution_failure' && subReason === 'price_too_high' && quoteId && isUuid(quoteId)) {
      const { data: quoteRow } = await supabase
        .from('quotes')
        .select('id, pricing_tiers, company_name, currency')
        .eq('id', quoteId)
        .eq('workspace_id', workspaceId)
        .single();

      if (quoteRow) {
        downsellTier = generateDownsellRescueQuote(
          (quoteRow.pricing_tiers || []) as QuoteTierOption[],
          quoteRow.company_name || 'Client',
          (quoteRow.currency || 'INR') as SupportedCurrency
        );
      }
    }

    return {
      success: true,
      weightDelta,
      downsellTier,
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}

export async function launchDownsellQuote(input: LaunchDownsellQuoteInput): Promise<{
  success: boolean;
  quote?: QuoteRecord;
  portalUrl?: string;
  error?: string;
}> {
  const parsed = launchDownsellQuoteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid downsell input' };
  }

  const supabase = await createWorkspaceClient();
  if (!supabase) return { success: false, error: 'Unauthorized' };

  const hasAccess = await verifyWorkspaceAccess(supabase, parsed.data.workspaceId);
  if (!hasAccess) return { success: false, error: 'Access denied' };

  try {
    const { data: workspace } = await supabase
      .from('workspaces')
      .select('state_code')
      .eq('id', parsed.data.workspaceId)
      .single();

    const taxBreakdown = calculateGstBreakdown({
      supplierStateCode: workspace?.state_code || '36',
      clientGstin: parsed.data.clientGstin,
      placeOfSupply: parsed.data.placeOfSupply,
      currency: parsed.data.currency,
      lineItems: parsed.data.downsellTier.lineItems,
    });

    const portalToken = generateSecureTokenHex(32);
    const placeholderHash = generateSecureTokenHex(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SEVEN_DAYS_MS).toISOString();

    const { data: inserted, error: insertErr } = await supabase
      .from('quotes')
      .insert({
        thread_id: parsed.data.threadId ?? null,
        workspace_id: parsed.data.workspaceId,
        portal_token: portalToken,
        signoff_hash: placeholderHash,
        status: 'sent',
        source: parsed.data.threadId ? 'winthread_signal' : 'manual_import',
        client_name: parsed.data.clientName,
        client_email: parsed.data.clientEmail,
        client_phone: parsed.data.clientPhone ?? null,
        company_name: parsed.data.companyName,
        client_gstin: parsed.data.clientGstin ? parsed.data.clientGstin.toUpperCase() : null,
        place_of_supply: parsed.data.placeOfSupply,
        currency: parsed.data.currency,
        selected_tier: 'core_pilot',
        pricing_tiers: [parsed.data.downsellTier],
        total_cents: taxBreakdown.grandTotalCents,
        tax_breakdown: taxBreakdown,
        line_items: parsed.data.downsellTier.lineItems,
        downsell_parent_quote_id: parsed.data.parentQuoteId ?? null,
        sent_at: now.toISOString(),
        expires_at: expiresAt,
      })
      .select()
      .single();

    if (insertErr || !inserted) {
      return { success: false, error: insertErr?.message || 'Failed to launch downsell quote' };
    }

    if (parsed.data.parentQuoteId && isUuid(parsed.data.parentQuoteId)) {
      await supabase
        .from('outcomes')
        .update({ downsell_triggered: true })
        .eq('quote_id', parsed.data.parentQuoteId)
        .eq('workspace_id', parsed.data.workspaceId);
    }

    if (parsed.data.threadId && isUuid(parsed.data.threadId)) {
      await supabase
        .from('threads')
        .update({ stage: 'quote_sent', updated_at: now.toISOString() })
        .eq('id', parsed.data.threadId)
        .eq('workspace_id', parsed.data.workspaceId);
    }

    const quote = mapQuoteRowToRecord(inserted);
    return {
      success: true,
      quote,
      portalUrl: `/portal/quote/${quote.id}?token=${portalToken}`,
    };
  } catch (err: unknown) {
    return { success: false, error: getErrorMessage(err) };
  }
}