import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RATE_LIMIT_TIERS,
  computeRetryAfterSeconds,
  normalizeClientIp,
} from './rateLimitPolicy.ts';

describe('RATE_LIMIT_TIERS', () => {
  it('defines stricter IP limits for sensitive tiers than the general API tier', () => {
    assert.ok(RATE_LIMIT_TIERS.auth.max <= 20);
    assert.ok(RATE_LIMIT_TIERS.backup.max <= 15);
    assert.ok(RATE_LIMIT_TIERS.whatsappBatch.max <= 15);
    assert.ok(RATE_LIMIT_TIERS.api.max > RATE_LIMIT_TIERS.auth.max);
    assert.ok(RATE_LIMIT_TIERS.auth.windowMs >= 15 * 60 * 1000);
    assert.ok(RATE_LIMIT_TIERS.backup.windowMs >= 15 * 60 * 1000);
    assert.ok(RATE_LIMIT_TIERS.whatsappBatch.windowMs >= 15 * 60 * 1000);
  });
});

describe('normalizeClientIp', () => {
  it('extracts the first IP from comma-separated X-Forwarded-For headers', () => {
    assert.equal(normalizeClientIp('203.0.113.10, 10.0.0.1, 10.0.0.2'), '203.0.113.10');
    assert.equal(normalizeClientIp(['198.51.100.5, 10.0.0.1']), '198.51.100.5');
  });

  it('normalizes IPv4-mapped IPv6 literals and strips ports', () => {
    assert.equal(normalizeClientIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeClientIp('::FFFF:203.0.113.9'), '203.0.113.9');
    assert.equal(normalizeClientIp('192.0.2.44:8080'), '192.0.2.44');
    assert.equal(normalizeClientIp('[2001:db8::1]:443'), '2001:db8::1');
  });

  it('falls back to unknown for empty or missing inputs', () => {
    assert.equal(normalizeClientIp(undefined), 'unknown');
    assert.equal(normalizeClientIp(''), 'unknown');
    assert.equal(normalizeClientIp('   ,  '), 'unknown');
  });
});

describe('computeRetryAfterSeconds', () => {
  it('returns rounded-up remaining seconds from resetTime', () => {
    const now = 1_000_000;
    const reset = new Date(now + 45_200);
    assert.equal(computeRetryAfterSeconds(reset, 60_000, now), 46);
  });

  it('clamps past reset timestamps to at least 1 second and falls back to windowMs', () => {
    const now = 1_000_000;
    assert.equal(computeRetryAfterSeconds(new Date(now - 5_000), 60_000, now), 1);
    assert.equal(computeRetryAfterSeconds(undefined, 900_000, now), 900);
  });
});
