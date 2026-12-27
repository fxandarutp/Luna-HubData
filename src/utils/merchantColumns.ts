export type MerchantCoreColumnKey = 'outletId' | 'merchantName' | 'posStatus';

export type MerchantOptionalColumnKey =
  | 'merchantId'
  | 'province'
  | 'salesName'
  | 'primaryQris'
  | 'netSales'
  | 'mrr'
  | 'city'
  | 'picName'
  | 'email'
  | 'leadSource'
  | 'ktpStatus'
  | 'invDate'
  | 'endDate'
  | 'joinDate'
  | 'lastLogin';

export type MerchantColumnKey = MerchantCoreColumnKey | MerchantOptionalColumnKey;

export type MerchantColumnGroup = 'core' | 'standard' | 'additional';

export interface MerchantColumnDef {
  key: MerchantColumnKey;
  label: string;
  group: MerchantColumnGroup;
  defaultVisible: boolean;
  locked?: boolean;
  sortKey?: string;
  align?: 'left' | 'right';
}

export const MERCHANT_COLUMNS_STORAGE_KEY = 'lunahd.merchants.visibleColumns.v1';

export const MERCHANT_TABLE_COLUMNS: readonly MerchantColumnDef[] = [
  // Core (always shown)
  { key: 'outletId', label: 'Outlet ID', group: 'core', defaultVisible: true, locked: true, sortKey: 'outletId' },
  { key: 'merchantName', label: 'Merchant', group: 'core', defaultVisible: true, locked: true, sortKey: 'merchantName' },
  { key: 'posStatus', label: 'Status', group: 'core', defaultVisible: true, locked: true, sortKey: 'posStatus' },

  // Standard optional columns (visible by default)
  { key: 'merchantId', label: 'Merchant ID', group: 'standard', defaultVisible: true, sortKey: 'merchantId' },
  { key: 'province', label: 'Province', group: 'standard', defaultVisible: true, sortKey: 'province' },
  { key: 'salesName', label: 'Sales', group: 'standard', defaultVisible: true, sortKey: 'salesName' },
  { key: 'primaryQris', label: 'Primary PJP & MID', group: 'standard', defaultVisible: true },
  { key: 'netSales', label: 'Net Sales', group: 'standard', defaultVisible: true, sortKey: 'netSales', align: 'right' },
  { key: 'mrr', label: 'MRR', group: 'standard', defaultVisible: true, sortKey: 'mrr', align: 'right' },

  // Additional optional columns (hidden by default)
  { key: 'city', label: 'City', group: 'additional', defaultVisible: false },
  { key: 'picName', label: 'PIC Name', group: 'additional', defaultVisible: false },
  { key: 'email', label: 'Email', group: 'additional', defaultVisible: false },
  { key: 'leadSource', label: 'Lead Source', group: 'additional', defaultVisible: false },
  { key: 'ktpStatus', label: 'KTP Status', group: 'additional', defaultVisible: false },
  { key: 'invDate', label: 'Invoice Date', group: 'additional', defaultVisible: false },
  { key: 'endDate', label: 'End Date', group: 'additional', defaultVisible: false },
  { key: 'joinDate', label: 'Join Date', group: 'additional', defaultVisible: false },
  { key: 'lastLogin', label: 'Last Login', group: 'additional', defaultVisible: false },
] as const;

const OPTIONAL_COLUMN_KEYS: readonly MerchantOptionalColumnKey[] = MERCHANT_TABLE_COLUMNS.filter(
  (c): c is MerchantColumnDef & { key: MerchantOptionalColumnKey } => !c.locked,
).map((c) => c.key);

const OPTIONAL_COLUMN_KEY_SET = new Set<string>(OPTIONAL_COLUMN_KEYS);

const DEFAULT_OPTIONAL_COLUMNS: readonly MerchantOptionalColumnKey[] = MERCHANT_TABLE_COLUMNS.filter(
  (c): c is MerchantColumnDef & { key: MerchantOptionalColumnKey } => !c.locked && c.defaultVisible,
).map((c) => c.key);

export const CORE_COLUMN_COUNT = MERCHANT_TABLE_COLUMNS.filter((c) => c.locked).length;
export const TOTAL_COLUMN_COUNT = MERCHANT_TABLE_COLUMNS.length;

/**
 * Returns the default set of visible optional columns in canonical table order.
 */
export function getDefaultOptionalColumns(): MerchantOptionalColumnKey[] {
  return [...DEFAULT_OPTIONAL_COLUMNS];
}

/**
 * Returns all toggleable optional column keys in canonical table order.
 */
export function getAllOptionalColumns(): MerchantOptionalColumnKey[] {
  return [...OPTIONAL_COLUMN_KEYS];
}

/**
 * Validates and normalizes persisted column keys into canonical order without duplicates or unknowns.
 * Returns default columns if the payload is not an array.
 */
export function normalizeOptionalColumns(raw: unknown): MerchantOptionalColumnKey[] {
  if (!Array.isArray(raw)) {
    return getDefaultOptionalColumns();
  }
  const allowed = new Set<string>();
  for (const entry of raw) {
    if (typeof entry === 'string' && OPTIONAL_COLUMN_KEY_SET.has(entry)) {
      allowed.add(entry);
    }
  }
  return OPTIONAL_COLUMN_KEYS.filter((k) => allowed.has(k));
}

/**
 * Toggles a single optional column while preserving canonical order.
 */
export function toggleOptionalColumn(
  current: readonly MerchantOptionalColumnKey[],
  key: MerchantOptionalColumnKey,
): MerchantOptionalColumnKey[] {
  const next = new Set<MerchantOptionalColumnKey>(current);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return OPTIONAL_COLUMN_KEYS.filter((k) => next.has(k));
}

/**
 * Returns true when the current selection matches the built-in default columns.
 */
export function isDefaultColumnSelection(current: readonly MerchantOptionalColumnKey[]): boolean {
  if (current.length !== DEFAULT_OPTIONAL_COLUMNS.length) return false;
  const set = new Set<MerchantOptionalColumnKey>(current);
  return DEFAULT_OPTIONAL_COLUMNS.every((k) => set.has(k));
}

/**
 * Computes the total visible column count (core locked columns + active optional columns).
 */
export function getTotalVisibleColumnCount(current: readonly MerchantOptionalColumnKey[]): number {
  const valid = normalizeOptionalColumns(current);
  return CORE_COLUMN_COUNT + valid.length;
}

/**
 * Formats an ISO date or timestamp string cleanly as YYYY-MM-DD, or null when missing.
 */
export function formatTableDate(value: string | null | undefined): string {
  if (!value) return '—';
  const trimmed = String(value).trim();
  if (!trimmed) return '—';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : trimmed;
}

/**
 * Loads saved visible optional columns from localStorage, falling back to defaults safely.
 */
export function loadOptionalColumnsFromStorage(): MerchantOptionalColumnKey[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return getDefaultOptionalColumns();
    }
    const raw = window.localStorage.getItem(MERCHANT_COLUMNS_STORAGE_KEY);
    if (raw === null) return getDefaultOptionalColumns();
    return normalizeOptionalColumns(JSON.parse(raw));
  } catch {
    return getDefaultOptionalColumns();
  }
}

/**
 * Persists visible optional columns to localStorage safely.
 */
export function saveOptionalColumnsToStorage(columns: readonly MerchantOptionalColumnKey[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      MERCHANT_COLUMNS_STORAGE_KEY,
      JSON.stringify(normalizeOptionalColumns(columns)),
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
