import {
  cleanExcelValue,
  escapeCsvCell,
  formatContact62,
  parseBoolSafe,
  parseNumberSafe,
} from './formatters.ts';

export type NormalizedPosStatus = 'Active' | 'Suspend' | 'Trial' | 'Process';
export type NormalizedTransactionType = 'NEW_SUBSCRIPTION' | 'RENEWAL';

export interface ImportRowError {
  rowNumber: number;
  outletId: string;
  merchantName: string;
  reason: string;
}

export interface ImportSummaryCounts {
  totalRowsRead: number;
  outletsCreated: number;
  outletsUpdated: number;
  subscriptionsImported: number;
  statusCounts: Record<NormalizedPosStatus, number>;
  transactionCounts: Record<NormalizedTransactionType, number>;
  qrisRecords: number;
  referencesAdded: number;
  skippedErrors: number;
  cleanedErrorCells: number;
  ignoredLarkRows: number;
  errors: ImportRowError[];
}

export interface ParsedQrisDraft {
  pjpProvider: string;
  mid: string;
  nmid: string;
  qrisType: 'DYNAMIC' | 'STATIC';
  subDate: string | null;
  qrisStatus: 'On-boarding' | 'Process' | 'Active' | 'Testing' | 'Rejected';
  usageStatus: 'In-use' | 'No Longer' | 'Not Yet' | 'Infrequent';
  supportName: string;
  supportStatus: 'Done' | 'Reject' | 'Hold';
  supportReason: string;
  isPrimary: boolean;
}

export interface ParsedSubscriptionRow {
  rowNumber: number;
  merchantId: string;
  outletId: string;
  merchantName: string;
  typeOfBusiness: string;
  province: string;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  ktpStatus: string;
  picName: string;
  birthDate: string | null;
  contact: string;
  contact62: string;
  email: string;
  joinDate: string | null;
  lastLogin: string | null;
  transactionType: NormalizedTransactionType;
  invDate: string | null;
  endDate: string | null;
  lifetime: number;
  durasi: number;
  renewal: boolean;
  merchantOnboard: boolean;
  posStatus: NormalizedPosStatus;
  salesName: string;
  leadSource: string;
  salesRevenue: number;
  referralDevice: number;
  netSales: number;
  mrr: number;
  suspendFuDate: string | null;
  merchantSuspendNote: string;
  suspendNote: string;
  qris?: ParsedQrisDraft;
}

export interface GroupedOutletImport {
  outletId: string;
  merchantId: string;
  merchantName: string;
  typeOfBusiness: string;
  province: string;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  ktpStatus: string;
  picName: string;
  birthDate: string | null;
  contact: string;
  contact62: string;
  email: string;
  joinDate: string | null;
  lastLogin: string | null;
  subscriptions: Array<{
    transactionType: NormalizedTransactionType;
    periodSequence: number;
    isCurrent: boolean;
    invDate: string | null;
    endDate: string | null;
    lifetime: number;
    durasi: number;
    renewal: boolean;
    merchantOnboard: boolean;
    posStatus: NormalizedPosStatus;
    salesName: string;
    leadSource: string;
    salesRevenue: number;
    referralDevice: number;
    netSales: number;
    mrr: number;
    suspendFuDate: string | null;
    merchantSuspendNote: string;
    suspendNote: string;
  }>;
  qrisMids: ParsedQrisDraft[];
}

/**
 * Expands simple scientific notation strings (e.g. "6.28123456789e+12") to plain integer digit strings
 * without rounding digits that JS still represents.
 */
function expandScientificString(raw: string): string {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(raw.trim());
  if (!match) return raw;
  const [, sign, intPart, fracPart = '', expStr] = match;
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || exp < 0 || exp > 40) return raw;
  const digits = intPart + fracPart;
  const decimalPos = intPart.length + exp;
  if (decimalPos >= digits.length) {
    return `${sign}${digits}${'0'.repeat(decimalPos - digits.length)}`;
  }
  const intOut = digits.slice(0, decimalPos);
  const fracOut = digits.slice(decimalPos);
  if (/^0+$/.test(fracOut)) return `${sign}${intOut}`;
  return `${sign}${intOut}.${fracOut}`;
}

/**
 * Cleans identifier cells (outlet_id, merchant_id, mid, nmid, phone) from Excel:
 * - Unwraps formula/rich-text objects
 * - Expands scientific notation strings & large numbers
 * - Strips trailing ".0" / ".00" decimal artifacts from Excel numeric cells
 */
