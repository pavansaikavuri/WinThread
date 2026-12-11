'use client';

import React from 'react';
import { Search, RotateCw, Sparkles } from 'lucide-react';

interface FeedToolbarProps {
  activeChannel: string;
  onSelectChannel: (channel: string) => void;
  onlyHot: boolean;
  onToggleHot: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onScanNow: () => void;
  isScanning: boolean;
  counts: Record<string, number>;
}

export function FeedToolbar({
  activeChannel,
  onSelectChannel,
  onlyHot,
  onToggleHot,
  searchQuery,
  onSearchChange,
  onScanNow,
  isScanning,
  counts,
}: FeedToolbarProps) {
  const channels = [
    { id: 'all', label: 'All' },
    { id: 'hackernews', label: 'Hacker News' },
    { id: 'reddit', label: 'Reddit' },
    { id: 'bluesky', label: 'Bluesky' },
  ];

  return (
    <div className="space-y-3 bg-neutral-900/60 p-4 border border-neutral-800 rounded-xl">
      {/* Top Search & Scan Bar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Search leads, keywords, companies..."
            className="w-full pl-9 pr-4 py-2 text-sm bg-neutral-950 border border-neutral-800 text-neutral-100 placeholder-neutral-500 rounded-lg outline-none focus:border-emerald-500"
          />
        </div>

        <button
          type="button"
          disabled={isScanning}
          onClick={onScanNow}
          className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors disabled:opacity-50"
        >
          <RotateCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          {isScanning ? 'Scanning...' : 'Scan Channels Now'}
        </button>
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-800/80">
        <div className="flex items-center gap-1.5">
          {channels.map(ch => (
            <button
              key={ch.id}
              type="button"
              onClick={() => onSelectChannel(ch.id)}
              className={`text-xs px-2.5 py-1 rounded-md font-medium transition-colors ${
                activeChannel === ch.id
                  ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-700/70'
                  : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100'
              }`}
            >
              {ch.label} ({counts[ch.id] || 0})
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleHot}
          className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md font-semibold transition-colors ${
            onlyHot
              ? 'bg-amber-950/70 text-amber-300 border border-amber-700/70'
              : 'text-neutral-400 border border-neutral-800 hover:bg-neutral-900'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          HOT Leads (85%+)
        </button>
      </div>
    </div>
  );
}
