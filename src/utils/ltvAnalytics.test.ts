import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLtvAnalytics, estimateMonthsInPeriod } from './ltvAnalytics.ts';
import type { MerchantWithDetails, SubscriptionRecord } from '../shared/types.ts';

function makeSub(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    id: overrides.id ?? 'sub-1',
    merchantId: overrides.merchantId ?? 'm-1',
    transactionType: overrides.transactionType ?? 'NEW_SUBSCRIPTION',
    periodSequence: overrides.periodSequence ?? 1,
    isCurrent: overrides.isCurrent ?? true,
    invDate: overrides.invDate ?? '2026-01-01',
    endDate: overrides.endDate ?? '2027-01-01',
    lifetime: overrides.lifetime ?? 12,
    durasi: overrides.durasi ?? 12,
    renewal: overrides.renewal ?? false,
    merchantOnboard: overrides.merchantOnboard ?? true,
    posStatus: overrides.posStatus ?? 'Active',
    salesName: overrides.salesName ?? 'Andi',
    leadSource: overrides.leadSource ?? 'Direct Sales',
    salesRevenue: overrides.salesRevenue ?? 3600000,
    referralDevice: overrides.referralDevice ?? 0,
    netSales: overrides.netSales ?? 3600000,
    mrr: overrides.mrr ?? 300000,
    suspendFuDate: null,
    merchantSuspendNote: '',
    suspendNote: '',
  };
}

function makeMerchant(
  id: string,
  subs: SubscriptionRecord[],
  overrides: Partial<MerchantWithDetails> = {},
): MerchantWithDetails {
  const current = subs.find((s) => s.isCurrent) ?? subs[subs.length - 1] ?? null;
  return {
    id,
    merchantId: overrides.merchantId ?? `MRC-${id}`,
    outletId: overrides.outletId ?? `LP-${id}`,
    merchantName: overrides.merchantName ?? `Outlet ${id}`,
    typeOfBusiness: overrides.typeOfBusiness ?? 'Cafe & Coffee Shop',
    province: overrides.province ?? 'DKI Jakarta',
    city: 'Jakarta',
    address: null,
    latitude: null,
    longitude: null,
    ktpStatus: 'Verified',
    picName: 'Owner',
    birthDate: null,
    contact: '08123',
    contact62: '628123',
    email: 'owner@example.com',
    joinDate: subs[0]?.invDate ?? '2026-01-01',
    lastLogin: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    subscription: current,
    subscriptions: subs,
    totalLifetime: subs.reduce((s, r) => s + r.durasi, 0),
    totalNetSales: subs.reduce((s, r) => s + r.netSales, 0),
    qrisMids: [],
    primaryPjp: '',
    primaryMid: '',
    extraMidCount: 0,
  };
}

test('computeLtvAnalytics handles empty dataset and zero churn safely', () => {
  const empty = computeLtvAnalytics([], { outletChurnRatePct: 0 });
  assert.equal(empty.arpu, 0);
  assert.equal(empty.avgLifespanMonths, 0);
  assert.equal(empty.avgHistoricalLtv, 0);
  assert.equal(empty.projectedLtv, null);
  assert.equal(empty.topMerchants.length, 0);

  const zeroChurn = computeLtvAnalytics(
    [makeMerchant('1', [makeSub({ mrr: 400000, netSales: 4800000 })])],
    { outletChurnRatePct: 0 },
  );
  assert.equal(zeroChurn.arpu, 400000);
  assert.equal(zeroChurn.projectedLtv, null);
});

