import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildImportErrorsCsv,
  cleanIdString,
  formatExcelPhone,
  groupAndSequenceOutletRows,
  normalizePosStatus,
  normalizeQrisDraft,
  normalizeTransactionType,
  parseOptionalCoord,
  type ParsedSubscriptionRow,
} from './excelImportRules.ts';

function makeRow(overrides: Partial<ParsedSubscriptionRow> = {}): ParsedSubscriptionRow {
  return {
    rowNumber: 2,
    merchantId: 'MRC-001',
    outletId: 'LP-001',
    merchantName: 'Kopi Test',
    typeOfBusiness: 'F&B',
    province: 'DKI Jakarta',
    city: 'Jakarta Selatan',
    address: 'Jl. Kemang',
    latitude: -6.26,
    longitude: 106.81,
    ktpStatus: 'Verified',
    picName: 'Budi',
    birthDate: null,
    contact: '6281234567890',
    contact62: '6281234567890',
    email: 'budi@test.id',
    joinDate: '2025-01-01',
    lastLogin: '2026-01-01',
    transactionType: 'NEW_SUBSCRIPTION',
    invDate: '2025-01-01',
    endDate: '2026-01-01',
    lifetime: 12,
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Bagus',
    leadSource: 'Organic',
    salesRevenue: 3000000,
    referralDevice: 0,
    netSales: 3000000,
    mrr: 250000,
    suspendFuDate: null,
    merchantSuspendNote: '',
    suspendNote: '',
    ...overrides,
  };
}

test('cleanIdString strips trailing .0 and expands scientific notation', () => {
  assert.equal(cleanIdString(100234), '100234');
  assert.equal(cleanIdString('100234.0'), '100234');
  assert.equal(cleanIdString('100234.00'), '100234');
  assert.equal(cleanIdString('6.28123456789e+12'), '6281234567890');
  assert.equal(cleanIdString(6281234567890), '6281234567890');
  assert.equal(cleanIdString('LP-001.0'), 'LP-001.0');
  assert.equal(cleanIdString({ result: '21662000100.0' }), '21662000100');
  assert.equal(cleanIdString('#N/A'), '');
});

test('formatExcelPhone prevents scientific notation and normalizes to 62...', () => {
  assert.deepEqual(formatExcelPhone('6.28123456789e+12'), {
    contact: '6281234567890',
    contact62: '6281234567890',
  });
  assert.deepEqual(formatExcelPhone('0812-3456-7890'), {
    contact: '0812-3456-7890',
    contact62: '6281234567890',
  });
  assert.deepEqual(formatExcelPhone(81234567890), {
    contact: '81234567890',
    contact62: '6281234567890',
  });
});

test('normalizePosStatus maps Active/New/Extend -> Active and falls back to Merchant Onboard when blank', () => {
  assert.equal(normalizePosStatus('Active', '').posStatus, 'Active');
  assert.equal(normalizePosStatus('new', '').posStatus, 'Active');
  assert.equal(normalizePosStatus('EXTEND', '').posStatus, 'Active');
  assert.equal(normalizePosStatus(' suspend ', '').posStatus, 'Suspend');
  assert.equal(normalizePosStatus('Trial', '').posStatus, 'Trial');
  assert.equal(normalizePosStatus('Process', '').posStatus, 'Process');
  assert.equal(normalizePosStatus('', 'Active').posStatus, 'Active');
  assert.equal(normalizePosStatus('', 'Yes').posStatus, 'Active');
  assert.equal(normalizePosStatus('', 'Suspend').posStatus, 'Suspend');
  assert.equal(normalizePosStatus('', 'No').posStatus, 'Suspend');
});

test('normalizeTransactionType prefers explicit column then renewal flag or Extend status', () => {
  assert.equal(normalizeTransactionType('RENEWAL', false, 'Active'), 'RENEWAL');
  assert.equal(normalizeTransactionType('NEW_SUBSCRIPTION', true, 'Extend'), 'NEW_SUBSCRIPTION');
  assert.equal(normalizeTransactionType('', 'Yes', 'Active'), 'RENEWAL');
  assert.equal(normalizeTransactionType('', false, 'Extend'), 'RENEWAL');
  assert.equal(normalizeTransactionType('', false, 'New'), 'NEW_SUBSCRIPTION');
});

