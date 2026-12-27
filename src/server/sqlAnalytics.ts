import type { Request } from 'express';
import { createPool } from '../db/index.ts';
import {
  normalizeDateRangeBounds,
  resolveTrendGranularity,
  zeroFillTrendSeries,
} from '../utils/trendSeries.ts';
import type {
  DashboardData,
  ProvinceCoverageEntry,
  RegionalMapPoint,
} from '../shared/types.ts';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

interface ParsedAnalyticsFilters {
  dateFrom: string;
  dateTo: string;
  province: string;
  typeOfBusiness: string;
  salesName: string;
  leadSource: string;
  posStatus: string;
  pjpProvider: string;
  merchantIdFilter: string;
  search: string;
}

function parseAnalyticsFilters(q: Request['query']): ParsedAnalyticsFilters {
  const rawFrom = typeof q.dateFrom === 'string' ? q.dateFrom.trim() : '';
  const rawTo = typeof q.dateTo === 'string' ? q.dateTo.trim() : '';
  const { dateFrom, dateTo } = normalizeDateRangeBounds(rawFrom, rawTo);
  return {
    dateFrom,
    dateTo,
    province: typeof q.province === 'string' && q.province && q.province !== 'ALL' ? q.province : '',
    typeOfBusiness:
      typeof q.typeOfBusiness === 'string' && q.typeOfBusiness && q.typeOfBusiness !== 'ALL'
        ? q.typeOfBusiness
        : '',
    salesName: typeof q.salesName === 'string' && q.salesName && q.salesName !== 'ALL' ? q.salesName : '',
    leadSource: typeof q.leadSource === 'string' && q.leadSource && q.leadSource !== 'ALL' ? q.leadSource : '',
    posStatus: typeof q.posStatus === 'string' && q.posStatus && q.posStatus !== 'ALL' ? q.posStatus : '',
    pjpProvider:
      typeof q.pjpProvider === 'string' && q.pjpProvider && q.pjpProvider !== 'ALL' ? q.pjpProvider : '',
    merchantIdFilter:
      typeof q.merchantId === 'string' && q.merchantId.trim() ? q.merchantId.trim().toLowerCase() : '',
    search: typeof q.search === 'string' ? q.search.trim().toLowerCase() : '',
  };
}

interface FilterSqlParts {
  whereSql: string;
  params: unknown[];
  filters: ParsedAnalyticsFilters;
}

function buildFilteredWhereSql(q: Request['query']): FilterSqlParts {
  const filters = parseAnalyticsFilters(q);
  const {
    dateFrom,
    dateTo,
    province,
    typeOfBusiness,
    salesName,
    leadSource,
    posStatus,
    pjpProvider,
    merchantIdFilter,
    search,
  } = filters;

  const conditions: string[] = [];
  const params: unknown[] = [];
  const addParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  const refDateExpr = `COALESCE(NULLIF(cur_sub.inv_date, ''), NULLIF(m.join_date, ''), '')`;
  if (dateFrom) {
    const p = addParam(dateFrom);
    conditions.push(`(${refDateExpr} <> '' AND ${refDateExpr} >= ${p})`);
  }
  if (dateTo) {
    const p = addParam(dateTo);
    conditions.push(`(${refDateExpr} <> '' AND ${refDateExpr} <= ${p})`);
  }
  if (province) {
    conditions.push(`m.province = ${addParam(province)}`);
  }
  if (typeOfBusiness) {
    conditions.push(`m.type_of_business = ${addParam(typeOfBusiness)}`);
  }
  if (salesName) {
    conditions.push(`COALESCE(cur_sub.sales_name, '') = ${addParam(salesName)}`);
  }
  if (leadSource) {
    conditions.push(`COALESCE(cur_sub.lead_source, '') = ${addParam(leadSource)}`);
  }
  if (posStatus) {
    conditions.push(`COALESCE(cur_sub.pos_status, '') = ${addParam(posStatus)}`);
  }
  if (pjpProvider) {
    const p = addParam(pjpProvider);
    conditions.push(
      `EXISTS (SELECT 1 FROM merchant_qris_mids q WHERE q.merchant_id = m.id AND q.pjp_provider = ${p})`,
    );
  }
  if (merchantIdFilter) {
    conditions.push(`LOWER(TRIM(COALESCE(m.merchant_id, ''))) = ${addParam(merchantIdFilter)}`);
  }
  if (search) {
    const p = addParam(`%${escapeLikePattern(search)}%`);
    conditions.push(`(
      COALESCE(m.merchant_id, '') ILIKE ${p} ESCAPE '\\'
      OR m.outlet_id ILIKE ${p} ESCAPE '\\'
      OR m.merchant_name ILIKE ${p} ESCAPE '\\'
      OR COALESCE(m.contact, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(m.contact_62, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(m.email, '') ILIKE ${p} ESCAPE '\\'
      OR COALESCE(cur_sub.sales_name, '') ILIKE ${p} ESCAPE '\\'
      OR EXISTS (
        SELECT 1 FROM merchant_qris_mids q
        WHERE q.merchant_id = m.id
          AND (
            q.pjp_provider ILIKE ${p} ESCAPE '\\'
            OR q.mid ILIKE ${p} ESCAPE '\\'
            OR COALESCE(q.nmid, '') ILIKE ${p} ESCAPE '\\'
          )
      )
    )`);
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
    filters,
  };
}

