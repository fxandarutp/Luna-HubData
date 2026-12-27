import type { Request } from 'express';
import { createPool } from '../db/index.ts';
import { hydrateMerchantRows, type SqlMerchantRow } from './merchantHelpers.ts';
import { buildWhatsAppFollowUpUrl } from '../utils/renewals.ts';
import { buildCsv } from '../utils/csvExport.ts';
import type {
  RenewalAlertBucket,
  RenewalQueueItem,
  RenewalsResponse,
  RenewalsSummary,
} from '../shared/types.ts';

export const ALLOWED_RENEWAL_BUCKETS = [
  'ALL_ALERTS',
  'OVERDUE',
  'DUE_30',
  'DUE_60',
  'DUE_90',
  'SUSPEND_FU',
  'ALL',
] as const;

export type RenewalBucketFilter = (typeof ALLOWED_RENEWAL_BUCKETS)[number];

export const RENEWALS_PAGE_LIMIT = 10;

export type RenewalSortBy =
  | 'urgency'
  | 'merchantName'
  | 'outletId'
  | 'endDate'
  | 'mrr'
  | 'posStatus'
  | 'salesName';

export interface ParsedRenewalsQuery {
  page: number;
  limit: number;
  bucket: RenewalBucketFilter;
  search: string;
  salesName: string;
  province: string;
  posStatus: string;
  sortBy: RenewalSortBy;
  sortDir: 'asc' | 'desc';
}

const ALLOWED_SORT_BY = new Set<RenewalSortBy>([
  'urgency',
  'merchantName',
  'outletId',
  'endDate',
  'mrr',
  'posStatus',
  'salesName',
]);

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function parseRenewalsQuery(q: Request['query']): ParsedRenewalsQuery {
  const rawPage = Number(q.page);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit = RENEWALS_PAGE_LIMIT;

  const rawBucket = (
    typeof q.bucket === 'string' && q.bucket.trim()
      ? q.bucket
      : typeof q.window === 'string'
        ? q.window
        : 'ALL_ALERTS'
  )
    .trim()
    .toUpperCase();
  const bucket = (ALLOWED_RENEWAL_BUCKETS as readonly string[]).includes(rawBucket)
    ? (rawBucket as RenewalBucketFilter)
    : 'ALL_ALERTS';

  const search = typeof q.search === 'string' ? q.search.trim().toLowerCase() : '';
  const salesName =
    typeof q.salesName === 'string' && q.salesName.trim() && q.salesName.trim() !== 'ALL'
      ? q.salesName.trim()
      : '';
  const province =
    typeof q.province === 'string' && q.province.trim() && q.province.trim() !== 'ALL'
      ? q.province.trim()
      : '';
  const posStatus =
    typeof q.posStatus === 'string' && q.posStatus.trim() && q.posStatus.trim() !== 'ALL'
      ? q.posStatus.trim()
      : '';

  const rawSortBy = typeof q.sortBy === 'string' ? q.sortBy.trim() : 'urgency';
  const sortBy: RenewalSortBy = ALLOWED_SORT_BY.has(rawSortBy as RenewalSortBy)
    ? (rawSortBy as RenewalSortBy)
    : 'urgency';
  const sortDir: 'asc' | 'desc' =
    typeof q.sortDir === 'string' && q.sortDir.trim().toLowerCase() === 'desc' ? 'desc' : 'asc';

  return {
    page,
    limit,
    bucket,
    search,
    salesName,
    province,
    posStatus,
    sortBy,
    sortDir,
  };
}

/**
 * Builds a lean DISTINCT ON CTE classifying each outlet into its renewal bucket.
 * Keeping the CTE narrow avoids 16k+ per-row LATERAL index scans and avoids hauling
 * full merchant payloads through sort buffers.
 */
