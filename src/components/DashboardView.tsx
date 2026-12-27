import React, { Suspense, lazy, useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Legend,
} from 'recharts';
import { TrendingUp, Store, RefreshCw, Clock, PauseCircle, QrCode, Wallet, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCompactIDR, formatIDR } from '../utils/formatters';
import { formatTrendAxisTick, resolveTrendGranularity } from '../utils/trendSeries';
import { getActiveReferenceValues } from '../utils/uiConstants';
import {
  getWindowSearchParams,
  readStringParam,
  replaceUrlSearch,
} from '../utils/urlFilters';
import {
  GlobalAnalyticsFilterBar,
  getDefaultAnalyticsFilters,
  type AnalyticsFilters,
} from './dashboard/GlobalAnalyticsFilterBar';
import type { DashboardData, MasterReference, ReferenceCategory } from '../shared/types';

const RegionalHeatmapCard = lazy(() =>
  import('./RegionalHeatmapCard').then((m) => ({ default: m.RegionalHeatmapCard })),
);

function readAnalyticsFiltersFromUrl(defaults: AnalyticsFilters): AnalyticsFilters {
  const params = getWindowSearchParams();
  return {
    dateFrom: readStringParam(params, 'dateFrom', defaults.dateFrom),
    dateTo: readStringParam(params, 'dateTo', defaults.dateTo),
    province: readStringParam(params, 'province', defaults.province) || defaults.province,
    typeOfBusiness:
      readStringParam(params, 'typeOfBusiness', defaults.typeOfBusiness) || defaults.typeOfBusiness,
    salesName: readStringParam(params, 'salesName', defaults.salesName) || defaults.salesName,
    leadSource: readStringParam(params, 'leadSource', defaults.leadSource) || defaults.leadSource,
    posStatus: readStringParam(params, 'posStatus', defaults.posStatus) || defaults.posStatus,
    pjpProvider:
      readStringParam(params, 'pjpProvider', defaults.pjpProvider) || defaults.pjpProvider,
  };
}

interface DashboardViewProps {
  references: MasterReference[];
}

