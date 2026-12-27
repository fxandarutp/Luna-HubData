import type {
  ChurnAnalyticsSummary,
  ChurnReasonEntry,
  ChurnTrendPoint,
  MerchantWithDetails,
  SubscriptionRecord,
} from '../shared/types.ts';

export interface ComputeChurnOptions {
  dateFrom?: string;
  dateTo?: string;
  today?: string;
  trendMonths?: number;
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function safeDateOnly(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : null;
}

function formatMonthLabel(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  const yearShort = match[1].slice(2);
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTH_SHORT_NAMES[monthIdx] ?? match[2];
  return `${monthName} ${yearShort}`;
}

function getMonthBounds(ym: string): { from: string; to: string } {
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${ym}-01`,
    to: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

function shiftMonth(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function sortSubscriptionsAsc(subs: SubscriptionRecord[]): SubscriptionRecord[] {
  return [...subs].sort((a, b) => {
    if (a.periodSequence !== b.periodSequence) return a.periodSequence - b.periodSequence;
    return (a.invDate || '').localeCompare(b.invDate || '');
  });
}

function getLatestSubscription(merchant: MerchantWithDetails): SubscriptionRecord | null {
  if (merchant.subscriptions.length > 0) {
    const asc = sortSubscriptionsAsc(merchant.subscriptions);
    return asc.find((s) => s.isCurrent) ?? asc[asc.length - 1] ?? null;
  }
  return merchant.subscription ?? null;
}

function hasRenewalAfter(subs: SubscriptionRecord[], target: SubscriptionRecord): boolean {
  const targetEnd = safeDateOnly(target.endDate);
  return subs.some((s) => {
    if (s.id === target.id) return false;
    const isRenewal = s.transactionType === 'RENEWAL' || s.renewal;
    if (!isRenewal) return false;
    if (s.periodSequence > target.periodSequence) return true;
    const sInv = safeDateOnly(s.invDate);
    if (targetEnd && sInv && sInv >= targetEnd) return true;
    return false;
  });
}

/**
 * Returns the best available churn event date for a suspended subscription row.
 * Prefers endDate when the subscription already expired on/before today;
 * otherwise falls back to updatedAt, suspendFuDate, merchant.updatedAt, or invDate.
 */
function getSuspendEventDate(
  merchant: MerchantWithDetails,
  sub: SubscriptionRecord,
  today: string,
): string | null {
  const endDate = safeDateOnly(sub.endDate);
  if (endDate && endDate <= today) return endDate;
  const subUpdated = safeDateOnly(sub.updatedAt);
  if (subUpdated) return subUpdated;
  const merchantUpdated = safeDateOnly(merchant.updatedAt);
  if (merchantUpdated) return merchantUpdated;
  const fuDate = safeDateOnly(sub.suspendFuDate);
  if (fuDate) return fuDate;
  return safeDateOnly(sub.invDate) ?? safeDateOnly(merchant.joinDate);
}

interface PeriodEvaluation {
  activeAtStartCount: number;
  startingActiveMrr: number;
  churnedCount: number;
  churnedMrr: number;
  outletChurnRate: number;
  mrrChurnRate: number;
  retentionRate: number;
  churnedRecords: Array<{
    merchant: MerchantWithDetails;
    sub: SubscriptionRecord;
    reason: string;
    lostMrr: number;
  }>;
}

function evaluateChurnForWindow(
  merchants: MerchantWithDetails[],
  periodFrom: string,
  periodTo: string,
  today: string,
  isAllTime: boolean,
): PeriodEvaluation {
  let activeAtStartCount = 0;
  let startingActiveMrr = 0;
  let churnedCount = 0;
  let churnedMrr = 0;
  const churnedRecords: PeriodEvaluation['churnedRecords'] = [];

  for (const merchant of merchants) {
    const subs =
      merchant.subscriptions.length > 0
        ? sortSubscriptionsAsc(merchant.subscriptions)
        : merchant.subscription
          ? [merchant.subscription]
          : [];
    if (!subs.length) continue;

    const latestSub = getLatestSubscription(merchant);
    if (!latestSub) continue;

    const latestInv = safeDateOnly(latestSub.invDate) ?? safeDateOnly(merchant.joinDate);
    const latestEnd = safeDateOnly(latestSub.endDate);
    const isCurrentlySuspended = latestSub.posStatus === 'Suspend';
    const suspendEventDate = isCurrentlySuspended
      ? getSuspendEventDate(merchant, latestSub, today)
      : null;

    // 1. Check if outlet was active at the start of the period (paying Active period).
    const activePeriodAtStart = subs.find((s) => {
      const sInv = safeDateOnly(s.invDate);
      const sEnd = safeDateOnly(s.endDate);
      if (!sInv || sInv > periodFrom) return false;
      if (sEnd && sEnd < periodFrom) return false;
      return s.posStatus === 'Active';
    });

    // If a subscription was updated in-place to 'Suspend' after starting on/before periodFrom,
    // treat it as part of the starting active cohort for the period when it churned on/after periodFrom.
    const suspendedFromStartingCohort =
      !activePeriodAtStart &&
      isCurrentlySuspended &&
      Boolean(latestInv && latestInv <= periodFrom) &&
      (!latestEnd || latestEnd >= periodFrom || Boolean(suspendEventDate && suspendEventDate >= periodFrom)) &&
      Boolean(suspendEventDate && suspendEventDate >= periodFrom);

    let inStartingCohort = false;
    let cohortMrr = 0;

    if (isAllTime) {
      // For unbounded "All Time" range, use every outlet that was Active, Suspended, or expired without renewal up to periodTo.
      const hasAnyPayingSub = subs.some((s) => {
        const sInv = safeDateOnly(s.invDate) ?? safeDateOnly(merchant.joinDate);
        if (sInv && sInv > periodTo) return false;
        return s.posStatus === 'Active' || s.posStatus === 'Suspend';
      });
      if (hasAnyPayingSub) {
        inStartingCohort = true;
        const refSub =
          [...subs].reverse().find((s) => s.posStatus === 'Active' || s.posStatus === 'Suspend') ??
          latestSub;
        cohortMrr = Math.max(0, Number.isFinite(refSub.mrr) ? refSub.mrr : 0);
      }
    } else if (activePeriodAtStart) {
      inStartingCohort = true;
      cohortMrr = Math.max(0, Number.isFinite(activePeriodAtStart.mrr) ? activePeriodAtStart.mrr : 0);
    } else if (suspendedFromStartingCohort) {
      inStartingCohort = true;
      cohortMrr = Math.max(0, Number.isFinite(latestSub.mrr) ? latestSub.mrr : 0);
    }

    if (!inStartingCohort) continue;

    activeAtStartCount += 1;
    startingActiveMrr += cohortMrr;

    // 2. Check if this outlet churned within [periodFrom, periodTo] (count at most once).
    const churnedBySuspend =
      isCurrentlySuspended &&
      Boolean(
        suspendEventDate &&
          (isAllTime
            ? suspendEventDate <= periodTo
            : suspendEventDate >= periodFrom && suspendEventDate <= periodTo),
      );

    const expiredWithoutRenewal =
      !isCurrentlySuspended &&
      Boolean(latestEnd) &&
      !hasRenewalAfter(subs, latestSub) &&
      (isAllTime
        ? Boolean(latestEnd && latestEnd <= periodTo)
        : Boolean(latestEnd && latestEnd >= periodFrom && latestEnd <= periodTo));

    if (!churnedBySuspend && !expiredWithoutRenewal) continue;

    const lostMrr = Math.max(0, Number.isFinite(latestSub.mrr) ? latestSub.mrr : cohortMrr);
    churnedCount += 1;
    churnedMrr += lostMrr;

    const explicitNote =
      (latestSub.suspendNote || '').trim() || (latestSub.merchantSuspendNote || '').trim();
    const reason =
      explicitNote || (expiredWithoutRenewal ? 'Expired (No Renewal)' : 'Unspecified');

    churnedRecords.push({
      merchant,
      sub: latestSub,
      reason,
      lostMrr,
    });
  }

  const outletChurnRate =
    activeAtStartCount > 0 ? round1((churnedCount / activeAtStartCount) * 100) : 0;
  const mrrChurnRate =
    startingActiveMrr > 0 ? round1((churnedMrr / startingActiveMrr) * 100) : 0;
  const retentionRate = round1(Math.max(0, Math.min(100, 100 - outletChurnRate)));

  return {
    activeAtStartCount,
    startingActiveMrr: Math.round(startingActiveMrr),
    churnedCount,
    churnedMrr: Math.round(churnedMrr),
    outletChurnRate,
    mrrChurnRate,
    retentionRate,
    churnedRecords,
  };
}

/**
 * Computes outlet (logo) churn, MRR churn, retention rate, monthly trend, and top churn reasons
 * from merchants and their full subscription history.
 */
export function computeChurnAnalytics(
  merchants: MerchantWithDetails[],
  options: ComputeChurnOptions = {},
): ChurnAnalyticsSummary {
  const today = safeDateOnly(options.today) ?? new Date().toISOString().slice(0, 10);
  const periodTo = safeDateOnly(options.dateTo) ?? today;
  const explicitFrom = safeDateOnly(options.dateFrom);
  const isAllTime = !explicitFrom;
  const periodFrom = explicitFrom ?? `${periodTo.slice(0, 7)}-01`;
  const trendMonths = Math.max(1, Math.min(24, options.trendMonths ?? 6));

  const current = evaluateChurnForWindow(merchants, periodFrom, periodTo, today, isAllTime);

  // Build top churn reasons grouped by suspend_note (fallback: merchantSuspendNote / Expired / Unspecified).
  const reasonMap = new Map<string, { outletCount: number; lostMrr: number }>();
  for (const rec of current.churnedRecords) {
    const existing = reasonMap.get(rec.reason) ?? { outletCount: 0, lostMrr: 0 };
    existing.outletCount += 1;
    existing.lostMrr += rec.lostMrr;
    reasonMap.set(rec.reason, existing);
  }

  const reasons: ChurnReasonEntry[] = Array.from(reasonMap.entries())
    .map(([reason, stats]) => ({
      reason,
      outletCount: stats.outletCount,
      lostMrr: Math.round(stats.lostMrr),
      sharePct:
        current.churnedCount > 0
          ? round1((stats.outletCount / current.churnedCount) * 100)
          : 0,
    }))
    .sort((a, b) => {
      if (b.outletCount !== a.outletCount) return b.outletCount - a.outletCount;
      if (b.lostMrr !== a.lostMrr) return b.lostMrr - a.lostMrr;
      return a.reason.localeCompare(b.reason);
    });

  // Build monthly churn vs. retention trend ending on periodTo's month.
  const endYm = periodTo.slice(0, 7);
  const monthlyTrend: ChurnTrendPoint[] = [];
  for (let i = trendMonths - 1; i >= 0; i -= 1) {
    const ym = shiftMonth(endYm, -i);
    const bounds = getMonthBounds(ym);
    const effectiveMonthTo = bounds.to > periodTo ? periodTo : bounds.to;
    const evalMonth = evaluateChurnForWindow(
      merchants,
      bounds.from,
      effectiveMonthTo,
      today,
      false,
    );
    monthlyTrend.push({
      month: ym,
      label: formatMonthLabel(ym),
      activeAtStart: evalMonth.activeAtStartCount,
      churnedCount: evalMonth.churnedCount,
      churnedMrr: evalMonth.churnedMrr,
      outletChurnRate: evalMonth.outletChurnRate,
      retentionRate: evalMonth.retentionRate,
    });
  }

  return {
    periodFrom: isAllTime ? '' : periodFrom,
    periodTo,
    activeAtStartCount: current.activeAtStartCount,
    startingActiveMrr: current.startingActiveMrr,
    churnedCount: current.churnedCount,
    churnedMrr: current.churnedMrr,
    outletChurnRate: current.outletChurnRate,
    mrrChurnRate: current.mrrChurnRate,
    retentionRate: current.retentionRate,
    monthlyTrend,
    reasons,
  };
}
