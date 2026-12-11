import { describe, it, expect } from 'vitest';
import {
  generateAnchoredQuoteTiers,
  generateDownsellRescueQuote,
} from '@/lib/deals/quote-generator';

describe('Context-Injected 3-Tier Anchor Quote Generator', () => {
  it('generates 3 ascending psychological anchor tiers citing prospect pain points and SAC 998314', () => {
    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'ModernScale SaaS',
      prospectPostTitle: 'Dropping 25% of after-hours leads',
      prospectPostContent:
        'Our team is dropping 25% of leads after business hours. Need chatbot and CRM follow-up automation.',
      agencyServices: ['AI Workflow Automation', 'Lead Capture Chatbots'],
      currency: 'INR',
    });

    expect(tiers).toHaveLength(3);
    expect(tiers.map((t) => t.key)).toEqual(['core_pilot', 'recommended', 'full_retainer']);
    expect(tiers[1].recommended).toBe(true);

    // Ascending psychological anchor monotonicity
    expect(tiers[0].subtotalCents).toBeLessThan(tiers[1].subtotalCents);
    expect(tiers[1].subtotalCents).toBeLessThan(tiers[2].subtotalCents);

    // Every line item uses SAC 998314 and 18% GST for INR
    for (const tier of tiers) {
      expect(tier.lineItems.length).toBeGreaterThanOrEqual(2);
      for (const item of tier.lineItems) {
        expect(item.hsnSac).toBe('998314');
        expect(item.gstRate).toBe(18);
      }
      const computedSum = tier.lineItems.reduce((acc, i) => acc + i.qty * i.unitPriceCents, 0);
      expect(tier.subtotalCents).toBe(computedSum);
    }

    // Prospect pain-point evidence injected into deliverable descriptions
    const allDescriptions = tiers.flatMap((t) => t.lineItems.map((i) => i.description.toLowerCase())).join(' ');
    expect(allDescriptions).toMatch(/after-hours|leads|chatbot|automation|modernscale/i);
  });

  it('scales cleanly to USD export currency with 0% tax rate on line items', () => {
    const tiers = generateAnchoredQuoteTiers({
      prospectCompany: 'NexusTech',
      prospectPostTitle: 'Predictable outbound pipeline setup',
      agencyServices: ['B2B Outbound Systems'],
      currency: 'USD',
    });

    expect(tiers).toHaveLength(3);
    expect(tiers[0].subtotalCents).toBe(120_000); // $1,200 pilot
    expect(tiers[1].subtotalCents).toBe(280_000); // $2,800 recommended
    expect(tiers[2].subtotalCents).toBe(550_000); // $5,500 retainer

    for (const item of tiers.flatMap((t) => t.lineItems)) {
      expect(item.gstRate).toBe(0);
      expect(item.hsnSac).toBe('998314');
    }
  });

  it('builds a low-friction 14-day Tier-1 Downsell rescue quote at ~50-60% of Core Pilot', () => {
    const original = generateAnchoredQuoteTiers({
      prospectCompany: 'OnboardFlow',
      agencyServices: ['AI Chatbot Development'],
      currency: 'INR',
    });

    const downsell = generateDownsellRescueQuote(original, 'OnboardFlow', 'INR');
    expect(downsell.key).toBe('core_pilot');
    expect(downsell.deliveryDays).toBeLessThanOrEqual(14);
    expect(downsell.subtotalCents).toBeGreaterThan(0);
    expect(downsell.subtotalCents).toBeLessThanOrEqual(Math.round(original[0].subtotalCents * 0.6));
    expect(downsell.lineItems[0].hsnSac).toBe('998314');
  });
});
