import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Download,
  FlaskConical,
  Pencil,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Star,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  buildExportFilename,
  buildQrisQueueCsv,
  downloadCsvFile,
} from '../utils/csvExport';
import {
  QRIS_SLA_LABEL,
  QRIS_SLA_STYLE,
  QRIS_STATUS_STYLE,
  SUPPORT_STATUS_STYLE,
  formatSlaAging,
} from '../utils/qrisQueue';
import { groupActiveReferences } from '../utils/uiConstants';
import { MerchantDrawer } from './MerchantDrawer';
import { QrisQuickEditModal } from './qris/QrisQuickEditModal';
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
  QrisQueueItem,
  QrisQueueResponse,
} from '../shared/types';

const ALLOWED_QRIS_STATUSES = [
  'ALL_PENDING',
  'On-boarding',
  'Process',
  'Testing',
  'Active',
  'Rejected',
  'HOLD_REJECT_DGP',
  'ALL',
] as const;

type QrisStatusFilter =
  | 'ALL_PENDING'
  | 'On-boarding'
  | 'Process'
  | 'Testing'
  | 'Active'
  | 'Rejected'
  | 'HOLD_REJECT_DGP'
  | 'ALL';

interface QrisQueueViewProps {
  user: AuthUser;
  references: MasterReference[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const STATUS_TABS: Array<{ key: QrisStatusFilter; label: string }> = [
  { key: 'ALL_PENDING', label: 'All Pending' },
  { key: 'On-boarding', label: 'On-boarding' },
  { key: 'Process', label: 'Process' },
  { key: 'Testing', label: 'Testing' },
  { key: 'HOLD_REJECT_DGP', label: 'Hold / Reject DGP' },
  { key: 'Active', label: 'Active' },
  { key: 'Rejected', label: 'Rejected' },
  { key: 'ALL', label: 'All MIDs' },
];

export const QrisQueueView: React.FC<QrisQueueViewProps> = ({
  user,
  references,
  onNotify,
}) => {
  const [initialParams] = useState(() => getWindowSearchParams());
  const [statusFilter, setStatusFilter] = useState<QrisStatusFilter>(() =>
    readEnumParam(initialParams, 'status', ALLOWED_QRIS_STATUSES, 'ALL_PENDING'),
  );
  const [pjpFilter, setPjpFilter] = useState(
    () => readStringParam(initialParams, 'pjpProvider', 'ALL') || 'ALL',
  );
  const [supportNameFilter, setSupportNameFilter] = useState(
    () => readStringParam(initialParams, 'supportName', 'ALL') || 'ALL',
  );
  const [supportStatusFilter, setSupportStatusFilter] = useState(
    () => readStringParam(initialParams, 'supportStatus', 'ALL') || 'ALL',
  );
  const [slaFilter, setSlaFilter] = useState(
    () => readStringParam(initialParams, 'sla', 'ALL') || 'ALL',
  );
  const [search, setSearch] = useState(() => readStringParam(initialParams, 'search', ''));
  const [debouncedSearch, setDebouncedSearch] = useState(() =>
    readStringParam(initialParams, 'search', ''),
  );

  const [data, setData] = useState<QrisQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Quick Edit modal state
  const [editItem, setEditItem] = useState<QrisQueueItem | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  // Full Merchant Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedMerchant, setSelectedMerchant] = useState<MerchantWithDetails | null>(null);

  const canEditMid = Boolean(user.permissions.qris_mid?.canEdit);

  useEffect(() => {
    if (search === debouncedSearch) return;
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search, debouncedSearch]);

  useEffect(() => {
    if (window.location.pathname === '/qris') {
      replaceUrlSearch(
        {
          status: statusFilter,
          pjpProvider: pjpFilter,
          supportName: supportNameFilter,
          supportStatus: supportStatusFilter,
          sla: slaFilter,
          search: debouncedSearch.trim(),
        },
        {
          status: 'ALL_PENDING',
          pjpProvider: 'ALL',
          supportName: 'ALL',
          supportStatus: 'ALL',
          sla: 'ALL',
          search: '',
        },
      );
    }
  }, [
    statusFilter,
    pjpFilter,
    supportNameFilter,
    supportStatusFilter,
    slaFilter,
    debouncedSearch,
  ]);

  const refOptions = useMemo(() => {
    const grouped = groupActiveReferences(references);
    return {
      pjp: grouped.PJP_PROVIDER?.length ? grouped.PJP_PROVIDER : ['DANA', 'NETZME', 'OTHER'],
      supportNames: grouped.SUPPORT_NAME ?? [],
      supportReasons: grouped.SUPPORT_REASON ?? [],
    };
  }, [references]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (pjpFilter !== 'ALL') qs.set('pjpProvider', pjpFilter);
      if (supportNameFilter !== 'ALL') qs.set('supportName', supportNameFilter);
      if (supportStatusFilter !== 'ALL') qs.set('supportStatus', supportStatusFilter);
      if (slaFilter !== 'ALL') qs.set('sla', slaFilter);
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());

      const res = await apiRequest<QrisQueueResponse>(`/api/qris?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load QRIS queue.');
    } finally {
      setLoading(false);
    }
  }, [
    statusFilter,
    pjpFilter,
    supportNameFilter,
    supportStatusFilter,
    slaFilter,
    debouncedSearch,
  ]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const openMerchantById = async (merchantUuid: string) => {
    try {
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(
        `/api/merchants/${merchantUuid}`,
      );
      setSelectedMerchant(res.merchant);
      setDrawerOpen(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to open outlet.', 'error');
    }
  };

  const handleResetFilters = () => {
    setStatusFilter('ALL_PENDING');
    setPjpFilter('ALL');
    setSupportNameFilter('ALL');
    setSupportStatusFilter('ALL');
    setSlaFilter('ALL');
    setSearch('');
    setDebouncedSearch('');
  };

  const summary = data?.summary;
  const items = data?.items ?? [];

  const handleExportFiltered = () => {
    if (!items.length) {
      onNotify('No QRIS records match the current filters to export.', 'error');
      return;
    }
    downloadCsvFile(buildExportFilename('lunahd-qris-queue'), buildQrisQueueCsv(items));
    onNotify(`Exported ${items.length} filtered QRIS record${items.length === 1 ? '' : 's'}.`);
  };

  const hasActiveFilters =
    statusFilter !== 'ALL_PENDING' ||
    pjpFilter !== 'ALL' ||
    supportNameFilter !== 'ALL' ||
    supportStatusFilter !== 'ALL' ||
    slaFilter !== 'ALL' ||
    search.trim() !== '';

  const kpiCards: Array<{
    key: string;
    label: string;
    count: number;
    subText: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    ringColor: string;
    accentText: string;
    isSelected: boolean;
    onClick: () => void;
  }> = [
    {
      key: 'onboarding',
      label: 'On-boarding',
      count: summary?.onboardingCount ?? 0,
      subText: 'Initial submission',
      icon: QrCode,
      iconBg: 'bg-indigo-50 text-indigo-600',
      ringColor: 'ring-2 ring-indigo-400/70',
      accentText: 'text-indigo-700',
      isSelected: statusFilter === 'On-boarding' && slaFilter === 'ALL',
      onClick: () => {
        setSlaFilter('ALL');
        setStatusFilter((prev) => (prev === 'On-boarding' ? 'ALL_PENDING' : 'On-boarding'));
      },
    },
    {
      key: 'process',
      label: 'In Process',
      count: summary?.processCount ?? 0,
      subText: 'Acquirer review',
      icon: Clock,
      iconBg: 'bg-amber-50 text-amber-600',
      ringColor: 'ring-2 ring-amber-400/70',
      accentText: 'text-amber-800',
      isSelected: statusFilter === 'Process' && slaFilter === 'ALL',
      onClick: () => {
        setSlaFilter('ALL');
        setStatusFilter((prev) => (prev === 'Process' ? 'ALL_PENDING' : 'Process'));
      },
    },
    {
      key: 'testing',
      label: 'Testing',
      count: summary?.testingCount ?? 0,
      subText: 'QR verification',
      icon: FlaskConical,
      iconBg: 'bg-[#EDE9FE] text-[#6D28D9]',
      ringColor: 'ring-2 ring-[#7C3AED]/70',
      accentText: 'text-[#4C1D95]',
      isSelected: statusFilter === 'Testing' && slaFilter === 'ALL',
      onClick: () => {
        setSlaFilter('ALL');
        setStatusFilter((prev) => (prev === 'Testing' ? 'ALL_PENDING' : 'Testing'));
      },
    },
    {
      key: 'breached',
      label: 'SLA Breached (≥ 8d)',
      count: summary?.breachedCount ?? 0,
      subText: `${summary?.atRiskCount ?? 0} at risk (4–7d)`,
      icon: AlertTriangle,
      iconBg: 'bg-rose-50 text-rose-600',
      ringColor: 'ring-2 ring-rose-400/70',
      accentText: 'text-rose-700',
      isSelected: slaFilter === 'BREACHED',
      onClick: () => {
        if (slaFilter === 'BREACHED') {
          setSlaFilter('ALL');
        } else {
          setStatusFilter('ALL_PENDING');
          setSlaFilter('BREACHED');
        }
      },
    },
    {
      key: 'dgp-hold',
      label: 'Hold / Reject DGP',
      count: summary?.holdOrRejectSupportCount ?? 0,
      subText: `${summary?.rejectedCount ?? 0} rejected MIDs`,
      icon: ShieldAlert,
      iconBg: 'bg-rose-50/90 text-rose-700',
      ringColor: 'ring-2 ring-rose-500/60',
      accentText: 'text-rose-800',
      isSelected: statusFilter === 'HOLD_REJECT_DGP' && slaFilter === 'ALL',
      onClick: () => {
        setSlaFilter('ALL');
        setStatusFilter((prev) =>
          prev === 'HOLD_REJECT_DGP' ? 'ALL_PENDING' : 'HOLD_REJECT_DGP',
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {/* 5 Clickable KPI Summary Cards */}
      <section
        aria-label="QRIS onboarding and DGP summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
      >
        {kpiCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={card.onClick}
              style={{ animationDelay: `${idx * 45}ms` }}
              className={`anim-card-stagger glass-panel glass-panel-hover rounded-2xl overflow-hidden p-4 text-left cursor-pointer transition-all ${
                card.isSelected ? `${card.ringColor} bg-[#F5F0FF]/65` : ''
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
                {loading && !data ? '—' : card.count}
              </div>
              <div className="text-[11px] text-[#4C476B] tabular-nums mt-0.5 truncate">
                {loading && !data ? 'Loading...' : card.subText}
              </div>
            </button>
          );
        })}
      </section>

