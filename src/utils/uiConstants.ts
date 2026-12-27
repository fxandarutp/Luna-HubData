import { addMonthsToDate } from './formatters.ts';
import type {
  MasterReference,
  ReferenceCategory,
  RenewalAlertBucket,
  SubscriptionRecord,
  SubscriptionTransactionType,
} from '../shared/types.ts';
import type { SubscriptionPeriodFormState } from '../components/SubscriptionPeriodModal.tsx';

export const POS_STATUS_BADGE_STYLE: Record<string, string> = {
  Active: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  Process: 'text-amber-700 bg-amber-50 border-amber-200',
  Trial: 'text-[#6D28D9] bg-[#EDE9FE] border-[#DDD6FE]',
  Suspend: 'text-rose-700 bg-rose-50 border-rose-200',
};

export const POS_STATUS_FALLBACK_STYLE = 'text-[#4C1D95] bg-[#EDE9FE] border-[#DDD6FE]';

export function getPosStatusBadgeStyle(status: string | null | undefined): string {
  if (!status) return POS_STATUS_BADGE_STYLE.Process;
  return POS_STATUS_BADGE_STYLE[status] || POS_STATUS_FALLBACK_STYLE;
}

export const RENEWAL_BUCKET_LABEL: Record<RenewalAlertBucket, string> = {
  OVERDUE: 'Overdue',
  SUSPEND_FU: 'Suspend FU',
  DUE_30: 'Due ≤ 30d',
  DUE_60: 'Due 31–60d',
  DUE_90: 'Due 61–90d',
  HEALTHY: 'Healthy',
};

export const RENEWAL_BUCKET_STYLE: Record<RenewalAlertBucket, string> = {
  OVERDUE: 'text-rose-700 bg-rose-50 border-rose-200',
  SUSPEND_FU: 'text-rose-800 bg-rose-50/80 border-rose-300/70',
  DUE_30: 'text-amber-800 bg-amber-50 border-amber-200',
  DUE_60: 'text-[#6D28D9] bg-[#EDE9FE] border-[#DDD6FE]',
  DUE_90: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  HEALTHY: 'text-emerald-700 bg-emerald-50 border-emerald-200',
};

/**
 * Groups active master references by category with de-duplicated values in original order.
 */
export function groupActiveReferences(
  references: MasterReference[],
): Partial<Record<ReferenceCategory, string[]>> {
  const grouped: Partial<Record<ReferenceCategory, string[]>> = {};
  for (const r of references) {
    if (!r.isActive) continue;
    const list = grouped[r.category] ?? [];
    if (!list.includes(r.value)) list.push(r.value);
    grouped[r.category] = list;
  }
  return grouped;
}

/**
 * Returns active de-duplicated values for a single master reference category.
 */
export function getActiveReferenceValues(
  references: MasterReference[],
  category: ReferenceCategory,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of references) {
    if (r.category !== category || !r.isActive) continue;
    if (seen.has(r.value)) continue;
    seen.add(r.value);
    out.push(r.value);
  }
  return out;
}

/**
 * Builds default form state for adding a renewal/new subscription period,
 * optionally pre-filling dates, duration, sales rep, and revenue from a prior period.
 */
export function buildDefaultPeriodForm(
  previous: Partial<SubscriptionRecord> | null | undefined,
  options?: {
    today?: string;
    transactionType?: SubscriptionTransactionType;
    forceActiveStatus?: boolean;
  },
): SubscriptionPeriodFormState {
  const today = options?.today || new Date().toISOString().slice(0, 10);
  const invDate = previous?.endDate || today;
  const durasi = previous?.durasi && previous.durasi > 0 ? previous.durasi : 12;
  const posStatus = options?.forceActiveStatus
    ? 'Active'
    : ((previous?.posStatus as 'Active' | 'Suspend' | 'Process' | 'Trial') || 'Active');

  return {
    transactionType: options?.transactionType ?? 'RENEWAL',
    invDate,
    endDate: addMonthsToDate(invDate, durasi),
    durasi,
    posStatus,
    salesName: previous?.salesName || '',
    leadSource: previous?.leadSource || '',
    salesRevenue: previous?.salesRevenue ?? 0,
    referralDevice: previous?.referralDevice ?? 0,
    merchantOnboard: true,
    suspendFuDate: '',
    suspendNote: '',
    merchantSuspendNote: '',
    isCurrent: true,
  };
}
