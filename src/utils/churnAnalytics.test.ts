import test from 'node:test';
import assert from 'node:assert/strict';
import { computeChurnAnalytics } from './churnAnalytics.ts';
import type { MerchantWithDetails, SubscriptionRecord } from '../shared/types.ts';

function makeSub(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    id: overrides.id ?? 'sub-1',
    merchantId: overrides.merchantId ?? 'm-1',
    transactionType: overrides.transactionType ?? 'NEW_SUBSCRIPTION',
    periodSequence: overrides.periodSequence ?? 1,
    isCurrent: overrides.isCurrent ?? true,
    invDate: overrides.invDate ?? '2026-09-01',
    endDate: overrides.endDate ?? '2027-09-01',
    lifetime: overrides.lifetime ?? 12,
    durasi: overrides.durasi ?? 12,
    renewal: overrides.renewal ?? false,
    merchantOnboard: overrides.merchantOnboard ?? true,
    posStatus: overrides.posStatus ?? 'Active',
    salesName: overrides.salesName ?? 'Andi',
    leadSource: overrides.leadSource ?? 'Inbound',
    salesRevenue: overrides.salesRevenue ?? 3600000,
    referralDevice: overrides.referralDevice ?? 0,
    netSales: overrides.netSales ?? 3600000,
    mrr: overrides.mrr ?? 300000,
    suspendFuDate: overrides.suspendFuDate ?? null,
    merchantSuspendNote: overrides.merchantSuspendNote ?? '',
    suspendNote: overrides.suspendNote ?? '',
    createdAt: overrides.createdAt ?? '2026-09-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-20T00:00:00.000Z',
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
    merchantId: overrides.merchantId ?? `M-${id}`,
    outletId: overrides.outletId ?? `LP-${id}`,
    merchantName: overrides.merchantName ?? `Outlet ${id}`,
    typeOfBusiness: overrides.typeOfBusiness ?? 'Cafe & Coffee Shop',
    province: overrides.province ?? 'DKI Jakarta',
    city: overrides.city ?? 'Jakarta',
    address: overrides.address ?? null,
    latitude: null,
    longitude: null,
    ktpStatus: 'Verified',
    picName: 'Owner',
    birthDate: null,
    contact: '08123',
    contact62: '628123',
    email: 'owner@example.com',
    joinDate: subs[0]?.invDate ?? '2026-09-01',
    lastLogin: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    subscription: current,
    subscriptions: subs,
    totalLifetime: 12,
    totalNetSales: 3600000,
    qrisMids: [],
    primaryPjp: '',
    primaryMid: '',
    extraMidCount: 0,
  };
}

test('computeChurnAnalytics handles empty dataset safely (no divide-by-zero)', () => {
  const result = computeChurnAnalytics([], {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-25',
    today: '2026-12-25',
  });
  assert.equal(result.activeAtStartCount, 0);
  assert.equal(result.startingActiveMrr, 0);
  assert.equal(result.churnedCount, 0);
  assert.equal(result.churnedMrr, 0);
  assert.equal(result.outletChurnRate, 0);
  assert.equal(result.mrrChurnRate, 0);
  assert.equal(result.retentionRate, 100);
  assert.equal(result.reasons.length, 0);
  assert.equal(result.monthlyTrend.length, 6);
});

test('counts suspended and expired-without-renewal outlets, excludes renewed outlets', () => {
  const activeRetained = makeMerchant('1', [
    makeSub({
      id: 's1',
      merchantId: '1',
      invDate: '2026-08-01',
      endDate: '2027-08-01',
      posStatus: 'Active',
      mrr: 400000,
    }),
  ]);

  const renewedOutlet = makeMerchant('2', [
    makeSub({
      id: 's2a',
      merchantId: '2',
      periodSequence: 1,
      isCurrent: false,
      transactionType: 'NEW_SUBSCRIPTION',
      invDate: '2025-12-10',
      endDate: '2026-12-10',
      posStatus: 'Active',
      mrr: 300000,
    }),
    makeSub({
      id: 's2b',
      merchantId: '2',
      periodSequence: 2,
      isCurrent: true,
      transactionType: 'RENEWAL',
      renewal: true,
      invDate: '2026-12-10',
      endDate: '2027-12-10',
      posStatus: 'Active',
      mrr: 300000,
    }),
  ]);

  const suspendedOutlet = makeMerchant('3', [
    makeSub({
      id: 's3',
      merchantId: '3',
      invDate: '2026-10-01',
      endDate: '2027-01-01',
      posStatus: 'Suspend',
      mrr: 200000,
      suspendNote: 'Ganti POS',
      updatedAt: '2026-12-18T10:00:00.000Z',
    }),
  ]);

  const expiredOutlet = makeMerchant('4', [
    makeSub({
      id: 's4',
      merchantId: '4',
      invDate: '2026-06-15',
      endDate: '2026-12-15',
      posStatus: 'Active',
      mrr: 100000,
      suspendNote: '',
    }),
  ]);

  const pendingProcessOutlet = makeMerchant('5', [
    makeSub({
      id: 's5',
      merchantId: '5',
      invDate: '2026-11-01',
      endDate: '2027-05-01',
      posStatus: 'Process',
      mrr: 500000,
    }),
  ]);

  const result = computeChurnAnalytics(
    [activeRetained, renewedOutlet, suspendedOutlet, expiredOutlet, pendingProcessOutlet],
    {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-25',
      today: '2026-12-25',
    },
  );

  // Starting active: outlets 1 (400k), 2 (300k), 3 (200k), 4 (100k) => 4 outlets, 1,000,000 MRR.
  // Outlet 5 is Process (not active).
  assert.equal(result.activeAtStartCount, 4);
  assert.equal(result.startingActiveMrr, 1000000);
  assert.equal(result.churnedCount, 2); // outlets 3 (suspended) and 4 (expired without renewal)
  assert.equal(result.churnedMrr, 300000);
  assert.equal(result.outletChurnRate, 50);
  assert.equal(result.mrrChurnRate, 30);
  assert.equal(result.retentionRate, 50);

  assert.equal(result.reasons.length, 2);
  assert.equal(result.reasons[0].reason, 'Ganti POS');
  assert.equal(result.reasons[0].lostMrr, 200000);
  assert.equal(result.reasons[1].reason, 'Expired (No Renewal)');
  assert.equal(result.reasons[1].lostMrr, 100000);
});

