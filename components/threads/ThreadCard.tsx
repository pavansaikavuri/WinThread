'use client';

import React, { useState } from 'react';
import { ExternalLink, Copy, Check, FileText, Sparkles } from 'lucide-react';
import { WeightBadge } from '@/types/attribution';

export interface ThreadItem {
  id: string;
  source_channel: string;
  author: string;
  title: string;
  content: string;
  thread_url: string;
  match_score: number;
  match_reason: string;
  status: string;
  matched_keywords?: string[];
}

interface ThreadCardProps {
  thread: ThreadItem;
  onApprove: (id: string) => void;
  onDismiss: (id: string, reason: string) => void;
  onGenerateQuote: (thread: ThreadItem) => void;
  weightBadge?: WeightBadge | null;
}

export function ThreadCard({ thread, onApprove, onDismiss, onGenerateQuote, weightBadge }: ThreadCardProps) {
  const [copied, setCopied] = useState(false);
  const [showDismiss, setShowDismiss] = useState(false);

  const defaultReply = `Hi @${thread.author}, saw your post about "${thread.title.slice(0, 50)}...". We help founders automate this exact workflow. Happy to share a quick loom breakdown if helpful!`;

  const handleCopy = () => {
    navigator.clipboard.writeText(defaultReply);
    setCopied(true);
    onApprove(thread.id);
    setTimeout(() => setCopied(false), 2500);
  };

  const isHot = thread.match_score >= 85;

  return (
    <div className="p-5 bg-neutral-900/50 border border-neutral-800 rounded-xl space-y-4 hover:border-neutral-700 transition-colors">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-neutral-800 text-neutral-300">
            {thread.source_channel}
          </span>
          <span className="text-sm font-medium text-neutral-100">@{thread.author}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {weightBadge && (
            <span
              className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${
                weightBadge.tone === 'boosted'
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800/80'
                  : 'bg-red-950/70 text-red-300 border-red-800/80'
              }`}
            >
              {weightBadge.label}
            </span>
          )}
          {isHot && (
            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-950/70 text-amber-300 border border-amber-800/60 font-semibold">
              <Sparkles className="w-3 h-3" /> HOT
            </span>
          )}
          <span
            className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
              thread.match_score >= 85
                ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800/60'
                : 'bg-neutral-800 text-neutral-300'
            }`}
          >
            {thread.match_score}% Match
          </span>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-neutral-100">{thread.title}</h3>
        <p className="text-xs text-neutral-400 line-clamp-2">{thread.content}</p>
      </div>

      {/* Reason Box */}
      <div className="p-2.5 bg-neutral-950/80 border border-neutral-800/80 rounded-lg text-xs text-neutral-400 italic">
        Why: {thread.match_reason}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between pt-2 border-t border-neutral-800/70">
        <a
          href={thread.thread_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-white"
        >
          View Live Post <ExternalLink className="w-3 h-3" />
        </a>

        <div className="flex items-center gap-2">
          {showDismiss ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onDismiss(thread.id, 'wrong_person')}
                className="text-[11px] px-2 py-1 rounded bg-rose-950/70 text-rose-300 border border-rose-800/70 hover:bg-rose-900"
              >
                Wrong Fit
              </button>
              <button
                type="button"
                onClick={() => onDismiss(thread.id, 'outdated')}
                className="text-[11px] px-2 py-1 rounded bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
              >
                Outdated
              </button>
              <button
                type="button"
                onClick={() => setShowDismiss(false)}
                className="text-[11px] px-1 text-neutral-500 hover:text-neutral-300"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowDismiss(true)}
              className="text-xs px-2.5 py-1.5 text-neutral-400 hover:text-rose-400 rounded-lg hover:bg-neutral-800"
            >
              Not a Fit
            </button>
          )}

          <button
            type="button"
            onClick={() => onGenerateQuote(thread)}
            className="inline-flex items-center gap-1 text-xs px-3 py-1.5 border border-neutral-700 text-neutral-200 rounded-lg font-medium hover:bg-neutral-800"
          >
            <FileText className="w-3.5 h-3.5" /> Generate Quote
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 text-xs px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-medium"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy Reply'}
          </button>
        </div>
      </div>
    </div>
  );
}
