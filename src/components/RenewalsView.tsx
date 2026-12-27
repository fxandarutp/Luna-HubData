import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  AlertTriangle,
  Clock,
  CalendarClock,
  CalendarRange,
  ShieldAlert,
  RotateCcw,
  SlidersHorizontal,
  Download,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { apiRequest, downloadFile } from '../lib/api';
import { formatIDR } from '../utils/formatters';
import { buildExportFilename } from '../utils/csvExport';
import {
  buildWhatsAppFollowUpUrl,
  getTodayDateOnly,
  loadReminderTemplates,
  saveReminderTemplates,
  type ReminderTemplates,
} from '../utils/renewals';
import { buildDefaultPeriodForm, groupActiveReferences } from '../utils/uiConstants';
import { BatchWhatsAppModal } from './BatchWhatsAppModal';
import { MerchantDrawer } from './MerchantDrawer';
import { RenewalsFloatingBar } from './renewals/RenewalsFloatingBar';
import { RenewalsTableRow } from './renewals/RenewalsTableRow';
import {
  SubscriptionPeriodModal,
  type SubscriptionPeriodFormState,
} from './SubscriptionPeriodModal';
import {
  getWindowSearchParams,
  readEnumParam,
  readStringParam,
  replaceUrlSearch,
} from '../utils/urlFilters';
import type {
  AuthUser,
  MasterReference,
  MerchantWithDetails,
  RenewalQueueItem,
  RenewalsResponse,
} from '../shared/types';

const ALLOWED_WINDOWS = [
  'ALL_ALERTS',
  'OVERDUE',
  'DUE_30',
  'DUE_60',
  'DUE_90',
  'SUSPEND_FU',
  'ALL',
] as const;

type WindowFilter = (typeof ALLOWED_WINDOWS)[number];


const ALLOWED_POS_STATUSES = ['ALL', 'Active', 'Process', 'Trial', 'Suspend'] as const;