test('groups multiple suspended outlets under same reason and falls back to Unspecified', () => {
  const m1 = makeMerchant('1', [
    makeSub({
      id: 's1',
      invDate: '2026-09-01',
      endDate: '2026-12-10',
      posStatus: 'Suspend',
      mrr: 350000,
      suspendNote: 'Tutup Permanen',
    }),
  ]);
  const m2 = makeMerchant('2', [
    makeSub({
      id: 's2',
      invDate: '2026-09-15',
      endDate: '2027-03-15',
      posStatus: 'Suspend',
      mrr: 250000,
      suspendNote: 'Tutup Permanen',
      updatedAt: '2026-12-12T00:00:00.000Z',
    }),
  ]);
  const m3 = makeMerchant('3', [
    makeSub({
      id: 's3',
      invDate: '2026-10-01',
      endDate: '2027-04-01',
      posStatus: 'Suspend',
      mrr: 150000,
      suspendNote: '   ',
      merchantSuspendNote: '',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }),
  ]);

  const result = computeChurnAnalytics([m1, m2, m3], {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-25',
    today: '2026-12-25',
  });

  assert.equal(result.churnedCount, 3);
  assert.equal(result.reasons[0].reason, 'Tutup Permanen');
  assert.equal(result.reasons[0].outletCount, 2);
  assert.equal(result.reasons[0].lostMrr, 600000);
  assert.equal(result.reasons[0].sharePct, 66.7);
  assert.equal(result.reasons[1].reason, 'Unspecified');
  assert.equal(result.reasons[1].outletCount, 1);
  assert.equal(result.reasons[1].lostMrr, 150000);
});

test('All Time range (no dateFrom) computes bounded rate without >100% distortion', () => {
  const m1 = makeMerchant('1', [
    makeSub({ id: 's1', invDate: '2025-07-08', endDate: '2027-07-08', posStatus: 'Active', mrr: 350000 }),
  ]);
  const m2 = makeMerchant('2', [
    makeSub({ id: 's2', invDate: '2026-09-11', endDate: '2026-12-11', posStatus: 'Suspend', mrr: 350000, suspendNote: 'Outlet tutup sementara' }),
  ]);
  const m3 = makeMerchant('3', [
    makeSub({ id: 's3', invDate: '2026-10-19', endDate: '2027-01-19', posStatus: 'Suspend', mrr: 300000, suspendNote: 'Pindah lokasi usaha', updatedAt: '2026-12-22T00:00:00.000Z' }),
  ]);

  const result = computeChurnAnalytics([m1, m2, m3], {
    dateFrom: '',
    dateTo: '',
    today: '2026-12-25',
  });

  assert.equal(result.activeAtStartCount, 3);
  assert.equal(result.churnedCount, 2);
  assert.equal(result.outletChurnRate, 66.7);
  assert.equal(result.mrrChurnRate, 65);
  assert.equal(result.retentionRate, 33.3);
});

test('monthly trend emits requested number of months ending at periodTo month', () => {
  const m1 = makeMerchant('1', [
    makeSub({
      id: 's1',
      invDate: '2026-08-01',
      endDate: '2027-08-01',
      posStatus: 'Active',
      mrr: 400000,
    }),
  ]);
  const m2 = makeMerchant('2', [
    makeSub({
      id: 's2',
      invDate: '2026-09-01',
      endDate: '2026-11-30',
      posStatus: 'Active',
      mrr: 200000,
    }),
  ]);

  const result = computeChurnAnalytics([m1, m2], {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-25',
    today: '2026-12-25',
    trendMonths: 6,
  });

  assert.equal(result.monthlyTrend.length, 6);
  assert.equal(result.monthlyTrend[0].month, '2026-07');
  assert.equal(result.monthlyTrend[5].month, '2026-12');

  const nov = result.monthlyTrend.find((p) => p.month === '2026-11');
  assert.ok(nov);
  assert.equal(nov.activeAtStart, 2);
  assert.equal(nov.churnedCount, 1);
  assert.equal(nov.churnedMrr, 200000);
  assert.equal(nov.outletChurnRate, 50);
  assert.equal(nov.retentionRate, 50);
});
