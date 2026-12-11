import Link from 'next/link';
import {
  Sliders,
  Radar,
  Send,
  Kanban,
  BrainCircuit,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';

const WORKFLOW_CARDS = [
  {
    step: '01',
    title: 'Website-to-ICP Setup',
    href: '/setup',
    cta: 'Configure ICP',
    icon: Sliders,
    summary:
      'Extract services, buyer personas, buying intent triggers, and negative filters directly from your agency domain.',
    outcome: 'Seeds baseline weights (1.00x) and SSRF-safe target profiles.',
  },
  {
    step: '02',
    title: 'Daily Ranked Signal Feed',
    href: '/threads',
    cta: 'Open Signal Feed',
    icon: Radar,
    summary:
      'MDIE 3-Tier scoring surfaces public buyers on Reddit, Hacker News, and Bluesky with live Bayesian multiplier badges.',
    outcome: 'Filter noise, inspect post evidence, and approve high-intent leads.',
  },
  {
    step: '03',
    title: 'Outreach & Call Co-Pilot',
    href: '/outreach',
    cta: 'Execute Outreach',
    icon: Send,
    summary:
      '1-click deep-link messaging (LinkedIn, Email, WhatsApp) plus non-linear 5-step Call Script drawer with DPDP §6 consent logging.',
    outcome: 'Zero automation ban risk and full callback loop tracking.',
  },
  {
    step: '04',
    title: 'Deal & GST Billing Ledger',
    href: '/deals',
    cta: 'Manage Deals',
    icon: Kanban,
    summary:
      '3-tier anchored AI proposals, interactive BLAKE3 client e-sign portals, UPI QR settlement, India CGST/UTGST/IGST & LUT invoicing.',
    outcome: 'Turns approved conversations into signed quotes, invoices, and downsell rescues.',
  },
  {
    step: '05',
    title: 'Bayesian Learning Loop',
    href: '/attribution',
    cta: 'Tune Weights',
    icon: BrainCircuit,
    summary:
      'Damped Bayesian engine boosts winning sources/keywords on paid invoices while isolating sales pricing objections from discovery noise.',
    outcome: 'Raises Precision@10 every week automatically.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-neutral-950 text-neutral-100 py-10 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-10">
        {/* Hero Command Header */}
        <section className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 sm:p-10 space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-medium px-3 py-1 rounded-full bg-emerald-950/70 text-emerald-300 border border-emerald-800/80">
            <ShieldCheck className="w-3.5 h-3.5" />
            Option X Architecture · Find-to-Cash Closed Loop
          </div>
          <div className="max-w-3xl space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              One Sequential Revenue Workflow from Signal to Paid GST Invoice
            </h1>
            <p className="text-sm sm:text-base text-neutral-400">
              Follow the 5-stage pipeline below in order: define your ICP, triage high-intent threads, execute human-led outreach, close via cryptographic 3-tier proposals, and let real outcomes train tomorrow&apos;s lead scores.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/setup"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
            >
              Start Step 1: ICP Setup
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/threads"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 text-neutral-200 text-sm font-medium transition-colors"
            >
              Jump to Daily Signal Feed
            </Link>
          </div>
        </section>

        {/* Ordered 5-Stage Pipeline Cards */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
              Ordered System Stages
            </h2>
            <span className="text-xs text-neutral-500">
              Each stage automatically feeds the next
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {WORKFLOW_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.href}
                  href={card.href}
                  className="group rounded-xl border border-neutral-800 bg-neutral-900/40 hover:border-emerald-700/70 hover:bg-neutral-900/80 p-5 flex flex-col justify-between gap-4 transition-all"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-emerald-400 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/60">
                        STAGE {card.step}
                      </span>
                      <Icon className="w-4 h-4 text-neutral-500 group-hover:text-emerald-400 transition-colors" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-white group-hover:text-emerald-300 transition-colors">
                        {card.title}
                      </h3>
                      <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                        {card.summary}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-neutral-800/80 flex items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-500 line-clamp-1">{card.outcome}</span>
                    <span className="shrink-0 inline-flex items-center gap-1 font-semibold text-emerald-400 group-hover:translate-x-0.5 transition-transform">
                      {card.cta}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
