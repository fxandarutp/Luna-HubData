/**
 * Lightweight helpers for syncing UI filter, sort, tab, and pagination state
 * with the browser URL query string using history.replaceState (never polluting history).
 */

export function readEnumParam<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = params.get(key);
  if (!raw) return fallback;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function readStringParam(
  params: URLSearchParams,
  key: string,
  fallback = '',
): string {
  const raw = params.get(key);
  return raw !== null ? raw.trim() : fallback;
}

export function readPositiveIntParam(
  params: URLSearchParams,
  key: string,
  fallback = 1,
): number {
  const raw = params.get(key);
  if (!raw) return fallback;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1) return fallback;
  return num;
}

/**
 * Builds a clean query string (without leading '?') omitting keys whose values
 * are empty, null, undefined, or equal to the supplied default value.
 */
export function buildCleanSearch(
  values: Record<string, string | number | boolean | null | undefined>,
  defaults: Record<string, string | number | boolean | null | undefined> = {},
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    const str = String(value).trim();
    if (!str) continue;
    const def = defaults[key];
    if (def !== undefined && def !== null && str === String(def).trim()) continue;
    params.set(key, str);
  }
  return params.toString();
}

/**
 * Safely replaces the current browser URL query string without triggering navigation
 * or adding extra entries to browser history.
 */
export function replaceUrlSearch(
  values: Record<string, string | number | boolean | null | undefined>,
  defaults: Record<string, string | number | boolean | null | undefined> = {},
): void {
  if (typeof window === 'undefined') return;
  const qs = buildCleanSearch(values, defaults);
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(window.history.state, '', nextUrl);
  }
}

export function getWindowSearchParams(): URLSearchParams {
  if (typeof window === 'undefined') return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}