test('computes ARPU excluding Suspend, avg lifespan, historical LTV, and projected SaaS LTV', () => {
  const branchA = makeMerchant(
    '1',
    [
      makeSub({
        id: 's1a',
        periodSequence: 1,
        isCurrent: false,
        durasi: 12,
        netSales: 3600000,
        mrr: 300000,
        posStatus: 'Active',
        leadSource: 'Direct Sales',
      }),
      makeSub({
        id: 's1b',
        periodSequence: 2,
        isCurrent: true,
        transactionType: 'RENEWAL',
        renewal: true,
        durasi: 6,
        netSales: 2400000,
        mrr: 400000,
        posStatus: 'Active',
        leadSource: 'Direct Sales',
      }),
    ],
    { merchantId: 'MRC-GRP', merchantName: 'Kopi Grup', typeOfBusiness: 'Cafe', province: 'DKI Jakarta' },
  );

  const branchB = makeMerchant(
    '2',
    [
      makeSub({
        id: 's2',
        isCurrent: true,
        durasi: 12,
        netSales: 6000000,
        mrr: 500000,
        posStatus: 'Active',
        leadSource: 'Partner PJP',
      }),
    ],
    { merchantId: 'mrc-grp', merchantName: 'Kopi Grup Kemang', typeOfBusiness: 'Cafe', province: 'Jawa Barat' },
  );

  const suspended = makeMerchant(
    '3',
    [
      makeSub({
        id: 's3',
        isCurrent: true,
        durasi: 6,
        netSales: 1800000,
        mrr: 300000,
        posStatus: 'Suspend',
        leadSource: 'Partner PJP',
      }),
    ],
    { merchantId: 'MRC-SUS', merchantName: 'Tutup Kopi', typeOfBusiness: 'Retail', province: 'Bali' },
  );

  const result = computeLtvAnalytics([branchA, branchB, suspended], {
    outletChurnRatePct: 10,
    periodFrom: '2026-12-01',
    periodTo: '2026-12-25',
  });

  // Active outlets: branchA (400k), branchB (500k) => ARPU = 450,000
  assert.equal(result.activeOutletCount, 2);
  assert.equal(result.arpu, 450000);
  // Total durasi: (12+6) + 12 + 6 = 36 / 3 = 12 months
  assert.equal(result.avgLifespanMonths, 12);
  // Total netSales: (3.6M+2.4M) + 6M + 1.8M = 13.8M / 3 = 4,600,000
  assert.equal(result.avgHistoricalLtv, 4600000);
  // Projected LTV: 450,000 / 0.10 = 4,500,000
  assert.equal(result.projectedLtv, 4500000);

  // Parent merchant grouping merges MRC-GRP and mrc-grp
  assert.equal(result.topMerchants.length, 2);
  assert.equal(result.topMerchants[0].merchantId, 'MRC-GRP');
  assert.equal(result.topMerchants[0].outletCount, 2);
  assert.equal(result.topMerchants[0].totalLifetimeMonths, 30);
  assert.equal(result.topMerchants[0].activeMrr, 900000);
  assert.equal(result.topMerchants[0].totalHistoricalLtv, 12000000);

  // Segment breakdowns
  assert.equal(result.byBusinessType[0].segment, 'Cafe');
  assert.equal(result.byBusinessType[0].avgHistoricalLtv, 6000000);
  assert.equal(result.byBusinessType[0].arpu, 450000);
  assert.equal(result.byLeadSource.length, 2);
  assert.equal(result.byProvince.length, 3);
});

test('normalizes multi-month period churn rate to monthly churn rate', () => {
  assert.equal(estimateMonthsInPeriod('2026-12-01', '2026-12-25'), 1);
  assert.equal(estimateMonthsInPeriod('2026-01-01', '2026-12-31'), 12);

  const m = makeMerchant('1', [makeSub({ mrr: 500000, netSales: 6000000 })]);
  const res = computeLtvAnalytics([m], {
    outletChurnRatePct: 24,
    periodFrom: '2026-01-01',
    periodTo: '2026-12-31',
  });
  // 24% over 12 months => 2% monthly churn => 500,000 / 0.02 = 25,000,000
  assert.equal(res.monthlyChurnRatePct, 2);
  assert.equal(res.projectedLtv, 25000000);
});
