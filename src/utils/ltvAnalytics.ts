import type {
  LtvAnalyticsSummary,
  LtvMerchantEntry,
  LtvSegmentEntry,
  MerchantWithDetails,
  SubscriptionRecord,
} from '../shared/types.ts';

export interface ComputeLtvOptions {
  /** Period outlet churn rate (%) from computeChurnAnalytics. */
  outletChurnRatePct: number;
  /** Period start (YYYY-MM-DD, empty string when All Time). */
  periodFrom?: string;
  /** Period end (YYYY-MM-DD). */
  periodTo?: string;
  /** Optional explicit monthly churn rate override (%) if caller already normalized it. */
  monthlyOutletChurnRatePct?: number;
  /** Max rows returned in topMerchants (default 10). */
  topLimit?: number;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function safeNum(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function getOutletSubscriptions(m: MerchantWithDetails): SubscriptionRecord[] {
  if (m.subscriptions.length > 0) return m.subscriptions;
  return m.subscription ? [m.subscription] : [];
}

function getCurrentSubscription(m: MerchantWithDetails): SubscriptionRecord | null {
  const subs = getOutletSubscriptions(m);
  if (!subs.length) return null;
  const current = subs.find((s) => s.isCurrent);
  if (current) return current;
  return [...subs].sort((a, b) => {
    if (a.periodSequence !== b.periodSequence) return b.periodSequence - a.periodSequence;
    return (b.invDate || '').localeCompare(a.invDate || '');
  })[0] ?? null;
}

/**
 * Estimates number of calendar months covered by [periodFrom, periodTo], clamped to >= 1.
 */
export function estimateMonthsInPeriod(
  periodFrom: string | undefined,
  periodTo: string | undefined,
): number {
  if (!periodFrom || !periodTo) return 1;
  const start = new Date(`${periodFrom}T00:00:00Z`);
  const end = new Date(`${periodTo}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 1;
  const diffDays = (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24) + 1;
  return Math.max(1, Math.round((diffDays / 30.4375) * 10) / 10);
}

function buildSegmentBreakdown(
  rows: Array<{
    segment: string;
    isActive: boolean;
    activeMrr: number;
    historicalLtv: number;
  }>,
): LtvSegmentEntry[] {
  const map = new Map<
    string,
    { outletCount: number; activeOutlets: number; activeMrrSum: number; totalLtv: number }
  >();

  for (const r of rows) {
    const key = r.segment.trim() || 'Unspecified';
    const entry = map.get(key) ?? {
      outletCount: 0,
      activeOutlets: 0,
      activeMrrSum: 0,
      totalLtv: 0,
    };
    entry.outletCount += 1;
    entry.totalLtv += r.historicalLtv;
    if (r.isActive) {
      entry.activeOutlets += 1;
      entry.activeMrrSum += r.activeMrr;
    }
    map.set(key, entry);
  }

  return Array.from(map.entries())
    .map(([segment, s]) => ({
      segment,
      outletCount: s.outletCount,
      activeOutlets: s.activeOutlets,
      avgHistoricalLtv: s.outletCount > 0 ? Math.round(s.totalLtv / s.outletCount) : 0,
      arpu: s.activeOutlets > 0 ? Math.round(s.activeMrrSum / s.activeOutlets) : 0,
      totalHistoricalLtv: Math.round(s.totalLtv),
    }))
    .sort((a, b) => {
      if (b.avgHistoricalLtv !== a.avgHistoricalLtv) return b.avgHistoricalLtv - a.avgHistoricalLtv;
      if (b.arpu !== a.arpu) return b.arpu - a.arpu;
      return a.segment.localeCompare(b.segment);
    });
}

/**
 * Computes Customer Lifetime Value (LTV / CLV) analytics across active/historical outlets
 * and groups brand-level totals by non-unique parent `merchant_id`.
 */
export function computeLtvAnalytics(
  merchants: MerchantWithDetails[],
  options: ComputeLtvOptions,
): LtvAnalyticsSummary {
  const topLimit = Math.max(1, Math.min(50, options.topLimit ?? 10));

  const outletStats: Array<{
    merchant: MerchantWithDetails;
    current: SubscriptionRecord | null;
    isActive: boolean;
    activeMrr: number;
    totalDurationMonths: number;
    historicalLtv: number;
  }> = [];

  for (const m of merchants) {
    const subs = getOutletSubscriptions(m);
    const current = getCurrentSubscription(m);
    // ARPU includes active outlets: pos_status != 'Suspend' and is_current = true
    const isActive = Boolean(current && current.isCurrent && current.posStatus !== 'Suspend');
    const activeMrr = isActive && current ? Math.max(0, safeNum(current.mrr)) : 0;

    // Total paid durasi summed across all subscription & renewal periods (fallback to lifetime)
    const totalDurationMonths = subs.reduce((sum, s) => {
      const dur = safeNum(s.durasi);
      return sum + (dur > 0 ? dur : Math.max(0, safeNum(s.lifetime)));
    }, 0);

    // Cumulative net_sales collected across all subscription & renewal periods
    const historicalLtv = subs.length
      ? subs.reduce((sum, s) => sum + Math.max(0, safeNum(s.netSales)), 0)
      : Math.max(0, safeNum(m.totalNetSales));

    outletStats.push({
      merchant: m,
      current,
      isActive,
      activeMrr,
      totalDurationMonths,
      historicalLtv,
    });
  }

  const totalOutlets = outletStats.length;
  const activeOutletCount = outletStats.filter((o) => o.isActive).length;
  const activeMrrSum = outletStats.reduce((sum, o) => sum + o.activeMrr, 0);
  const totalDurSum = outletStats.reduce((sum, o) => sum + o.totalDurationMonths, 0);
  const totalHistLtvSum = outletStats.reduce((sum, o) => sum + o.historicalLtv, 0);

  const arpu = activeOutletCount > 0 ? Math.round(activeMrrSum / activeOutletCount) : 0;
  const avgLifespanMonths = totalOutlets > 0 ? round1(totalDurSum / totalOutlets) : 0;
  const avgHistoricalLtv = totalOutlets > 0 ? Math.round(totalHistLtvSum / totalOutlets) : 0;

  // Compute monthly outlet churn rate (%) used for SaaS LTV = ARPU / Monthly Churn Rate
  let monthlyChurnRatePct: number;
  if (typeof options.monthlyOutletChurnRatePct === 'number' && Number.isFinite(options.monthlyOutletChurnRatePct)) {
    monthlyChurnRatePct = Math.max(0, options.monthlyOutletChurnRatePct);
  } else {
    const rawRate = Math.max(0, safeNum(options.outletChurnRatePct));
    const months = estimateMonthsInPeriod(options.periodFrom, options.periodTo);
    monthlyChurnRatePct = months > 1 ? rawRate / months : rawRate;
  }

  const roundedMonthlyChurnRatePct = round1(monthlyChurnRatePct);
  const projectedLtv =
    monthlyChurnRatePct > 0 && arpu > 0 ? Math.round(arpu / (monthlyChurnRatePct / 100)) : null;

  // Group brand-level LTV by non-unique parent merchant_id (case-insensitive)
  const brandMap = new Map<
    string,
    {
      merchantId: string;
      merchantName: string;
      isUnlinked: boolean;
      outletCount: number;
      activeOutletCount: number;
      totalLifetimeMonths: number;
      activeMrr: number;
      totalHistoricalLtv: number;
    }
  >();

  for (const o of outletStats) {
    const rawCode = (o.merchant.merchantId || '').trim();
    const isUnlinked = !rawCode;
    const key = isUnlinked
      ? `unlinked:${(o.merchant.outletId || o.merchant.id).trim().toLowerCase()}`
      : rawCode.toLowerCase();

    const entry = brandMap.get(key) ?? {
      merchantId: rawCode || o.merchant.outletId,
      merchantName: o.merchant.merchantName,
      isUnlinked,
      outletCount: 0,
      activeOutletCount: 0,
      totalLifetimeMonths: 0,
      activeMrr: 0,
      totalHistoricalLtv: 0,
    };
    entry.outletCount += 1;
    if (o.isActive) {
      entry.activeOutletCount += 1;
      entry.activeMrr += o.activeMrr;
    }
    entry.totalLifetimeMonths += o.totalDurationMonths;
    entry.totalHistoricalLtv += o.historicalLtv;
    brandMap.set(key, entry);
  }

  const topMerchants: LtvMerchantEntry[] = Array.from(brandMap.entries())
    .map(([brandKey, b]) => ({
      brandKey,
      merchantId: b.merchantId,
      merchantName: b.merchantName,
      isUnlinked: b.isUnlinked,
      outletCount: b.outletCount,
      activeOutletCount: b.activeOutletCount,
      totalLifetimeMonths: Math.round(b.totalLifetimeMonths),
      activeMrr: Math.round(b.activeMrr),
      totalHistoricalLtv: Math.round(b.totalHistoricalLtv),
    }))
    .sort((a, b) => {
      if (b.totalHistoricalLtv !== a.totalHistoricalLtv) {
        return b.totalHistoricalLtv - a.totalHistoricalLtv;
      }
      if (b.activeMrr !== a.activeMrr) return b.activeMrr - a.activeMrr;
      return a.merchantName.localeCompare(b.merchantName);
    })
    .slice(0, topLimit);

  const byBusinessType = buildSegmentBreakdown(
    outletStats.map((o) => ({
      segment: o.merchant.typeOfBusiness || '',
      isActive: o.isActive,
      activeMrr: o.activeMrr,
      historicalLtv: o.historicalLtv,
    })),
  );

  const byProvince = buildSegmentBreakdown(
    outletStats.map((o) => ({
      segment: o.merchant.province || '',
      isActive: o.isActive,
      activeMrr: o.activeMrr,
      historicalLtv: o.historicalLtv,
    })),
  );

  const byLeadSource = buildSegmentBreakdown(
    outletStats.map((o) => ({
      segment: o.current?.leadSource || '',
      isActive: o.isActive,
      activeMrr: o.activeMrr,
      historicalLtv: o.historicalLtv,
    })),
  );

  return {
    arpu,
    activeOutletCount,
    totalOutletCount: totalOutlets,
    avgLifespanMonths,
    avgHistoricalLtv,
    projectedLtv,
    monthlyChurnRatePct: roundedMonthlyChurnRatePct,
    topMerchants,
    byBusinessType,
    byProvince,
    byLeadSource,
  };
}
