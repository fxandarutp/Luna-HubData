export interface LruTtlCacheOptions {
  /** Maximum number of distinct entries retained in memory. */
  maxEntries: number;
  /** Time-to-live in milliseconds before an entry expires. */
  ttlMs: number;
  /** Optional clock override for deterministic unit tests. */
  now?: () => number;
}

export interface LruCacheStats {
  hits: number;
  misses: number;
  evictions: number;
  size: number;
}

export interface LruTtlCache<T> {
  get: (key: string) => T | undefined;
  set: (key: string, value: T, ttlMsOverride?: number) => void;
  getOrLoad: (
    key: string,
    loader: () => Promise<T>,
    ttlMsOverride?: number,
  ) => Promise<{ value: T; hit: boolean }>;
  delete: (key: string) => void;
  deleteByPrefix: (prefix: string) => number;
  clear: () => void;
  size: () => number;
  stats: () => LruCacheStats;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded in-memory LRU + TTL cache with per-key single-flight deduplication.
 * Uses JavaScript Map insertion order for O(1) least-recently-used promotion and eviction,
 * never caches rejected promises, and guards against stale in-flight writes after invalidation.
 */
export function createLruTtlCache<T>(options: LruTtlCacheOptions): LruTtlCache<T> {
  const maxEntries = Math.max(1, Math.floor(options.maxEntries));
  const ttlMs = Math.max(0, options.ttlMs);
  const now = options.now ?? (() => Date.now());

  const store = new Map<string, CacheEntry<T>>();
  const inFlight = new Map<string, Promise<T>>();
  const keyVersions = new Map<string, number>();
  const prefixVersions = new Map<string, number>();
  let globalVersion = 0;

  let hits = 0;
  let misses = 0;
  let evictions = 0;

  const pruneExpired = (currentTime: number) => {
    for (const [k, entry] of store.entries()) {
      if (currentTime >= entry.expiresAt) {
        store.delete(k);
      }
    }
  };

  const get = (key: string): T | undefined => {
    const entry = store.get(key);
    if (!entry) {
      misses += 1;
      return undefined;
    }
    if (now() >= entry.expiresAt) {
      store.delete(key);
      misses += 1;
      return undefined;
    }
    // Promote to most-recently-used position (tail of Map)
    store.delete(key);
    store.set(key, entry);
    hits += 1;
    return entry.value;
  };

  const set = (key: string, value: T, ttlMsOverride?: number): void => {
    const currentTime = now();
    const effectiveTtl = ttlMsOverride !== undefined ? Math.max(0, ttlMsOverride) : ttlMs;
    if (store.has(key)) {
      store.delete(key);
    } else if (store.size >= maxEntries) {
      pruneExpired(currentTime);
      while (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        store.delete(oldestKey);
        evictions += 1;
      }
    }
    store.set(key, { value, expiresAt: currentTime + effectiveTtl });
  };

  const capturePrefixSnapshot = (key: string): Array<[string, number]> => {
    const snap: Array<[string, number]> = [];
    for (const [prefix, ver] of prefixVersions.entries()) {
      if (key.startsWith(prefix)) snap.push([prefix, ver]);
    }
    return snap;
  };

  const isPrefixSnapshotValid = (key: string, snap: Array<[string, number]>): boolean => {
    const snapMap = new Map(snap);
    for (const [prefix, ver] of prefixVersions.entries()) {
      if (!key.startsWith(prefix)) continue;
      if (snapMap.get(prefix) !== ver) return false;
    }
    return true;
  };

  const getOrLoad = async (
    key: string,
    loader: () => Promise<T>,
    ttlMsOverride?: number,
  ): Promise<{ value: T; hit: boolean }> => {
    const cached = get(key);
    if (cached !== undefined) {
      return { value: cached, hit: true };
    }

    const existingPromise = inFlight.get(key);
    if (existingPromise) {
      const value = await existingPromise;
      return { value, hit: true };
    }

    const gVer = globalVersion;
    const kVer = keyVersions.get(key) ?? 0;
    const pSnap = capturePrefixSnapshot(key);

    const loadPromise = loader().then(
      (result) => {
        if (
          globalVersion === gVer &&
          (keyVersions.get(key) ?? 0) === kVer &&
          isPrefixSnapshotValid(key, pSnap)
        ) {
          set(key, result, ttlMsOverride);
          inFlight.delete(key);
        }
        return result;
      },
      (err) => {
        if (globalVersion === gVer && (keyVersions.get(key) ?? 0) === kVer) {
          inFlight.delete(key);
        }
        throw err;
      },
    );

    inFlight.set(key, loadPromise);
    const value = await loadPromise;
    return { value, hit: false };
  };

  const del = (key: string): void => {
    keyVersions.set(key, (keyVersions.get(key) ?? 0) + 1);
    store.delete(key);
    inFlight.delete(key);
  };

  const deleteByPrefix = (prefix: string): number => {
    prefixVersions.set(prefix, (prefixVersions.get(prefix) ?? 0) + 1);
    let removed = 0;
    for (const k of Array.from(store.keys())) {
      if (k.startsWith(prefix)) {
        store.delete(k);
        removed += 1;
      }
    }
    for (const k of Array.from(inFlight.keys())) {
      if (k.startsWith(prefix)) {
        inFlight.delete(k);
      }
    }
    return removed;
  };

  const clear = (): void => {
    globalVersion += 1;
    keyVersions.clear();
    prefixVersions.clear();
    store.clear();
    inFlight.clear();
  };

  return {
    get,
    set,
    getOrLoad,
    delete: del,
    deleteByPrefix,
    clear,
    size: () => store.size,
    stats: () => ({ hits, misses, evictions, size: store.size }),
  };
}

/**
 * Builds a deterministic cache key from an explicit allowlist of query parameters.
 * Ignoring unknown query keys prevents unbounded cache-busting via arbitrary URL parameters.
 */
export function buildCanonicalCacheKey(
  namespace: string,
  query: Record<string, unknown>,
  allowedKeys: readonly string[],
  extraTag?: string,
): string {
  const parts: string[] = [];
  const sortedKeys = [...allowedKeys].sort();
  for (const key of sortedKeys) {
    const raw = query[key];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'ALL') continue;
    const bounded = trimmed.length > 160 ? trimmed.slice(0, 160) : trimmed;
    parts.push(`${key}=${encodeURIComponent(bounded)}`);
  }
  const suffix = extraTag ? `#${extraTag}` : '';
  return `${namespace}${suffix}?${parts.join('&')}`;
}
