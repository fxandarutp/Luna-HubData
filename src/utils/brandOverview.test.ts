import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildBrandOverview } from './brandOverview.ts';
import type { MerchantWithDetails } from '../shared/types.ts';

function makeMerchant(overrides: Partial<MerchantWithDetails> & { id: string; outletId: string; merchantName: string }): MerchantWithDetails {
  return {
    merchantId: '',
    typeOfBusiness: 'F&B',
    province: 'DKI Jakarta',
    city: null,
    address: null,
    latitude: null,
    longitude: null,
    ktpStatus: 'Verified',
    picName: 'Owner',
    birthDate: null,
    contact: '08123456789',
    contact62: '628123456789',
    email: 'a@b.com',
    joinDate: '2026-01-01',
    lastLogin: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    subscription: null,
    subscriptions: [],
    totalLifetime: 6,
    totalNetSales: 1000000,
    qrisMids: [],
    primaryPjp: '',
    primaryMid: '',
    extraMidCount: 0,
    ...overrides,
  };
}

describe('buildBrandOverview', () => {
  it('groups outlets sharing the same Merchant ID case-insensitively and computes rollups', () => {
    const data = buildBrandOverview([
      makeMerchant({
        id: '1',
        merchantId: 'MRC-001',
        outletId: 'OUT-1B',
        merchantName: 'Kopi Senja Kemang',
        province: 'DKI Jakarta',
        totalLifetime: 12,
        totalNetSales: 3_000_000,
        subscription: {
          id: 's1',
          merchantId: '1',
          transactionType: 'NEW_SUBSCRIPTION',
          periodSequence: 1,
          isCurrent: true,
          invDate: '2026-01-01',
          endDate: '2027-01-01',
          lifetime: 12,
          durasi: 12,
          renewal: false,
          merchantOnboard: true,
          posStatus: 'Active',
          salesName: 'Budi',
          leadSource: 'IG',
          salesRevenue: 3_000_000,
          referralDevice: 0,
          netSales: 3_000_000,
          mrr: 250_000,
          suspendFuDate: null,
          merchantSuspendNote: '',
          suspendNote: '',
        },
        qrisMids: [
          {
            id: 'q1',
            merchantId: '1',
            outletId: 'OUT-1B',
            pjpProvider: 'DANA',
            mid: '111',
            nmid: '',
            qrisType: 'DYNAMIC',
            subDate: '2026-01-01',
            qrisStatus: 'Active',
            usageStatus: 'In-use',
            supportName: 'Putri',
            supportStatus: 'Done',
            supportReason: '',
            isPrimary: true,
          },
        ],
      }),
      makeMerchant({
        id: '2',
        merchantId: 'mrc-001',
        outletId: 'OUT-1A',
        merchantName: 'Kopi Senja Bandung',
        province: 'Jawa Barat',
        totalLifetime: 6,
        totalNetSales: 1_500_000,
        subscription: {
          id: 's2',
          merchantId: '2',
          transactionType: 'NEW_SUBSCRIPTION',
          periodSequence: 1,
          isCurrent: true,
          invDate: '2026-06-01',
          endDate: '2026-12-01',
          lifetime: 6,
          durasi: 6,
          renewal: false,
          merchantOnboard: true,
          posStatus: 'Suspend',
          salesName: 'Budi',
          leadSource: 'IG',
          salesRevenue: 1_500_000,
          referralDevice: 0,
          netSales: 1_500_000,
          mrr: 250_000,
          suspendFuDate: '2026-12-20',
          merchantSuspendNote: '',
          suspendNote: 'Tutup',
        },
        qrisMids: [
          {
            id: 'q2',
            merchantId: '2',
            outletId: 'OUT-1A',
            pjpProvider: 'NETZME',
            mid: '222',
            nmid: '',
            qrisType: 'STATIC',
            subDate: '2026-06-01',
            qrisStatus: 'Process',
            usageStatus: 'Not Yet',
            supportName: 'Reza',
            supportStatus: 'Hold',
            supportReason: '',
            isPrimary: true,
          },
        ],
      }),
      makeMerchant({
        id: '3',
        merchantId: '',
        outletId: 'OUT-SOLO',
        merchantName: 'Warung Mandiri',
        province: 'Bali',
        totalLifetime: 3,
        totalNetSales: 900_000,
        subscription: {
          id: 's3',
          merchantId: '3',
          transactionType: 'NEW_SUBSCRIPTION',
          periodSequence: 1,
          isCurrent: true,
          invDate: '2026-10-01',
          endDate: '2027-01-01',
          lifetime: 3,
          durasi: 3,
          renewal: false,
          merchantOnboard: true,
          posStatus: 'Active',
          salesName: 'Siti',
          leadSource: 'Referral',
          salesRevenue: 900_000,
          referralDevice: 0,
          netSales: 900_000,
          mrr: 300_000,
          suspendFuDate: null,
          merchantSuspendNote: '',
          suspendNote: '',
        },
      }),
    ]);

    assert.deepEqual(data.summary, {
      totalBrands: 2,
      multiOutletBrands: 1,
      totalOutlets: 3,
      totalActiveMrr: 550_000,
    });
    assert.equal(data.items[0].merchantId, 'MRC-001');
    assert.equal(data.items[0].outletCount, 2);
    assert.equal(data.items[0].activeOutlets, 1);
    assert.equal(data.items[0].suspendOutlets, 1);
    assert.equal(data.items[0].activeMrr, 250_000);
    assert.equal(data.items[0].totalNetSales, 4_500_000);
    assert.equal(data.items[0].maxLifetime, 12);
    assert.equal(data.items[0].totalMids, 2);
    assert.deepEqual(data.items[0].provinces, ['DKI Jakarta', 'Jawa Barat']);
    assert.deepEqual(data.items[0].pjpProviders, ['DANA', 'NETZME']);
    assert.deepEqual(
      data.items[0].outlets.map((o) => o.outletId),
      ['OUT-1A', 'OUT-1B'],
    );
    assert.equal(data.items[1].isUnlinked, true);
    assert.equal(data.items[1].brandName, 'Warung Mandiri');
  });
});
