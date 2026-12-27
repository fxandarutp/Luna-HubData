import test from 'node:test';
import assert from 'node:assert/strict';
import { createSingleFlightTtlCache } from './ttlCache.ts';

test('caches resolved value within TTL and reloads after expiry', async () => {
  let clock = 1000;
  let calls = 0;
  const cache = createSingleFlightTtlCache(
    async () => {
      calls += 1;
      return { count: calls };
    },
    { ttlMs: 30_000, now: () => clock },
  );

  const a = await cache.get();
  clock += 10_000;
  const b = await cache.get();
  assert.equal(a.count, 1);
  assert.equal(b.count, 1);
  assert.equal(calls, 1);
  assert.ok(cache.peek());

  clock += 25_000; // past TTL
  assert.equal(cache.peek(), null);
  const c = await cache.get();
  assert.equal(c.count, 2);
  assert.equal(calls, 2);
});

test('deduplicates concurrent in-flight loads into a single call', async () => {
  let calls = 0;
  let release!: (val: string) => void;
  const cache = createSingleFlightTtlCache(
    () => {
      calls += 1;
      return new Promise<string>((resolve) => {
        release = resolve;
      });
    },
    { ttlMs: 30_000 },
  );

  const p1 = cache.get();
  const p2 = cache.get();
  const p3 = cache.get();
  release('fresh');

  const results = await Promise.all([p1, p2, p3]);
  assert.deepEqual(results, ['fresh', 'fresh', 'fresh']);
  assert.equal(calls, 1);
});

test('invalidation clears cache and ignores stale in-flight resolution', async () => {
  let calls = 0;
  let resolveFirst!: (val: string) => void;
  const cache = createSingleFlightTtlCache(
    () => {
      calls += 1;
      if (calls === 1) {
        return new Promise<string>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve('after-write');
    },
    { ttlMs: 30_000 },
  );

  const stalePromise = cache.get();
  cache.invalidate();
  const fresh = await cache.get();
  resolveFirst('stale-before-write');
  await stalePromise;

  assert.equal(fresh, 'after-write');
  assert.equal(cache.peek()?.value, 'after-write');
});

test('never poisons cache when loader rejects', async () => {
  let calls = 0;
  const cache = createSingleFlightTtlCache(
    async () => {
      calls += 1;
      if (calls === 1) throw new Error('db blip');
      return 'ok';
    },
    { ttlMs: 30_000 },
  );

  await assert.rejects(() => cache.get(), /db blip/);
  assert.equal(cache.peek(), null);
  const res = await cache.get();
  assert.equal(res, 'ok');
  assert.equal(calls, 2);
});