export function cleanIdString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if ('result' in val && (val as { result?: unknown }).result !== undefined) {
      return cleanIdString((val as { result?: unknown }).result);
    }
    if ('text' in val && (val as { text?: unknown }).text !== undefined) {
      return cleanIdString((val as { text?: unknown }).text);
    }
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    if (Number.isInteger(val)) {
      return expandScientificString(String(val));
    }
    const asStr = String(val);
    const expanded = /[eE]/.test(asStr) ? expandScientificString(asStr) : asStr;
    return expanded.replace(/\.0+$/, '');
  }
  const cleaned = cleanExcelValue(val);
  if (!cleaned) return '';
  const expanded = /^[+-]?\d+(?:\.\d+)?[eE][+-]?\d+$/.test(cleaned)
    ? expandScientificString(cleaned)
    : cleaned;
  // Strip trailing ".0" / ".00" ONLY when the whole value is numeric (preserve IDs like "OUT-1.0")
  if (/^[+-]?\d+\.0+$/.test(expanded)) {
    return expanded.replace(/\.0+$/, '');
  }
  return expanded;
}

/**
 * Cleans phone numbers from Excel without scientific notation and derives WhatsApp 62... format.
 */
export function formatExcelPhone(val: unknown): { contact: string; contact62: string } {
  const cleaned = cleanIdString(val);
  if (!cleaned) return { contact: '', contact62: '' };
  const contact62 = formatContact62(cleaned);
  return { contact: cleaned, contact62 };
}

/**
 * Normalizes POS Status case-insensitively with Merchant Onboard fallback when blank.
 * 'Active', 'New', 'Extend' -> 'Active'
 * 'Suspend' -> 'Suspend'
 * 'Trial' -> 'Trial'
 * 'Process' -> 'Process'
 */
export function normalizePosStatus(
  posStatusRaw: unknown,
  merchantOnboardRaw: unknown,
): { posStatus: NormalizedPosStatus; rawStatus: string } {
  const rawStatus = cleanExcelValue(posStatusRaw);
  const lower = rawStatus.toLowerCase();

  if (lower === 'active' || lower === 'new' || lower === 'extend') {
    return { posStatus: 'Active', rawStatus };
  }
  if (lower === 'suspend' || lower === 'suspended') {
    return { posStatus: 'Suspend', rawStatus };
  }
  if (lower === 'trial') {
    return { posStatus: 'Trial', rawStatus };
  }
  if (lower === 'process' || lower === 'on-boarding' || lower === 'onboarding' || lower === 'pending') {
    return { posStatus: 'Process', rawStatus };
  }

  // Fallback to Merchant Onboard (Active / Suspend) when POS Status is blank
  const onboardRaw = cleanExcelValue(merchantOnboardRaw);
  const onboardLower = onboardRaw.toLowerCase();
  if (onboardLower) {
    if (onboardLower === 'suspend' || onboardLower === 'suspended') {
      return { posStatus: 'Suspend', rawStatus };
    }
    if (parseBoolSafe(onboardRaw)) {
      return { posStatus: 'Active', rawStatus };
    }
    if (['no', 'tidak', 'false', '0', 'n', 'inactive', 'off'].includes(onboardLower)) {
      return { posStatus: 'Suspend', rawStatus };
    }
  }

  return { posStatus: 'Process', rawStatus };
}

/**
 * Reads transaction_type directly, falling back to Renewal flag or raw POS Status === 'Extend'.
 */
export function normalizeTransactionType(
  txTypeRaw: unknown,
  renewalRaw: unknown,
  rawPosStatus: string,
): NormalizedTransactionType {
  const tx = cleanExcelValue(txTypeRaw).toUpperCase().replace(/[\s-]+/g, '_');
  if (tx === 'RENEWAL' || tx === 'EXTEND' || tx === 'PAID_EXTEND') {
    return 'RENEWAL';
  }
  if (tx === 'NEW_SUBSCRIPTION' || tx === 'NEW' || tx === 'NEW_SUB') {
    return 'NEW_SUBSCRIPTION';
  }
  if (parseBoolSafe(renewalRaw) || rawPosStatus.trim().toLowerCase() === 'extend') {
    return 'RENEWAL';
  }
  return 'NEW_SUBSCRIPTION';
}

