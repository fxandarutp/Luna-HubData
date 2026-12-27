import type { AuditAction, AuditFieldChange } from '../shared/types.ts';

const IGNORED_DIFF_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'updated_at',
  'created_at',
]);

const SENSITIVE_KEY_PATTERN = /(password|passphrase|secret|token|hash|credential|api_?key)/i;

export function isSensitiveField(field: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(field);
}

/**
 * Normalizes values for equality comparison and safe JSON serialization.
 */
function normalizeValue(val: unknown): unknown {
  if (val === undefined || val === null) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.toISOString();
  if (typeof val === 'string') return val === '' ? null : val;
  if (typeof val === 'number' && !Number.isFinite(val)) return null;
  return val;
}

/**
 * Masks sensitive values (passwords, hashes, tokens) so secrets never enter audit logs.
 */
export function sanitizeAuditValue(field: string, value: unknown): unknown {
  const normalized = normalizeValue(value);
  if (normalized === null) return null;
  if (isSensitiveField(field)) return '[REDACTED]';
  return normalized;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  const na = normalizeValue(a);
  const nb = normalizeValue(b);
  if (na === nb) return true;
  if (na === null || nb === null) return false;
  if (typeof na === 'object' && typeof nb === 'object') {
    return JSON.stringify(na) === JSON.stringify(nb);
  }
  return false;
}

/**
 * Computes field-level diff entries between `before` and `after` objects.
 * - CREATE / IMPORT / EXPORT / LOGIN: pass `before = null`, `after = snapshot`.
 * - DELETE: pass `before = snapshot`, `after = null`.
 * - UPDATE / PERMISSION_CHANGE: pass both; unchanged fields are omitted.
 */
export function computeFieldDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): AuditFieldChange[] {
  const hasBefore = Boolean(before && typeof before === 'object');
  const hasAfter = Boolean(after && typeof after === 'object');
  const changes: AuditFieldChange[] = [];

  if (!hasBefore && hasAfter && after) {
    for (const [field, rawAfter] of Object.entries(after)) {
      if (IGNORED_DIFF_KEYS.has(field)) continue;
      const sanitized = sanitizeAuditValue(field, rawAfter);
      if (sanitized === null) continue;
      changes.push({ field, before: null, after: sanitized });
    }
    return changes;
  }

  if (hasBefore && !hasAfter && before) {
    for (const [field, rawBefore] of Object.entries(before)) {
      if (IGNORED_DIFF_KEYS.has(field)) continue;
      const sanitized = sanitizeAuditValue(field, rawBefore);
      if (sanitized === null) continue;
      changes.push({ field, before: sanitized, after: null });
    }
    return changes;
  }

  if (hasBefore && hasAfter && before && after) {
    const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const field of allKeys) {
      if (IGNORED_DIFF_KEYS.has(field)) continue;
      const rawBefore = before[field];
      const rawAfter = after[field];
      if (valuesEqual(rawBefore, rawAfter)) continue;
      changes.push({
        field,
        before: sanitizeAuditValue(field, rawBefore),
        after: sanitizeAuditValue(field, rawAfter),
      });
    }
  }

  return changes;
}

/**
 * Formats an audit value cleanly for human display in tables, modals, and exports.
 */
export function formatAuditValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return new Intl.NumberFormat('id-ID').format(val);
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

/**
 * Builds a concise human-readable field label (e.g., "posStatus" -> "POS Status", "sales_name" -> "Sales Name").
 */
export function formatAuditFieldLabel(field: string): string {
  const map: Record<string, string> = {
    merchantId: 'Merchant ID',
    outletId: 'Outlet ID',
    merchantName: 'Merchant Name',
    typeOfBusiness: 'Business Type',
    city: 'City',
    address: 'Address',
    latitude: 'Latitude',
    longitude: 'Longitude',
    ktpStatus: 'KTP Status',
    picName: 'PIC Name',
    contact62: 'Contact (62)',
    birthDate: 'Birth Date',
    joinDate: 'Join Date',
    lastLogin: 'Last Login',
    posStatus: 'POS Status',
    invDate: 'Invoice Date',
    endDate: 'End Date',
    salesName: 'Sales Name',
    leadSource: 'Lead Source',
    salesRevenue: 'Sales Revenue',
    referralDevice: 'Referral / Device',
    netSales: 'Net Sales',
    mrr: 'MRR',
    durasi: 'Durasi (mo)',
    lifetime: 'Lifetime (mo)',
    merchantOnboard: 'Merchant Onboarded',
    suspendFuDate: 'Suspend FU Date',
    suspendNote: 'Suspend Note',
    merchantSuspendNote: 'Suspend Remarks',
    transactionType: 'Transaction Type',
    periodSequence: 'Sequence',
    isCurrent: 'Current Period',
    pjpProvider: 'PJP Provider',
    mid: 'MID',
    nmid: 'NMID',
    qrisType: 'QRIS Type',
    subDate: 'Submission Date',
    qrisStatus: 'QRIS Status',
    usageStatus: 'Usage Status',
    supportName: 'Support Name',
    supportStatus: 'Support Status',
    supportReason: 'Support Reason',
    isPrimary: 'Primary MID',
    passwordHash: 'Password',
    isActive: 'Active Status',
    canView: 'Can View',
    canCreate: 'Can Create',
    canEdit: 'Can Edit',
    canDelete: 'Can Delete',
    canExport: 'Can Export',
    moduleKey: 'Module',
    firebaseUid: 'Google UID',
    ipAddress: 'IP Address',
    userAgent: 'User Agent',
  };
  if (map[field]) return map[field];
  return field
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Generates a short summary line from an action and list of field diffs.
 */
export function summarizeAuditChanges(
  action: AuditAction | string,
  changes: AuditFieldChange[],
  fallbackDetails?: string | null,
): string {
  if (fallbackDetails && fallbackDetails.trim()) return fallbackDetails.trim();
  if (!changes.length) return `${action} recorded`;

  if (action === 'UPDATE' || action === 'PERMISSION_CHANGE') {
    const names = changes.map((c) => formatAuditFieldLabel(c.field));
    if (names.length <= 2) return `Changed ${names.join(', ')}`;
    return `Changed ${names.slice(0, 2).join(', ')} (+${names.length - 2} more)`;
  }
  if (action === 'CREATE') {
    return `Created record (${changes.length} fields)`;
  }
  if (action === 'DELETE') {
    return `Deleted record (${changes.length} fields archived)`;
  }
  return changes
    .slice(0, 3)
    .map((c) => `${formatAuditFieldLabel(c.field)}: ${formatAuditValue(c.after ?? c.before)}`)
    .join(' · ');
}

/**
 * Formats audit entity_label including both parent Merchant ID and unique Outlet ID.
 * Example: "Ulubelu Coffee Toko (Merchant: MRC-012 | Outlet: 25982)"
 */
export function formatMerchantEntityLabel(
  merchantName: string,
  merchantId: string | null | undefined,
  outletId: string,
): string {
  const cleanName = (merchantName || '').trim() || 'Unknown Merchant';
  const cleanMerchantId = (merchantId || '').trim();
  const cleanOutletId = (outletId || '').trim();
  if (cleanMerchantId && cleanOutletId) {
    return `${cleanName} (Merchant: ${cleanMerchantId} | Outlet: ${cleanOutletId})`;
  }
  if (cleanOutletId) {
    return `${cleanName} (Outlet: ${cleanOutletId})`;
  }
  if (cleanMerchantId) {
    return `${cleanName} (Merchant: ${cleanMerchantId})`;
  }
  return cleanName;
}

