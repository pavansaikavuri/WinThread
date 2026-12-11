'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Sliders,
  Radar,
  Send,
  Kanban,
  BrainCircuit,
  ChevronRight,
  Zap,
} from 'lucide-react';

export const PIPELINE_STAGES = [
  { step: 1, href: '/setup', label: 'ICP Setup', icon: Sliders },
  { step: 2, href: '/threads', label: 'Signal Feed', icon: Radar },
  { step: 3, href: '/outreach', label: 'Outreach', icon: Send },
  { step: 4, href: '/deals', label: 'Deal Ledger', icon: Kanban },
  { step: 5, href: '/attribution', label: 'Learning Loop', icon: BrainCircuit },
] as const;

interface AppShellNavProps {
  currentPath?: string;
}

export function AppShellNav({ currentPath }: AppShellNavProps) {
  const hookPathname = usePathname() ?? '';
  const pathname = currentPath ?? hookPathname;

  // Keep external client e-sign micro-portals focused with zero internal navigation
  if (pathname.startsWith('/portal')) {
    return null;
  }

  return (
    <header className="sticky top-0 z-40 border-b border-neutral-800/90 bg-neutral-950/95 backdrop-blur-sm print:hidden">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-2 shrink-0 text-sm font-bold tracking-tight text-white hover:text-emerald-400 transition-colors"
        >
          <span className="w-6 h-6 rounded-md bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Zap className="w-3.5 h-3.5" />
          </span>
          <span>WinThread</span>
          <span className="hidden lg:inline-block text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-400">
            Revenue OS
          </span>
        </Link>

        <nav
          aria-label="Revenue Pipeline Navigation"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar py-1"
        >
          {PIPELINE_STAGES.map((stage, index) => {
            const Icon = stage.icon;
            const isActive = pathname === stage.href || pathname.startsWith(`${stage.href}/`);
            return (
              <React.Fragment key={stage.href}>
                <Link
                  href={stage.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border ${
                    isActive
                      ? 'bg-emerald-950/70 border-emerald-700/80 text-emerald-300'
                      : 'border-transparent text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-70">{stage.step}.</span>
                  <Icon className="w-3.5 h-3.5" />
                  <span>{stage.label}</span>
                </Link>
                {index < PIPELINE_STAGES.length - 1 && (
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-700 shrink-0 hidden sm:block" />
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