/**
 * Builds parameterized SQL predicates for subscription-level joins (KPIs & Trend)
 * so historical rows outside the selected date range or dropdown filters never leak in.
 */
function buildSubPredicateSql(
  alias: string,
  merchantJoinDateExpr: string,
  filters: ParsedAnalyticsFilters,
  params: unknown[],
): string {
  const addParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };
  const subDateExpr = `COALESCE(NULLIF(${alias}.inv_date, ''), NULLIF(${merchantJoinDateExpr}, ''), '')`;
  const parts: string[] = [];
  if (filters.dateFrom) {
    const p = addParam(filters.dateFrom);
    parts.push(`${subDateExpr} <> '' AND ${subDateExpr} >= ${p}`);
  }
  if (filters.dateTo) {
    const p = addParam(filters.dateTo);
    parts.push(`${subDateExpr} <> '' AND ${subDateExpr} <= ${p}`);
  }
  if (filters.salesName) {
    parts.push(`COALESCE(${alias}.sales_name, '') = ${addParam(filters.salesName)}`);
  }
  if (filters.leadSource) {
    parts.push(`COALESCE(${alias}.lead_source, '') = ${addParam(filters.leadSource)}`);
  }
  if (filters.posStatus) {
    parts.push(`COALESCE(${alias}.pos_status, '') = ${addParam(filters.posStatus)}`);
  }
  return parts.length > 0 ? `AND ${parts.join(' AND ')}` : '';
}

const FILTERED_MERCHANTS_CTE = (whereSql: string) => `
  WITH filtered AS (
    SELECT
      m.id,
      m.merchant_id,
      m.outlet_id,
      m.merchant_name,
      COALESCE(NULLIF(TRIM(m.province), ''), 'Unspecified') AS province_key,
      m.city,
      m.address,
      m.latitude,
      m.longitude,
      m.join_date,
      m.created_at,
      cur_sub.inv_date AS cur_inv_date,
      cur_sub.pos_status AS cur_pos_status,
      COALESCE(cur_sub.renewal, false) AS cur_renewal,
      COALESCE(cur_sub.mrr, 0) AS cur_mrr,
      COALESCE(cur_sub.net_sales, 0) AS cur_net_sales
    FROM merchants m
    LEFT JOIN LATERAL (
      SELECT s.inv_date, s.pos_status, s.sales_name, s.lead_source, s.renewal, s.mrr, s.net_sales
      FROM subscriptions s
      WHERE s.merchant_id = m.id
      ORDER BY s.is_current DESC, s.period_sequence DESC, s.inv_date DESC NULLS LAST, s.created_at DESC
      LIMIT 1
    ) cur_sub ON true
    ${whereSql}
  )
`;

