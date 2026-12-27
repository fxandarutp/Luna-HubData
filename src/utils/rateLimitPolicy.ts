export interface RateLimitTierConfig {
  id: 'auth' | 'backup' | 'whatsappBatch' | 'api';
  label: string;
  windowMs: number;
  max: number;
  message: string;
}

/**
 * Centralized IP-based rate-limit policies for LUNAHD.
 * Sensitive endpoints (auth, backups/exports/imports, batch WhatsApp triggers)
 * use tighter 15-minute windows to mitigate brute-force and DoS abuse.
 */
export const RATE_LIMIT_TIERS: Record<RateLimitTierConfig['id'], RateLimitTierConfig> = {
  auth: {
    id: 'auth',
    label: 'Authentication',
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Too many authentication attempts from this IP. Please wait before trying again.',
  },
  backup: {
    id: 'backup',
    label: 'Backup & Export',
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many backup, export, or import requests from this IP. Please wait before retrying.',
  },
  whatsappBatch: {
    id: 'whatsappBatch',
    label: 'Batch WhatsApp Triggers',
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Batch WhatsApp reminder limit reached for this IP. Please wait before triggering another batch.',
  },
  api: {
    id: 'api',
    label: 'General API',
    windowMs: 60 * 1000,
    max: 200,
    message: 'Too many requests. Please slow down.',
  },
};

/**
 * Normalizes a raw IP address (or comma-separated X-Forwarded-For value)
 * to a clean canonical IP string suitable for rate-limit bucketing.
 */
export function normalizeClientIp(raw: string | string[] | undefined | null): string {
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first || typeof first !== 'string') return 'unknown';

  let candidate = first.split(',')[0].trim();
  if (!candidate) return 'unknown';

  // Strip surrounding brackets on IPv6 literals: [::1]:3000 -> ::1
  if (candidate.startsWith('[')) {
    const closeIdx = candidate.indexOf(']');
    if (closeIdx > 1) {
      candidate = candidate.slice(1, closeIdx);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // Strip port suffix from IPv4:port
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }

  // Normalize IPv4-mapped IPv6 literals (::ffff:127.0.0.1 -> 127.0.0.1)
  if (candidate.toLowerCase().startsWith('::ffff:')) {
    const mapped = candidate.slice(7);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(mapped)) {
      candidate = mapped;
    }
  }

  return candidate.slice(0, 64) || 'unknown';
}

/**
 * Computes a positive integer Retry-After delay in seconds from a reset timestamp.
 */
export function computeRetryAfterSeconds(
  resetTime: Date | undefined,
  windowMs: number,
  nowMs: number = Date.now(),
): number {
  if (resetTime instanceof Date && !Number.isNaN(resetTime.getTime())) {
    return Math.max(1, Math.ceil((resetTime.getTime() - nowMs) / 1000));
  }
  return Math.max(1, Math.ceil(windowMs / 1000));
}