function buildSlimClassifiedCte(
  filters: ParsedRenewalsQuery,
  today: string,
): { cteSql: string; params: unknown[]; bucketWhereSql: string; orderSql: string } {
  const params: unknown[] = [today];
  const addParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  const conditions: string[] = [];
  if (filters.salesName) {
    conditions.push(`COALESCE(cur_sub.sales_name, '') = ${addParam(filters.salesName)}`);
  }
  if (filters.province) {
    conditions.push(`COALESCE(m.province, '') = ${addParam(filters.province)}`);
  }
  if (filters.posStatus) {
    conditions.push(`COALESCE(cur_sub.pos_status, 'Process') = ${addParam(filters.posStatus)}`);
  }
  if (filters.search) {
    const pattern = `%${escapeLikePattern(filters.search)}%`;
    const p = addParam(pattern);
    conditions.push(`(
      LOWER(COALESCE(m.merchant_id, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(m.outlet_id, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(m.merchant_name, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(m.pic_name, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(m.contact_62, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(m.contact, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(cur_sub.sales_name, '')) LIKE ${p} ESCAPE '\\' OR
      LOWER(COALESCE(m.province, '')) LIKE ${p} ESCAPE '\\'
    )`);
  }

  const baseWhereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const cteSql = `
    WITH cur_sub AS (
      SELECT DISTINCT ON (s.merchant_id)
        s.merchant_id,
        s.pos_status,
        s.sales_name,
        s.mrr,
        s.end_date,
        s.suspend_fu_date,
        s.suspend_note
      FROM subscriptions s
      ORDER BY s.merchant_id, s.is_current DESC, s.period_sequence DESC, s.inv_date DESC NULLS LAST, s.created_at DESC
    ),
    base AS (
      SELECT
        m.id,
        m.outlet_id,
        m.merchant_name,
        COALESCE(cur_sub.pos_status, 'Process') AS pos_status,
        COALESCE(cur_sub.sales_name, '') AS sales_name,
        COALESCE(cur_sub.mrr, 0) AS mrr,
        cur_sub.end_date,
        cur_sub.suspend_fu_date,
        COALESCE(cur_sub.suspend_note, '') AS suspend_note,
        CASE
          WHEN cur_sub.end_date IS NOT NULL
            AND LEFT(TRIM(cur_sub.end_date), 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          THEN (LEFT(TRIM(cur_sub.end_date), 10)::date - $1::date)
          ELSE NULL
        END AS days_to_end,
        CASE
          WHEN cur_sub.suspend_fu_date IS NOT NULL
            AND LEFT(TRIM(cur_sub.suspend_fu_date), 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          THEN (LEFT(TRIM(cur_sub.suspend_fu_date), 10)::date - $1::date)
          ELSE NULL
        END AS days_to_suspend_fu
      FROM merchants m
      LEFT JOIN cur_sub ON cur_sub.merchant_id = m.id
      ${baseWhereSql}
    ),
    classified AS (
      SELECT
        base.id,
        base.outlet_id,
        base.merchant_name,
        base.pos_status,
        base.sales_name,
        base.mrr,
        base.end_date,
        base.suspend_fu_date,
        base.suspend_note,
        base.days_to_end,
        base.days_to_suspend_fu,
        CASE
          WHEN base.pos_status = 'Suspend' THEN 'SUSPEND_FU'
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end < 0 THEN 'OVERDUE'
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end <= 30 THEN 'DUE_30'
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end <= 60 THEN 'DUE_60'
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end <= 90 THEN 'DUE_90'
          ELSE 'HEALTHY'
        END AS bucket,
        CASE
          WHEN base.pos_status = 'Suspend' AND base.days_to_suspend_fu IS NOT NULL AND base.days_to_suspend_fu <= 0 THEN true
          ELSE false
        END AS is_overdue_fu,
        CASE
          WHEN base.pos_status = 'Suspend' AND base.days_to_suspend_fu IS NOT NULL AND base.days_to_suspend_fu <= 0 THEN 1
          WHEN base.pos_status = 'Suspend' THEN 2
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end < 0 THEN 0
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end <= 30 THEN 3
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end <= 60 THEN 4
          WHEN base.days_to_end IS NOT NULL AND base.days_to_end <= 90 THEN 5
          ELSE 6
        END AS urgency_rank,
        CASE
          WHEN base.pos_status = 'Suspend' THEN COALESCE(NULLIF(TRIM(base.suspend_fu_date), ''), '9999-12-31')
          ELSE COALESCE(NULLIF(TRIM(base.end_date), ''), '9999-12-31')
        END AS date_primary
      FROM base
    )
  `;

  let bucketWhereSql = '';
  if (filters.bucket === 'ALL_ALERTS') {
    bucketWhereSql = `WHERE bucket <> 'HEALTHY'`;
  } else if (filters.bucket !== 'ALL') {
    const bp = addParam(filters.bucket);
    bucketWhereSql = `WHERE bucket = ${bp}`;
  }

  const dir = filters.sortDir === 'desc' ? 'DESC' : 'ASC';
  const oppDir = filters.sortDir === 'desc' ? 'ASC' : 'DESC';

  let orderSql: string;
  switch (filters.sortBy) {
    case 'merchantName':
      orderSql = `LOWER(merchant_name) ${dir}, urgency_rank ASC, id ASC`;
      break;
    case 'outletId':
      orderSql = `LOWER(outlet_id) ${dir}, id ASC`;
      break;
    case 'endDate':
      orderSql = `date_primary ${dir}, urgency_rank ASC, mrr DESC, id ASC`;
      break;
    case 'mrr':
      orderSql = `mrr ${dir}, urgency_rank ASC, date_primary ASC, id ASC`;
      break;
    case 'posStatus':
      orderSql = `pos_status ${dir}, urgency_rank ASC, date_primary ASC, id ASC`;
      break;
    case 'salesName':
      orderSql = `LOWER(sales_name) ${dir}, urgency_rank ASC, date_primary ASC, id ASC`;
      break;
    case 'urgency':
    default:
      orderSql = `urgency_rank ${dir}, date_primary ${dir}, mrr ${oppDir}, id ASC`;
      break;
  }

  return { cteSql, params, bucketWhereSql, orderSql };
}

