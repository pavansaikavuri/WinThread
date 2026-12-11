import { z } from 'zod';
import { ALLOWED_CHANNELS } from '@/lib/constants/channels';

export const attributionEventSchema = z
  .object({
    workspaceId: z.string().trim().min(1, 'Workspace ID is required'),
    eventType: z.enum([
      'signal.rejected',
      'outreach.replied',
      'call.completed',
      'invoice.paid',
      'deal.won',
      'deal.lost',
    ]),
    threadId: z.string().trim().nullable().optional(),
    quoteId: z.string().trim().nullable().optional(),
    channel: z.enum(ALLOWED_CHANNELS).nullable().optional(),
    keywords: z.array(z.string().trim().min(1)).default([]),
    amountCents: z.number().int().min(0).optional(),
    currency: z.enum(['INR', 'USD']).optional(),
    lossCategory: z.enum(['lead_fit_failure', 'execution_failure']).optional(),
    subReason: z.string().trim().optional(),
    flaggedFields: z.array(z.enum(['pricing', 'copy', 'both'])).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.eventType === 'deal.lost' && !val.lossCategory) {
      ctx.addIssue({
        code: 'custom',
        message: 'lossCategory is required when eventType is deal.lost',
        path: ['lossCategory'],
      });
    }
  });

export const webhookOutcomeSchema = attributionEventSchema.safeExtend({
  workspaceId: z.uuid('Webhook workspaceId must be a valid UUID'),
});

export const toggleWeightPinSchema = z.object({
  workspaceId: z.string().trim().min(1),
  targetType: z.enum(['channel', 'keyword']),
  targetKey: z.string().trim().min(1),
  pinned: z.boolean(),
});

export const resetWeightSchema = z.object({
  workspaceId: z.string().trim().min(1),
  targetType: z.enum(['channel', 'keyword']),
  targetKey: z.string().trim().min(1),
});
