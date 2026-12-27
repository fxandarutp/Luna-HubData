import { buildCanonicalCacheKey, createLruTtlCache } from '../utils/lruCache.ts';

/**
 * Shared bounded LRU response cache for heavy read-only aggregation endpoints
 * and rarely changing master reference lists.
 *
 * Security note: Never store authentication sessions, user profiles, RBAC matrices,
 * or audit logs here. All routes must enforce requireAuth + requirePermission BEFORE
 * reading from this cache.
 */
export const API_QUERY_CACHE_MAX_ENTRIES = 160;
export const DASHBOARD_CACHE_TTL_MS = 60_000;      // 1 min for executive overview & queues
export const ANALYTICS_CACHE_TTL_MS = 180_000;     // 3 min for heavy churn/LTV cohort queries
export const REFERENCES_CACHE_TTL_MS = 300_000;    // 5 min for dropdown master references

export type CacheScope = 'merchant' | 'billing' | 'qris' | 'references' | 'all';

export const apiQueryCache = createLruTtlCache<unknown>({
  maxEntries: API_QUERY_CACHE_MAX_ENTRIES,
  ttlMs: DASHBOARD_CACHE_TTL_MS,
});

const SCOPE_PREFIXES: Record<Exclude<CacheScope, 'all'>, readonly string[]> = {
  merchant: [
    'dashboard:',
    'analytics:',
    'renewals:',
    'qris:',
    'merchants:brands',
    'merchants:groups',
  ],
  billing: [
    'dashboard:summary',
    'analytics:',
    'renewals:',
    'merchants:brands',
  ],
  qris: [
    'dashboard:summary',
    'dashboard:regional',
    'qris:',
    'merchants:brands',
  ],
  references: [
    'references:',
  ],
};

/**
 * Targeted cache invalidation: clears only the affected endpoint namespaces so
 * unrelated heavy analytics caches stay warm during everyday edits.
 */
export function invalidateCacheScope(scope: CacheScope = 'all'): void {
  if (scope === 'all') {
    apiQueryCache.clear();
    return;
  }
  const prefixes = SCOPE_PREFIXES[scope];
  for (const prefix of prefixes) {
    apiQueryCache.deleteByPrefix(prefix);
  }
}

export function invalidateApiQueryCache(): void {
  apiQueryCache.clear();
}

export const ANALYTICS_CACHE_KEYS = [
  'dateFrom',
  'dateTo',
  'province',
  'typeOfBusiness',
  'salesName',
  'leadSource',
  'posStatus',
  'pjpProvider',
  'merchantId',
  'search',
] as const;

export const RENEWALS_CACHE_KEYS = [
  'bucket',
  'window',
  'salesName',
  'province',
  'posStatus',
  'search',
  'page',
  'sortBy',
  'sortDir',
] as const;

export const QRIS_CACHE_KEYS = [
  'status',
  'pjpProvider',
  'supportName',
  'supportStatus',
  'sla',
  'search',
] as const;

export const REFERENCES_CACHE_KEYS = ['category', 'includeInactive'] as const;

export { buildCanonicalCacheKey };