interface SummarySqlRow {
  all_count: string;
  overdue_count: string;
  due30_count: string;
  due60_count: string;
  due90_count: string;
  suspend_count: string;
  overdue_fu_count: string;
  overdue_mrr: string;
  due30_mrr: string;
  due60_mrr: string;
  due90_mrr: string;
  suspend_mrr: string;
}

interface PageKeyRow {
  id: string;
  bucket: RenewalAlertBucket;
  days_to_end: number | null;
  days_to_suspend_fu: number | null;
  is_overdue_fu: boolean;
  urgency_rank: number;
}

interface ExportRow {
  bucket: RenewalAlertBucket;
  merchant_id: string | null;
  outlet_id: string;
  merchant_name: string;
  pos_status: string;
  pic_name: string | null;
  contact_62: string | null;
  contact: string | null;
  sales_name: string;
  province: string | null;
  end_date: string | null;
  days_to_end: number | null;
  suspend_fu_date: string | null;
  days_to_suspend_fu: number | null;
  mrr: number;
  suspend_note: string;
}

/**
 * Fetches a single server-side paginated page of renewal alerts plus aggregate
 * counts and MRR at risk across all buckets in ONE SQL pass over the classified CTE.
 * Hydrates full merchant details, subscriptions, and QRIS MIDs ONLY for the returned page.
 */