/**
 * Parses optional latitude/longitude safely, returning null when blank, invalid, or out of range.
 */
export function parseOptionalCoord(raw: unknown, min: number, max: number): number | null {
  const cleaned = cleanExcelValue(raw);
  if (!cleaned) return null;
  const num = parseNumberSafe(cleaned);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

const NUMERIC_TYPO_REGEX = /^\d+(?:\.\d+)?$/;

function normalizeQrisStatus(
  raw: string,
): 'On-boarding' | 'Process' | 'Active' | 'Testing' | 'Rejected' | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Ignore stray numeric typos like "25000.0" or "25000"
  if (NUMERIC_TYPO_REGEX.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'active' || lower === 'aktif' || lower === 'live' || lower === 'approved') {
    return 'Active';
  }
  if (lower === 'process' || lower === 'proses' || lower === 'in process' || lower === 'in-process' || lower === 'pending') {
    return 'Process';
  }
  if (lower === 'testing' || lower === 'test' || lower === 'qa') {
    return 'Testing';
  }
  if (lower === 'rejected' || lower === 'reject' || lower === 'ditolak' || lower === 'failed') {
    return 'Rejected';
  }
  if (lower === 'on-boarding' || lower === 'onboarding' || lower === 'on boarding' || lower === 'new') {
    return 'On-boarding';
  }
  return null;
}

function normalizeUsageStatus(raw: string): 'In-use' | 'No Longer' | 'Not Yet' | 'Infrequent' {
  const lower = raw.trim().toLowerCase();
  if (lower === 'in-use' || lower === 'in use' || lower === 'active') return 'In-use';
  if (lower === 'no longer' || lower === 'inactive' || lower === 'stopped') return 'No Longer';
  if (lower === 'infrequent' || lower === 'rare' || lower === 'low') return 'Infrequent';
  return 'Not Yet';
}

function normalizeSupportStatus(raw: string): 'Done' | 'Reject' | 'Hold' {
  const lower = raw.trim().toLowerCase();
  if (lower === 'done' || lower === 'completed' || lower === 'resolved') return 'Done';
  if (lower === 'reject' || lower === 'rejected') return 'Reject';
  return 'Hold';
}

/**
 * Only emits a merchant_qris_mids record when QRIS Dana Status (valid, non-numeric typo) or MID is non-empty.
 */
export function normalizeQrisDraft(input: {
  qrisStatusRaw: unknown;
  midRaw: unknown;
  nmidRaw: unknown;
  pjpRaw: unknown;
  qrisTypeRaw: unknown;
  subDate: string | null;
  usageRaw: unknown;
  supportNameRaw: unknown;
  supportStatusRaw: unknown;
  supportReasonRaw: unknown;
}): ParsedQrisDraft | undefined {
  const mid = cleanIdString(input.midRaw);
  const rawStatus = cleanExcelValue(input.qrisStatusRaw);
  const mappedStatus = normalizeQrisStatus(rawStatus);

  // Skip when both valid status and MID are empty (also drops numeric typos like 25000.0)
  if (!mappedStatus && !mid) {
    return undefined;
  }

  const pjp = cleanExcelValue(input.pjpRaw).toUpperCase() || 'DANA';
  const qrisTypeRaw = cleanExcelValue(input.qrisTypeRaw).toUpperCase();

  return {
    pjpProvider: pjp,
    mid,
    nmid: cleanIdString(input.nmidRaw),
    qrisType: qrisTypeRaw === 'STATIC' ? 'STATIC' : 'DYNAMIC',
    subDate: input.subDate,
    qrisStatus: mappedStatus ?? 'On-boarding',
    usageStatus: normalizeUsageStatus(cleanExcelValue(input.usageRaw)),
    supportName: cleanExcelValue(input.supportNameRaw),
    supportStatus: normalizeSupportStatus(cleanExcelValue(input.supportStatusRaw)),
    supportReason: cleanExcelValue(input.supportReasonRaw),
    isPrimary: true,
  };
}

/**
 * Groups parsed rows by outlet_id, sorts each outlet's subscription history chronologically
 * by inv_date / end_date, assigns sequential period_sequence (1, 2, 3...),
 * and sets is_current = true ONLY on the latest period per outlet.
 */
