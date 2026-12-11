import { QuoteLineItem, QuoteTierOption, SupportedCurrency } from '@/types/deals';

const PAIN_DETECTION_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /after[- ]hours|dropping.*leads|missed.*leads/i, label: 'After-Hours Lead Capture & Instant Auto-Response' },
  { regex: /chatbot|conversational ai|ai bot/i, label: 'Custom AI Chatbot & Qualification Workflow' },
  { regex: /outbound|sdr|pipeline|cold/i, label: 'Predictable B2B Outbound Signal Pipeline' },
  { regex: /zapier|webhook|integrat|automation/i, label: 'Custom API & Workflow Automation Engine' },
  { regex: /onboarding|follow[- ]up/i, label: 'Automated Client Onboarding & Follow-Up Sequence' },
];

function extractEvidenceFocus(
  postTitle: string | undefined,
  postContent: string | undefined,
  agencyServices: string[]
): { primary: string; secondary: string } {
  const text = `${postTitle || ''} ${postContent || ''}`.trim();
  const detected = PAIN_DETECTION_PATTERNS.filter((p) => p.regex.test(text)).map((p) => p.label);

  const primaryService = agencyServices[0] || 'AI Revenue Workflow Automation';
  const secondaryService = agencyServices[1] || 'CRM & Funnel Integration';

  const primary =
    detected[0] ||
    (postTitle ? `${primaryService} (Targeting: ${postTitle.slice(0, 60)})` : primaryService);
  const secondary = detected[1] || secondaryService;

  return { primary, secondary };
}

function sumLineItems(items: QuoteLineItem[]): number {
  return items.reduce((sum, item) => sum + item.qty * item.unitPriceCents, 0);
}

