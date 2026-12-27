import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsToDate,
  calculateBilling,
  calculateLifetimeMonths,
  cleanExcelValue,
  computeSubscriptionSummary,
  detectDateRangePreset,
  escapeCsvCell,
  formatContact62,
  formatDateRangeDisplay,
  formatSubscriptionLabel,
  getCurrentMonthToTodayRange,
  getPresetDateRange,
  isSafeWebhookUrl,
  normalizeHeaderKey,
  parseBoolSafe,
  parseDateSafe,
  parseNumberSafe,
  summarizeMids,
} from './formatters';

test('formatContact62 normalizes Indonesian phone numbers', () => {
  assert.equal(formatContact62('0812-3456-7890'), '6281234567890');
  assert.equal(formatContact62('+62 813 9999 0001'), '6281399990001');
  assert.equal(formatContact62('628111222333'), '628111222333');
  assert.equal(formatContact62('81298765432'), '6281298765432');
  assert.equal(formatContact62('#N/A'), '');
  assert.equal(formatContact62(''), '');
});

test('cleanExcelValue removes legacy Excel error tokens', () => {
  assert.equal(cleanExcelValue('#N/A'), '');
  assert.equal(cleanExcelValue('#REF!'), '');
  assert.equal(cleanExcelValue('#DIV/0!'), '');
  assert.equal(cleanExcelValue('#VALUE!'), '');
  assert.equal(cleanExcelValue('  Kopi Kenangan  '), 'Kopi Kenangan');
  assert.equal(cleanExcelValue({ result: '#N/A' }), '');
  assert.equal(cleanExcelValue({ result: 'Active' }), 'Active');
  assert.equal(cleanExcelValue({ text: 'DANA' }), 'DANA');
});

test('calculateBilling computes netSales and mrr accurately', () => {
  assert.deepEqual(calculateBilling(3600000, 600000, 12), {
    netSales: 3000000,
    mrr: 250000,
  });
  assert.deepEqual(calculateBilling(1500000, 0, 0), {
    netSales: 1500000,
    mrr: 0,
  });
  assert.deepEqual(calculateBilling(1000000, 250000, -3), {
    netSales: 750000,
    mrr: 0,
  });
});

test('calculateLifetimeMonths returns rounded month difference', () => {
  assert.equal(calculateLifetimeMonths('2025-01-01', '2026-01-01'), 12);
  assert.equal(calculateLifetimeMonths('2025-01-01', '2025-04-20'), 4);
  assert.equal(calculateLifetimeMonths('2025-05-01', '2025-01-01'), 0);
  assert.equal(calculateLifetimeMonths(null, '2025-01-01'), 0);
});

test('parseDateSafe parses ISO, DD/MM/YYYY, and Excel serial dates', () => {
  assert.equal(parseDateSafe('2025-08-17'), '2025-08-17');
  assert.equal(parseDateSafe('17/08/2025'), '2025-08-17');
  assert.equal(parseDateSafe('17-08-2025'), '2025-08-17');
  assert.equal(parseDateSafe(45658), '2025-01-01');
  assert.equal(parseDateSafe('#REF!'), null);
});

test('parseNumberSafe handles Indonesian and US currency formats', () => {
  assert.equal(parseNumberSafe('Rp 3.500.000'), 3500000);
  assert.equal(parseNumberSafe('3,500,000.50'), 3500000.5);
  assert.equal(parseNumberSafe('1.250.000,75'), 1250000.75);
  assert.equal(parseNumberSafe('#N/A'), 0);
});

test('parseBoolSafe understands English and Indonesian booleans', () => {
  assert.equal(parseBoolSafe('Yes'), true);
  assert.equal(parseBoolSafe('Ya'), true);
  assert.equal(parseBoolSafe('TRUE'), true);
  assert.equal(parseBoolSafe('No'), false);
  assert.equal(parseBoolSafe('#N/A'), false);
});

test('escapeCsvCell guards against CSV formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+628123'), "'+628123");
  assert.equal(escapeCsvCell('Kopi, "Enak"'), '"Kopi, ""Enak"""');
  assert.equal(escapeCsvCell('Jakarta'), 'Jakarta');
});

test('isSafeWebhookUrl blocks non-HTTPS and private hosts', () => {
  assert.equal(isSafeWebhookUrl('https://script.google.com/macros/s/abc/exec'), true);
  assert.equal(isSafeWebhookUrl('http://script.google.com/macros/s/abc/exec'), false);
  assert.equal(isSafeWebhookUrl('https://user:pass@script.google.com/macros/s/abc/exec'), false);
  assert.equal(isSafeWebhookUrl('https://localhost:3000/hook'), false);
  assert.equal(isSafeWebhookUrl('https://127.0.0.1/hook'), false);
  assert.equal(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeWebhookUrl('https://metadata.google.internal/computeMetadata/v1/'), false);
  assert.equal(isSafeWebhookUrl('https://10.0.0.5/internal'), false);
  assert.equal(isSafeWebhookUrl('https://100.64.0.10/internal'), false);
  assert.equal(isSafeWebhookUrl('https://192.168.1.1/hook'), false);
  assert.equal(isSafeWebhookUrl('https://[::1]/hook'), false);
  assert.equal(isSafeWebhookUrl('https://[::ffff:127.0.0.1]/hook'), false);
  assert.equal(isSafeWebhookUrl('https://[fe80::1]/hook'), false);
  assert.equal(isSafeWebhookUrl('https://[fd00::1]/hook'), false);
});