export function groupAndSequenceOutletRows(
  rows: ParsedSubscriptionRow[],
): GroupedOutletImport[] {
  const byOutlet = new Map<string, ParsedSubscriptionRow[]>();
  for (const row of rows) {
    const existing = byOutlet.get(row.outletId);
    if (existing) {
      existing.push(row);
    } else {
      byOutlet.set(row.outletId, [row]);
    }
  }

  const grouped: GroupedOutletImport[] = [];
  for (const [outletId, outletRows] of byOutlet.entries()) {
    const sorted = [...outletRows].sort((a, b) => {
      const aDate = a.invDate || a.endDate || '';
      const bDate = b.invDate || b.endDate || '';
      if (aDate !== bDate) {
        if (!aDate) return -1;
        if (!bDate) return 1;
        return aDate.localeCompare(bDate);
      }
      const aEnd = a.endDate || '';
      const bEnd = b.endDate || '';
      if (aEnd !== bEnd) {
        if (!aEnd) return -1;
        if (!bEnd) return 1;
        return aEnd.localeCompare(bEnd);
      }
      return a.rowNumber - b.rowNumber;
    });

    const pickLatestNonEmpty = <T>(getter: (r: ParsedSubscriptionRow) => T): T => {
      for (let i = sorted.length - 1; i >= 0; i -= 1) {
        const val = getter(sorted[i]);
        if (val !== null && val !== undefined && val !== '') return val;
      }
      return getter(sorted[sorted.length - 1]);
    };

    // Deduplicate QRIS MIDs within the same outlet, preferring the latest row for identical (PJP, MID)
    const qrisMap = new Map<string, ParsedQrisDraft>();
    for (const r of sorted) {
      if (!r.qris) continue;
      const key = `${r.qris.pjpProvider}::${r.qris.mid}`;
      qrisMap.set(key, { ...r.qris, isPrimary: false });
    }
    const qrisMids = Array.from(qrisMap.values());
    if (qrisMids.length > 0) {
      qrisMids[0].isPrimary = true;
    }

    const subscriptions = sorted.map((r, idx) => ({
      transactionType: r.transactionType,
      periodSequence: idx + 1,
      isCurrent: idx === sorted.length - 1,
      invDate: r.invDate,
      endDate: r.endDate,
      lifetime: r.lifetime,
      durasi: r.durasi,
      renewal: r.renewal,
      merchantOnboard: r.merchantOnboard,
      posStatus: r.posStatus,
      salesName: r.salesName,
      leadSource: r.leadSource,
      salesRevenue: r.salesRevenue,
      referralDevice: r.referralDevice,
      netSales: r.netSales,
      mrr: r.mrr,
      suspendFuDate: r.suspendFuDate,
      merchantSuspendNote: r.merchantSuspendNote,
      suspendNote: r.suspendNote,
    }));

    grouped.push({
      outletId,
      merchantId: pickLatestNonEmpty((r) => r.merchantId),
      merchantName: pickLatestNonEmpty((r) => r.merchantName),
      typeOfBusiness: pickLatestNonEmpty((r) => r.typeOfBusiness),
      province: pickLatestNonEmpty((r) => r.province),
      city: pickLatestNonEmpty((r) => r.city),
      address: pickLatestNonEmpty((r) => r.address),
      latitude: pickLatestNonEmpty((r) => r.latitude),
      longitude: pickLatestNonEmpty((r) => r.longitude),
      ktpStatus: pickLatestNonEmpty((r) => r.ktpStatus) || 'Pending',
      picName: pickLatestNonEmpty((r) => r.picName),
      birthDate: pickLatestNonEmpty((r) => r.birthDate),
      contact: pickLatestNonEmpty((r) => r.contact),
      contact62: pickLatestNonEmpty((r) => r.contact62),
      email: pickLatestNonEmpty((r) => r.email),
      joinDate: pickLatestNonEmpty((r) => r.joinDate),
      lastLogin: pickLatestNonEmpty((r) => r.lastLogin),
      subscriptions,
      qrisMids,
    });
  }

  return grouped;
}

/**
 * Formats import row errors into a downloadable CSV (with UTF-8 BOM and formula-injection escaping).
 */
export function buildImportErrorsCsv(errors: ImportRowError[]): string {
  const header = ['Row Number', 'Outlet ID', 'Merchant Name', 'Reason'].map(escapeCsvCell).join(',');
  const lines = [header];
  for (const err of errors) {
    lines.push([err.rowNumber, err.outletId, err.merchantName, err.reason].map(escapeCsvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}
