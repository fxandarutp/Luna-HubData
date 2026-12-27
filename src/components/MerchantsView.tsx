import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  Upload,
  Plus,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  X,
  FileSpreadsheet,
  GitBranch,
  Building2,
  Store,
  Download,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatIDR, formatSubscriptionLabel } from '../utils/formatters';
import {
  buildBrandsCsv,
  buildExportFilename,
  buildMerchantsCsv,
  downloadCsvFile,
} from '../utils/csvExport';
import {
  buildImportErrorsCsv,
  type ImportSummaryCounts,
} from '../utils/excelImportRules';
import { getPosStatusBadgeStyle } from '../utils/uiConstants';
import { MerchantDrawer } from './MerchantDrawer';
import { BrandsOverviewPanel } from './merchants/BrandsOverviewPanel';
import { ColumnVisibilityDropdown } from './merchants/ColumnVisibilityDropdown';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import {
  formatTableDate,
  getAllOptionalColumns,
  getDefaultOptionalColumns,
  getTotalVisibleColumnCount,
  loadOptionalColumnsFromStorage,
  saveOptionalColumnsToStorage,
  toggleOptionalColumn,
  type MerchantOptionalColumnKey,
} from '../utils/merchantColumns';
import {
  getWindowSearchParams,
  readEnumParam,
  readPositiveIntParam,
  readStringParam,
  replaceUrlSearch,
} from '../utils/urlFilters';
import type {
  AuthUser,
  BrandsOverviewResponse,
  MasterReference,
  MerchantWithDetails,
} from '../shared/types';

const ALLOWED_POS_FILTERS = ['ALL', 'Active', 'Process', 'Trial', 'Suspend'] as const;
const ALLOWED_VIEW_MODES = ['outlets', 'brands'] as const;
const ALLOWED_SORT_DIRS = ['asc', 'desc'] as const;
const ALLOWED_SORT_COLS = [
  'createdAt',
  'merchantId',
  'outletId',
  'merchantName',
  'province',
  'posStatus',
  'salesName',
  'netSales',
  'mrr',
  'joinDate',
] as const;