async function fetchRegionalPointsSql(
  cte: string,
  params: unknown[],
): Promise<RegionalMapPoint[]> {
  const pool = createPool();
  const pointsRes = await pool.query<{
    id: string;
    merchant_id: string | null;
    outlet_id: string;
    merchant_name: string;
    province: string;
    city: string | null;
    address: string | null;
    latitude: number;
    longitude: number;
    pos_status: string | null;
    primary_pjp: string | null;
    primary_mid: string | null;
    mrr: number;
  }>(
    `${cte}
     SELECT
       f.id,
       f.merchant_id,
       f.outlet_id,
       f.merchant_name,
       f.province_key AS province,
       f.city,
       f.address,
       f.latitude,
       f.longitude,
       COALESCE(f.cur_pos_status, 'Process') AS pos_status,
       COALESCE(pm.pjp_provider, '') AS primary_pjp,
       COALESCE(pm.mid, '') AS primary_mid,
       CASE WHEN f.cur_pos_status = 'Active' THEN ROUND(f.cur_mrr) ELSE 0 END AS mrr
     FROM filtered f
     LEFT JOIN LATERAL (
       SELECT q.pjp_provider, q.mid
       FROM merchant_qris_mids q
       WHERE q.merchant_id = f.id
       ORDER BY q.is_primary DESC, q.updated_at DESC
       LIMIT 1
     ) pm ON true
     WHERE f.latitude IS NOT NULL AND f.longitude IS NOT NULL
       AND f.latitude BETWEEN -90 AND 90
       AND f.longitude BETWEEN -180 AND 180`,
    params,
  );
  return pointsRes.rows.map((r) => ({
    id: r.id,
    merchantId: (r.merchant_id ?? '').trim(),
    outletId: r.outlet_id,
    merchantName: r.merchant_name,
    province: r.province,
    city: r.city ?? null,
    address: r.address ?? null,
    latitude: r.latitude,
    longitude: r.longitude,
    posStatus: r.pos_status ?? 'Process',
    primaryPjp: r.primary_pjp ?? '',
    primaryMid: r.primary_mid ?? '',
    mrr: Number(r.mrr ?? 0),
  }));
}

/**
 * Pure SQL aggregation for /api/dashboard/regional.
 * Derives totals from the province breakdown (avoiding an extra full-table scan)
 * and only fetches individual GPS coordinates when mappedCount > 0.
 */
export async function fetchRegionalMapSql(q: Request['query']): Promise<DashboardData['regionalMap']> {
  const pool = createPool();
  const { whereSql, params } = buildFilteredWhereSql(q);
  const cte = FILTERED_MERCHANTS_CTE(whereSql);

  const provRes = await pool.query<{
    province: string;
    outlet_count: string;
    active_mrr: string;
    mapped_count: string;
  }>(
    `${cte}
     SELECT
       province_key AS province,
       COUNT(*)::text AS outlet_count,
       ROUND(COALESCE(SUM(CASE WHEN cur_pos_status = 'Active' THEN cur_mrr ELSE 0 END), 0))::text AS active_mrr,
       COUNT(*) FILTER (
         WHERE latitude IS NOT NULL AND longitude IS NOT NULL
           AND latitude BETWEEN -90 AND 90
           AND longitude BETWEEN -180 AND 180
       )::text AS mapped_count
     FROM filtered
     GROUP BY province_key
     ORDER BY COUNT(*) DESC,
              ROUND(COALESCE(SUM(CASE WHEN cur_pos_status = 'Active' THEN cur_mrr ELSE 0 END), 0)) DESC,
              province_key ASC`,
    params,
  );

  let totalOutlets = 0;
  let mappedCount = 0;
  const provinces: ProvinceCoverageEntry[] = provRes.rows.map((r) => {
    const oc = Number(r.outlet_count);
    const mc = Number(r.mapped_count);
    totalOutlets += oc;
    mappedCount += mc;
    return {
      province: r.province,
      outletCount: oc,
      activeMrr: Number(r.active_mrr),
      mappedCount: mc,
    };
  });

  const points = mappedCount > 0 ? await fetchRegionalPointsSql(cte, params) : [];

  return {
    totalOutlets,
    mappedCount,
    unmappedCount: Math.max(0, totalOutlets - mappedCount),
    points,
    provinces,
  };
}

/**
 * Pure SQL aggregation for /api/dashboard.
 * Strictly applies ALL active global filters (dateFrom, dateTo, province, business type,
 * sales name, lead source, POS status, PJP provider) across KPIs, monthly/daily trend,
 * POS status distribution, QRIS funnel by PJP, and regional map.
 */
