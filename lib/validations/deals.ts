import { z } from 'zod';

const MAX_SAFE_PAISE = 2_147_483_647;

export const quoteLineItemSchema = z.object({
  id: z.string().trim().min(1),
  description: z.string().trim().min(2, 'Line item description is required'),
  qty: z.number().int().min(1, 'Quantity must be at least 1').max(10000),
  unitPriceCents: z.number().int().min(0).max(MAX_SAFE_PAISE),
  hsnSac: z.string().trim().min(4).max(8),
  gstRate: z.number().int().min(0).max(28),
});

export const quoteTierSchema = z.object({
  key: z.enum(['core_pilot', 'recommended', 'full_retainer']),
  label: z.string().trim().min(1),
  badge: z.string().optional(),
  tagline: z.string().trim().min(1),
  deliveryDays: z.number().int().min(1).max(365),
  lineItems: z.array(quoteLineItemSchema).min(1, 'Tier must include at least one deliverable'),
  subtotalCents: z.number().int().min(0).max(MAX_SAFE_PAISE),
  recommended: z.boolean().optional(),
});

export const createAnchoredQuoteSchema = z.object({
  workspaceId: z.string().trim().min(1, 'Workspace ID is required'),
  threadId: z.string().trim().min(1).nullable().optional(),
  clientName: z.string().trim().min(2, 'Client name is required'),
  clientEmail: z.email('Valid client email is required'),
  companyName: z.string().trim().min(1, 'Company name is required'),
  clientPhone: z.string().trim().nullable().optional(),
  clientGstin: z.string().trim().nullable().optional(),
  placeOfSupply: z.string().trim().min(2, 'Place of supply is required'),
  currency: z.enum(['INR', 'USD']),
  tiers: z.array(quoteTierSchema).length(3, 'Option X requires 3 anchored quote tiers'),
  selectedTier: z.enum(['core_pilot', 'recommended', 'full_retainer']).optional(),
});

export const signClientQuoteSchema = z.object({
  quoteId: z.string().trim().min(1),
  token: z.string().trim().min(16),
  selectedTier: z.enum(['core_pilot', 'recommended', 'full_retainer']),
  signerName: z.string().trim().min(2, 'Full legal name is required for e-signature'),
  clientGstin: z.string().trim().optional(),
  placeOfSupply: z.string().trim().optional(),
});

export const lossAttributionSchema = z
  .object({
    workspaceId: z.string().trim().min(1),
    threadId: z.string().trim().min(1).nullable().optional(),
    quoteId: z.string().trim().min(1).nullable().optional(),
    category: z.enum(['lead_fit_failure', 'execution_failure']),
    subReason: z.enum([
      'wrong_persona',
      'no_budget',
      'invalid_contact',
      'not_in_market',
      'price_too_high',
      'slow_followup',
      'scope_mismatch',
    ]),
    flaggedFields: z.array(z.enum(['pricing', 'copy', 'both'])).optional(),
  })
  .superRefine((val, ctx) => {
    const leadReasons = ['wrong_persona', 'no_budget', 'invalid_contact', 'not_in_market'];
    const execReasons = ['price_too_high', 'slow_followup', 'scope_mismatch'];
    if (val.category === 'lead_fit_failure' && !leadReasons.includes(val.subReason)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid sub-reason for lead_fit_failure',
        path: ['subReason'],
      });
    }
    if (val.category === 'execution_failure' && !execReasons.includes(val.subReason)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid sub-reason for execution_failure',
        path: ['subReason'],
      });
    }
  });

export const launchDownsellQuoteSchema = z.object({
  workspaceId: z.string().trim().min(1),
  parentQuoteId: z.string().trim().min(1).nullable().optional(),
  threadId: z.string().trim().min(1).nullable().optional(),
  downsellTier: quoteTierSchema,
  clientName: z.string().trim().min(2),
  clientEmail: z.email(),
  companyName: z.string().trim().min(1),
  clientPhone: z.string().trim().nullable().optional(),
  clientGstin: z.string().trim().nullable().optional(),
  placeOfSupply: z.string().trim().min(2),
  currency: z.enum(['INR', 'USD']),
});