export async function fetchRenewalsPageSql(
  q: Request['query'],
  today: string,
): Promise<RenewalsResponse> {
  const pool = createPool();
  const filters = parseRenewalsQuery(q);
  const { cteSql, params, bucketWhereSql, orderSql } = buildSlimClassifiedCte(filters, today);

  const offset = (filters.page - 1) * filters.limit;
  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const combinedRes = await pool.query<{ summary: SummarySqlRow; page_keys: PageKeyRow[] }>(
    `${cteSql},
     summary AS (
       SELECT
         COUNT(*)::text AS all_count,
         COUNT(*) FILTER (WHERE bucket = 'OVERDUE')::text AS overdue_count,
         COUNT(*) FILTER (WHERE bucket = 'DUE_30')::text AS due30_count,
         COUNT(*) FILTER (WHERE bucket = 'DUE_60')::text AS due60_count,
         COUNT(*) FILTER (WHERE bucket = 'DUE_90')::text AS due90_count,
         COUNT(*) FILTER (WHERE bucket = 'SUSPEND_FU')::text AS suspend_count,
         COUNT(*) FILTER (WHERE bucket = 'SUSPEND_FU' AND is_overdue_fu)::text AS overdue_fu_count,
         COALESCE(SUM(mrr) FILTER (WHERE bucket = 'OVERDUE'), 0)::text AS overdue_mrr,
         COALESCE(SUM(mrr) FILTER (WHERE bucket = 'DUE_30'), 0)::text AS due30_mrr,
         COALESCE(SUM(mrr) FILTER (WHERE bucket = 'DUE_60'), 0)::text AS due60_mrr,
         COALESCE(SUM(mrr) FILTER (WHERE bucket = 'DUE_90'), 0)::text AS due90_mrr,
         COALESCE(SUM(mrr) FILTER (WHERE bucket = 'SUSPEND_FU'), 0)::text AS suspend_mrr
       FROM classified
     ),
     page_keys AS (
       SELECT id, bucket, days_to_end, days_to_suspend_fu, is_overdue_fu, urgency_rank
       FROM classified
       ${bucketWhereSql}
       ORDER BY ${orderSql}
       LIMIT ${limitParam} OFFSET ${offsetParam}
     )
     SELECT
       (SELECT row_to_json(summary) FROM summary) AS summary,
       COALESCE((SELECT json_agg(page_keys) FROM page_keys), '[]'::json) AS page_keys`,
    [...params, filters.limit, offset],
  );

  const s = combinedRes.rows[0]?.summary;
  const summary: RenewalsSummary = {
    overdueCount: Number(s?.overdue_count ?? 0),
    due30Count: Number(s?.due30_count ?? 0),
    due60Count: Number(s?.due60_count ?? 0),
    due90Count: Number(s?.due90_count ?? 0),
    suspendCount: Number(s?.suspend_count ?? 0),
    overdueFollowUps: Number(s?.overdue_fu_count ?? 0),
    overdueMrr: Math.round(Number(s?.overdue_mrr ?? 0)),
    due30Mrr: Math.round(Number(s?.due30_mrr ?? 0)),
    due60Mrr: Math.round(Number(s?.due60_mrr ?? 0)),
    due90Mrr: Math.round(Number(s?.due90_mrr ?? 0)),
    suspendMrr: Math.round(Number(s?.suspend_mrr ?? 0)),
    totalAlertCount: 0,
    totalMrrAtRisk: 0,
  };
  summary.totalAlertCount =
    summary.overdueCount +
    summary.due30Count +
    summary.due60Count +
    summary.due90Count +
    summary.suspendCount;
  summary.totalMrrAtRisk =
    summary.overdueMrr +
    summary.due30Mrr +
    summary.due60Mrr +
    summary.due90Mrr +
    summary.suspendMrr;

  const allCount = Number(s?.all_count ?? 0);
  let totalCount: number;
  switch (filters.bucket) {
    case 'ALL':
      totalCount = allCount;
      break;
    case 'OVERDUE':
      totalCount = summary.overdueCount;
      break;
    case 'DUE_30':
      totalCount = summary.due30Count;
      break;
    case 'DUE_60':
      totalCount = summary.due60Count;
      break;
    case 'DUE_90':
      totalCount = summary.due90Count;
      break;
    case 'SUSPEND_FU':
      totalCount = summary.suspendCount;
      break;
    case 'ALL_ALERTS':
    default:
      totalCount = summary.totalAlertCount;
      break;
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / filters.limit));
  let resolvedPage = Math.min(filters.page, totalPages);
  let pageKeys: PageKeyRow[] = combinedRes.rows[0]?.page_keys ?? [];

  // Clamp out-of-range page requests (e.g. after deletions or filter changes)
  if (totalCount > 0 && filters.page > totalPages) {
    const clampedOffset = (resolvedPage - 1) * filters.limit;
    const clampedRes = await pool.query<PageKeyRow>(
      `${cteSql}
       SELECT id, bucket, days_to_end, days_to_suspend_fu, is_overdue_fu, urgency_rank
       FROM classified
       ${bucketWhereSql}
       ORDER BY ${orderSql}
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      [...params, filters.limit, clampedOffset],
    );
    pageKeys = clampedRes.rows;
  } else if (totalCount === 0) {
    resolvedPage = 1;
    pageKeys = [];
  }

  if (pageKeys.length === 0) {
    return {
      today,
      page: resolvedPage,
      limit: filters.limit,
      totalCount,
      totalPages,
      summary,
      items: [],
    };
  }

  const pageIds = pageKeys.map((k) => k.id);
  const merchantRes = await pool.query<SqlMerchantRow>(
    `SELECT
       id, merchant_id, outlet_id, merchant_name, type_of_business,
       province, city, address, latitude, longitude, ktp_status,
       pic_name, birth_date, contact, contact_62, email,
       join_date, last_login, created_at, updated_at
     FROM merchants
     WHERE id = ANY($1::uuid[])`,
    [pageIds],
  );

  const hydratedMerchants = await hydrateMerchantRows(merchantRes.rows);
  const merchantById = new Map(hydratedMerchants.map((m) => [m.id, m]));

  // Iterate pageKeys in exact SQL sort order
  const items: RenewalQueueItem[] = [];
  for (const key of pageKeys) {
    const merchant = merchantById.get(key.id);
    if (!merchant) continue;
    const daysToEnd = key.days_to_end === null ? null : Number(key.days_to_end);
    const daysToSuspendFu =
      key.days_to_suspend_fu === null ? null : Number(key.days_to_suspend_fu);
    const whatsappUrl = buildWhatsAppFollowUpUrl(
      {
        contact62: merchant.contact62,
        contact: merchant.contact,
        merchantName: merchant.merchantName,
        outletId: merchant.outletId,
        picName: merchant.picName,
        endDate: merchant.subscription?.endDate ?? null,
        suspendNote: merchant.subscription?.suspendNote ?? null,
        daysToEnd,
        daysToSuspendFu,
      },
      key.bucket,
    );
    items.push({
      merchant,
      bucket: key.bucket,
      daysToEnd,
      daysToSuspendFu,
      isOverdueFu: Boolean(key.is_overdue_fu),
      urgencyRank: Number(key.urgency_rank),
      whatsappUrl,
    });
  }

  return {
    today,
    page: resolvedPage,
    limit: filters.limit,
    totalCount,
    totalPages,
    summary,
    items,
  };
}

/**
 * Exports ALL filtered renewal records (ignoring pagination) as a flat CSV
 * with formula-injection escaping and UTF-8 BOM — skips full merchant hydration
 * so exporting thousands of rows stays fast and memory-light.
 */
export async function buildRenewalsExportCsvSql(
  q: Request['query'],
  today: string,
): Promise<{ csv: string; rowCount: number }> {
  const pool = createPool();
  const filters = parseRenewalsQuery(q);
  const { cteSql, params, bucketWhereSql, orderSql } = buildSlimClassifiedCte(filters, today);

  const res = await pool.query<ExportRow>(
    `${cteSql}
     SELECT
       c.bucket, m.merchant_id, c.outlet_id, c.merchant_name, c.pos_status,
       m.pic_name, m.contact_62, m.contact, c.sales_name, m.province,
       c.end_date, c.days_to_end, c.suspend_fu_date, c.days_to_suspend_fu,
       c.mrr, c.suspend_note
     FROM classified c
     INNER JOIN merchants m ON m.id = c.id
     ${bucketWhereSql.replace(/\bbucket\b/g, 'c.bucket')}
     ORDER BY ${orderSql.replace(/\b(merchant_name|outlet_id|pos_status|sales_name|mrr|urgency_rank|date_primary|id)\b/g, 'c.$1')}`,
    params,
  );

  const headers = [
    'Alert Bucket',
    'Merchant ID',
    'Outlet ID',
    'Merchant Name',
    'POS Status',
    'PIC Name',
    'Contact (628)',
    'Sales Name',
    'Province',
    'End Date',
    'Days to End',
    'Suspend FU Date',
    'Days to FU',
    'MRR',
    'Suspend Note',
    'WhatsApp Link',
  ];

  const rows = res.rows.map((r) => {
    const waUrl = buildWhatsAppFollowUpUrl(
      {
        contact62: r.contact_62 ?? '',
        contact: r.contact ?? '',
        merchantName: r.merchant_name,
        outletId: r.outlet_id,
        picName: r.pic_name ?? '',
        endDate: r.end_date,
        suspendNote: r.suspend_note,
        daysToEnd: r.days_to_end === null ? null : Number(r.days_to_end),
        daysToSuspendFu: r.days_to_suspend_fu === null ? null : Number(r.days_to_suspend_fu),
      },
      r.bucket,
    );
    return [
      r.bucket,
      r.merchant_id ?? '',
      r.outlet_id,
      r.merchant_name,
      r.pos_status,
      r.pic_name ?? '',
      r.contact_62 || r.contact || '',
      r.sales_name,
      r.province ?? '',
      r.end_date ?? '',
      r.days_to_end ?? '',
      r.suspend_fu_date ?? '',
      r.days_to_suspend_fu ?? '',
      Number(r.mrr ?? 0),
      r.suspend_note,
      waUrl ?? '',
    ];
  });

  return {
    csv: buildCsv(headers, rows),
    rowCount: res.rows.length,
  };
}
