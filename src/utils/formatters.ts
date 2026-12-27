const EXCEL_ERROR_TOKENS = new Set([
  '#N/A',
  '#REF!',
  '#VALUE!',
  '#DIV/0!',
  '#NAME?',
  '#NULL!',
  '#NUM!',
  '#GETTING_DATA',
  '#SPILL!',
  '#CALC!',
]);

/**
 * Cleans legacy Excel formula error strings and trims whitespace.
 */
export function cleanExcelValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if ('result' in val && (val as { result?: unknown }).result !== undefined) {
      return cleanExcelValue((val as { result?: unknown }).result);
    }
    if ('text' in val && (val as { text?: unknown }).text !== undefined) {
      return cleanExcelValue((val as { text?: unknown }).text);
    }
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return val.toISOString().slice(0, 10);
    }
    return '';
  }
  const str = String(val).trim();
  if (!str) return '';
  if (EXCEL_ERROR_TOKENS.has(str.toUpperCase())) return '';
  return str;
}

/**
 * Normalizes Indonesian phone numbers into 628... format for WhatsApp/contact_62.
 */
export function formatContact62(raw: unknown): string {
  const cleaned = cleanExcelValue(raw);
  if (!cleaned) return '';
  const digits = cleaned.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

/**
 * Computes Net Sales and MRR strictly from Sales Revenue, Referral/Device, and Durasi.
 */
export function calculateBilling(
  salesRevenue: number,
  referralDevice: number,
  durasi: number,
): { netSales: number; mrr: number } {
  const rev = Number.isFinite(salesRevenue) ? salesRevenue : 0;
  const ref = Number.isFinite(referralDevice) ? referralDevice : 0;
  const months = Number.isFinite(durasi) && durasi > 0 ? durasi : 0;
  const netSales = Math.round((rev - ref) * 100) / 100;
  const mrr = months > 0 ? Math.round((netSales / months) * 100) / 100 : 0;
  return { netSales, mrr };
}

/**
 * Calculates whole/rounded month lifetime between invoice date and end date.
 */
export function calculateLifetimeMonths(
  invDate: string | null | undefined,
  endDate: string | null | undefined,
): number {
  if (!invDate || !endDate) return 0;
  const start = new Date(invDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  if (end < start) return 0;
  const yearDiff = end.getFullYear() - start.getFullYear();
  const monthDiff = end.getMonth() - start.getMonth();
  const dayDiff = end.getDate() - start.getDate();
  const total = yearDiff * 12 + monthDiff + (dayDiff >= 15 ? 1 : 0);
  return Math.max(0, total);
}

/**
 * Safely parses dates from Excel serials, ISO strings, Date objects, or DD/MM/YYYY strings.
 */
export function parseDateSafe(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Excel epoch starts 1899-12-30
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  const str = cleanExcelValue(raw);
  if (!str) return null;

  // ISO YYYY-MM-DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(str);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (!Number.isNaN(date.getTime()) && date.getUTCMonth() === Number(m) - 1) {
      return date.toISOString().slice(0, 10);
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const idMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(str);
  if (idMatch) {
    const [, d, m, y] = idMatch;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (!Number.isNaN(date.getTime()) && date.getUTCMonth() === Number(m) - 1) {
      return date.toISOString().slice(0, 10);
    }
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Safely parses numeric fields from Excel/JSON values.
 */
export function parseNumberSafe(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const str = cleanExcelValue(raw);
  if (!str) return 0;
  // Remove currency symbols and spaces
  let normalized = str.replace(/[Rp$\s]/gi, '');
  // If both comma and dot exist, decide decimal separator by last occurrence
  if (normalized.includes(',') && normalized.includes('.')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes('.')) {
    const parts = normalized.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      normalized = normalized.replace(/\./g, '');
    }
  } else if (normalized.includes(',')) {
    const parts = normalized.split(',');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
      normalized = normalized.replace(/,/g, '');
    } else {
      normalized = normalized.replace(',', '.');
    }
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Parses boolean-like values from Excel (Yes/No, TRUE/FALSE, 1/0, Ya/Tidak).
 */
export function parseBoolSafe(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  const str = cleanExcelValue(raw).toLowerCase();
  return ['true', 'yes', 'ya', '1', 'y', 'onboard', 'renewal', 'active'].includes(str);
}

/**
 * Formats Indonesian Rupiah cleanly for tabular display.
 */
export function formatIDR(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

/**
 * Compact Rupiah label for chart axes.
 */
export function formatCompactIDR(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  if (abs >= 1_000_000_000) return `Rp\u00A0${(safe / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `Rp\u00A0${(safe / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `Rp\u00A0${(safe / 1_000).toFixed(0)}rb`;
  return `Rp\u00A0${Math.round(safe)}`;
}

/**
 * Neutralizes CSV formula injection and properly escapes commas, quotes, and newlines.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

/**
 * Normalizes column header keys from legacy Excel spreadsheets (ignores punctuation/spacing/case).
 */
export function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Validates outbound webhook URLs against SSRF (HTTPS only, blocks loopback/private/link-local hosts).
 */
export function isSafeWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const rawHost = parsed.hostname.toLowerCase();
    if (!rawHost) return false;
    const host = rawHost.startsWith('[') && rawHost.endsWith(']')
      ? rawHost.slice(1, -1)
      : rawHost;
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '::' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    // Block IPv6 private (fc00::/7), link-local (fe80::/10), and IPv4-mapped literals
    if (host.includes(':')) {
      if (
        host.startsWith('fe80:') ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('::ffff:')
      ) {
        return false;
      }
    }
    // Block IPv4 loopback, private, CGNAT, multicast, and link-local ranges
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (a === 127 || a === 10 || a === 0 || a >= 224) return false;
      if (a === 169 && b === 254) return false;
      if (a === 100 && b >= 64 && b <= 127) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Formats primary & secondary QRIS MID summary for tables and Excel export.
 */
export function summarizeMids(
  mids: Array<{ pjpProvider: string; mid: string; isPrimary: boolean }>,
): {
  primaryPjp: string;
  primaryMid: string;
  extraCount: number;
  allSummary: string;
} {
  if (!mids.length) {
    return { primaryPjp: '', primaryMid: '', extraCount: 0, allSummary: '' };
  }
  const primary = mids.find((m) => m.isPrimary) ?? mids[0];
  return {
    primaryPjp: primary.pjpProvider,
    primaryMid: primary.mid,
    extraCount: Math.max(0, mids.length - 1),
    allSummary: mids
      .map((m) => `${m.pjpProvider}:${m.mid}${m.isPrimary ? ' (Primary)' : ''}`)
      .join(' | '),
  };
}

/**
 * Adds a whole number of months to a YYYY-MM-DD string, clamping day-of-month safely.
 */
export function addMonthsToDate(dateStr: string | null | undefined, months: number): string {
  const base = dateStr ? new Date(`${dateStr}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  const count = Number.isFinite(months) ? Math.round(months) : 0;
  const targetMonth = base.getUTCMonth() + count;
  const day = base.getUTCDate();
  const next = new Date(Date.UTC(base.getUTCFullYear(), targetMonth, 1));
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next.toISOString().slice(0, 10);
}

/**
 * Formats a subscription period badge label (e.g., "New Sub", "Renewal #1", "Renewal #2").
 */
export function formatSubscriptionLabel(
  transactionType: string,
  periodSequence: number,
): string {
  if (transactionType === 'RENEWAL') {
    const renewalIndex = Math.max(1, periodSequence - 1);
    return `Renewal #${renewalIndex}`;
  }
  return 'New Sub';
}

/**
 * Computes accumulated lifetime (months), total net sales, active period, and suggested next sequence.
 */
export function computeSubscriptionSummary<
  T extends {
    id: string;
    periodSequence: number;
    isCurrent: boolean;
    durasi: number;
    lifetime: number;
    netSales: number;
    endDate: string | null;
    invDate: string | null;
  },
>(history: T[]): {
  current: T | null;
  totalLifetime: number;
  totalNetSales: number;
  nextSequence: number;
  suggestedInvDate: string;
  lifetimeBreakdown: string;
} {
  if (!history.length) {
    return {
      current: null,
      totalLifetime: 0,
      totalNetSales: 0,
      nextSequence: 1,
      suggestedInvDate: new Date().toISOString().slice(0, 10),
      lifetimeBreakdown: '',
    };
  }

  const orderedAsc = [...history].sort((a, b) => {
    if (a.periodSequence !== b.periodSequence) return a.periodSequence - b.periodSequence;
    return (a.invDate || '').localeCompare(b.invDate || '');
  });

  const current =
    history.find((item) => item.isCurrent) ?? orderedAsc[orderedAsc.length - 1];

  const durations = orderedAsc.map((item) =>
    item.durasi > 0 ? item.durasi : Math.max(0, item.lifetime),
  );
  const totalLifetime = durations.reduce((sum, d) => sum + d, 0);
  const totalNetSales = Math.round(
    history.reduce((sum, item) => sum + (Number.isFinite(item.netSales) ? item.netSales : 0), 0) * 100,
  ) / 100;
  const maxSeq = orderedAsc.reduce((m, item) => Math.max(m, item.periodSequence), 0);
  const latestEndDate =
    orderedAsc[orderedAsc.length - 1]?.endDate || new Date().toISOString().slice(0, 10);

  return {
    current,
    totalLifetime,
    totalNetSales,
    nextSequence: maxSeq + 1,
    suggestedInvDate: latestEndDate,
    lifetimeBreakdown: durations.length > 1 ? durations.join(' + ') : '',
  };
}

export type DateRangePreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'this_year'
  | 'last_365_days';

export const DATE_RANGE_PRESETS: ReadonlyArray<{ key: DateRangePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'this_year', label: 'This Year' },
  { key: 'last_365_days', label: 'Last 365 Days' },
];

function toLocalDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes YYYY-MM-DD start/end bounds for a dashboard quick-filter preset using local calendar time.
 * "this_week" starts on Monday (ISO business week). "last_365_days" covers an inclusive 365-day window.
 */
export function getPresetDateRange(
  preset: DateRangePreset,
  referenceDate: Date = new Date(),
): { dateFrom: string; dateTo: string } {
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  const dateTo = toLocalDateOnly(today);

  if (preset === 'today') {
    return { dateFrom: dateTo, dateTo };
  }
  if (preset === 'this_week') {
    const dayOfWeek = today.getDay(); // 0 = Sun, 1 = Mon, ...
    const diffFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const monday = new Date(today);
    monday.setDate(today.getDate() - diffFromMonday);
    return { dateFrom: toLocalDateOnly(monday), dateTo };
  }
  if (preset === 'this_month') {
    return {
      dateFrom: toLocalDateOnly(new Date(today.getFullYear(), today.getMonth(), 1)),
      dateTo,
    };
  }
  if (preset === 'this_year') {
    return {
      dateFrom: toLocalDateOnly(new Date(today.getFullYear(), 0, 1)),
      dateTo,
    };
  }
  const start = new Date(today);
  start.setDate(today.getDate() - 364);
  return { dateFrom: toLocalDateOnly(start), dateTo };
}

/**
 * Returns the default month-to-date range (1st of current month through referenceDate) as YYYY-MM-DD strings.
 */
export function getCurrentMonthToTodayRange(referenceDate: Date = new Date()): {
  dateFrom: string;
  dateTo: string;
} {
  return getPresetDateRange('this_month', referenceDate);
}

/**
 * Identifies which quick preset (if any) matches the current dateFrom/dateTo bounds.
 */
export function detectDateRangePreset(
  dateFrom: string,
  dateTo: string,
  referenceDate: Date = new Date(),
): DateRangePreset | 'custom' | 'all' {
  if (!dateFrom && !dateTo) return 'all';
  for (const preset of DATE_RANGE_PRESETS) {
    const range = getPresetDateRange(preset.key, referenceDate);
    if (range.dateFrom === dateFrom && range.dateTo === dateTo) {
      return preset.key;
    }
  }
  return 'custom';
}

function formatShortLocalDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Formats trigger display label and subtitle for the dashboard date range picker.
 */
export function formatDateRangeDisplay(
  dateFrom: string,
  dateTo: string,
  referenceDate: Date = new Date(),
): { title: string; subtitle: string } {
  const mode = detectDateRangePreset(dateFrom, dateTo, referenceDate);
  if (mode === 'all') {
    return { title: 'All Time', subtitle: 'No date limit' };
  }
  const presetLabel = DATE_RANGE_PRESETS.find((p) => p.key === mode)?.label;
  if (dateFrom && dateTo) {
    if (dateFrom === dateTo) {
      return {
        title: presetLabel ?? formatShortLocalDate(dateFrom),
        subtitle: formatShortLocalDate(dateFrom),
      };
    }
    const fromShort = formatShortLocalDate(dateFrom);
    const toShort = formatShortLocalDate(dateTo);
    const fromYear = dateFrom.slice(0, 4);
    const toYear = dateTo.slice(0, 4);
    const compactFrom = fromYear === toYear ? fromShort.replace(` ${fromYear}`, '') : fromShort;
    return {
      title: presetLabel ?? 'Custom Range',
      subtitle: `${compactFrom} – ${toShort}`,
    };
  }
  if (dateFrom) {
    return { title: 'Custom Range', subtitle: `From ${formatShortLocalDate(dateFrom)}` };
  }
  return { title: 'Custom Range', subtitle: `Until ${formatShortLocalDate(dateTo)}` };
}


