export interface TrendPoint {
  month: string;
  mrr: number;
  netSales: number;
  newOutlets: number;
}

export type TrendGranularity = 'day' | 'month';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function normalizeDateRangeBounds(
  rawFrom: string,
  rawTo: string,
): { dateFrom: string; dateTo: string } {
  const dateFrom = isValidIsoDate(rawFrom) ? rawFrom : '';
  const dateTo = isValidIsoDate(rawTo) ? rawTo : '';
  if (dateFrom && dateTo && dateFrom > dateTo) {
    return { dateFrom: dateTo, dateTo: dateFrom };
  }
  return { dateFrom, dateTo };
}

/**
 * Uses daily breakdown ('YYYY-MM-DD') when both bounds fall in the same calendar month
 * (e.g., "This Month" or a single-month custom range), and monthly buckets ('YYYY-MM') otherwise.
 */
export function resolveTrendGranularity(dateFrom: string, dateTo: string): TrendGranularity {
  if (dateFrom && dateTo && dateFrom.slice(0, 7) === dateTo.slice(0, 7)) {
    return 'day';
  }
  return 'month';
}

function addUtcDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function addUtcMonths(monthStr: string, months: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, 1));
  return dt.toISOString().slice(0, 7);
}

/**
 * Builds a continuous list of date buckets within [start, end] inclusive.
 * Guards against pathological ranges with safe upper bounds (62 days / 240 months).
 */
export function generateContinuousBuckets(
  start: string,
  end: string,
  granularity: TrendGranularity,
): string[] {
  if (!start || !end) return [];

  if (granularity === 'day') {
    if (!isValidIsoDate(start) || !isValidIsoDate(end) || start > end) return [];
    const buckets: string[] = [];
    let cur = start;
    while (cur <= end && buckets.length < 62) {
      buckets.push(cur);
      cur = addUtcDays(cur, 1);
    }
    return buckets;
  }

  const startMonth = start.slice(0, 7);
  const endMonth = end.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(startMonth) || !/^\d{4}-\d{2}$/.test(endMonth) || startMonth > endMonth) {
    return [];
  }
  const buckets: string[] = [];
  let cur = startMonth;
  while (cur <= endMonth && buckets.length < 240) {
    buckets.push(cur);
    cur = addUtcMonths(cur, 1);
  }
  return buckets;
}

/**
 * Strictly filters raw trend rows to the selected [dateFrom, dateTo] range and zero-fills
 * every missing month (or day for single-month ranges) so no gaps or out-of-range labels appear.
 */
export function zeroFillTrendSeries(
  rawRows: TrendPoint[],
  rawFrom: string,
  rawTo: string,
): TrendPoint[] {
  const { dateFrom, dateTo } = normalizeDateRangeBounds(rawFrom, rawTo);
  const granularity = resolveTrendGranularity(dateFrom, dateTo);
  const bucketLen = granularity === 'day' ? 10 : 7;

  const byBucket = new Map<string, TrendPoint>();
  for (const row of rawRows) {
    const key = (row.month || '').slice(0, bucketLen);
    if (!key) continue;
    if (granularity === 'day' && !isValidIsoDate(key)) continue;
    if (granularity === 'month' && !/^\d{4}-\d{2}$/.test(key)) continue;

    if (dateFrom) {
      const lower = granularity === 'day' ? dateFrom : dateFrom.slice(0, 7);
      if (key < lower) continue;
    }
    if (dateTo) {
      const upper = granularity === 'day' ? dateTo : dateTo.slice(0, 7);
      if (key > upper) continue;
    }

    const existing = byBucket.get(key);
    if (existing) {
      existing.mrr += row.mrr;
      existing.netSales += row.netSales;
      existing.newOutlets += row.newOutlets;
    } else {
      byBucket.set(key, {
        month: key,
        mrr: row.mrr,
        netSales: row.netSales,
        newOutlets: row.newOutlets,
      });
    }
  }

  let buckets: string[];
  if (dateFrom && dateTo) {
    buckets = generateContinuousBuckets(dateFrom, dateTo, granularity);
  } else {
    const keys = Array.from(byBucket.keys()).sort();
    if (keys.length === 0) return [];
    const spanStart = dateFrom ? dateFrom.slice(0, 7) : keys[0];
    const spanEnd = dateTo ? dateTo.slice(0, 7) : keys[keys.length - 1];
    buckets = generateContinuousBuckets(spanStart, spanEnd, 'month');
    if (buckets.length === 0) {
      buckets = keys;
    }
  }

  return buckets.map((bucket) => {
    const found = byBucket.get(bucket);
    return found
      ? {
          month: bucket,
          mrr: Math.round(found.mrr),
          netSales: Math.round(found.netSales),
          newOutlets: found.newOutlets,
        }
      : { month: bucket, mrr: 0, netSales: 0, newOutlets: 0 };
  });
}

/**
 * Formats X-axis labels concisely: 'YYYY-MM' stays 'YYYY-MM', daily 'YYYY-MM-DD' becomes '01 Dec'.
 */
export function formatTrendAxisTick(bucket: string): string {
  if (isValidIsoDate(bucket)) {
    const monthIdx = Number(bucket.slice(5, 7)) - 1;
    const day = bucket.slice(8, 10);
    return `${day} ${SHORT_MONTHS[monthIdx] ?? ''}`.trim();
  }
  return bucket;
}