export const DashboardView: React.FC<DashboardViewProps> = ({ references }) => {
  const [defaultFilters] = useState<AnalyticsFilters>(() => getDefaultAnalyticsFilters());
  const [filters, setFilters] = useState<AnalyticsFilters>(() =>
    readAnalyticsFiltersFromUrl(defaultFilters),
  );
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (window.location.pathname === '/dashboard') {
      replaceUrlSearch({ ...filters }, { ...defaultFilters });
    }
  }, [filters, defaultFilters]);

  const refValues = useCallback(
    (category: ReferenceCategory) => getActiveReferenceValues(references, category),
    [references],
  );

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v && v !== 'ALL') qs.set(k, v);
      });
      const result = await apiRequest<DashboardData>(`/api/dashboard?${qs.toString()}`);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const kpis = data?.kpis;

  const primaryKpiCards = [
    {
      label: 'Active MRR',
      value: kpis ? formatIDR(kpis.mrr) : '—',
      sub: 'Monthly recurring revenue',
      icon: TrendingUp,
      accent: 'text-[#6D28D9]',
      bg: 'bg-gradient-to-br from-purple-500/18 to-indigo-500/10 border border-white/45 shadow-[0_4px_12px_rgba(109,40,217,0.08)]',
    },
    {
      label: 'Total Sales (Net)',
      value: kpis ? formatIDR(kpis.totalNetSales) : '—',
      sub: 'Sales revenue minus referral',
      icon: Wallet,
      accent: 'text-[#4C1D95]',
      bg: 'bg-gradient-to-br from-violet-500/18 to-fuchsia-500/10 border border-white/45 shadow-[0_4px_12px_rgba(109,40,217,0.08)]',
    },
    {
      label: 'Total Outlets',
      value: kpis ? kpis.totalOutlet.toLocaleString('id-ID') : '—',
      sub: kpis
        ? `${kpis.uniqueMerchants.toLocaleString('id-ID')} unique merchant${kpis.uniqueMerchants === 1 ? '' : 's'}`
        : 'Registered merchant outlets',
      icon: Store,
      accent: 'text-[#4C1D95]',
      bg: 'bg-gradient-to-br from-indigo-500/18 to-sky-500/10 border border-white/45 shadow-[0_4px_12px_rgba(79,70,229,0.08)]',
    },
  ];

  const secondaryKpiCards = [
    {
      label: 'New Outlet',
      value: kpis ? kpis.newOutlet.toLocaleString('id-ID') : '—',
      sub: 'Non-renewal acquisition',
      icon: UserPlus,
      accent: 'text-[#6D28D9]',
      bg: 'bg-gradient-to-br from-violet-500/15 to-indigo-500/8 border border-white/40',
    },
    {
      label: 'Paid Extend',
      value: kpis ? kpis.paidExtend.toLocaleString('id-ID') : '—',
      sub: 'Renewed subscriptions',
      icon: RefreshCw,
      accent: 'text-emerald-700',
      bg: 'bg-gradient-to-br from-emerald-500/15 to-teal-500/8 border border-white/40',
    },
    {
      label: 'Process',
      value: kpis ? kpis.process.toLocaleString('id-ID') : '—',
      sub: 'Pending POS activation',
      icon: Clock,
      accent: 'text-amber-700',
      bg: 'bg-gradient-to-br from-amber-500/16 to-orange-400/8 border border-white/40',
    },
    {
      label: 'Suspend',
      value: kpis ? kpis.suspend.toLocaleString('id-ID') : '—',
      sub: 'Requires follow-up',
      icon: PauseCircle,
      accent: 'text-rose-700',
      bg: 'bg-gradient-to-br from-rose-500/15 to-pink-500/8 border border-white/40',
    },
    {
      label: 'QRIS Total Outlet',
      value: kpis ? kpis.qrisTotalOutlet.toLocaleString('id-ID') : '—',
      sub: 'Outlets with ≥ 1 MID',
      icon: QrCode,
      accent: 'text-[#6D28D9]',
      bg: 'bg-gradient-to-br from-purple-500/16 to-indigo-500/8 border border-white/40',
    },
    {
      label: 'QRIS On-boarding',
      value: kpis ? kpis.qrisOnboarding.toLocaleString('id-ID') : '—',
      sub: 'On-boarding or in process',
      icon: Clock,
      accent: 'text-purple-700',
      bg: 'bg-gradient-to-br from-fuchsia-500/15 to-purple-500/8 border border-white/40',
    },
  ];

  return (
    <div className="space-y-4">
      <GlobalAnalyticsFilterBar
        filters={filters}
        defaultFilters={defaultFilters}
        references={references}
        idPrefix="flt"
        onChange={setFilters}
        onReset={() => setFilters(getDefaultAnalyticsFilters())}
      />

      {error && (
        <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 anim-dropdown-in">
          {error}
        </div>
      )}

      {/* 3 Primary Liquid Glass Hero KPI cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {primaryKpiCards.map((card, idx) => {
          const Icon = card.icon;
          const delayClass = [
            '[animation-delay:0ms]',
            '[animation-delay:40ms]',
            '[animation-delay:80ms]',
          ][idx] ?? '[animation-delay:0ms]';
          return (
            <div
              key={card.label}
              className={`glass-hero-card glass-panel-hover overflow-hidden anim-card-stagger ${delayClass} rounded-2xl p-5 flex items-start justify-between gap-4`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#4C476B]">{card.label}</div>
                {loading ? (
                  <div className="h-9 w-36 glass-shimmer rounded-lg mt-2" />
                ) : (
                  <div className="text-[28px] leading-tight font-bold text-[#1E1B4B] tracking-tight tabular-nums mt-1.5 truncate">
                    {card.value}
                  </div>
                )}
                <div className="text-[11px] text-[#4C476B] mt-1">{card.sub}</div>
              </div>
              <div className={`w-11 h-11 rounded-2xl ${card.bg} ${card.accent} flex items-center justify-center shrink-0 transition-transform duration-300`}>
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </section>

      {/* 6 Secondary KPI cards in a single compact row */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {secondaryKpiCards.map((card, idx) => {
          const Icon = card.icon;
          const delayClass = [
            '[animation-delay:120ms]',
            '[animation-delay:160ms]',
            '[animation-delay:200ms]',
            '[animation-delay:240ms]',
            '[animation-delay:280ms]',
            '[animation-delay:320ms]',
          ][idx] ?? '[animation-delay:120ms]';
          return (
            <div
              key={card.label}
              className={`glass-card glass-panel-hover overflow-hidden anim-card-stagger ${delayClass} rounded-2xl px-3.5 py-3 flex flex-col justify-between min-w-0`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-[#4C476B] truncate" title={card.label}>
                  {card.label}
                </div>
                <div className={`w-7 h-7 rounded-xl ${card.bg} ${card.accent} flex items-center justify-center shrink-0 transition-transform duration-300`}>
                  <Icon className="w-3.5 h-3.5" />
                </div>
              </div>
              {loading ? (
                <div className="h-6 w-12 glass-shimmer rounded-md mt-1.5" />
              ) : (
                <div className="text-xl font-bold text-[#1E1B4B] tracking-tight tabular-nums leading-tight mt-1 truncate">
                  {card.value}
                </div>
              )}
              <div className="text-[10px] text-[#4C476B] mt-0.5 truncate" title={card.sub}>
                {card.sub}
              </div>
            </div>
          );
        })}
      </section>

      {/* Analytics charts row */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Monthly MRR & New Outlet Trend */}
        <div className="xl:col-span-8 glass-panel rounded-[24px] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#1E1B4B]">Monthly MRR & New Outlet Trend</h2>
              <p className="text-xs text-[#4C476B] mt-0.5">
                {resolveTrendGranularity(filters.dateFrom, filters.dateTo) === 'day'
                  ? 'Daily breakdown of active recurring revenue & new outlets for selected month'
                  : 'Active recurring revenue paired with new outlets acquired'}
              </p>
            </div>
          </div>
          <div className="h-72 w-full">
            {loading ? (
              <div className="h-full w-full rounded-xl glass-shimmer" />
            ) : !data?.monthlyTrend.length ? (
              <div className="h-full flex items-center justify-center text-sm text-[#4C476B]">
                No trend data matches the selected filters.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.monthlyTrend} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="mrrGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6D28D9" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#6D28D9" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(109,40,217,0.09)" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tickFormatter={(v) => formatTrendAxisTick(String(v))}
                    tick={{ fill: '#4C476B', fontSize: 11 }}
                    minTickGap={14}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tickFormatter={(v) => formatCompactIDR(Number(v))}
                    tick={{ fill: '#4C476B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={86}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    allowDecimals={false}
                    tick={{ fill: '#4C476B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    labelFormatter={(label) => formatTrendAxisTick(String(label))}
                    formatter={(val, name) =>
                      name === 'MRR' ? formatIDR(Number(val)) : `${val} outlets`
                    }
                    contentStyle={{
                      backgroundColor: 'rgba(255,255,255,0.95)',
                      borderRadius: '14px',
                      border: '1px solid rgba(76,29,149,0.1)',
                      boxShadow: '0 10px 28px rgba(76,29,149,0.1)',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: '12px' }}
                    formatter={(value) => <span className="text-[#4C476B] font-medium">{value}</span>}
                  />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="mrr"
                    name="MRR"
                    stroke="#6D28D9"
                    strokeWidth={2.5}
                    fill="url(#mrrGrad)"
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="right"
                    dataKey="newOutlets"
                    name="New Outlets"
                    fill="#A78BFA"
                    radius={[6, 6, 0, 0]}
                    barSize={data.monthlyTrend.length > 16 ? 12 : 26}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* POS Status Donut */}
        <div className="xl:col-span-4 glass-panel rounded-[24px] p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-bold text-[#1E1B4B]">POS Status Distribution</h2>
            <p className="text-xs text-[#4C476B] mt-0.5">Active vs pending, trial & suspended outlets</p>
          </div>
          <div className="flex-1 min-h-[220px]">
            {loading ? (
              <div className="h-full w-full rounded-xl glass-shimmer" />
            ) : !data?.posStatusBreakdown.length ? (
              <div className="h-full flex items-center justify-center text-sm text-[#4C476B]">
                No outlets in filter range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.posStatusBreakdown}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={84}
                    paddingAngle={4}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {data.posStatusBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val) => `${val} outlets`}
                    contentStyle={{
                      backgroundColor: 'rgba(255,255,255,0.95)',
                      borderRadius: '12px',
                      border: '1px solid rgba(76,29,149,0.1)',
                      boxShadow: '0 10px 28px rgba(76,29,149,0.1)',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          {!loading && data?.posStatusBreakdown.length ? (
            <div className="grid grid-cols-2 gap-2 pt-3 border-t border-purple-900/10">
              {data.posStatusBreakdown.map((item) => (
                <div key={item.name} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-[#1E1B4B] font-medium">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.name}
                  </span>
                  <span className="font-semibold text-[#4C1D95] tabular-nums">{item.value}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* QRIS Status Funnel by PJP */}
      <section className="glass-panel rounded-[24px] p-5">
        <div className="mb-4">
          <h2 className="text-base font-bold text-[#1E1B4B]">QRIS Status Funnel by PJP</h2>
          <p className="text-xs text-[#4C476B] mt-0.5">All registered MIDs grouped across DANA, NETZME, and other acquirers</p>
        </div>
        <div className="h-64 w-full">
          {loading ? (
            <div className="h-full w-full rounded-xl glass-shimmer" />
          ) : !data?.qrisFunnelByPjp.length ? (
            <div className="h-full flex items-center justify-center text-sm text-[#4C476B]">
              No QRIS MID records match the selected filters.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.qrisFunnelByPjp} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(109,40,217,0.09)" vertical={false} />
                <XAxis dataKey="pjp" tick={{ fill: '#1E1B4B', fontSize: 12, fontWeight: 600 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#4C476B', fontSize: 11 }} axisLine={false} tickLine={false} width={32} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(255,255,255,0.95)',
                    borderRadius: '14px',
                    border: '1px solid rgba(76,29,149,0.1)',
                    boxShadow: '0 10px 28px rgba(76,29,149,0.1)',
                    fontSize: '12px',
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '12px' }}
                  formatter={(value) => <span className="text-[#4C476B] font-medium">{value}</span>}
                />
                <Bar dataKey="onboarding" name="On-boarding" fill="#DDD6FE" radius={[5, 5, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="process" name="Process" fill="#A78BFA" radius={[5, 5, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="testing" name="Testing" fill="#7C3AED" radius={[5, 5, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="active" name="Active" fill="#4C1D95" radius={[5, 5, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="rejected" name="Rejected" fill="#E11D48" radius={[5, 5, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* Regional Coverage Heatmap (Free Leaflet + OSM/CARTO, lazy-loaded) */}
      <Suspense
        fallback={
          <div className="glass-panel rounded-[24px] p-5" aria-busy="true">
            <div className="h-[420px] rounded-xl glass-shimmer" />
          </div>
        }
      >
        <RegionalHeatmapCard
          baseFilters={{
            dateFrom: filters.dateFrom,
            dateTo: filters.dateTo,
            province: filters.province,
            typeOfBusiness: filters.typeOfBusiness,
            salesName: filters.salesName,
            leadSource: filters.leadSource,
            posStatus: filters.posStatus,
            pjpProvider: filters.pjpProvider,
          }}
          pjpOptions={refValues('PJP_PROVIDER')}
          initialData={data?.regionalMap}
        />
      </Suspense>
    </div>
  );
};