test('summarizeMids returns primary MID and extra count', () => {
  const result = summarizeMids([
    { pjpProvider: 'DANA', mid: 'MID-1', isPrimary: false },
    { pjpProvider: 'NETZME', mid: 'MID-2', isPrimary: true },
    { pjpProvider: 'OTHER', mid: 'MID-3', isPrimary: false },
  ]);
  assert.equal(result.primaryPjp, 'NETZME');
  assert.equal(result.primaryMid, 'MID-2');
  assert.equal(result.extraCount, 2);
  assert.ok(result.allSummary.includes('NETZME:MID-2 (Primary)'));
});

test('normalizeHeaderKey normalizes legacy spreadsheet columns', () => {
  assert.equal(normalizeHeaderKey('Outlet ID'), 'outlet_id');
  assert.equal(normalizeHeaderKey('Lark Name'), 'lark_name');
  assert.equal(normalizeHeaderKey('Referral / Device'), 'referral_device');
});

test('addMonthsToDate adds months and clamps end-of-month safely', () => {
  assert.equal(addMonthsToDate('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsToDate('2026-07-08', 12), '2027-07-08');
  assert.equal(addMonthsToDate('2026-08-03', 6), '2027-02-03');
});

test('formatSubscriptionLabel formats New Sub and Renewal sequence labels', () => {
  assert.equal(formatSubscriptionLabel('NEW_SUBSCRIPTION', 1), 'New Sub');
  assert.equal(formatSubscriptionLabel('RENEWAL', 2), 'Renewal #1');
  assert.equal(formatSubscriptionLabel('RENEWAL', 3), 'Renewal #2');
});

test('computeSubscriptionSummary accumulates lifetime and sales across history', () => {
  const summary = computeSubscriptionSummary([
    {
      id: 'sub-2',
      periodSequence: 2,
      isCurrent: true,
      durasi: 12,
      lifetime: 12,
      netSales: 4200000,
      invDate: '2026-07-08',
      endDate: '2027-07-08',
    },
    {
      id: 'sub-1',
      periodSequence: 1,
      isCurrent: false,
      durasi: 12,
      lifetime: 12,
      netSales: 3600000,
      invDate: '2025-07-08',
      endDate: '2026-07-08',
    },
  ]);
  assert.equal(summary.current?.id, 'sub-2');
  assert.equal(summary.totalLifetime, 24);
  assert.equal(summary.totalNetSales, 7800000);
  assert.equal(summary.nextSequence, 3);
  assert.equal(summary.suggestedInvDate, '2027-07-08');
  assert.equal(summary.lifetimeBreakdown, '12 + 12');
});

test('getCurrentMonthToTodayRange returns 1st of month through reference date', () => {
  assert.deepEqual(
    getCurrentMonthToTodayRange(new Date(2026, 11, 25)),
    { dateFrom: '2026-12-01', dateTo: '2026-12-25' },
  );
  assert.deepEqual(
    getCurrentMonthToTodayRange(new Date(2026, 0, 1)),
    { dateFrom: '2026-01-01', dateTo: '2026-01-01' },
  );
  assert.deepEqual(
    getCurrentMonthToTodayRange(new Date(2026, 8, 9)),
    { dateFrom: '2026-09-01', dateTo: '2026-09-09' },
  );
});

test('getPresetDateRange computes all dashboard presets accurately', () => {
  // Friday, 25 Dec 2026
  const fri = new Date(2026, 11, 25);
  assert.deepEqual(getPresetDateRange('today', fri), {
    dateFrom: '2026-12-25',
    dateTo: '2026-12-25',
  });
  assert.deepEqual(getPresetDateRange('this_week', fri), {
    dateFrom: '2026-12-21',
    dateTo: '2026-12-25',
  });
  assert.deepEqual(getPresetDateRange('this_month', fri), {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-25',
  });
  assert.deepEqual(getPresetDateRange('this_year', fri), {
    dateFrom: '2026-01-01',
    dateTo: '2026-12-25',
  });
  assert.deepEqual(getPresetDateRange('last_365_days', fri), {
    dateFrom: '2025-12-26',
    dateTo: '2026-12-25',
  });

  // Sunday, 27 Dec 2026 -> Monday of that week is 21 Dec 2026
  const sun = new Date(2026, 11, 27);
  assert.deepEqual(getPresetDateRange('this_week', sun), {
    dateFrom: '2026-12-21',
    dateTo: '2026-12-27',
  });
});

test('detectDateRangePreset and formatDateRangeDisplay handle presets, custom, and all time', () => {
  const ref = new Date(2026, 11, 25);
  assert.equal(detectDateRangePreset('', '', ref), 'all');
  assert.equal(detectDateRangePreset('2026-12-25', '2026-12-25', ref), 'today');
  assert.equal(detectDateRangePreset('2026-12-01', '2026-12-25', ref), 'this_month');
  assert.equal(detectDateRangePreset('2025-12-26', '2026-12-25', ref), 'last_365_days');
  assert.equal(detectDateRangePreset('2026-11-10', '2026-12-25', ref), 'custom');

  assert.deepEqual(formatDateRangeDisplay('', '', ref), {
    title: 'All Time',
    subtitle: 'No date limit',
  });
  assert.deepEqual(formatDateRangeDisplay('2026-12-01', '2026-12-25', ref), {
    title: 'This Month',
    subtitle: '01 Dec – 25 Dec 2026',
  });
  assert.deepEqual(formatDateRangeDisplay('2025-12-26', '2026-12-25', ref), {
    title: 'Last 365 Days',
    subtitle: '26 Dec 2025 – 25 Dec 2026',
  });
});