test('parseOptionalCoord validates latitude and longitude bounds', () => {
  assert.equal(parseOptionalCoord(-6.2615, -90, 90), -6.2615);
  assert.equal(parseOptionalCoord('106.8106', -180, 180), 106.8106);
  assert.equal(parseOptionalCoord(999, -90, 90), null);
  assert.equal(parseOptionalCoord('', -90, 90), null);
  assert.equal(parseOptionalCoord('#REF!', -180, 180), null);
});

test('normalizeQrisDraft skips numeric typos like 25000.0 and creates record when valid status or MID exists', () => {
  const skipped = normalizeQrisDraft({
    qrisStatusRaw: '25000.0',
    midRaw: '',
    nmidRaw: '',
    pjpRaw: 'DANA',
    qrisTypeRaw: 'DYNAMIC',
    subDate: null,
    usageRaw: '',
    supportNameRaw: '',
    supportStatusRaw: '',
    supportReasonRaw: '',
  });
  assert.equal(skipped, undefined);

  const validStatusOnly = normalizeQrisDraft({
    qrisStatusRaw: 'active',
    midRaw: '',
    nmidRaw: '',
    pjpRaw: 'dana',
    qrisTypeRaw: 'static',
    subDate: '2026-01-01',
    usageRaw: 'in-use',
    supportNameRaw: 'Putri',
    supportStatusRaw: 'done',
    supportReasonRaw: '',
  });
  assert.equal(validStatusOnly?.qrisStatus, 'Active');
  assert.equal(validStatusOnly?.qrisType, 'STATIC');
  assert.equal(validStatusOnly?.usageStatus, 'In-use');
  assert.equal(validStatusOnly?.supportStatus, 'Done');
  assert.equal(validStatusOnly?.mid, '');

  const numericTypoWithMid = normalizeQrisDraft({
    qrisStatusRaw: 25000,
    midRaw: '21662000100.0',
    nmidRaw: '',
    pjpRaw: 'DANA',
    qrisTypeRaw: 'DYNAMIC',
    subDate: null,
    usageRaw: '',
    supportNameRaw: '',
    supportStatusRaw: '',
    supportReasonRaw: '',
  });
  assert.equal(numericTypoWithMid?.mid, '21662000100');
  assert.equal(numericTypoWithMid?.qrisStatus, 'On-boarding');
});

test('groupAndSequenceOutletRows preserves 1-to-many history chronologically and marks only latest isCurrent=true', () => {
  const grouped = groupAndSequenceOutletRows([
    makeRow({
      rowNumber: 5,
      outletId: 'LP-001',
      merchantId: '',
      invDate: '2026-01-01',
      endDate: '2027-01-01',
      transactionType: 'RENEWAL',
      posStatus: 'Active',
      city: null,
      latitude: null,
    }),
    makeRow({
      rowNumber: 2,
      outletId: 'LP-001',
      merchantId: 'MRC-001',
      invDate: '2025-01-01',
      endDate: '2026-01-01',
      transactionType: 'NEW_SUBSCRIPTION',
      posStatus: 'Active',
      city: 'Jakarta Selatan',
      latitude: -6.26,
    }),
    makeRow({
      rowNumber: 6,
      outletId: 'LP-002',
      merchantId: 'MRC-001', // non-unique parent merchant_id allowed!
      merchantName: 'Kopi Test Branch 2',
      invDate: '2026-03-01',
      endDate: '2027-03-01',
    }),
  ]);

  assert.equal(grouped.length, 2);
  const lp1 = grouped.find((g) => g.outletId === 'LP-001')!;
  assert.equal(lp1.merchantId, 'MRC-001'); // preserved from earlier non-empty row
  assert.equal(lp1.city, 'Jakarta Selatan');
  assert.equal(lp1.latitude, -6.26);
  assert.equal(lp1.subscriptions.length, 2);
  assert.equal(lp1.subscriptions[0].periodSequence, 1);
  assert.equal(lp1.subscriptions[0].isCurrent, false);
  assert.equal(lp1.subscriptions[0].transactionType, 'NEW_SUBSCRIPTION');
  assert.equal(lp1.subscriptions[1].periodSequence, 2);
  assert.equal(lp1.subscriptions[1].isCurrent, true);
  assert.equal(lp1.subscriptions[1].transactionType, 'RENEWAL');
});

test('buildImportErrorsCsv adds UTF-8 BOM and neutralizes formula injection', () => {
  const csv = buildImportErrorsCsv([
    { rowNumber: 4, outletId: '=1+1', merchantName: 'Bad Co', reason: 'Missing Outlet ID' },
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes('Missing Outlet ID'));
});
