import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrandsCsv,
  buildCsv,
  buildExportFilename,
  buildMerchantsCsv,
  buildQrisQueueCsv,
  buildRenewalsCsv,
} from './csvExport.ts';
import type {
  BrandOverviewItem,
  MerchantWithDetails,
  QrisQueueItem,
  RenewalQueueItem,
} from '../shared/types.ts';

test('buildCsv prepends UTF-8 BOM and escapes formula injection & commas', () => {
  const csv = buildCsv(['Name', 'Note'], [['=SUM(A1)', 'Kopi, "Enak"']]);
  assert.ok(csv.startsWith('\uFEFFName,Note\r\n'));
  assert.ok(csv.includes("'=SUM(A1),\"Kopi, \"\"Enak\"\"\""));
});

test('buildExportFilename creates clean dated CSV names', () => {
  assert.equal(
    buildExportFilename('LUNAHD Master Outlets', new Date(2026, 11, 25)),
    'lunahd-master-outlets-2026-12-25.csv',
  );
  assert.equal(
    buildExportFilename('lunahd-qris-queue', new Date(2026, 0, 5)),
    'lunahd-qris-queue-2026-01-05.csv',
  );
});

const sampleMerchant: MerchantWithDetails = {
  id: 'm-1',
  merchantId: 'MRC-001',
  outletId: 'LP-JKT-001',
  merchantName: 'Kopi Kenangan, Senayan',
  merchantOutletCount: 1,
  typeOfBusiness: 'F&B',
  province: 'DKI Jakarta',
  city: 'Jakarta Selatan',
  address: 'Jl. Asia Afrika',
  latitude: null,
  longitude: null,
  ktpStatus: 'Verified',
  picName: 'Budi',
  birthDate: null,
  contact: '08123456789',
  contact62: '628123456789',
  email: 'budi@kopi.id',
  joinDate: '2026-01-10',
  lastLogin: '2026-12-20',
  createdAt: '2026-01-10T00:00:00Z',
  updatedAt: '2026-12-20T00:00:00Z',
  subscription: {
    id: 's-1',
    merchantId: 'm-1',
    transactionType: 'RENEWAL',
    periodSequence: 2,
    isCurrent: true,
    invDate: '2026-07-10',
    endDate: '2027-01-10',
    lifetime: 6,
    durasi: 6,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Nadia',
    leadSource: 'Instagram',
    salesRevenue: 3000000,
    referralDevice: 0,
    netSales: 3000000,
    mrr: 500000,
    suspendFuDate: null,
    merchantSuspendNote: '',
    suspendNote: '',
    createdAt: '2026-07-10T00:00:00Z',
  },
  subscriptions: [],
  totalLifetime: 12,
  totalNetSales: 6000000,
  qrisMids: [],
  primaryPjp: 'DANA',
  primaryMid: 'MID-123',
  extraMidCount: 0,
  duplicates: { outletId: false, contact: false, email: false, mid: false },
};

test('buildMerchantsCsv outputs filtered outlet columns cleanly', () => {
  const csv = buildMerchantsCsv([sampleMerchant]);
  assert.ok(csv.includes('Merchant ID,Outlet ID,Merchant Name'));
  assert.ok(csv.includes('MRC-001,LP-JKT-001,"Kopi Kenangan, Senayan"'));
  assert.ok(csv.includes('Renewal #1'));
  assert.ok(!csv.toLowerCase().includes('lark_name'));
});

test('buildBrandsCsv outputs aggregated brand rows', () => {
  const brand: BrandOverviewItem = {
    brandKey: 'm:mrc-001',
    merchantId: 'MRC-001',
    brandName: 'Kopi Kenangan',
    isUnlinked: false,
    outletCount: 3,
    activeOutlets: 2,
    processOutlets: 1,
    trialOutlets: 0,
    suspendOutlets: 0,
    activeMrr: 1200000,
    totalNetSales: 18000000,
    maxLifetime: 12,
    totalMids: 4,
    provinces: ['DKI Jakarta', 'Jawa Barat'],
    pjpProviders: ['DANA', 'NETZME'],
    outlets: [],
  };
  const csv = buildBrandsCsv([brand]);
  assert.ok(csv.includes('MRC-001,Kopi Kenangan,3,2,1,0,0,1200000,18000000,12,4,DKI Jakarta; Jawa Barat,DANA; NETZME'));
});

test('buildRenewalsCsv uses resolved WhatsApp URL when provided', () => {
  const item: RenewalQueueItem = {
    merchant: sampleMerchant,
    bucket: 'DUE_30',
    daysToEnd: 16,
    daysToSuspendFu: null,
    isOverdueFu: false,
    urgencyRank: 4,
    whatsappUrl: 'https://wa.me/628123456789?text=default',
  };
  const csv = buildRenewalsCsv([item], () => 'https://wa.me/628123456789?text=custom');
  assert.ok(csv.includes('DUE_30,MRC-001,LP-JKT-001'));
  assert.ok(csv.includes('https://wa.me/628123456789?text=custom'));
});

test('buildQrisQueueCsv outputs MID and SLA details', () => {
  const item: QrisQueueItem = {
    mid: {
      id: 'q-1',
      merchantId: 'm-1',
      parentMerchantId: 'MRC-001',
      outletId: 'LP-JKT-001',
      pjpProvider: 'DANA',
      mid: 'MID-123',
      nmid: 'ID123456789',
      qrisType: 'Static',
      subDate: '2026-12-10',
      qrisStatus: 'Testing',
      usageStatus: 'Waiting',
      supportName: 'DGP Rina',
      supportStatus: 'Done',
      supportReason: '=bad_formula',
      isPrimary: true,
      updatedAt: '2026-12-20T00:00:00Z',
    },
    merchantUuid: 'm-1',
    merchantId: 'MRC-001',
    outletId: 'LP-JKT-001',
    merchantName: 'Kopi Kenangan, Senayan',
    province: 'DKI Jakarta',
    posStatus: 'Active',
    picName: 'Budi',
    contact62: '628123456789',
    slaBucket: 'BREACHED',
    ageDays: 15,
    urgencyRank: 2,
  };
  const csv = buildQrisQueueCsv([item]);
  assert.ok(csv.includes('LP-JKT-001,MRC-001,"Kopi Kenangan, Senayan"'));
  assert.ok(csv.includes("'=bad_formula"));
  assert.ok(csv.includes('BREACHED'));
});
