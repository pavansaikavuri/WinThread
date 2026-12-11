import { SupportedChannel } from '@/lib/constants/channels';

export type AttributionEventType =
  | 'signal.rejected'
  | 'outreach.replied'
  | 'call.completed'
  | 'invoice.paid'
  | 'deal.won'
  | 'deal.lost';

export interface WeightCounters {
  priorAlpha: number;
  positiveEvidence: number;
  fitFailureCount: number;
  executionFailCount: number;
  pinned: boolean;
  currentWeight: number;
}

export interface WeightBadge {
  label: string;
  tone: 'boosted' | 'penalized';
  multiplier: number;
}

export interface KeywordWeightRecord extends WeightCounters {
  id: string;
  workspaceId: string;
  keyword: string;
  lastEventAt: string | null;
  updatedAt: string;
}

export interface ChannelWeightRecord extends WeightCounters {
  id: string;
  workspaceId: string;
  channel: SupportedChannel;
  lastEventAt: string | null;
  updatedAt: string;
}

export interface WeightChangeEntry {
  id: number;
  workspaceId: string;
  channel: string | null;
  keyword: string | null;
  oldWeight: number;
  newWeight: number;
  outcomeCount: number;
  outcomeType:
    | 'won'
    | 'lead_fit_failure'
    | 'execution_failure'
    | AttributionEventType
    | 'manual_reset'
    | 'pin_toggle';
  timestamp: string;
}

export interface ExecutionFailureAlert {
  id: number;
  threadId: string | null;
  flaggedFields: string[];
  timestamp: string;
}

export interface PrecisionSnapshot {
  weekStart: string;
  approvedCount: number;
  totalScored: number;
  precisionAt10: number;
}

export interface CoachingInsight {
  id: string;
  severity: 'warning' | 'info' | 'positive';
  title: string;
  detail: string;
  actionHref?: string;
}

export interface AttributionEventInput {
  workspaceId: string;
  eventType: AttributionEventType;
  threadId?: string | null;
  quoteId?: string | null;
  channel?: SupportedChannel | null;
  keywords?: string[];
  amountCents?: number;
  currency?: 'INR' | 'USD';
  lossCategory?: 'lead_fit_failure' | 'execution_failure';
  subReason?: string;
  flaggedFields?: Array<'pricing' | 'copy' | 'both'>;
}

export interface AttributionSnapshot {
  workspaceId: string;
  sourceWeights: ChannelWeightRecord[];
  keywordWeights: KeywordWeightRecord[];
  precisionHistory: PrecisionSnapshot[];
  executionAlerts: ExecutionFailureAlert[];
  changeLog: WeightChangeEntry[];
  coachingInsights: CoachingInsight[];
  totalTerminalOutcomes: number;
}
