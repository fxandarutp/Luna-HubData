import { computeDaysUntil, getTodayDateOnly } from './renewals.ts';
import type { QrisQueueItem, QrisSlaBucket } from '../shared/types.ts';

export const QRIS_PENDING_STATUSES = new Set(['On-boarding', 'Process', 'Testing']);

export interface QrisSlaClassification {
  slaBucket: QrisSlaBucket;
  ageDays: number | null;
  urgencyRank: number;
}

/**
 * Classifies a QRIS MID record into an SLA aging bucket based on its submission date.
 * - Active MIDs -> COMPLETED (no SLA aging)
 * - Rejected MIDs -> REJECTED (no SLA aging)
 * - Pending MIDs (On-boarding, Process, Testing):
 *   - 8+ days -> BREACHED (rank 0)
 *   - 4–7 days -> AT_RISK (rank 1)
 *   - 0–3 days -> ON_TRACK (rank 2)
 *   - Missing or future date -> UNKNOWN (rank 3) / ON_TRACK if future clamped at 0d
 */
export function classifyQrisSla(
  mid: { qrisStatus: string; subDate?: string | null },
  todayStr: string = getTodayDateOnly(),
): QrisSlaClassification {
  const status = (mid.qrisStatus || '').trim();
  const daysUntil = computeDaysUntil(mid.subDate ?? null, todayStr);
  const rawAge = daysUntil === null ? null : -daysUntil;
  const ageDays = rawAge === null ? null : Math.max(0, rawAge);

  if (status === 'Active') {
    return { slaBucket: 'COMPLETED', ageDays, urgencyRank: 5 };
  }
  if (status === 'Rejected') {
    return { slaBucket: 'REJECTED', ageDays, urgencyRank: 4 };
  }

  if (ageDays === null) {
    return { slaBucket: 'UNKNOWN', ageDays: null, urgencyRank: 3 };
  }
  if (ageDays >= 8) {
    return { slaBucket: 'BREACHED', ageDays, urgencyRank: 0 };
  }
  if (ageDays >= 4) {
    return { slaBucket: 'AT_RISK', ageDays, urgencyRank: 1 };
  }
  return { slaBucket: 'ON_TRACK', ageDays, urgencyRank: 2 };
}

/**
 * Formats the SLA aging label for display inside queue rows.
 */
export function formatSlaAging(slaBucket: QrisSlaBucket, ageDays: number | null): string {
  if (slaBucket === 'COMPLETED') {
    return ageDays === null ? 'Live' : `Live · ${ageDays}d`;
  }
  if (slaBucket === 'REJECTED') {
    return ageDays === null ? 'Rejected' : `Closed · ${ageDays}d`;
  }
  if (ageDays === null) return 'No sub date';
  if (ageDays === 0) return 'Submitted today';
  return `${ageDays}d aging`;
}

/**
 * Comparator sorting QRIS queue items by urgency (Breached oldest first -> At Risk -> On Track -> Unknown -> Rejected -> Completed).
 */
export function compareQrisQueueItems(a: QrisQueueItem, b: QrisQueueItem): number {
  if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
  const ageA = a.ageDays ?? -1;
  const ageB = b.ageDays ?? -1;
  if (ageB !== ageA) return ageB - ageA;
  return a.merchantName.localeCompare(b.merchantName);
}

export const QRIS_SLA_LABEL: Record<QrisSlaBucket, string> = {
  BREACHED: 'SLA Breached',
  AT_RISK: 'At Risk',
  ON_TRACK: 'On Track',
  UNKNOWN: 'No Date',
  REJECTED: 'Rejected',
  COMPLETED: 'Completed',
};

export const QRIS_SLA_STYLE: Record<QrisSlaBucket, string> = {
  BREACHED: 'bg-rose-50 text-rose-700 border-rose-200',
  AT_RISK: 'bg-amber-50 text-amber-800 border-amber-200',
  ON_TRACK: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  UNKNOWN: 'bg-slate-100 text-slate-600 border-slate-200',
  REJECTED: 'bg-rose-50/70 text-rose-600 border-rose-200/80',
  COMPLETED: 'bg-[#EDE9FE]/80 text-[#4C1D95] border-[#6D28D9]/20',
};

export const QRIS_STATUS_STYLE: Record<string, string> = {
  'On-boarding': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Process: 'bg-amber-50 text-amber-800 border-amber-200',
  Testing: 'bg-[#EDE9FE] text-[#6D28D9] border-[#6D28D9]/25',
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const SUPPORT_STATUS_STYLE: Record<string, string> = {
  Done: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Hold: 'bg-amber-50 text-amber-800 border-amber-200',
  Reject: 'bg-rose-50 text-rose-700 border-rose-200',
};
