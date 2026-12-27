export interface SingleFlightTtlCache<T> {
  get: () => Promise<T>;
  invalidate: () => void;
  peek: () => { value: T; expiresAt: number } | null;
}

export interface SingleFlightTtlCacheOptions {
  ttlMs: number;
  now?: () => number;
}

/**
 * Lightweight in-memory TTL cache with single-flight promise deduplication.
 * Prevents cache stampedes when concurrent requests arrive on a cold/expired cache,
 * never caches rejected promises, and supports immediate write-through invalidation
 * (stale in-flight loads started before invalidation never overwrite fresh state).
 */
export function createSingleFlightTtlCache<T>(
  loader: () => Promise<T>,
  options: SingleFlightTtlCacheOptions,
): SingleFlightTtlCache<T> {
  const ttlMs = Math.max(0, options.ttlMs);
  const now = options.now ?? (() => Date.now());

  let cachedValue: T | undefined;
  let hasValue = false;
  let expiresAt = 0;
  let inFlight: Promise<T> | null = null;
  let version = 0;

  return {
    get(): Promise<T> {
      const currentTime = now();
      if (hasValue && currentTime < expiresAt) {
        return Promise.resolve(cachedValue as T);
      }
      if (inFlight) {
        return inFlight;
      }
      const loadVersion = version;
      const promise = loader().then(
        (result) => {
          if (version === loadVersion) {
            cachedValue = result;
            hasValue = true;
            expiresAt = now() + ttlMs;
            inFlight = null;
          }
          return result;
        },
        (err) => {
          if (version === loadVersion) {
            inFlight = null;
          }
          throw err;
        },
      );
      inFlight = promise;
      return promise;
    },

    invalidate(): void {
      version += 1;
      hasValue = false;
      cachedValue = undefined;
      expiresAt = 0;
      inFlight = null;
    },

    peek(): { value: T; expiresAt: number } | null {
      if (!hasValue || now() >= expiresAt) return null;
      return { value: cachedValue as T, expiresAt };
    },
  };
}