interface RenewalsViewProps {
  user: AuthUser;
  references: MasterReference[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const FILTER_OPTIONS: Array<{ key: WindowFilter; label: string }> = [
  { key: 'ALL_ALERTS', label: 'All Alerts' },
  { key: 'OVERDUE', label: 'Overdue' },
  { key: 'DUE_30', label: '≤ 30 Days' },
  { key: 'DUE_60', label: '31–60 Days' },
  { key: 'DUE_90', label: '61–90 Days' },
  { key: 'SUSPEND_FU', label: 'Suspend FU' },
  { key: 'ALL', label: 'All Outlets' },
];


function readInitialPage(params: URLSearchParams): number {
  const n = Number(params.get('page'));
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export const RenewalsView: React.FC<RenewalsViewProps> = ({
  user,
  references,
  onNotify,
}) => {
  const [initialParams] = useState(() => getWindowSearchParams());
  const [windowFilter, setWindowFilter] = useState<WindowFilter>(() => {
    if (initialParams.has('bucket')) {
      return readEnumParam(initialParams, 'bucket', ALLOWED_WINDOWS, 'ALL_ALERTS');
    }
    return readEnumParam(initialParams, 'window', ALLOWED_WINDOWS, 'ALL_ALERTS');
  });
  const [search, setSearch] = useState(() => readStringParam(initialParams, 'search', ''));
  const [debouncedSearch, setDebouncedSearch] = useState(() =>
    readStringParam(initialParams, 'search', ''),
  );
  const [salesFilter, setSalesFilter] = useState(
    () => readStringParam(initialParams, 'salesName', 'ALL') || 'ALL',
  );
  const [provinceFilter, setProvinceFilter] = useState(
    () => readStringParam(initialParams, 'province', 'ALL') || 'ALL',
  );
  const [posStatusFilter, setPosStatusFilter] = useState<string>(() =>
    readEnumParam(initialParams, 'posStatus', ALLOWED_POS_STATUSES, 'ALL'),
  );
  const [page, setPage] = useState<number>(() => readInitialPage(initialParams));

  const [data, setData] = useState<RenewalsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const tableWrapperRef = useRef<HTMLElement | null>(null);
  const requestIdRef = useRef(0);

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedMerchant, setSelectedMerchant] = useState<MerchantWithDetails | null>(null);

  // Quick + Renew modal state
  const [renewTarget, setRenewTarget] = useState<MerchantWithDetails | null>(null);
  const [renewModalOpen, setRenewModalOpen] = useState(false);
  const [renewForm, setRenewForm] = useState<SubscriptionPeriodFormState>(() =>
    buildDefaultPeriodForm(null, {
      today: getTodayDateOnly(),
      transactionType: 'RENEWAL',
      forceActiveStatus: true,
    }),
  );
  const [renewBusy, setRenewBusy] = useState(false);
  const [renewError, setRenewError] = useState('');

  // Multi-select & Batch WhatsApp reminders state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [templates, setTemplates] = useState<ReminderTemplates>(() => loadReminderTemplates());
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchInitialTab, setBatchInitialTab] = useState<'queue' | 'templates'>('queue');

  const canEditBilling = Boolean(user.permissions.billing?.canEdit);

  const handleTemplatesChange = useCallback((next: ReminderTemplates) => {
    setTemplates(next);
    saveReminderTemplates(next);
  }, []);

  // 300ms debounced search; resets pagination back to page 1 on change
  useEffect(() => {
    if (search === debouncedSearch) return;
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search, debouncedSearch]);

  useEffect(() => {
    if (window.location.pathname === '/renewals') {
      replaceUrlSearch(
        {
          bucket: windowFilter,
          search: debouncedSearch.trim(),
          salesName: salesFilter,
          province: provinceFilter,
          posStatus: posStatusFilter,
          page: String(page),
        },
        {
          bucket: 'ALL_ALERTS',
          search: '',
          salesName: 'ALL',
          province: 'ALL',
          posStatus: 'ALL',
          page: '1',
        },
      );
    }
  }, [windowFilter, debouncedSearch, salesFilter, provinceFilter, posStatusFilter, page]);

  const refOptions = useMemo(() => {
    const grouped = groupActiveReferences(references);
    return {
      sales: grouped.SALES_NAME ?? [],
      provinces: grouped.PROVINCE ?? [],
      leadSources: grouped.LEAD_SOURCE ?? [],
      suspendNotes: grouped.SUSPEND_NOTE ?? [],
    };
  }, [references]);

  const buildFilterQueryParams = useCallback(
    (includePagination: boolean) => {
      const qs = new URLSearchParams({ bucket: windowFilter });
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (salesFilter !== 'ALL') qs.set('salesName', salesFilter);
      if (provinceFilter !== 'ALL') qs.set('province', provinceFilter);
      if (posStatusFilter !== 'ALL') qs.set('posStatus', posStatusFilter);
      if (includePagination) {
        qs.set('page', String(page));
      }
      return qs;
    },
    [windowFilter, debouncedSearch, salesFilter, provinceFilter, posStatusFilter, page],
  );

  const loadRenewals = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError('');
    try {
      const qs = buildFilterQueryParams(true);
      const res = await apiRequest<RenewalsResponse>(`/api/renewals?${qs.toString()}`);
      if (reqId !== requestIdRef.current) return;
      setData(res);
      if (res.page !== page) {
        setPage(res.page);
      }
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load renewal alerts.');
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [buildFilterQueryParams, page]);

  useEffect(() => {
    void loadRenewals();
  }, [loadRenewals]);

  const changePage = useCallback((nextPage: number) => {
    setPage(nextPage);
    tableWrapperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleWindowChange = useCallback((next: WindowFilter) => {
    setWindowFilter(next);
    setPage(1);
  }, []);

  const handleSalesChange = useCallback((next: string) => {
    setSalesFilter(next);
    setPage(1);
  }, []);

  const handleProvinceChange = useCallback((next: string) => {
    setProvinceFilter(next);
    setPage(1);
  }, []);

  const handlePosStatusChange = useCallback((next: string) => {
    setPosStatusFilter(next);
    setPage(1);
  }, []);


  const openQuickRenew = useCallback((merchant: MerchantWithDetails) => {
    setRenewTarget(merchant);
    setRenewError('');
    setRenewForm(
      buildDefaultPeriodForm(merchant.subscription, {
        today: getTodayDateOnly(),
        transactionType: 'RENEWAL',
        forceActiveStatus: true,
      }),
    );
    setRenewModalOpen(true);
  }, []);

  const handleSaveRenewal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget) return;
    setRenewError('');
    if (!renewForm.invDate || !renewForm.endDate) {
      setRenewError('Invoice Date and End Date are required.');
      return;
    }
    setRenewBusy(true);
    try {
      await apiRequest<{ merchant: MerchantWithDetails }>(
        `/api/merchants/${renewTarget.id}/subscriptions`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...renewForm,
            durasi: Number(renewForm.durasi) || 0,
            salesRevenue: Number(renewForm.salesRevenue) || 0,
            referralDevice: Number(renewForm.referralDevice) || 0,
            suspendFuDate: renewForm.suspendFuDate || null,
          }),
        },
      );
      setRenewModalOpen(false);
      setRenewTarget(null);
      onNotify(`Renewal saved for ${renewTarget.merchantName} (${renewTarget.outletId}).`);
      await loadRenewals();
    } catch (err) {
      setRenewError(err instanceof Error ? err.message : 'Unable to record renewal.');
    } finally {
      setRenewBusy(false);
    }
  };

  const handleSelectOutletById = async (merchantId: string) => {
    try {
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(`/api/merchants/${merchantId}`);
      setSelectedMerchant(res.merchant);
      setDrawerOpen(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to open outlet.', 'error');
    }
  };

  const handleOpenMerchant = useCallback((merchant: MerchantWithDetails) => {
    setSelectedMerchant(merchant);
    setDrawerOpen(true);
  }, []);

  const handleResetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setSalesFilter('ALL');
    setProvinceFilter('ALL');
    setPosStatusFilter('ALL');
    setWindowFilter('ALL_ALERTS');
    setPage(1);
  };

  const summary = data?.summary;
  const totalCount = data?.totalCount ?? 0;
  const totalPages = Math.max(1, data?.totalPages ?? 1);
  const currentPage = Math.min(page, totalPages);
  const items: RenewalQueueItem[] = useMemo(() => data?.items ?? [], [data?.items]);

  // Precompute WhatsApp follow-up URL once per visible row so table & floating bar stay in sync.
  const enrichedItems = useMemo(
    () =>
      items.map((item) => {
        const m = item.merchant;
        const sub = m.subscription;
        const waUrl = buildWhatsAppFollowUpUrl(
          {
            contact62: m.contact62,
            contact: m.contact,
            merchantName: m.merchantName,
            outletId: m.outletId,
            picName: m.picName,
            endDate: sub?.endDate ?? null,
            suspendNote: sub?.suspendNote ?? null,
            daysToEnd: item.daysToEnd,
            daysToSuspendFu: item.daysToSuspendFu,
          },
          item.bucket,
          templates,
        );
        return { item, waUrl };
      }),
    [items, templates],
  );

  const selectedEntries = useMemo(
    () => enrichedItems.filter((entry) => selectedIds.has(entry.item.merchant.id)),
    [enrichedItems, selectedIds],
  );
  const selectedItems = useMemo(
    () => selectedEntries.map((entry) => entry.item),
    [selectedEntries],
  );
  const selectedReadyCount = useMemo(
    () => selectedEntries.filter((entry) => Boolean(entry.waUrl)).length,
    [selectedEntries],
  );

  const allVisibleSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.merchant.id));
  const someVisibleSelected =
    !allVisibleSelected && items.some((item) => selectedIds.has(item.merchant.id));

  const toggleSelectRow = useCallback((merchantId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(merchantId)) next.delete(merchantId);
      else next.add(merchantId);
      return next;
    });
  }, []);

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        for (const item of items) next.delete(item.merchant.id);
        return next;
      }
      const next = new Set(prev);
      for (const item of items) next.add(item.merchant.id);
      return next;
    });
  };

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const handleExportFiltered = async () => {
    if (totalCount === 0) {
      onNotify('No renewal records match the current filters to export.', 'error');
      return;
    }
    setExporting(true);
    try {
      const qs = buildFilterQueryParams(false);
      const fallbackName = buildExportFilename('lunahd-renewals');
      await downloadFile(`/api/renewals/export?${qs.toString()}`, fallbackName);
      onNotify(
        `Exported ${totalCount.toLocaleString('id-ID')} filtered renewal record${totalCount === 1 ? '' : 's'}.`,
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to export renewal records.',
        'error',
      );
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    // Keep only IDs that are still present on the current page
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(items.map((i) => i.merchant.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [items]);

  const kpiCards: Array<{
    key: WindowFilter;
    label: string;
    count: number;
    subText: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    ringColor: string;
    accentText: string;
  }> = [
    {
      key: 'OVERDUE',
      label: 'Overdue Renewals',
      count: summary?.overdueCount ?? 0,
      subText: `${formatIDR(summary?.overdueMrr ?? 0)} MRR`,
      icon: AlertTriangle,
      iconBg: 'bg-rose-50 text-rose-600',
      ringColor: 'ring-2 ring-rose-400/70',
      accentText: 'text-rose-700',
    },
    {
      key: 'DUE_30',
      label: 'Due ≤ 30 Days',
      count: summary?.due30Count ?? 0,
      subText: `${formatIDR(summary?.due30Mrr ?? 0)} MRR`,
      icon: Clock,
      iconBg: 'bg-amber-50 text-amber-600',
      ringColor: 'ring-2 ring-amber-400/70',
      accentText: 'text-amber-800',
    },
    {
      key: 'DUE_60',
      label: 'Due 31–60 Days',
      count: summary?.due60Count ?? 0,
      subText: `${formatIDR(summary?.due60Mrr ?? 0)} MRR`,
      icon: CalendarClock,
      iconBg: 'bg-[#EDE9FE] text-[#6D28D9]',
      ringColor: 'ring-2 ring-[#7C3AED]/70',
      accentText: 'text-[#4C1D95]',
    },
    {
      key: 'DUE_90',
      label: 'Due 61–90 Days',
      count: summary?.due90Count ?? 0,
      subText: `${formatIDR(summary?.due90Mrr ?? 0)} MRR`,
      icon: CalendarRange,
      iconBg: 'bg-indigo-50 text-indigo-600',
      ringColor: 'ring-2 ring-indigo-400/70',
      accentText: 'text-indigo-700',
    },
    {
      key: 'SUSPEND_FU',
      label: 'Suspend Follow-Up',
      count: summary?.suspendCount ?? 0,
      subText:
        summary && summary.overdueFollowUps > 0
          ? `${summary.overdueFollowUps} overdue FU · ${formatIDR(summary.suspendMrr)}`
          : `${formatIDR(summary?.suspendMrr ?? 0)} MRR`,
      icon: ShieldAlert,
      iconBg: 'bg-rose-50/90 text-rose-700',
      ringColor: 'ring-2 ring-rose-500/60',
      accentText: 'text-rose-800',
    },
  ];

  const hasActiveFilters =
    search.trim() !== '' ||
    salesFilter !== 'ALL' ||
    provinceFilter !== 'ALL' ||
    posStatusFilter !== 'ALL' ||
    windowFilter !== 'ALL_ALERTS';

  return (
    <div className="space-y-4">
      {/* 5 Clickable KPI Alert Summary Cards */}
      <section
        aria-label="Renewal alert summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        {kpiCards.map((card, idx) => {
          const Icon = card.icon;
          const isSelected = windowFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() =>
                handleWindowChange(windowFilter === card.key ? 'ALL_ALERTS' : card.key)
              }
              style={{ animationDelay: `${idx * 45}ms` }}
              className={`anim-card-stagger glass-panel glass-panel-hover rounded-2xl p-4 text-left cursor-pointer transition-all ${
                isSelected ? `${card.ringColor} bg-[#F5F0FF]/65` : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#4C476B] leading-snug">
                  {card.label}
                </span>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${card.iconBg}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className={`text-2xl font-bold tabular-nums mt-2 ${card.accentText}`}>
                {loading && !data ? '—' : card.count.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-[#4C476B] tabular-nums mt-0.5 truncate">
                {loading && !data ? 'Loading...' : card.subText}
              </div>
            </button>
          );
        })}
      </section>

      {/* Filter & Urgency Window Bar */}
      <section className="glass-filter-bar rounded-2xl px-4 py-3.5 space-y-3 anim-panel-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Alert window filters">
            {FILTER_OPTIONS.map((opt) => {
              const active = windowFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleWindowChange(opt.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#6D28D9] text-white font-semibold shadow-[0_4px_12px_rgba(109,40,217,0.22)]'
                      : 'glass-filter-pill'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-purple-950/60 tabular-nums">
            <span>
              <strong className="text-[#2E1065]/90">
                {(summary?.totalAlertCount ?? 0).toLocaleString('id-ID')}
              </strong>{' '}
              alerts
            </span>
            <span>·</span>
            <span>
              MRR at risk:{' '}
              <strong className="text-[#5B21B6]">
                {formatIDR(summary?.totalMrrAtRisk ?? 0)}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setBatchInitialTab('templates');
                setBatchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl glass-filter-pill text-[11px] font-medium cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 opacity-70" />
              <span>Templates</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportFiltered()}
              disabled={exporting || (loading && !data) || totalCount === 0}
              title={`Export all ${totalCount.toLocaleString('id-ID')} filtered renewals (CSV)`}
              aria-label="Export filtered renewals"
              className="p-1.5 rounded-lg text-purple-950/55 hover:text-[#4C1D95] hover:bg-white/35 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className={`w-3.5 h-3.5 ${exporting ? 'animate-pulse' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void loadRenewals()}
              aria-label="Refresh renewals queue"
              className="p-1.5 rounded-lg text-purple-950/45 hover:bg-white/35 hover:text-[#4C1D95] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-purple-950/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Merchant ID, Outlet ID, merchant, PIC, or 628..."
              className="glass-filter-control w-full rounded-xl pl-9 pr-3 py-2"
            />
          </div>

          <select
            aria-label="Filter by Sales Name"
            value={salesFilter}
            onChange={(e) => handleSalesChange(e.target.value)}
            className="glass-filter-control rounded-xl pl-3 py-2"
          >
            <option value="ALL">All Sales</option>
            {refOptions.sales.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Province"
            value={provinceFilter}
            onChange={(e) => handleProvinceChange(e.target.value)}
            className="glass-filter-control rounded-xl pl-3 py-2"
          >
            <option value="ALL">All Provinces</option>
            {refOptions.provinces.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by POS Status"
            value={posStatusFilter}
            onChange={(e) => handlePosStatusChange(e.target.value)}
            className="glass-filter-control rounded-xl pl-3 py-2"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Process">Process</option>
            <option value="Trial">Trial</option>
            <option value="Suspend">Suspend</option>
          </select>

          <button
            type="button"
            disabled={!hasActiveFilters}
            onClick={handleResetFilters}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium border whitespace-nowrap transition-colors ${
              hasActiveFilters
                ? 'bg-[#7C3AED]/12 text-[#5B21B6] border-[#7C3AED]/20 hover:bg-[#7C3AED]/20 hover:border-[#7C3AED]/30 cursor-pointer'
                : 'text-purple-950/45 bg-transparent border-transparent disabled:cursor-default'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Actionable Follow-Up Queue Table */}
      <section
        ref={tableWrapperRef}
        className="glass-panel rounded-[24px] overflow-hidden scroll-mt-4 anim-panel-enter"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                <th className="pl-4 pr-1 py-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible outlets"
                    checked={allVisibleSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someVisibleSelected;
                    }}
                    disabled={items.length === 0}
                    onChange={toggleSelectAllVisible}
                    className="w-4 h-4 rounded accent-[#6D28D9] cursor-pointer align-middle"
                  />
                </th>
                <th className="pl-2 pr-2 py-3 whitespace-nowrap">Outlet</th>
                <th className="px-2 py-3 whitespace-nowrap">Alert &amp; Countdown</th>
                <th className="px-2 py-3 whitespace-nowrap">End / FU Date</th>
                <th className="px-2 py-3 whitespace-nowrap">Status &amp; Sales</th>
                <th className="px-2 py-3 text-right whitespace-nowrap">MRR</th>
                <th className="pl-2 pr-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody
              className={`divide-y divide-purple-950/[0.08] text-[13px] transition-opacity duration-150 ${
                loading && data ? 'opacity-60' : 'opacity-100'
              }`}
            >
              {loading && !data ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="px-4 py-3.5">
                      <div className="h-6 w-full glass-shimmer rounded-md" />
                    </td>
                  </tr>
                ))
              ) : enrichedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <div className="text-sm font-semibold text-[#1E1B4B]">
                      No outlets in this alert window
                    </div>
                    <div className="text-xs text-[#4C476B] mt-1">
                      Switch to &ldquo;All Outlets&rdquo; or adjust your filters to inspect other subscriptions.
                    </div>
                  </td>
                </tr>
              ) : (
                enrichedItems.map(({ item, waUrl }) => (
                  <RenewalsTableRow
                    key={item.merchant.id}
                    item={item}
                    waUrl={waUrl}
                    selected={selectedIds.has(item.merchant.id)}
                    canEditBilling={canEditBilling}
                    onToggleSelect={toggleSelectRow}
                    onOpenMerchant={handleOpenMerchant}
                    onQuickRenew={openQuickRenew}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Minimal pagination footer matching /merchants */}
        <footer
          aria-label="Renewals table pagination"
          className="px-4 py-3 border-t border-purple-900/10 flex items-center justify-between text-xs text-[#4C476B]"
        >
          <span className="tabular-nums">
            Showing {items.length} of {totalCount} alerts
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1 || loading}
              onClick={() => changePage(Math.max(1, currentPage - 1))}
              className="p-1.5 rounded-lg hover:bg-[#EDE9FE] text-[#4C1D95] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-semibold text-[#1E1B4B] tabular-nums min-w-[3.2rem] text-center">
              <span key={currentPage} className="anim-page-num-pop">{currentPage}</span> / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages || loading}
              onClick={() => changePage(Math.min(totalPages, currentPage + 1))}
              className="p-1.5 rounded-lg hover:bg-[#EDE9FE] text-[#4C1D95] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </footer>
      </section>

      {/* Spacer so the floating action bar never covers bottom rows */}
      {selectedItems.length > 0 && <div className="h-20" aria-hidden="true" />}

      {/* Floating Action Bar for Batch WhatsApp Reminders */}
      <RenewalsFloatingBar
        selectedCount={selectedItems.length}
        readyCount={selectedReadyCount}
        onOpenBatchQueue={() => {
          setBatchInitialTab('queue');
          setBatchModalOpen(true);
        }}
        onOpenTemplates={() => {
          setBatchInitialTab('templates');
          setBatchModalOpen(true);
        }}
        onClear={clearSelection}
      />

      {/* Batch WhatsApp Reminders Modal */}
      <BatchWhatsAppModal
        open={batchModalOpen}
        initialTab={batchInitialTab}
        items={selectedItems}
        templates={templates}
        onTemplatesChange={handleTemplatesChange}
        onClose={() => setBatchModalOpen(false)}
        onNotify={onNotify}
      />

      {/* Quick + Renew Modal */}
      <SubscriptionPeriodModal
        open={renewModalOpen}
        mode="create"
        form={renewForm}
        setForm={setRenewForm}
        busy={renewBusy}
        error={renewError}
        salesOptions={refOptions.sales}
        leadSourceOptions={refOptions.leadSources}
        suspendNoteOptions={refOptions.suspendNotes}
        onClose={() => {
          if (!renewBusy) {
            setRenewModalOpen(false);
            setRenewTarget(null);
          }
        }}
        onSubmit={(e) => void handleSaveRenewal(e)}
      />

      {/* Full Merchant Edit Drawer */}
      <MerchantDrawer
        open={drawerOpen}
        merchant={selectedMerchant}
        user={user}
        references={references}
        onClose={() => setDrawerOpen(false)}
        onSaved={(updated, msg) => {
          setSelectedMerchant(updated);
          onNotify(msg);
          void loadRenewals();
        }}
        onDeleted={() => {
          setDrawerOpen(false);
          setSelectedMerchant(null);
          onNotify('Outlet deleted.');
          void loadRenewals();
        }}
        onSelectOutlet={(id) => void handleSelectOutletById(id)}
      />
    </div>
  );
};