interface MerchantsViewProps {
  user: AuthUser;
  references: MasterReference[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type ImportResult = ImportSummaryCounts;

export const MerchantsView: React.FC<MerchantsViewProps> = ({
  user,
  references,
  onNotify,
}) => {
  const [initialParams] = useState(() => getWindowSearchParams());
  const [initialSearch] = useState(() =>
    (initialParams.get('merchantId') ?? initialParams.get('search') ?? '').trim(),
  );
  const [search, setSearch] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [posFilter, setPosFilter] = useState<string>(() =>
    readEnumParam(initialParams, 'posStatus', ALLOWED_POS_FILTERS, 'ALL'),
  );
  const [pjpFilter, setPjpFilter] = useState<string>(
    () => readStringParam(initialParams, 'pjpProvider', 'ALL') || 'ALL',
  );
  const [sortBy, setSortBy] = useState<string>(() =>
    readEnumParam(initialParams, 'sortBy', ALLOWED_SORT_COLS, 'createdAt'),
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(() =>
    readEnumParam(initialParams, 'sortDir', ALLOWED_SORT_DIRS, 'desc'),
  );
  const [page, setPage] = useState<number>(() => readPositiveIntParam(initialParams, 'page', 1));
  const [pageDir, setPageDir] = useState<'next' | 'prev'>('next');
  const pageSize = 10;

  const [viewMode, setViewMode] = useState<'outlets' | 'brands'>(() =>
    readEnumParam(initialParams, 'view', ALLOWED_VIEW_MODES, 'outlets'),
  );
  const [visibleOptionalCols, setVisibleOptionalCols] = useState<MerchantOptionalColumnKey[]>(() =>
    loadOptionalColumnsFromStorage(),
  );
  const [brandsRefreshToken, setBrandsRefreshToken] = useState(0);
  const [items, setItems] = useState<MerchantWithDetails[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const updateVisibleOptionalCols = useCallback((next: MerchantOptionalColumnKey[]) => {
    setVisibleOptionalCols(next);
    saveOptionalColumnsToStorage(next);
  }, []);

  const handleToggleOptionalCol = useCallback((key: MerchantOptionalColumnKey) => {
    setVisibleOptionalCols((prev) => {
      const next = toggleOptionalColumn(prev, key);
      saveOptionalColumnsToStorage(next);
      return next;
    });
  }, []);

  const visibleColSet = new Set<MerchantOptionalColumnKey>(visibleOptionalCols);
  const isColVisible = (key: MerchantOptionalColumnKey) => visibleColSet.has(key);
  const totalVisibleCols = getTotalVisibleColumnCount(visibleOptionalCols);

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedMerchant, setSelectedMerchant] = useState<MerchantWithDetails | null>(null);

  // Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const importPresence = useAnimatedPresence(importOpen, 200);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canCreate = user.permissions.merchants.canCreate;

  useEffect(() => {
    const next = search;
    if (next === debouncedSearch) return;
    const t = setTimeout(() => {
      setDebouncedSearch(next);
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search, debouncedSearch]);

  useEffect(() => {
    if (window.location.pathname === '/merchants') {
      replaceUrlSearch(
        {
          view: viewMode,
          search: debouncedSearch.trim(),
          posStatus: posFilter,
          pjpProvider: pjpFilter,
          sortBy,
          sortDir,
          page,
        },
        {
          view: 'outlets',
          search: '',
          posStatus: 'ALL',
          pjpProvider: 'ALL',
          sortBy: 'createdAt',
          sortDir: 'desc',
          page: 1,
        },
      );
    }
  }, [viewMode, debouncedSearch, posFilter, pjpFilter, sortBy, sortDir, page]);

  const loadMerchants = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortBy,
        sortDir,
      });
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (posFilter !== 'ALL') qs.set('posStatus', posFilter);
      if (pjpFilter !== 'ALL') qs.set('pjpProvider', pjpFilter);

      const res = await apiRequest<{
        items: MerchantWithDetails[];
        total: number;
      }>(`/api/merchants?${qs.toString()}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load merchant list.');
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, sortDir, debouncedSearch, posFilter, pjpFilter]);

  useEffect(() => {
    void loadMerchants();
  }, [loadMerchants]);

  const openCreateDrawer = useCallback(() => {
    setSelectedMerchant(null);
    setDrawerOpen(true);
  }, []);

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const handleImportUpload = async (file: File) => {
    setImporting(true);
    setImportError('');
    setImportResult(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/merchants/import-excel', {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        body: formData,
        credentials: 'include',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setImportError(json?.error || 'Import failed.');
        return;
      }
      const summary = json as ImportResult;
      setImportResult(summary);
      const totalOutlets = summary.outletsCreated + summary.outletsUpdated;
      onNotify(
        `Imported ${totalOutlets.toLocaleString('en-US')} outlets (${summary.subscriptionsImported.toLocaleString('en-US')} subscriptions)${
          summary.skippedErrors > 0 ? ` · ${summary.skippedErrors} skipped/errors` : ''
        }`,
        'success',
      );
      void loadMerchants();
      setBrandsRefreshToken((n) => n + 1);
    } catch {
      setImportError('Network error while uploading Excel file.');
    } finally {
      setImporting(false);
    }
  };

  const handleExportFiltered = async () => {
    setExporting(true);
    try {
      if (viewMode === 'brands') {
        const qs = new URLSearchParams();
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (posFilter !== 'ALL') qs.set('posStatus', posFilter);
        if (pjpFilter !== 'ALL') qs.set('pjpProvider', pjpFilter);
        const query = qs.toString();
        const res = await apiRequest<BrandsOverviewResponse>(
          query ? `/api/merchants/brands?${query}` : '/api/merchants/brands',
        );
        if (!res.items.length) {
          onNotify('No brands match the current filters to export.', 'error');
          return;
        }
        downloadCsvFile(
          buildExportFilename('lunahd-master-brands'),
          buildBrandsCsv(res.items),
        );
        onNotify(`Exported ${res.items.length} filtered brand${res.items.length === 1 ? '' : 's'}.`);
        return;
      }

      const collected: MerchantWithDetails[] = [];
      let currentPage = 1;
      let expectedTotal = Infinity;
      while (collected.length < expectedTotal) {
        const qs = new URLSearchParams({
          page: String(currentPage),
          pageSize: '100',
          sortBy,
          sortDir,
        });
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (posFilter !== 'ALL') qs.set('posStatus', posFilter);
        if (pjpFilter !== 'ALL') qs.set('pjpProvider', pjpFilter);

        const res = await apiRequest<{
          items: MerchantWithDetails[];
          total: number;
        }>(`/api/merchants?${qs.toString()}`);
        expectedTotal = res.total;
        if (!res.items.length) break;
        collected.push(...res.items);
        if (res.items.length < 100) break;
        currentPage += 1;
      }

      if (!collected.length) {
        onNotify('No outlets match the current filters to export.', 'error');
        return;
      }
      downloadCsvFile(
        buildExportFilename('lunahd-master-outlets'),
        buildMerchantsCsv(collected),
      );
      onNotify(`Exported ${collected.length} filtered outlet${collected.length === 1 ? '' : 's'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to export filtered list.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pjpOptions = references
    .filter((r) => r.category === 'PJP_PROVIDER' && r.isActive)
    .map((r) => r.value);

  return (
    <div className="space-y-4">
      {/* Search & filter toolbar */}
      <section className="glass-filter-bar rounded-2xl px-4 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Master data view mode"
            className="inline-flex items-center p-1 rounded-xl bg-white/25 border border-purple-900/[0.07] shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'outlets'}
              onClick={() => setViewMode('outlets')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                viewMode === 'outlets'
                  ? 'bg-[#6D28D9] text-white shadow-[0_4px_12px_rgba(109,40,217,0.22)]'
                  : 'text-purple-950/60 hover:text-[#4C1D95]'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Outlets</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'brands'}
              onClick={() => setViewMode('brands')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                viewMode === 'brands'
                  ? 'bg-[#6D28D9] text-white shadow-[0_4px_12px_rgba(109,40,217,0.22)]'
                  : 'text-purple-950/60 hover:text-[#4C1D95]'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Brands</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'outlets' && (
              <ColumnVisibilityDropdown
                visibleColumns={visibleOptionalCols}
                onToggle={handleToggleOptionalCol}
                onReset={() => updateVisibleOptionalCols(getDefaultOptionalColumns())}
                onShowAll={() => updateVisibleOptionalCols(getAllOptionalColumns())}
              />
            )}

            <button
              type="button"
              onClick={() => void handleExportFiltered()}
              disabled={exporting || (viewMode === 'outlets' && !loading && total === 0)}
              title={viewMode === 'brands' ? 'Export filtered brands (CSV)' : 'Export filtered outlets (CSV)'}
              aria-label={viewMode === 'brands' ? 'Export filtered brands' : 'Export filtered outlets'}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl glass-filter-pill hover:text-[#4C1D95] cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              <Download className={`w-4 h-4 ${exporting ? 'animate-pulse' : ''}`} />
            </button>

            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setImportResult(null);
                    setImportError('');
                    setImportOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FAF8FF]/55 hover:bg-[#FAF8FF]/85 border border-[#6D28D9]/18 text-[#4C1D95] text-xs font-semibold px-3.5 py-2 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Import Excel</span>
                  <span className="sm:hidden">Import</span>
                </button>
                <button
                  type="button"
                  onClick={openCreateDrawer}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-4 py-2 shadow-[0_6px_16px_rgba(109,40,217,0.25)] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Outlet</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-purple-950/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="search"
              aria-label="Search merchants"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, name, contact, sales, or MID..."
              className="glass-filter-control w-full rounded-xl pl-10 pr-3.5 py-2"
            />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              aria-label="Filter by POS status"
              value={posFilter}
              onChange={(e) => {
                setPosFilter(e.target.value);
                setPage(1);
              }}
              className="glass-filter-control rounded-xl pl-3 py-2 flex-1 sm:flex-none"
            >
              <option value="ALL">All POS Status</option>
              <option value="Active">Active</option>
              <option value="Process">Process</option>
              <option value="Trial">Trial</option>
              <option value="Suspend">Suspend</option>
            </select>

            <select
              aria-label="Filter by PJP provider"
              value={pjpFilter}
              onChange={(e) => {
                setPjpFilter(e.target.value);
                setPage(1);
              }}
              className="glass-filter-control rounded-xl pl-3 py-2 flex-1 sm:flex-none"
            >
              <option value="ALL">All PJP Providers</option>
              {(pjpOptions.length ? pjpOptions : ['DANA', 'NETZME', 'OTHER']).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {viewMode === 'brands' ? (
        <div key="brands-view" className="anim-panel-enter">
          <BrandsOverviewPanel
            search={debouncedSearch}
            posFilter={posFilter}
            pjpFilter={pjpFilter}
            refreshToken={brandsRefreshToken}
            onOpenOutlet={async (outletUuid) => {
              try {
                const res = await apiRequest<{ merchant: MerchantWithDetails }>(
                  `/api/merchants/${outletUuid}`,
                );
                setSelectedMerchant(res.merchant);
                setDrawerOpen(true);
              } catch (err) {
                onNotify(
                  err instanceof Error ? err.message : 'Unable to open selected outlet.',
                  'error',
                );
              }
            }}
            onFilterBrandInOutlets={(merchantId) => {
              setSearch(merchantId);
              setDebouncedSearch(merchantId);
              setPage(1);
              setViewMode('outlets');
            }}
          />
        </div>
      ) : (
        <section key="outlets-view" className="glass-panel rounded-[24px] overflow-hidden anim-panel-enter">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                {isColVisible('merchantId') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('merchantId')}
                      className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                    >
                      Merchant ID <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('outletId')}
                    className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                  >
                    Outlet ID <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('merchantName')}
                    className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                  >
                    Merchant <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                {isColVisible('province') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('province')}
                      className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                    >
                      Province <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {isColVisible('city') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">City</th>
                )}
                <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('posStatus')}
                    className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                  >
                    Status <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                {isColVisible('salesName') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('salesName')}
                      className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                    >
                      Sales <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {isColVisible('leadSource') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">Lead Source</th>
                )}
                {isColVisible('picName') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">PIC Name</th>
                )}
                {isColVisible('email') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">Email</th>
                )}
                {isColVisible('ktpStatus') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">KTP Status</th>
                )}
                {isColVisible('primaryQris') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">Primary PJP & MID</th>
                )}
                {isColVisible('invDate') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">Invoice Date</th>
                )}
                {isColVisible('endDate') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">End Date</th>
                )}
                {isColVisible('joinDate') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">Join Date</th>
                )}
                {isColVisible('lastLogin') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 whitespace-nowrap">Last Login</th>
                )}
                {isColVisible('netSales') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('netSales')}
                      className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                    >
                      Net Sales <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {isColVisible('mrr') && (
                  <th className="px-2 first:pl-4 last:pr-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('mrr')}
                      className="inline-flex items-center gap-1 hover:text-[#4C1D95] cursor-pointer"
                    >
                      MRR <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody
              key={loading ? 'loading' : `page-${page}-${sortBy}-${sortDir}`}
              className={`divide-y divide-purple-950/[0.08] text-[13px] ${
                loading ? '' : pageDir === 'prev' ? 'anim-page-row-prev' : 'anim-page-row-next'
              }`}
            >
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={totalVisibleCols} className="px-4 py-3.5">
                      <div className="h-5 w-full glass-shimmer rounded-md" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={totalVisibleCols} className="px-4 py-12 text-center text-sm text-[#4C476B]">
                    No matching outlets found. Try adjusting your search or filters.
                  </td>
                </tr>
              ) : (
                items.map((m) => {
                  const sub = m.subscription;
                  const status = sub?.posStatus || 'Process';
                  const hasDup = Boolean(
                    m.duplicates?.outletId || m.duplicates?.contact || m.duplicates?.email,
                  );
                  const groupCount = m.merchantOutletCount ?? 1;
                  return (
                    <tr
                      key={m.id}
                      onClick={() => {
                        setSelectedMerchant(m);
                        setDrawerOpen(true);
                      }}
                      className="hover:bg-purple-500/[0.06] cursor-pointer transition-colors"
                    >
                      {isColVisible('merchantId') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 whitespace-nowrap">
                          {m.merchantId ? (
                            <div className="flex flex-col items-start gap-0.5">
                              <span className="font-mono text-xs font-medium text-[#1E1B4B]">
                                {m.merchantId}
                              </span>
                              {groupCount > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSearch(m.merchantId);
                                    setPage(1);
                                  }}
                                  title={`Filter all ${groupCount} outlets under ${m.merchantId}`}
                                  className="inline-flex items-center gap-1 rounded bg-[#EDE9FE] hover:bg-[#DDD6FE] text-[#4C1D95] text-[10px] font-semibold px-1.5 py-0.5 cursor-pointer tabular-nums"
                                >
                                  <GitBranch className="w-2.5 h-2.5" />
                                  {groupCount} outlets
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-[#94A3B8]">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-2 first:pl-4 last:pr-4 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1 font-mono text-xs font-semibold text-[#4C1D95]">
                          <span>{m.outletId}</span>
                          {hasDup && (
                            <span title="Duplicate contact, email, or Outlet ID detected">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 first:pl-4 last:pr-4 py-2.5 min-w-[150px] max-w-[205px]">
                        <div className="font-semibold text-[#1E1B4B] leading-snug truncate" title={m.merchantName}>
                          {m.merchantName}
                        </div>
                        <div className="text-[11px] text-[#4C476B] truncate">
                          {m.typeOfBusiness || 'Uncategorized'}
                          {m.contact62 ? ` · ${m.contact62}` : ''}
                        </div>
                      </td>
                      {isColVisible('province') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs text-[#1E1B4B] max-w-[115px] truncate whitespace-nowrap" title={m.province || undefined}>
                          {m.province || '—'}
                        </td>
                      )}
                      {isColVisible('city') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs text-[#1E1B4B] max-w-[125px] truncate whitespace-nowrap" title={m.city || undefined}>
                          {m.city || '—'}
                        </td>
                      )}
                      <td className="px-2 first:pl-4 last:pr-4 py-2.5 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-0.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getPosStatusBadgeStyle(status)}`}
                          >
                            {status}
                          </span>
                          {(m.subscriptions?.length ?? 0) > 1 && sub && (
                            <span className="text-[10px] font-medium text-[#6D28D9] tabular-nums">
                              {formatSubscriptionLabel(sub.transactionType, sub.periodSequence)} · {m.totalLifetime} mo
                            </span>
                          )}
                        </div>
                      </td>
                      {isColVisible('salesName') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs text-[#1E1B4B] max-w-[110px] truncate whitespace-nowrap" title={sub?.salesName || undefined}>
                          {sub?.salesName || '—'}
                        </td>
                      )}
                      {isColVisible('leadSource') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs text-[#4C476B] max-w-[120px] truncate whitespace-nowrap" title={sub?.leadSource || undefined}>
                          {sub?.leadSource || '—'}
                        </td>
                      )}
                      {isColVisible('picName') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs text-[#1E1B4B] max-w-[130px] truncate whitespace-nowrap" title={m.picName || undefined}>
                          {m.picName || '—'}
                        </td>
                      )}
                      {isColVisible('email') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs text-[#4C476B] max-w-[175px] truncate whitespace-nowrap" title={m.email || undefined}>
                          {m.email || '—'}
                        </td>
                      )}
                      {isColVisible('ktpStatus') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 whitespace-nowrap">
                          {m.ktpStatus ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-purple-900/10 bg-[#FAF8FF]/60 text-[11px] font-medium text-[#4C1D95]">
                              {m.ktpStatus}
                            </span>
                          ) : (
                            <span className="text-xs text-[#4C476B]">—</span>
                          )}
                        </td>
                      )}
                      {isColVisible('primaryQris') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 whitespace-nowrap">
                          {m.primaryMid ? (
                            <div className="inline-flex items-center gap-1">
                              <span className="text-[10px] font-bold text-[#4C1D95] bg-[#EDE9FE] px-1.5 py-0.5 rounded">
                                {m.primaryPjp}
                              </span>
                              <span className="font-mono text-[11px] text-[#1E1B4B]">
                                {m.primaryMid}
                              </span>
                              {m.extraMidCount > 0 && (
                                <span
                                  title={`${m.qrisMids.length} total QRIS MIDs attached`}
                                  className="font-mono text-[10px] font-bold px-1 py-0.5 rounded bg-[#6D28D9] text-white"
                                >
                                  +{m.extraMidCount}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-[#4C476B]">No MID</span>
                          )}
                        </td>
                      )}
                      {isColVisible('invDate') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs font-mono text-[#4C476B] tabular-nums whitespace-nowrap">
                          {formatTableDate(sub?.invDate)}
                        </td>
                      )}
                      {isColVisible('endDate') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs font-mono text-[#1E1B4B] tabular-nums whitespace-nowrap">
                          {formatTableDate(sub?.endDate)}
                        </td>
                      )}
                      {isColVisible('joinDate') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs font-mono text-[#4C476B] tabular-nums whitespace-nowrap">
                          {formatTableDate(m.joinDate)}
                        </td>
                      )}
                      {isColVisible('lastLogin') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-xs font-mono text-[#4C476B] tabular-nums whitespace-nowrap">
                          {formatTableDate(m.lastLogin)}
                        </td>
                      )}
                      {isColVisible('netSales') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-right text-xs font-medium text-[#1E1B4B] tabular-nums whitespace-nowrap">
                          <div>{formatIDR(m.totalNetSales || (sub?.netSales ?? 0))}</div>
                          {(m.subscriptions?.length ?? 0) > 1 && (
                            <div className="text-[10px] text-[#4C476B]">
                              {m.subscriptions.length} periods
                            </div>
                          )}
                        </td>
                      )}
                      {isColVisible('mrr') && (
                        <td className="px-2 first:pl-4 last:pr-4 py-2.5 text-right text-xs font-bold text-[#4C1D95] tabular-nums whitespace-nowrap">
                          {formatIDR(sub?.mrr ?? 0)}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="px-4 py-3 border-t border-purple-900/10 flex items-center justify-between text-xs text-[#4C476B]">
          <span className="tabular-nums">
            Showing {items.length} of {total} outlets
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setPageDir('prev');
                setPage((p) => Math.max(1, p - 1));
              }}
              className="p-1.5 rounded-lg hover:bg-[#EDE9FE] text-[#4C1D95] disabled:opacity-40 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-semibold text-[#1E1B4B] tabular-nums min-w-[3.2rem] text-center">
              <span key={page} className="anim-page-num-pop">{page}</span> / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => {
                setPageDir('next');
                setPage((p) => Math.min(totalPages, p + 1));
              }}
              className="p-1.5 rounded-lg hover:bg-[#EDE9FE] text-[#4C1D95] disabled:opacity-40 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
      )}

      {/* 3-Tab Merchant Edit / Create Drawer */}
      <MerchantDrawer
        open={drawerOpen}
        merchant={selectedMerchant}
        user={user}
        references={references}
        onClose={() => setDrawerOpen(false)}
        onSaved={(updated, msg) => {
          setSelectedMerchant(updated);
          onNotify(msg, 'success');
          void loadMerchants();
          setBrandsRefreshToken((n) => n + 1);
        }}
        onDeleted={() => {
          setDrawerOpen(false);
          setSelectedMerchant(null);
          onNotify('Outlet deleted.', 'success');
          void loadMerchants();
          setBrandsRefreshToken((n) => n + 1);
        }}
        onSelectOutlet={async (targetId) => {
          try {
            const res = await apiRequest<{ merchant: MerchantWithDetails }>(
              `/api/merchants/${targetId}`,
            );
            setSelectedMerchant(res.merchant);
          } catch (err) {
            onNotify(
              err instanceof Error ? err.message : 'Unable to switch to selected outlet.',
              'error',
            );
          }
        }}
      />

      {/* 1-Click Legacy Excel Import Modal */}
      {importPresence.mounted && createPortal(
        <div className="fixed inset-0 z-[10010] flex items-center justify-center p-4">
          <div
            className={`fixed inset-0 glass-drawer-backdrop ${
              importPresence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
            }`}
            onClick={() => !importing && setImportOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Import Excel Master Data"
            className={`relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain glass-modal-surface rounded-3xl p-6 space-y-4 ${
              importPresence.closing ? 'anim-modal-out' : 'anim-modal-in'
            }`}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#1E1B4B]">
                    Import Legacy Excel (.xlsx)
                  </h2>
                  <p className="text-xs text-[#4C476B]">
                    Parses All Data & Dropdown List sheets automatically
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close import dialog"
                disabled={importing}
                onClick={() => setImportOpen(false)}
                className="p-1.5 rounded-lg text-[#4C476B] hover:bg-[#EDE9FE] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-dashed border-[#6D28D9]/30 bg-[#FAF8FF]/55 p-6 text-center space-y-3">
              <p className="text-xs text-[#4C476B] leading-relaxed">
                Normalizes <span className="font-semibold">POS Status</span> (<span className="font-mono">New/Extend → Active</span>), preserves multi-period subscription history, cleans <span className="font-mono">#N/A</span> / <span className="font-mono">#REF!</span> errors, ignores <span className="font-semibold">Lark Name</span>, and formats phone numbers as <span className="font-mono">62...</span>.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportUpload(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-4 py-2.5 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                <span>{importing ? 'Processing workbook...' : 'Select .xlsx File'}</span>
              </button>
            </div>

            {importError && (
              <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
                {importError}
              </div>
            )}

            {importResult && (
              <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-4 text-xs text-emerald-950 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Import Result Summary
                  </div>
                  {importResult.errors.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const csv = buildImportErrorsCsv(importResult.errors);
                        downloadCsvFile(buildExportFilename('import-errors'), csv);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 font-semibold px-2.5 py-1 text-[11px] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Errors CSV</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 tabular-nums bg-white/75 rounded-xl p-3 border border-emerald-900/10">
                  <span>Total Rows Read: <strong>{importResult.totalRowsRead.toLocaleString('en-US')}</strong></span>
                  <span>Subscriptions Saved: <strong>{importResult.subscriptionsImported.toLocaleString('en-US')}</strong></span>
                  <span>Outlets Created: <strong>{importResult.outletsCreated.toLocaleString('en-US')}</strong></span>
                  <span>Outlets Updated: <strong>{importResult.outletsUpdated.toLocaleString('en-US')}</strong></span>
                  <span>QRIS Records: <strong>{importResult.qrisRecords.toLocaleString('en-US')}</strong></span>
                  <span>References Added: <strong>{importResult.referencesAdded.toLocaleString('en-US')}</strong></span>
                  <span className={importResult.skippedErrors > 0 ? 'text-rose-700 font-medium' : ''}>
                    Skipped / Errors: <strong>{importResult.skippedErrors.toLocaleString('en-US')}</strong>
                  </span>
                  <span>Errors Cleaned: <strong>{importResult.cleanedErrorCells.toLocaleString('en-US')}</strong></span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                  <div className="rounded-xl bg-white/75 border border-emerald-900/10 p-2.5 space-y-1">
                    <div className="font-semibold text-[#1E1B4B]">POS Status Breakdown</div>
                    <div className="grid grid-cols-2 gap-1 text-[#4C476B]">
                      <span>Active: <strong className="text-emerald-700">{importResult.statusCounts.Active.toLocaleString('en-US')}</strong></span>
                      <span>Suspend: <strong className="text-rose-700">{importResult.statusCounts.Suspend.toLocaleString('en-US')}</strong></span>
                      <span>Trial: <strong className="text-amber-700">{importResult.statusCounts.Trial.toLocaleString('en-US')}</strong></span>
                      <span>Process: <strong className="text-purple-700">{importResult.statusCounts.Process.toLocaleString('en-US')}</strong></span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/75 border border-emerald-900/10 p-2.5 space-y-1">
                    <div className="font-semibold text-[#1E1B4B]">Transaction Type</div>
                    <div className="space-y-1 text-[#4C476B]">
                      <div className="flex justify-between">
                        <span>NEW_SUBSCRIPTION</span>
                        <strong className="text-[#1E1B4B]">{importResult.transactionCounts.NEW_SUBSCRIPTION.toLocaleString('en-US')}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>RENEWAL</span>
                        <strong className="text-[#6D28D9]">{importResult.transactionCounts.RENEWAL.toLocaleString('en-US')}</strong>
                      </div>
                    </div>
                  </div>
                </div>

                {importResult.errors.length > 0 && (
                  <div className="rounded-xl bg-rose-50/90 border border-rose-200 p-2.5 text-[11px] text-rose-800 space-y-1">
                    <div className="font-semibold">
                      Showing {Math.min(5, importResult.errors.length)} of {importResult.skippedErrors} skipped/error rows:
                    </div>
                    <ul className="space-y-0.5 font-mono text-[10px]">
                      {importResult.errors.slice(0, 5).map((err, idx) => (
                        <li key={`${err.rowNumber}-${idx}`} className="truncate">
                          Row {err.rowNumber}: {err.reason}{err.outletId ? ` (${err.outletId})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