      {/* Filter & Status Tab Bar */}
      <section className="glass-filter-bar rounded-2xl px-4 py-3.5 space-y-3 anim-panel-enter">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="QRIS status filters"
          >
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#6D28D9] text-white font-semibold shadow-[0_4px_12px_rgba(109,40,217,0.22)]'
                      : 'glass-filter-pill'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-purple-950/60 tabular-nums">
            <span>
              <strong className="text-[#2E1065]/90">{summary?.pendingCount ?? 0}</strong> pending
            </span>
            <span>·</span>
            <span>
              <strong className="text-emerald-700">{summary?.activeCount ?? 0}</strong> active
            </span>
            <span>·</span>
            <span>
              <strong className="text-[#5B21B6]">{summary?.totalMids ?? 0}</strong> total MIDs
            </span>
            <button
              type="button"
              onClick={handleExportFiltered}
              disabled={loading || items.length === 0}
              title="Export filtered QRIS list (CSV)"
              aria-label="Export filtered QRIS list"
              className="p-1.5 rounded-lg text-purple-950/55 hover:text-[#4C1D95] hover:bg-white/35 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void loadQueue()}
              aria-label="Refresh QRIS queue"
              className="p-1.5 rounded-lg text-purple-950/45 hover:bg-white/35 hover:text-[#4C1D95] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-purple-950/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Outlet ID, brand, MID, NMID, or DGP support..."
              className="glass-filter-control w-full rounded-xl pl-9 pr-3 py-2"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by PJP Provider"
              value={pjpFilter}
              onChange={(e) => setPjpFilter(e.target.value)}
              className="glass-filter-control rounded-xl pl-3 py-2"
            >
              <option value="ALL">All PJP</option>
              {refOptions.pjp.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by DGP Support"
              value={supportNameFilter}
              onChange={(e) => setSupportNameFilter(e.target.value)}
              className="glass-filter-control rounded-xl pl-3 py-2"
            >
              <option value="ALL">All DGP</option>
              <option value="__UNASSIGNED__">Unassigned</option>
              {refOptions.supportNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Support Status"
              value={supportStatusFilter}
              onChange={(e) => setSupportStatusFilter(e.target.value)}
              className="glass-filter-control rounded-xl pl-3 py-2"
            >
              <option value="ALL">All Support Status</option>
              <option value="Hold">Hold</option>
              <option value="Reject">Reject</option>
              <option value="Done">Done</option>
            </select>

            <select
              aria-label="Filter by SLA Aging"
              value={slaFilter}
              onChange={(e) => setSlaFilter(e.target.value)}
              className="glass-filter-control rounded-xl pl-3 py-2"
            >
              <option value="ALL">All SLA</option>
              <option value="BREACHED">Breached (≥ 8d)</option>
              <option value="AT_RISK">At Risk (4–7d)</option>
              <option value="ON_TRACK">On Track (0–3d)</option>
              <option value="UNKNOWN">No Sub Date</option>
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

      {/* QRIS & DGP Queue Table */}
      <section className="glass-panel rounded-[24px] overflow-hidden anim-panel-enter">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                <th className="pl-4 pr-2 py-3 whitespace-nowrap">Outlet &amp; Brand</th>
                <th className="px-2 py-3 whitespace-nowrap">PJP / MID</th>
                <th className="px-2 py-3 whitespace-nowrap">QRIS &amp; Usage</th>
                <th className="px-2 py-3 whitespace-nowrap">SLA Aging</th>
                <th className="px-2 py-3 whitespace-nowrap">DGP Support</th>
                <th className="pl-2 pr-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-950/[0.08] text-[13px]">
              {loading && !data ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-4 py-3.5">
                      <div className="h-6 w-full glass-shimmer rounded-md" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <div className="text-sm font-semibold text-[#1E1B4B]">
                      No QRIS MIDs match these filters
                    </div>
                    <div className="text-xs text-[#4C476B] mt-1">
                      Switch to &ldquo;All MIDs&rdquo; or reset filters to inspect other acquiring records.
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const mid = item.mid;
                  const qrisStyle =
                    QRIS_STATUS_STYLE[mid.qrisStatus] ||
                    'bg-slate-100 text-slate-700 border-slate-200';
                  const supportStyle =
                    SUPPORT_STATUS_STYLE[mid.supportStatus] ||
                    'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <tr
                      key={mid.id}
                      onClick={() => void openMerchantById(item.merchantUuid)}
                      className="cursor-pointer hover:bg-purple-500/[0.06] transition-colors"
                    >
                      {/* Outlet & Brand */}
                      <td className="pl-4 pr-2 py-3 min-w-[200px]">
                        <div className="font-semibold text-[#1E1B4B] leading-snug">
                          {item.merchantName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[#4C476B]">
                          <span className="font-mono text-[#4C1D95]">{item.outletId}</span>
                          {item.merchantId && (
                            <>
                              <span>·</span>
                              <span className="font-mono">{item.merchantId}</span>
                            </>
                          )}
                          {item.province && (
                            <>
                              <span>·</span>
                              <span className="truncate max-w-[130px]">{item.province}</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* PJP / MID */}
                      <td className="px-2 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-[#4C1D95] bg-[#EDE9FE] px-2 py-0.5 rounded-md">
                            {mid.pjpProvider}
                          </span>
                          <span className="font-mono text-xs font-semibold text-[#1E1B4B]">
                            {mid.mid}
                          </span>
                          {mid.isPrimary && (
                            <span
                              title="Primary MID"
                              className="inline-flex items-center text-[#6D28D9]"
                            >
                              <Star className="w-3 h-3 fill-[#6D28D9]" />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#4C476B] mt-0.5 flex items-center gap-1.5">
                          <span>{mid.qrisType}</span>
                          {mid.nmid && (
                            <>
                              <span>·</span>
                              <span className="font-mono">NMID: {mid.nmid}</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* QRIS & Usage */}
                      <td className="px-2 py-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${qrisStyle}`}
                          >
                            {mid.qrisStatus}
                          </span>
                          <span className="text-[11px] text-[#4C476B]">
                            Usage: {mid.usageStatus}
                          </span>
                        </div>
                      </td>

                      {/* SLA Aging */}
                      <td className="px-2 py-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${
                              QRIS_SLA_STYLE[item.slaBucket]
                            }`}
                          >
                            {QRIS_SLA_LABEL[item.slaBucket]}
                          </span>
                          <span className="text-[11px] text-[#4C476B] tabular-nums">
                            {formatSlaAging(item.slaBucket, item.ageDays)}
                            {mid.subDate ? ` · ${mid.subDate.slice(0, 10)}` : ''}
                          </span>
                        </div>
                      </td>

                      {/* DGP Support */}
                      <td className="px-2 py-3 max-w-[220px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-medium text-[#1E1B4B]">
                            {mid.supportName || 'Unassigned'}
                          </span>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${supportStyle}`}
                          >
                            {mid.supportStatus}
                          </span>
                        </div>
                        {mid.supportReason && (
                          <div
                            title={mid.supportReason}
                            className="text-[11px] text-[#4C476B] truncate mt-0.5"
                          >
                            {mid.supportReason}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td
                        className="pl-2 pr-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canEditMid ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditItem(item);
                              setEditOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FAF8FF]/55 border border-purple-900/10 text-[#4C1D95] text-xs font-semibold hover:bg-[#FAF8FF]/75 cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Update</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#94A3B8]">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Quick Edit Modal */}
      <QrisQuickEditModal
        open={editOpen}
        item={editItem}
        supportNameOptions={refOptions.supportNames}
        supportReasonOptions={refOptions.supportReasons}
        onClose={() => setEditOpen(false)}
        onSaved={(message) => {
          setEditOpen(false);
          setEditItem(null);
          onNotify(message);
          void loadQueue();
        }}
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
          void loadQueue();
        }}
        onDeleted={() => {
          setDrawerOpen(false);
          setSelectedMerchant(null);
          onNotify('Outlet deleted.');
          void loadQueue();
        }}
        onSelectOutlet={(id) => void openMerchantById(id)}
      />
    </div>
  );
};
