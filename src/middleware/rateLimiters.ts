import type { Request, Response } from 'express';
import rateLimit, { ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { logAuditEvent } from './auth.ts';
import {
  RATE_LIMIT_TIERS,
  computeRetryAfterSeconds,
  normalizeClientIp,
  type RateLimitTierConfig,
} from '../utils/rateLimitPolicy.ts';

const MAX_LOG_KEYS = 5000;
const blockedLogCooldown = new Map<string, number>();

function shouldLogBlockedHit(key: string, tier: RateLimitTierConfig): boolean {
  const now = Date.now();
  const compositeKey = `${tier.id}:${key}`;
  const lastLogged = blockedLogCooldown.get(compositeKey);
  if (lastLogged !== undefined && now - lastLogged < tier.windowMs) {
    return false;
  }
  if (blockedLogCooldown.size >= MAX_LOG_KEYS) {
    // Evict expired entries first, then oldest entry if still full
    for (const [k, ts] of blockedLogCooldown) {
      if (now - ts >= tier.windowMs) blockedLogCooldown.delete(k);
    }
    if (blockedLogCooldown.size >= MAX_LOG_KEYS) {
      const oldest = blockedLogCooldown.keys().next().value;
      if (oldest) blockedLogCooldown.delete(oldest);
    }
  }
  blockedLogCooldown.set(compositeKey, now);
  return true;
}

function resolveRateLimitKey(req: Request): string {
  const normalized = normalizeClientIp(req.ip || req.socket?.remoteAddress);
  if (normalized === 'unknown') return 'unknown';
  return ipKeyGenerator(normalized);
}

function createTierLimiter(tier: RateLimitTierConfig): RateLimitRequestHandler {
  return rateLimit({
    windowMs: tier.windowMs,
    max: tier.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: resolveRateLimitKey,
    handler: (req: Request, res: Response) => {
      const ipKey = resolveRateLimitKey(req);
      const rateLimitInfo = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit;
      const retryAfterSeconds = computeRetryAfterSeconds(rateLimitInfo?.resetTime, tier.windowMs);

      // Write at most one audit record per IP+tier per window to prevent log-flood DoS
      if (shouldLogBlockedHit(ipKey, tier)) {
        const cleanPath = String(req.originalUrl || req.path || '').split('?')[0].slice(0, 120);
        void logAuditEvent({
          req,
          user: { name: 'Rate Limiter', email: '', role: 'SYSTEM' },
          action: tier.id === 'auth' ? 'LOGIN' : 'EXPORT',
          module_key:
            tier.id === 'auth'
              ? 'auth'
              : tier.id === 'whatsappBatch'
                ? 'billing'
                : tier.id === 'backup'
                  ? 'backup'
                  : 'audit_logs',
          entity_type: 'rate_limit',
          entity_id: `${tier.id}:${ipKey}`,
          entity_label: `Blocked ${tier.label} (${ipKey})`,
          after: {
            outcome: 'BLOCKED',
            tier: tier.id,
            path: cleanPath,
            retryAfterSeconds,
          },
          details: `Rate limit triggered (${tier.label}) on ${cleanPath} from ${ipKey}`,
        });
      }

      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: tier.message,
        tier: tier.id,
        retryAfterSeconds,
      });
    },
  });
}

/** Strict IP rate limiter for authentication routes (/login, /bootstrap, /google). */
export const authLimiter = createTierLimiter(RATE_LIMIT_TIERS.auth);

/** Strict IP rate limiter for backup exports, audit exports, Sheets sync, and Excel imports. */
export const backupLimiter = createTierLimiter(RATE_LIMIT_TIERS.backup);

/** Strict IP rate limiter for batch WhatsApp reminder triggers. */
export const whatsappBatchLimiter = createTierLimiter(RATE_LIMIT_TIERS.whatsappBatch);

/** General API baseline IP rate limiter. */
export const apiLimiter = createTierLimiter(RATE_LIMIT_TIERS.api);
