import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCanonicalCacheKey, createLruTtlCache } from './lruCache.ts';

test('returns cached entries within TTL and reloads after expiry', async () => {
  let clock = 1_000;
  let calls = 0;
  const cache = createLruTtlCache<string>({
    maxEntries: 5,
    ttlMs: 10_000,
    now: () => clock,
  });

  const first = await cache.getOrLoad('k1', async () => {
    calls += 1;
    return `val-${calls}`;
  });
  assert.deepEqual(first, { value: 'val-1', hit: false });

  clock += 5_000;
  const second = await cache.getOrLoad('k1', async () => {
    calls += 1;
    return `val-${calls}`;
  });
  assert.deepEqual(second, { value: 'val-1', hit: true });
  assert.equal(calls, 1);

  clock += 6_000;
  const third = await cache.getOrLoad('k1', async () => {
    calls += 1;
    return `val-${calls}`;
  });
  assert.deepEqual(third, { value: 'val-2', hit: false });
  assert.equal(calls, 2);
});

test('evicts least-recently-used entry when maxEntries is exceeded', () => {
  const cache = createLruTtlCache<number>({ maxEntries: 2, ttlMs: 30_000 });
  cache.set('a', 1);
  cache.set('b', 2);
  // Access 'a' so 'b' becomes the least recently used entry
  assert.equal(cache.get('a'), 1);

  cache.set('c', 3);
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.stats().evictions, 1);
});

test('deduplicates concurrent in-flight loads per key', async () => {
  let calls = 0;
  const cache = createLruTtlCache<string>({ maxEntries: 10, ttlMs: 30_000 });
  let resolveLoader!: (v: string) => void;
  const loader = () => {
    calls += 1;
    return new Promise<string>((resolve) => {
      resolveLoader = resolve;
    });
  };

  const p1 = cache.getOrLoad('dash', loader);
  const p2 = cache.getOrLoad('dash', loader);
  assert.equal(calls, 1);

  resolveLoader('fresh');
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.value, 'fresh');
  assert.equal(r2.value, 'fresh');
  assert.equal(r1.hit, false);
  assert.equal(r2.hit, true);
});

test('clear invalidates entries and ignores stale in-flight resolution', async () => {
  const cache = createLruTtlCache<string>({ maxEntries: 10, ttlMs: 30_000 });
  let resolveFirst!: (v: string) => void;
  const stalePromise = cache.getOrLoad(
    'k',
    () =>
      new Promise<string>((resolve) => {
        resolveFirst = resolve;
      }),
  );

  cache.clear();
  resolveFirst('stale-data');
  await stalePromise;

  assert.equal(cache.get('k'), undefined);
  const fresh = await cache.getOrLoad('k', async () => 'new-data');
  assert.deepEqual(fresh, { value: 'new-data', hit: false });
});

test('never poisons cache when loader rejects', async () => {
  let calls = 0;
  const cache = createLruTtlCache<string>({ maxEntries: 5, ttlMs: 30_000 });

  await assert.rejects(() =>
    cache.getOrLoad('err', async () => {
      calls += 1;
      throw new Error('boom');
    }),
  );

  const ok = await cache.getOrLoad('err', async () => {
    calls += 1;
    return 'recovered';
  });
  assert.deepEqual(ok, { value: 'recovered', hit: false });
  assert.equal(calls, 2);
});

test('buildCanonicalCacheKey sorts allowlisted params and drops unknown or default values', () => {
  const allowed = ['province', 'posStatus', 'dateFrom', 'dateTo'] as const;
  const k1 = buildCanonicalCacheKey(
    'dashboard',
    { province: 'DKI Jakarta', posStatus: 'ALL', randomJunk: '123', dateFrom: '2026-01-01' },
    allowed,
  );
  const k2 = buildCanonicalCacheKey(
    'dashboard',
    { dateFrom: '2026-01-01', province: 'DKI Jakarta', dateTo: '' },
    allowed,
  );
  assert.equal(k1, k2);
  assert.equal(k1, 'dashboard?dateFrom=2026-01-01&province=DKI%20Jakarta');
});

test('deleteByPrefix clears only matching namespace and blocks stale in-flight writes', async () => {
  const cache = createLruTtlCache<string>({ maxEntries: 10, ttlMs: 30_000 });
  cache.set('qris:queue?status=Process', 'old-qris');
  cache.set('analytics:deep?', 'keep-analytics');

  let resolveStale!: (v: string) => void;
  const inflight = cache.getOrLoad(
    'qris:queue?status=Active',
    () =>
      new Promise<string>((resolve) => {
        resolveStale = resolve;
      }),
  );

  const removed = cache.deleteByPrefix('qris:');
  assert.equal(removed, 1);
  assert.equal(cache.get('analytics:deep?'), 'keep-analytics');
  assert.equal(cache.get('qris:queue?status=Process'), undefined);

  resolveStale('stale-qris');
  await inflight;
  assert.equal(cache.get('qris:queue?status=Active'), undefined);
});

test('supports per-entry ttlMsOverride on getOrLoad', async () => {
  let clock = 1_000;
  let calls = 0;
  const cache = createLruTtlCache<string>({
    maxEntries: 5,
    ttlMs: 1_000,
    now: () => clock,
  });

  await cache.getOrLoad(
    'long',
    async () => {
      calls += 1;
      return `v${calls}`;
    },
    10_000,
  );
  clock += 5_000;
  const hit = await cache.getOrLoad('long', async () => 'new', 10_000);
  assert.deepEqual(hit, { value: 'v1', hit: true });
  assert.equal(calls, 1);
});
