import type { Request } from 'express';
import { desc, eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../db/index.ts';
import { createSingleFlightTtlCache } from '../utils/ttlCache.ts';
import { invalidateCacheScope, type CacheScope } from './apiCache.ts';
import {
  merchantQrisMids,
  merchants,
  subscriptions,
} from '../db/schema.ts';
import {
  computeSubscriptionSummary,
  formatContact62,
  summarizeMids,
} from '../utils/formatters.ts';
import type {
  MerchantWithDetails,
  QrisMidRecord,
  SiblingOutletSummary,
  SubscriptionRecord,
  SubscriptionTransactionType,
} from '../shared/types.ts';

const MERCHANT_DATA_CACHE_TTL_MS = 30_000;

/**
 * Loads all merchants joined with full subscription history and QRIS MIDs (uncached).
 */
async function loadAllMerchantsWithDetailsUncached(): Promise<{
  merchantsList: MerchantWithDetails[];
  allMids: QrisMidRecord[];
}> {
  const [merchantRows, subRows, midRows] = await Promise.all([
    db.select().from(merchants).orderBy(desc(merchants.createdAt)),
    db
      .select()
      .from(subscriptions)
      .orderBy(
        desc(subscriptions.periodSequence),
        desc(subscriptions.invDate),
        desc(subscriptions.createdAt),
      ),
    db
      .select()
      .from(merchantQrisMids)
      .orderBy(desc(merchantQrisMids.isPrimary), desc(merchantQrisMids.updatedAt)),
  ]);

  const subsByMerchant = new Map<string, SubscriptionRecord[]>();
  for (const s of subRows) {
    const record: SubscriptionRecord = {
      id: s.id,
      merchantId: s.merchantId,
      transactionType:
        s.transactionType === 'RENEWAL' ? 'RENEWAL' : 'NEW_SUBSCRIPTION',
      periodSequence: s.periodSequence,
      isCurrent: s.isCurrent,
      invDate: s.invDate,
      endDate: s.endDate,
      lifetime: s.lifetime,
      durasi: s.durasi,
      renewal: s.renewal,
      merchantOnboard: s.merchantOnboard,
      posStatus: s.posStatus,
      salesName: s.salesName ?? '',
      leadSource: s.leadSource ?? '',
      salesRevenue: s.salesRevenue,
      referralDevice: s.referralDevice,
      netSales: s.netSales,
      mrr: s.mrr,
      suspendFuDate: s.suspendFuDate,
      merchantSuspendNote: s.merchantSuspendNote ?? '',
      suspendNote: s.suspendNote ?? '',
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
    const existing = subsByMerchant.get(s.merchantId) ?? [];
    existing.push(record);
    subsByMerchant.set(s.merchantId, existing);
  }

  const parentCodeByUuid = new Map<string, string>();
  const merchantIdCounts = new Map<string, number>();
  for (const row of merchantRows) {
    const code = (row.merchantId ?? '').trim();
    parentCodeByUuid.set(row.id, code);
    if (code) {
      const key = code.toLowerCase();
      merchantIdCounts.set(key, (merchantIdCounts.get(key) ?? 0) + 1);
    }
  }

  const midsByMerchant = new Map<string, QrisMidRecord[]>();
  const allMids: QrisMidRecord[] = midRows.map((m) => ({
    id: m.id,
    merchantId: m.merchantId,
    parentMerchantId: parentCodeByUuid.get(m.merchantId) ?? '',
    outletId: m.outletId,
    pjpProvider: m.pjpProvider,
    mid: m.mid,
    nmid: m.nmid ?? '',
    qrisType: m.qrisType,
    subDate: m.subDate,
    qrisStatus: m.qrisStatus,
    usageStatus: m.usageStatus,
    supportName: m.supportName ?? '',
    supportStatus: m.supportStatus,
    supportReason: m.supportReason ?? '',
    isPrimary: m.isPrimary,
    updatedAt: m.updatedAt.toISOString(),
  }));

  for (const m of allMids) {
    const existing = midsByMerchant.get(m.merchantId) ?? [];
    existing.push(m);
    midsByMerchant.set(m.merchantId, existing);
  }

  // Duplicate detection maps (outlet_id is unique; merchant_id is intentionally non-unique!)
  const outletCounts = new Map<string, number>();
  const contactCounts = new Map<string, number>();
  const emailCounts = new Map<string, number>();
  for (const row of merchantRows) {
    const o = row.outletId.trim().toLowerCase();
    if (o) outletCounts.set(o, (outletCounts.get(o) ?? 0) + 1);
    const c = (row.contact62 || formatContact62(row.contact)).trim();
    if (c) contactCounts.set(c, (contactCounts.get(c) ?? 0) + 1);
    const e = (row.email || '').trim().toLowerCase();
    if (e) emailCounts.set(e, (emailCounts.get(e) ?? 0) + 1);
  }

  const merchantsList: MerchantWithDetails[] = merchantRows.map((row) => {
    const history = (subsByMerchant.get(row.id) ?? []).sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      if (a.periodSequence !== b.periodSequence) return b.periodSequence - a.periodSequence;
      return (b.invDate || '').localeCompare(a.invDate || '');
    });
    const subSummary = computeSubscriptionSummary(history);
    const mids = midsByMerchant.get(row.id) ?? [];
    const summary = summarizeMids(mids);
    const cKey = (row.contact62 || formatContact62(row.contact)).trim();
    const eKey = (row.email || '').trim().toLowerCase();
    const parentCode = (row.merchantId ?? '').trim();
    const outletGroupCount = parentCode
      ? (merchantIdCounts.get(parentCode.toLowerCase()) ?? 1)
      : 1;

    return {
      id: row.id,
      merchantId: parentCode,
      outletId: row.outletId,
      merchantName: row.merchantName,
      merchantOutletCount: outletGroupCount,
      typeOfBusiness: row.typeOfBusiness ?? '',
      province: row.province ?? '',
      city: row.city ?? null,
      address: row.address ?? null,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      ktpStatus: row.ktpStatus ?? 'Verified',
      picName: row.picName ?? '',
      birthDate: row.birthDate,
      contact: row.contact ?? '',
      contact62: row.contact62 ?? '',
      email: row.email ?? '',
      joinDate: row.joinDate,
      lastLogin: row.lastLogin,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      subscription: subSummary.current,
      subscriptions: history,
      totalLifetime: subSummary.totalLifetime,
      totalNetSales: subSummary.totalNetSales,
      qrisMids: mids,
      primaryPjp: summary.primaryPjp,
      primaryMid: summary.primaryMid,
      extraMidCount: summary.extraCount,
      duplicates: {
        outletId: (outletCounts.get(row.outletId.trim().toLowerCase()) ?? 0) > 1,
        contact: Boolean(cKey && (contactCounts.get(cKey) ?? 0) > 1),
        email: Boolean(eKey && (emailCounts.get(eKey) ?? 0) > 1),
        mid: false,
      },
    };
  });

  return { merchantsList, allMids };
}