export async function fetchDashboardDataSql(q: Request['query']): Promise<DashboardData> {
  const pool = createPool();
  const { whereSql, params: baseParams, filters } = buildFilteredWhereSql(q);
  const cte = FILTERED_MERCHANTS_CTE(whereSql);

  // Clone base params per query so extra predicates never collide across parallel calls
  const kpiParams = [...baseParams];
  const kpiSubFilter = buildSubPredicateSql('s2', 'f.join_date', filters, kpiParams);
  const kpiRenewFilter = buildSubPredicateSql('sx', 'f.join_date', filters, kpiParams);
  const kpiPjpClause = filters.pjpProvider
    ? `AND q.pjp_provider = $${kpiParams.push(filters.pjpProvider)}`
    : '';

  const trendParams = [...baseParams];
  const granularity = resolveTrendGranularity(filters.dateFrom, filters.dateTo);
  const bucketLen = granularity === 'day' ? 10 : 7;
  const outletDateExpr = `COALESCE(NULLIF(f.join_date, ''), NULLIF(f.cur_inv_date, ''), '')`;
  const newOutletRangeClauses: string[] = [`${outletDateExpr} <> ''`];
  if (filters.dateFrom) {
    newOutletRangeClauses.push(`${outletDateExpr} >= $${trendParams.push(filters.dateFrom)}`);
  }
  if (filters.dateTo) {
    newOutletRangeClauses.push(`${outletDateExpr} <= $${trendParams.push(filters.dateTo)}`);
  }
  const newOutletWhereSql = `WHERE ${newOutletRangeClauses.join(' AND ')}`;
  const trendSubFilter = buildSubPredicateSql('s', 'f.join_date', filters, trendParams);

  const pjpParams = [...baseParams];
  const pjpJoinFilter = filters.pjpProvider
    ? `WHERE q.pjp_provider = $${pjpParams.push(filters.pjpProvider)}`
    : '';

  const [kpiRes, trendRes, pjpRes, regionalMap] = await Promise.all([
    pool.query<{
      total_outlet: string;
      unique_merchants: string;
      active_mrr: string;
      total_net_sales: string;
      paid_extend: string;
      active_count: string;
      process_count: string;
      trial_count: string;
      suspend_count: string;
      qris_total_outlet: string;
      qris_onboarding: string;
    }>(
      `${cte}
       SELECT
         COUNT(*)::text AS total_outlet,
         COUNT(DISTINCT CASE
           WHEN TRIM(COALESCE(f.merchant_id, '')) <> '' THEN 'm:' || LOWER(TRIM(f.merchant_id))
           ELSE 'o:' || LOWER(TRIM(f.outlet_id))
         END)::text AS unique_merchants,
         ROUND(COALESCE(SUM(CASE WHEN f.cur_pos_status = 'Active' THEN f.cur_mrr ELSE 0 END), 0))::text AS active_mrr,
         ROUND(COALESCE(SUM(COALESCE(agg.sum_net, 0)), 0))::text AS total_net_sales,
         COUNT(*) FILTER (
           WHERE f.cur_renewal = true
              OR EXISTS (
                SELECT 1 FROM subscriptions sx
                WHERE sx.merchant_id = f.id
                  AND sx.transaction_type = 'RENEWAL'
                  ${kpiRenewFilter}
              )
         )::text AS paid_extend,
         COUNT(*) FILTER (WHERE f.cur_pos_status = 'Active')::text AS active_count,
         COUNT(*) FILTER (WHERE f.cur_pos_status = 'Process')::text AS process_count,
         COUNT(*) FILTER (WHERE f.cur_pos_status = 'Trial')::text AS trial_count,
         COUNT(*) FILTER (WHERE f.cur_pos_status = 'Suspend')::text AS suspend_count,
         COUNT(*) FILTER (
           WHERE EXISTS (
             SELECT 1 FROM merchant_qris_mids q
             WHERE q.merchant_id = f.id ${kpiPjpClause}
           )
         )::text AS qris_total_outlet,
         COUNT(*) FILTER (
           WHERE EXISTS (
             SELECT 1 FROM merchant_qris_mids q
             WHERE q.merchant_id = f.id
               AND q.qris_status IN ('On-boarding', 'Process')
               ${kpiPjpClause}
           )
         )::text AS qris_onboarding
       FROM filtered f
       LEFT JOIN LATERAL (
         SELECT COALESCE(SUM(s2.net_sales), 0) AS sum_net
         FROM subscriptions s2
         WHERE s2.merchant_id = f.id
           ${kpiSubFilter}
       ) agg ON true`,
      kpiParams,
    ),
    pool.query<{ month: string; mrr: string; net_sales: string; new_outlets: string }>(
      `${cte},
       new_outlets AS (
         SELECT
           SUBSTRING(${outletDateExpr} FROM 1 FOR ${bucketLen}) AS month,
           COUNT(*)::numeric AS new_outlets
         FROM filtered f
         ${newOutletWhereSql}
         GROUP BY 1
       ),
       sub_metrics AS (
         SELECT
           SUBSTRING(COALESCE(NULLIF(s.inv_date, ''), NULLIF(f.join_date, ''), TO_CHAR(f.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')) FROM 1 FOR ${bucketLen}) AS month,
           COALESCE(SUM(CASE WHEN s.is_current = true AND s.pos_status = 'Active' THEN s.mrr ELSE 0 END), 0)::numeric AS mrr,
           COALESCE(SUM(s.net_sales), 0)::numeric AS net_sales
         FROM filtered f
         INNER JOIN subscriptions s ON s.merchant_id = f.id
         WHERE 1=1 ${trendSubFilter}
         GROUP BY 1
       ),
       months AS (
         SELECT month FROM new_outlets
         UNION
         SELECT month FROM sub_metrics
       )
       SELECT
         mo.month,
         ROUND(COALESCE(sm.mrr, 0))::text AS mrr,
         ROUND(COALESCE(sm.net_sales, 0))::text AS net_sales,
         COALESCE(no.new_outlets, 0)::text AS new_outlets
       FROM months mo
       LEFT JOIN sub_metrics sm ON sm.month = mo.month
       LEFT JOIN new_outlets no ON no.month = mo.month
       WHERE mo.month <> ''
       ORDER BY mo.month ASC`,
      trendParams,
    ),
    pool.query<{
      pjp: string;
      onboarding: string;
      process: string;
      testing: string;
      active: string;
      rejected: string;
    }>(
      `${cte}
       SELECT
         COALESCE(NULLIF(q.pjp_provider, ''), 'OTHER') AS pjp,
         COUNT(*) FILTER (WHERE q.qris_status = 'On-boarding')::text AS onboarding,
         COUNT(*) FILTER (WHERE q.qris_status = 'Process')::text AS process,
         COUNT(*) FILTER (WHERE q.qris_status = 'Testing')::text AS testing,
         COUNT(*) FILTER (WHERE q.qris_status = 'Active')::text AS active,
         COUNT(*) FILTER (WHERE q.qris_status = 'Rejected')::text AS rejected
       FROM filtered f
       INNER JOIN merchant_qris_mids q ON q.merchant_id = f.id
       ${pjpJoinFilter}
       GROUP BY 1
       ORDER BY 1 ASC`,
      pjpParams,
    ),
    fetchRegionalMapSql(q),
  ]);

  const k = kpiRes.rows[0];
  const totalOutlet = Number(k?.total_outlet ?? 0);
  const paidExtend = Number(k?.paid_extend ?? 0);
  const activeCount = Number(k?.active_count ?? 0);
  const processCount = Number(k?.process_count ?? 0);
  const trialCount = Number(k?.trial_count ?? 0);
  const suspendCount = Number(k?.suspend_count ?? 0);

  const rawTrend = trendRes.rows.map((r) => ({
    month: r.month,
    mrr: Number(r.mrr),
    netSales: Number(r.net_sales),
    newOutlets: Number(r.new_outlets),
  }));

  return {
    kpis: {
      mrr: Number(k?.active_mrr ?? 0),
      totalNetSales: Number(k?.total_net_sales ?? 0),
      totalOutlet,
      uniqueMerchants: Number(k?.unique_merchants ?? 0),
      newOutlet: Math.max(0, totalOutlet - paidExtend),
      paidExtend,
      process: processCount,
      suspend: suspendCount,
      qrisTotalOutlet: Number(k?.qris_total_outlet ?? 0),
      qrisOnboarding: Number(k?.qris_onboarding ?? 0),
    },
    monthlyTrend: zeroFillTrendSeries(rawTrend, filters.dateFrom, filters.dateTo),
    posStatusBreakdown: [
      { name: 'Active', value: activeCount, color: '#6D28D9' },
      { name: 'Process', value: processCount, color: '#8B5CF6' },
      { name: 'Trial', value: trialCount, color: '#C4B5FD' },
      { name: 'Suspend', value: suspendCount, color: '#E11D48' },
    ].filter((item) => item.value > 0),
    qrisFunnelByPjp: pjpRes.rows.map((r) => ({
      pjp: r.pjp,
      onboarding: Number(r.onboarding),
      process: Number(r.process),
      testing: Number(r.testing),
      active: Number(r.active),
      rejected: Number(r.rejected),
    })),
    regionalMap,
  };
}
