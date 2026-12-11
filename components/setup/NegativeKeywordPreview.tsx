import React from 'react';
import { Filter } from 'lucide-react';

interface NegativeKeywordPreviewProps {
  count: number;
}

export function NegativeKeywordPreview({ count }: NegativeKeywordPreviewProps) {
  const filterPct = Math.min(85, Math.max(15, count * 14));

  return (
    <div className="flex items-center gap-2 p-2.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-300">
      <Filter className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
      <span>
        With these negative keywords, <strong>~{filterPct}%</strong> of noisy posts (job applicants, recruiters, student courses) will be filtered out automatically.
      </span>
    </div>
  );
}