const merchantDataCache = createSingleFlightTtlCache(
  loadAllMerchantsWithDetailsUncached,
  { ttlMs: MERCHANT_DATA_CACHE_TTL_MS },
);

/**
 * Returns the cached merchant + subscription + QRIS MID dataset (30s TTL, single-flight).
 * Call invalidateMerchantDataCache() after any mutation to merchants, subscriptions, or MIDs.
 */
export function fetchAllMerchantsWithDetails(): Promise<{
  merchantsList: MerchantWithDetails[];
  allMids: QrisMidRecord[];
}> {
  return merchantDataCache.get();
}

export function invalidateMerchantDataCache(scope: CacheScope = 'all'): void {
  if (scope !== 'references') {
    merchantDataCache.invalidate();
  }
  invalidateCacheScope(scope);
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export interface SqlMerchantRow {
  id: string;
  merchant_id: string | null;
  outlet_id: string;
  merchant_name: string;
  type_of_business: string | null;
  province: string | null;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  ktp_status: string | null;
  pic_name: string | null;
  birth_date: string | null;
  contact: string | null;
  contact_62: string | null;
  email: string | null;
  join_date: string | null;
  last_login: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Server-side parameterized SQL filtering, sorting, counting, and pagination for /api/merchants.
 * Hydrates subscriptions, QRIS MIDs, and duplicate/group counts strictly for the returned page.
 */
export async function fetchMerchantsPageSql(q: Request['query']): Promise<{
  items: MerchantWithDetails[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pool = createPool();

  const dateFrom = typeof q.dateFrom === 'string' && q.dateFrom ? q.dateFrom : '';
  const dateTo = typeof q.dateTo === 'string' && q.dateTo ? q.dateTo : '';
  const province = typeof q.province === 'string' && q.province && q.province !== 'ALL' ? q.province : '';
  const typeOfBusiness =
    typeof q.typeOfBusiness === 'string' && q.typeOfBusiness && q.typeOfBusiness !== 'ALL'
      ? q.typeOfBusiness
      : '';
  const salesName = typeof q.salesName === 'string' && q.salesName && q.salesName !== 'ALL' ? q.salesName : '';
  const leadSource = typeof q.leadSource === 'string' && q.leadSource && q.leadSource !== 'ALL' ? q.leadSource : '';
  const posStatus = typeof q.posStatus === 'string' && q.posStatus && q.posStatus !== 'ALL' ? q.posStatus : '';
  const pjpProvider =
    typeof q.pjpProvider === 'string' && q.pjpProvider && q.pjpProvider !== 'ALL' ? q.pjpProvider : '';
  const merchantIdFilter =
    typeof q.merchantId === 'string' && q.merchantId.trim() ? q.merchantId.trim().toLowerCase() : '';
  const search = typeof q.search === 'string' ? q.search.trim().toLowerCase() : '';

  const sortBy = typeof q.sortBy === 'string' ? q.sortBy : 'createdAt';
  const sortDirSql = q.sortDir === 'asc' ? 'ASC' : 'DESC';

  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(q.pageSize) || 12));
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const params: unknown[] = [];
  const addParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  const refDateExpr = `COALESCE(NULLIF(cur_sub.inv_date, ''), NULLIF(m.join_date, ''), '')`;
  if (dateFrom) {
    const p = addParam(dateFrom);
    conditions.push(`(${refDateExpr} = '' OR ${refDateExpr} >= ${p})`);
  }
  if (dateTo) {
    const p = addParam(dateTo);
    conditions.push(`(${refDateExpr} = '' OR ${refDateExpr} <= ${p})`);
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

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const needsSubFilter = Boolean(dateFrom || dateTo || salesName || leadSource || posStatus || search);
  const needsSubSort = sortBy === 'posStatus' || sortBy === 'salesName' || sortBy === 'netSales' || sortBy === 'mrr';
  const needsAggSort = sortBy === 'netSales';

  const curSubJoinSql = `
    LEFT JOIN LATERAL (
      SELECT s.inv_date, s.pos_status, s.sales_name, s.lead_source, s.net_sales, s.mrr
      FROM subscriptions s
      WHERE s.merchant_id = m.id
      ORDER BY s.is_current DESC, s.period_sequence DESC, s.inv_date DESC NULLS LAST, s.created_at DESC
      LIMIT 1
    ) cur_sub ON true
  `;

  const aggSubJoinSql = `
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(s2.net_sales), 0) AS total_net_sales
      FROM subscriptions s2
      WHERE s2.merchant_id = m.id
    ) agg_sub ON true
  `;

  // Skip lateral joins completely when counting merchant-only / unfiltered queries
  const countFromSql = `
    FROM merchants m
    ${needsSubFilter ? curSubJoinSql : ''}
    ${whereSql}
  `;

  // When filtering and sorting only touch merchants (and optional QRIS EXISTS),
  // PostgreSQL can scan the indexed merchants table with LIMIT/OFFSET first and
  // never execute lateral subscription joins for rows outside the current page.
  const pageFromSql = `
    FROM merchants m
    ${needsSubFilter || needsSubSort ? curSubJoinSql : ''}
    ${needsAggSort ? aggSubJoinSql : ''}
    ${whereSql}
  `;

  let orderExpr: string;
  switch (sortBy) {
    case 'merchantId':
      orderExpr = `LOWER(COALESCE(m.merchant_id, ''))`;
      break;
    case 'outletId':
      orderExpr = `m.outlet_id`;
      break;
    case 'merchantName':
      orderExpr = `LOWER(m.merchant_name)`;
      break;
    case 'province':
      orderExpr = `LOWER(COALESCE(m.province, ''))`;
      break;
    case 'posStatus':
      orderExpr = `COALESCE(cur_sub.pos_status, '')`;
      break;
    case 'salesName':
      orderExpr = `COALESCE(cur_sub.sales_name, '')`;
      break;
    case 'netSales':
      orderExpr = `CASE WHEN COALESCE(agg_sub.total_net_sales, 0) <> 0 THEN agg_sub.total_net_sales ELSE COALESCE(cur_sub.net_sales, 0) END`;
      break;
    case 'mrr':
      orderExpr = `COALESCE(cur_sub.mrr, 0)`;
      break;
    case 'joinDate':
      orderExpr = `COALESCE(m.join_date, '')`;
      break;
    default:
      orderExpr = `m.created_at`;
      break;
  }

  const limitParam = `$${params.length + 1}`;
  const offsetParam = `$${params.length + 2}`;

  const [countResult, pageResult] = await Promise.all([
    pool.query<{ total: string }>(`SELECT COUNT(*)::text AS total ${countFromSql}`, params),
    pool.query<SqlMerchantRow>(
      `SELECT
        m.id, m.merchant_id, m.outlet_id, m.merchant_name, m.type_of_business,
        m.province, m.city, m.address, m.latitude, m.longitude, m.ktp_status,
        m.pic_name, m.birth_date, m.contact, m.contact_62, m.email,
        m.join_date, m.last_login, m.created_at, m.updated_at
       ${pageFromSql}
       ORDER BY ${orderExpr} ${sortDirSql}, m.id ASC
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      [...params, pageSize, offset],
    ),
  ]);

  const total = Number(countResult.rows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rows = pageResult.rows;

  if (rows.length === 0) {
    return { items: [], total, page, pageSize, totalPages };
  }

  const items = await hydrateMerchantRows(rows);
  return { items, total, page, pageSize, totalPages };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hydrates a list of raw merchant SQL rows with subscriptions, QRIS MIDs,
 * parent outlet counts, and duplicate detection flags in parallel.
 */
export async function hydrateMerchantRows(rows: SqlMerchantRow[]): Promise<MerchantWithDetails[]> {
  if (rows.length === 0) return [];
  const pool = createPool();
  const pageIds = rows.map((r) => r.id);
  const pageParentCodes = Array.from(
    new Set(rows.map((r) => (r.merchant_id ?? '').trim().toLowerCase()).filter(Boolean)),
  );
  const pageOutletKeys = Array.from(
    new Set(rows.map((r) => r.outlet_id.trim().toLowerCase()).filter(Boolean)),
  );
  const pageContactKeys = Array.from(
    new Set(rows.map((r) => (r.contact_62 || formatContact62(r.contact ?? '')).trim()).filter(Boolean)),
  );
  const pageEmailKeys = Array.from(
    new Set(rows.map((r) => (r.email ?? '').trim().toLowerCase()).filter(Boolean)),
  );

  const [subRows, midRows, parentCountRes, outletCountRes, contactCountRes, emailCountRes] =
    await Promise.all([
      db
        .select()
        .from(subscriptions)
        .where(inArray(subscriptions.merchantId, pageIds))
        .orderBy(
          desc(subscriptions.periodSequence),
          desc(subscriptions.invDate),
          desc(subscriptions.createdAt),
        ),
      db
        .select()
        .from(merchantQrisMids)
        .where(inArray(merchantQrisMids.merchantId, pageIds))
        .orderBy(desc(merchantQrisMids.isPrimary), desc(merchantQrisMids.updatedAt)),
      pageParentCodes.length
        ? pool.query<{ key: string; cnt: string }>(
            `SELECT LOWER(TRIM(merchant_id)) AS key, COUNT(*)::text AS cnt
             FROM merchants
             WHERE LOWER(TRIM(COALESCE(merchant_id, ''))) = ANY($1::text[])
             GROUP BY LOWER(TRIM(merchant_id))`,
            [pageParentCodes],
          )
        : Promise.resolve({ rows: [] as Array<{ key: string; cnt: string }> }),
      pageOutletKeys.length
        ? pool.query<{ key: string; cnt: string }>(
            `SELECT LOWER(TRIM(outlet_id)) AS key, COUNT(*)::text AS cnt
             FROM merchants
             WHERE LOWER(TRIM(outlet_id)) = ANY($1::text[])
             GROUP BY LOWER(TRIM(outlet_id))`,
            [pageOutletKeys],
          )
        : Promise.resolve({ rows: [] as Array<{ key: string; cnt: string }> }),
      pageContactKeys.length
        ? pool.query<{ key: string; cnt: string }>(
            `SELECT TRIM(COALESCE(contact_62, '')) AS key, COUNT(*)::text AS cnt
             FROM merchants
             WHERE TRIM(COALESCE(contact_62, '')) = ANY($1::text[])
             GROUP BY TRIM(COALESCE(contact_62, ''))`,
            [pageContactKeys],
          )
        : Promise.resolve({ rows: [] as Array<{ key: string; cnt: string }> }),
      pageEmailKeys.length
        ? pool.query<{ key: string; cnt: string }>(
            `SELECT LOWER(TRIM(COALESCE(email, ''))) AS key, COUNT(*)::text AS cnt
             FROM merchants
             WHERE LOWER(TRIM(COALESCE(email, ''))) = ANY($1::text[])
             GROUP BY LOWER(TRIM(COALESCE(email, '')))`,
            [pageEmailKeys],
          )
        : Promise.resolve({ rows: [] as Array<{ key: string; cnt: string }> }),
    ]);

  const subsByMerchant = new Map<string, SubscriptionRecord[]>();
  for (const s of subRows) {
    const record: SubscriptionRecord = {
      id: s.id,
      merchantId: s.merchantId,
      transactionType:
        s.transactionType === 'RENEWAL' ? 'RENEWAL' : 'NEW_SUBSCRIPTION',
      periodSequence: s.periodSequence,
      isCurrent: s.isCurrent,
      invDate: s.invDate,
      endDate: s.endDate,
      lifetime: s.lifetime,
      durasi: s.durasi,
      renewal: s.renewal,
      merchantOnboard: s.merchantOnboard,
      posStatus: s.posStatus,
      salesName: s.salesName ?? '',
      leadSource: s.leadSource ?? '',
      salesRevenue: s.salesRevenue,
      referralDevice: s.referralDevice,
      netSales: s.netSales,
      mrr: s.mrr,
      suspendFuDate: s.suspendFuDate,
      merchantSuspendNote: s.merchantSuspendNote ?? '',
      suspendNote: s.suspendNote ?? '',
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
    const existing = subsByMerchant.get(s.merchantId) ?? [];
    existing.push(record);
    subsByMerchant.set(s.merchantId, existing);
  }

  const parentCodeByUuid = new Map<string, string>();
  for (const row of rows) {
    parentCodeByUuid.set(row.id, (row.merchant_id ?? '').trim());
  }

  const midsByMerchant = new Map<string, QrisMidRecord[]>();
  for (const m of midRows) {
    const rec: QrisMidRecord = {
      id: m.id,
      merchantId: m.merchantId,
      parentMerchantId: parentCodeByUuid.get(m.merchantId) ?? '',
      outletId: m.outletId,
      pjpProvider: m.pjpProvider,
      mid: m.mid,
      nmid: m.nmid ?? '',
      qrisType: m.qrisType,
      subDate: m.subDate,
      qrisStatus: m.qrisStatus,
      usageStatus: m.usageStatus,
      supportName: m.supportName ?? '',
      supportStatus: m.supportStatus,
      supportReason: m.supportReason ?? '',
      isPrimary: m.isPrimary,
      updatedAt: m.updatedAt.toISOString(),
    };
    const existing = midsByMerchant.get(m.merchantId) ?? [];
    existing.push(rec);
    midsByMerchant.set(m.merchantId, existing);
  }

  const merchantIdCounts = new Map(parentCountRes.rows.map((r) => [r.key, Number(r.cnt)]));
  const outletCounts = new Map(outletCountRes.rows.map((r) => [r.key, Number(r.cnt)]));
  const contactCounts = new Map(contactCountRes.rows.map((r) => [r.key, Number(r.cnt)]));
  const emailCounts = new Map(emailCountRes.rows.map((r) => [r.key, Number(r.cnt)]));

  return rows.map((row) => {
    const history = (subsByMerchant.get(row.id) ?? []).sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      if (a.periodSequence !== b.periodSequence) return b.periodSequence - a.periodSequence;
      return (b.invDate || '').localeCompare(a.invDate || '');
    });
    const subSummary = computeSubscriptionSummary(history);
    const mids = midsByMerchant.get(row.id) ?? [];
    const summary = summarizeMids(mids);
    const cKey = (row.contact_62 || formatContact62(row.contact ?? '')).trim();
    const eKey = (row.email ?? '').trim().toLowerCase();
    const parentCode = (row.merchant_id ?? '').trim();
    const outletGroupCount = parentCode
      ? (merchantIdCounts.get(parentCode.toLowerCase()) ?? 1)
      : 1;

    return {
      id: row.id,
      merchantId: parentCode,
      outletId: row.outlet_id,
      merchantName: row.merchant_name,
      merchantOutletCount: outletGroupCount,
      typeOfBusiness: row.type_of_business ?? '',
      province: row.province ?? '',
      city: row.city ?? null,
      address: row.address ?? null,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      ktpStatus: row.ktp_status ?? 'Verified',
      picName: row.pic_name ?? '',
      birthDate: row.birth_date,
      contact: row.contact ?? '',
      contact62: row.contact_62 ?? '',
      email: row.email ?? '',
      joinDate: row.join_date,
      lastLogin: row.last_login,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
      subscription: subSummary.current,
      subscriptions: history,
      totalLifetime: subSummary.totalLifetime,
      totalNetSales: subSummary.totalNetSales,
      qrisMids: mids,
      primaryPjp: summary.primaryPjp,
      primaryMid: summary.primaryMid,
      extraMidCount: summary.extraCount,
      duplicates: {
        outletId: (outletCounts.get(row.outlet_id.trim().toLowerCase()) ?? 0) > 1,
        contact: Boolean(cKey && (contactCounts.get(cKey) ?? 0) > 1),
        email: Boolean(eKey && (emailCounts.get(eKey) ?? 0) > 1),
        mid: false,
      },
    };
  });
}

/**
 * Targeted single-merchant loader (~5 ms vs reloading all 16k+ rows into RAM).
 * Returns null if id is not a valid UUID or does not exist.
 */
export async function fetchMerchantWithDetailsById(
  id: string,
): Promise<MerchantWithDetails | null> {
  if (!UUID_RE.test(id)) return null;
  const pool = createPool();
  const res = await pool.query<SqlMerchantRow>(
    `SELECT
       id, merchant_id, outlet_id, merchant_name, type_of_business,
       province, city, address, latitude, longitude, ktp_status,
       pic_name, birth_date, contact, contact_62, email,
       join_date, last_login, created_at, updated_at
     FROM merchants
     WHERE id = $1
     LIMIT 1`,
    [id],
  );
  if (res.rows.length === 0) return null;
  const [hydrated] = await hydrateMerchantRows(res.rows);
  return hydrated ?? null;
}

/**
 * Targeted SQL lookup for sibling outlets sharing the same parent merchant_id.
 * Returns null when the merchant itself does not exist.
 */
export async function fetchSiblingOutletsById(
  id: string,
): Promise<SiblingOutletSummary[] | null> {
  if (!UUID_RE.test(id)) return null;
  const pool = createPool();
  const targetRes = await pool.query<{ merchant_id: string | null }>(
    `SELECT merchant_id FROM merchants WHERE id = $1 LIMIT 1`,
    [id],
  );
  if (targetRes.rows.length === 0) return null;
  const code = (targetRes.rows[0].merchant_id ?? '').trim().toLowerCase();
  if (!code) return [];

  const siblingsRes = await pool.query<{
    id: string;
    merchant_id: string | null;
    outlet_id: string;
    merchant_name: string;
    province: string | null;
    pos_status: string | null;
    primary_pjp: string | null;
    primary_mid: string | null;
  }>(
    `SELECT
       m.id,
       m.merchant_id,
       m.outlet_id,
       m.merchant_name,
       COALESCE(m.province, '') AS province,
       COALESCE(cur_sub.pos_status, 'Process') AS pos_status,
       COALESCE(pm.pjp_provider, '') AS primary_pjp,
       COALESCE(pm.mid, '') AS primary_mid
     FROM merchants m
     LEFT JOIN LATERAL (
       SELECT s.pos_status
       FROM subscriptions s
       WHERE s.merchant_id = m.id
       ORDER BY s.is_current DESC, s.period_sequence DESC, s.inv_date DESC NULLS LAST, s.created_at DESC
       LIMIT 1
     ) cur_sub ON true
     LEFT JOIN LATERAL (
       SELECT q.pjp_provider, q.mid
       FROM merchant_qris_mids q
       WHERE q.merchant_id = m.id
       ORDER BY q.is_primary DESC, q.updated_at DESC
       LIMIT 1
     ) pm ON true
     WHERE LOWER(TRIM(COALESCE(m.merchant_id, ''))) = $1
       AND m.id <> $2
     ORDER BY m.outlet_id ASC`,
    [code, id],
  );

  return siblingsRes.rows.map((r) => ({
    id: r.id,
    merchantId: (r.merchant_id ?? '').trim(),
    outletId: r.outlet_id,
    merchantName: r.merchant_name,
    province: r.province ?? '',
    posStatus: r.pos_status ?? 'Process',
    primaryPjp: r.primary_pjp ?? '',
    primaryMid: r.primary_mid ?? '',
  }));
}

/**
 * Recomputes sequential periodSequence (1..N) and ensures the latest period has isCurrent = true.
 */
export async function syncMerchantSubscriptionSequence(merchantId: string): Promise<void> {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.merchantId, merchantId));
  if (!rows.length) return;

  const sortedAsc = [...rows].sort((a, b) => {
    const da = a.invDate || a.createdAt.toISOString().slice(0, 10);
    const dbDate = b.invDate || b.createdAt.toISOString().slice(0, 10);
    if (da !== dbDate) return da.localeCompare(dbDate);
    if (a.periodSequence !== b.periodSequence) return a.periodSequence - b.periodSequence;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  for (let i = 0; i < sortedAsc.length; i += 1) {
    const row = sortedAsc[i];
    const nextSeq = i + 1;
    const nextIsCurrent = i === sortedAsc.length - 1;
    const nextType: SubscriptionTransactionType =
      i === 0 ? row.transactionType === 'RENEWAL' ? 'RENEWAL' : 'NEW_SUBSCRIPTION' : row.transactionType === 'NEW_SUBSCRIPTION' ? 'NEW_SUBSCRIPTION' : 'RENEWAL';
    if (
      row.periodSequence !== nextSeq ||
      row.isCurrent !== nextIsCurrent ||
      row.transactionType !== nextType
    ) {
      await db
        .update(subscriptions)
        .set({
          periodSequence: nextSeq,
          isCurrent: nextIsCurrent,
          transactionType: nextType,
          renewal: nextType === 'RENEWAL' || row.renewal,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, row.id));
    }
  }
}

export function filterMerchants(
  list: MerchantWithDetails[],
  q: Request['query'],
): MerchantWithDetails[] {
  const dateFrom = typeof q.dateFrom === 'string' && q.dateFrom ? q.dateFrom : '';
  const dateTo = typeof q.dateTo === 'string' && q.dateTo ? q.dateTo : '';
  const province = typeof q.province === 'string' && q.province && q.province !== 'ALL' ? q.province : '';
  const typeOfBusiness =
    typeof q.typeOfBusiness === 'string' && q.typeOfBusiness && q.typeOfBusiness !== 'ALL'
      ? q.typeOfBusiness
      : '';
  const salesName = typeof q.salesName === 'string' && q.salesName && q.salesName !== 'ALL' ? q.salesName : '';
  const leadSource = typeof q.leadSource === 'string' && q.leadSource && q.leadSource !== 'ALL' ? q.leadSource : '';
  const posStatus = typeof q.posStatus === 'string' && q.posStatus && q.posStatus !== 'ALL' ? q.posStatus : '';
  const pjpProvider =
    typeof q.pjpProvider === 'string' && q.pjpProvider && q.pjpProvider !== 'ALL' ? q.pjpProvider : '';
  const merchantIdFilter =
    typeof q.merchantId === 'string' && q.merchantId.trim() ? q.merchantId.trim().toLowerCase() : '';
  const search = typeof q.search === 'string' ? q.search.trim().toLowerCase() : '';

  return list.filter((m) => {
    const sub = m.subscription;
    const refDate = sub?.invDate || m.joinDate || '';
    if (dateFrom && refDate && refDate < dateFrom) return false;
    if (dateTo && refDate && refDate > dateTo) return false;
    if (province && m.province !== province) return false;
    if (typeOfBusiness && m.typeOfBusiness !== typeOfBusiness) return false;
    if (salesName && (sub?.salesName ?? '') !== salesName) return false;
    if (leadSource && (sub?.leadSource ?? '') !== leadSource) return false;
    if (posStatus && (sub?.posStatus ?? '') !== posStatus) return false;
    if (pjpProvider && !m.qrisMids.some((mid) => mid.pjpProvider === pjpProvider)) return false;
    if (merchantIdFilter && (m.merchantId || '').trim().toLowerCase() !== merchantIdFilter) return false;

    if (search) {
      const hay = [
        m.merchantId,
        m.outletId,
        m.merchantName,
        m.contact,
        m.contact62,
        m.email,
        sub?.salesName ?? '',
        ...m.qrisMids.map((mid) => `${mid.pjpProvider} ${mid.mid} ${mid.nmid}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }

    return true;
  });
}