export function generateAnchoredQuoteTiers(input: {
  prospectCompany: string;
  prospectPostTitle?: string;
  prospectPostContent?: string;
  agencyServices: string[];
  currency: SupportedCurrency;
}): QuoteTierOption[] {
  const { primary, secondary } = extractEvidenceFocus(
    input.prospectPostTitle,
    input.prospectPostContent,
    input.agencyServices
  );
  const gstRate = input.currency === 'INR' ? 18 : 0;
  const company = input.prospectCompany.trim() || 'Client';

  // Psychological anchor pricing in smallest unit (INR paise or USD cents)
  const prices =
    input.currency === 'INR'
      ? {
          pilotCore: 3_000_000, // ₹30,000
          pilotSetup: 1_500_000, // ₹15,000 -> ₹45,000 total
          recCore: 5_500_000, // ₹55,000
          recSecondary: 2_500_000, // ₹25,000
          recQa: 1_500_000, // ₹15,000 -> ₹95,000 total
          retCore: 9_500_000, // ₹95,000
          retSecondary: 5_000_000, // ₹50,000
          retRetainer: 3_000_000, // ₹30,000 -> ₹1,75,000 total
        }
      : {
          pilotCore: 80_000, // $800
          pilotSetup: 40_000, // $400 -> $1,200 total
          recCore: 160_000, // $1,600
          recSecondary: 80_000, // $800
          recQa: 40_000, // $400 -> $2,800 total
          retCore: 300_000, // $3,000
          retSecondary: 150_000, // $1,500
          retRetainer: 100_000, // $1,000 -> $5,500 total
        };

  const corePilotItems: QuoteLineItem[] = [
    {
      id: 'pilot-1',
      description: `${primary} — Core Sprint for ${company}`,
      qty: 1,
      unitPriceCents: prices.pilotCore,
      hsnSac: '998314',
      gstRate,
    },
    {
      id: 'pilot-2',
      description: 'Production Deployment, Webhook Alerts & Handover Playbook',
      qty: 1,
      unitPriceCents: prices.pilotSetup,
      hsnSac: '998314',
      gstRate,
    },
  ];

  const recommendedItems: QuoteLineItem[] = [
    {
      id: 'rec-1',
      description: `${primary} — Full Multi-Channel Production Build (${company})`,
      qty: 1,
      unitPriceCents: prices.recCore,
      hsnSac: '998314',
      gstRate,
    },
    {
      id: 'rec-2',
      description: `${secondary} + CRM Synchronization`,
      qty: 1,
      unitPriceCents: prices.recSecondary,
      hsnSac: '998314',
      gstRate,
    },
    {
      id: 'rec-3',
      description: '30-Day Telemetry Tuning, Exception Guardrails & Team Training',
      qty: 1,
      unitPriceCents: prices.recQa,
      hsnSac: '998314',
      gstRate,
    },
  ];

  const fullRetainerItems: QuoteLineItem[] = [
    {
      id: 'ret-1',
      description: `${primary} + Enterprise Bespoke Architecture (${company})`,
      qty: 1,
      unitPriceCents: prices.retCore,
      hsnSac: '998314',
      gstRate,
    },
    {
      id: 'ret-2',
      description: `${secondary} + Multi-Region Failover & Analytics`,
      qty: 1,
      unitPriceCents: prices.retSecondary,
      hsnSac: '998314',
      gstRate,
    },
    {
      id: 'ret-3',
      description: 'Dedicated Growth Engineer Retainer & Weekly Optimization SLA (90 Days)',
      qty: 1,
      unitPriceCents: prices.retRetainer,
      hsnSac: '998314',
      gstRate,
    },
  ];

  return [
    {
      key: 'core_pilot',
      label: 'Tier 1 · Core Pilot',
      tagline: 'Fast 14-day proof-of-value addressing the primary bottleneck',
      deliveryDays: 14,
      lineItems: corePilotItems,
      subtotalCents: sumLineItems(corePilotItems),
      recommended: false,
    },
    {
      key: 'recommended',
      label: 'Tier 2 · Growth System',
      badge: 'Recommended',
      tagline: 'Complete signal-to-conversion automation built for immediate ROI',
      deliveryDays: 21,
      lineItems: recommendedItems,
      subtotalCents: sumLineItems(recommendedItems),
      recommended: true,
    },
    {
      key: 'full_retainer',
      label: 'Tier 3 · Scale Partner',
      badge: 'Highest Leverage',
      tagline: 'End-to-end engineering, CRM loops, and 90-day dedicated SLA',
      deliveryDays: 30,
      lineItems: fullRetainerItems,
      subtotalCents: sumLineItems(fullRetainerItems),
      recommended: false,
    },
  ];
}

export function generateDownsellRescueQuote(
  originalTiers: QuoteTierOption[],
  prospectCompany: string,
  currency: SupportedCurrency
): QuoteTierOption {
  const gstRate = currency === 'INR' ? 18 : 0;
  const basePilot =
    originalTiers.find((t) => t.key === 'core_pilot') ?? originalTiers[0];
  const baseTotal = basePilot?.subtotalCents || (currency === 'INR' ? 4_500_000 : 120_000);
  // Target ~55% of Core Pilot, rounded cleanly to whole ₹100 / $10 increments
  const step = currency === 'INR' ? 10_000 : 1_000;
  const discountedTotal = Math.max(step, Math.round((baseTotal * 0.55) / step) * step);

  const lineItems: QuoteLineItem[] = [
    {
      id: 'downsell-1',
      description: `14-Day Diagnostic & Quick-Win Automation Sprint for ${prospectCompany}`,
      qty: 1,
      unitPriceCents: discountedTotal,
      hsnSac: '998314',
      gstRate,
    },
  ];

  return {
    key: 'core_pilot',
    label: 'Rescue Pilot · 14-Day Quick Win',
    badge: 'Low-Risk Entry',
    tagline: 'Focused single-workflow pilot preserving ROI while de-risking budget approval',
    deliveryDays: 14,
    lineItems,
    subtotalCents: discountedTotal,
    recommended: false,
  };
}
