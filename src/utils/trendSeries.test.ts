import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatTrendAxisTick,
  generateContinuousBuckets,
  isValidIsoDate,
  normalizeDateRangeBounds,
  resolveTrendGranularity,
  zeroFillTrendSeries,
} from './trendSeries.ts';

describe('trendSeries', () => {
  it('validates ISO dates and normalizes reversed bounds', () => {
    assert.equal(isValidIsoDate('2026-02-28'), true);
    assert.equal(isValidIsoDate('2026-02-30'), false);
    assert.equal(isValidIsoDate('2026-13-01'), false);
    assert.equal(isValidIsoDate('invalid'), false);

    assert.deepEqual(normalizeDateRangeBounds('2026-12-31', '2026-01-01'), {
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
    });
    assert.deepEqual(normalizeDateRangeBounds('bad', '2026-06-15'), {
      dateFrom: '',
      dateTo: '2026-06-15',
    });
  });

  it('selects daily granularity for same-month ranges and monthly otherwise', () => {
    assert.equal(resolveTrendGranularity('2026-12-01', '2026-12-26'), 'day');
    assert.equal(resolveTrendGranularity('2026-01-01', '2026-12-26'), 'month');
    assert.equal(resolveTrendGranularity('2025-12-01', '2026-01-31'), 'month');
    assert.equal(resolveTrendGranularity('', ''), 'month');
  });

  it('generates continuous months for This Year and zero-fills empty months while dropping out-of-range history', () => {
    const raw = [
      { month: '2020-02', mrr: 999999, netSales: 5000000, newOutlets: 10 },
      { month: '2025-12', mrr: 500000, netSales: 2000000, newOutlets: 5 },
      { month: '2026-01', mrr: 100000, netSales: 1200000, newOutlets: 2 },
      { month: '2026-04', mrr: 250000, netSales: 3000000, newOutlets: 4 },
      { month: '2027-01', mrr: 888888, netSales: 4000000, newOutlets: 1 },
    ];
    const result = zeroFillTrendSeries(raw, '2026-01-01', '2026-12-26');
    assert.equal(result.length, 12);
    assert.equal(result[0].month, '2026-01');
    assert.equal(result[0].mrr, 100000);
    assert.deepEqual(result[1], { month: '2026-02', mrr: 0, netSales: 0, newOutlets: 0 });
    assert.deepEqual(result[2], { month: '2026-03', mrr: 0, netSales: 0, newOutlets: 0 });
    assert.equal(result[3].month, '2026-04');
    assert.equal(result[3].newOutlets, 4);
    assert.equal(result[11].month, '2026-12');
    assert.equal(result[11].mrr, 0);
    // Ensure zero out-of-range months leak
    assert.equal(result.some((p) => !p.month.startsWith('2026-')), false);
  });

  it('zero-fills Last Year (2025-01..2025-12) even when raw rows are completely empty', () => {
    const result = zeroFillTrendSeries([], '2025-01-01', '2025-12-31');
    assert.equal(result.length, 12);
    assert.equal(result[0].month, '2025-01');
    assert.equal(result[11].month, '2025-12');
    assert.equal(result.every((p) => p.mrr === 0 && p.newOutlets === 0), true);
  });

  it('generates daily buckets for This Month and formats X-axis labels cleanly', () => {
    const raw = [
      { month: '2026-11-30', mrr: 999, netSales: 999, newOutlets: 3 },
      { month: '2026-12-03', mrr: 150000, netSales: 1800000, newOutlets: 2 },
      { month: '2026-12-26', mrr: 200000, netSales: 2400000, newOutlets: 1 },
    ];
    const result = zeroFillTrendSeries(raw, '2026-12-01', '2026-12-26');
    assert.equal(result.length, 26);
    assert.equal(result[0].month, '2026-12-01');
    assert.equal(result[2].mrr, 150000);
    assert.equal(result[25].newOutlets, 1);
    assert.equal(result.some((p) => p.month === '2026-11-30'), false);

    assert.equal(formatTrendAxisTick('2026-12-03'), '03 Dec');
    assert.equal(formatTrendAxisTick('2026-04'), '2026-04');
  });

  it('zero-fills gaps continuously for All Time open range', () => {
    const raw = [
      { month: '2025-11', mrr: 100, netSales: 1000, newOutlets: 1 },
      { month: '2026-02', mrr: 200, netSales: 2000, newOutlets: 2 },
    ];
    const result = zeroFillTrendSeries(raw, '', '');
    assert.deepEqual(
      result.map((r) => r.month),
      ['2025-11', '2025-12', '2026-01', '2026-02'],
    );
    assert.equal(result[1].mrr, 0);
    assert.equal(result[2].newOutlets, 0);
  });

  it('guards against invalid bucket ranges', () => {
    assert.deepEqual(generateContinuousBuckets('2026-05-01', '2026-01-01', 'month'), []);
    assert.deepEqual(generateContinuousBuckets('', '2026-01-01', 'day'), []);
  });
});
