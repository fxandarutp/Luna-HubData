import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CalendarRange, Coins, Gem, PauseCircle, TrendingDown } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCompactIDR, formatIDR } from '../utils/formatters';
import { ChurnAnalyticsSection } from './dashboard/ChurnAnalyticsSection';
import { LtvAnalyticsSection } from './analytics/LtvAnalyticsSection';
import {
  GlobalAnalyticsFilterBar,
  getDefaultAnalyticsFilters,
  type AnalyticsFilters,
} from './dashboard/GlobalAnalyticsFilterBar';
import {
  getWindowSearchParams,
  readStringParam,
  replaceUrlSearch,
} from '../utils/urlFilters';
import type { DeepAnalyticsData, MasterReference } from '../shared/types';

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

interface DeepAnalyticsViewProps {
  references: MasterReference[];
  onNavigateToSuspended?: () => void;
  onNavigateToMerchant?: (merchantId: string) => void;
}

export const DeepAnalyticsView: React.FC<DeepAnalyticsViewProps> = ({
  references,
  onNavigateToSuspended,
  onNavigateToMerchant,
}) => {
  const [defaultFilters] = useState<AnalyticsFilters>(() => getDefaultAnalyticsFilters());
  const [filters, setFilters] = useState<AnalyticsFilters>(() =>
    readAnalyticsFiltersFromUrl(defaultFilters),
  );
  const [data, setData] = useState<DeepAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (window.location.pathname === '/analytics') {
      replaceUrlSearch({ ...filters }, { ...defaultFilters });
    }
  }, [filters, defaultFilters]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v && v !== 'ALL') qs.set(k, v);
      });
      const result = await apiRequest<DeepAnalyticsData>(`/api/analytics?${qs.toString()}`);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load deep analytics data.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const churn = data?.churn;
  const ltv = data?.ltv;
  const hasOutletChurn = Boolean(churn && churn.outletChurnRate > 0);
  const hasMrrChurn = Boolean(churn && churn.mrrChurnRate > 0);

  return (
    <div className="space-y-4">
      <GlobalAnalyticsFilterBar
        filters={filters}
        defaultFilters={defaultFilters}
        references={references}
        idPrefix="anl"
        onChange={setFilters}
        onReset={() => setFilters(getDefaultAnalyticsFilters())}
      />

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 anim-dropdown-in"
        >
          {error}
        </div>
      )}

      {/* Row 1: 2 Churn & Retention KPI Cards */}
      <section aria-label="Churn Rate KPIs" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={onNavigateToSuspended}
          disabled={!onNavigateToSuspended}
          className={`w-full text-left glass-card glass-panel-hover overflow-hidden anim-card-stagger [animation-delay:0ms] rounded-2xl p-5 flex items-start justify-between gap-4 transition-colors group ${
            hasOutletChurn
              ? '!bg-[linear-gradient(135deg,rgba(255,241,242,0.52)_0%,rgba(245,240,255,0.42)_100%)] !border-rose-300/45'
              : ''
          } ${onNavigateToSuspended ? 'cursor-pointer' : 'cursor-default'}`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#4C476B]">Outlet Churn Rate</span>
              {!loading && churn && (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums bg-purple-500/10 text-[#4C1D95]">
                  Retention {churn.retentionRate.toFixed(1)}%
                </span>
              )}
            </div>
            {loading ? (
              <div className="h-9 w-28 glass-shimmer rounded-lg mt-2" />
            ) : (
              <div
                className={`text-[28px] leading-tight font-bold tracking-tight tabular-nums mt-1.5 ${
                  hasOutletChurn ? 'text-rose-700' : 'text-[#1E1B4B]'
                }`}
              >
                {churn ? `${churn.outletChurnRate.toFixed(1)}%` : '—'}
              </div>
            )}
            <div className="flex items-center gap-2 mt-1 text-[11px] text-[#4C476B] tabular-nums flex-wrap">
              <span>
                {churn
                  ? `${churn.churnedCount.toLocaleString('id-ID')} churned / ${churn.activeAtStartCount.toLocaleString('id-ID')} starting active`
                  : 'Churned outlets in period'}
              </span>
              {onNavigateToSuspended && (
                <span className="inline-flex items-center gap-0.5 text-[#5B21B6] font-semibold opacity-75 group-hover:opacity-100">
                  View suspended
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>
          <div
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 transition-transform duration-300 ${
              hasOutletChurn
                ? 'bg-gradient-to-br from-rose-500/18 to-purple-500/12 border-rose-200/60 text-rose-700'
                : 'bg-gradient-to-br from-purple-500/15 to-indigo-500/10 border-white/45 text-[#6D28D9]'
            }`}
          >
            <TrendingDown className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={onNavigateToSuspended}
          disabled={!onNavigateToSuspended}
          className={`w-full text-left glass-card glass-panel-hover overflow-hidden anim-card-stagger [animation-delay:60ms] rounded-2xl p-5 flex items-start justify-between gap-4 transition-colors group ${
            hasMrrChurn
              ? '!bg-[linear-gradient(135deg,rgba(255,241,242,0.52)_0%,rgba(245,240,255,0.42)_100%)] !border-rose-300/45'
              : ''
          } ${onNavigateToSuspended ? 'cursor-pointer' : 'cursor-default'}`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#4C476B]">MRR Churn Rate</span>
              {!loading && churn && (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums bg-purple-500/10 text-[#4C1D95]">
                  Start {formatCompactIDR(churn.startingActiveMrr)}
                </span>
              )}
            </div>
            {loading ? (
              <div className="h-9 w-28 glass-shimmer rounded-lg mt-2" />
            ) : (
              <div
                className={`text-[28px] leading-tight font-bold tracking-tight tabular-nums mt-1.5 ${
                  hasMrrChurn ? 'text-rose-700' : 'text-[#1E1B4B]'
                }`}
              >
                {churn ? `${churn.mrrChurnRate.toFixed(1)}%` : '—'}
              </div>
            )}
            <div className="flex items-center gap-2 mt-1 text-[11px] text-[#4C476B] tabular-nums flex-wrap">
              <span>
                {churn ? `${formatIDR(churn.churnedMrr)} lost MRR` : 'Recurring revenue churned'}
              </span>
              {onNavigateToSuspended && (
                <span className="inline-flex items-center gap-0.5 text-[#5B21B6] font-semibold opacity-75 group-hover:opacity-100">
                  Follow up
                  <ArrowUpRight className="w-3 h-3" />
                </span>
              )}
            </div>
          </div>
          <div
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 transition-transform duration-300 ${
              hasMrrChurn
                ? 'bg-gradient-to-br from-rose-500/18 to-fuchsia-500/12 border-rose-200/60 text-rose-700'
                : 'bg-gradient-to-br from-violet-500/15 to-purple-500/10 border-white/45 text-[#6D28D9]'
            }`}
          >
            <PauseCircle className="w-5 h-5" />
          </div>
        </button>
      </section>

      {/* Row 2: 3 Compact LTV / CLV KPI Cards */}
      <section aria-label="LTV KPIs" className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div
          className="glass-card glass-panel-hover overflow-hidden anim-card-stagger [animation-delay:90ms] rounded-2xl p-5 flex items-start justify-between gap-4"
          title={
            !loading && ltv && ltv.projectedLtv === null
              ? 'No churn in selected period'
              : undefined
          }
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#4C476B]">Projected LTV</span>
              {!loading && ltv && (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums bg-purple-500/10 text-[#4C1D95]">
                  {ltv.monthlyChurnRatePct > 0
                    ? `${ltv.monthlyChurnRatePct.toFixed(1)}% / mo churn`
                    : '0% churn'}
                </span>
              )}
            </div>
            {loading ? (
              <div className="h-8 w-32 glass-shimmer rounded-lg mt-2" />
            ) : (
              <div className="text-[24px] leading-tight font-bold text-[#1E1B4B] tracking-tight tabular-nums mt-1.5 truncate">
                {ltv
                  ? ltv.projectedLtv === null
                    ? '—'
                    : formatIDR(ltv.projectedLtv)
                  : '—'}
              </div>
            )}
            <div className="text-[11px] text-[#4C476B] mt-1">
              {!loading && ltv && ltv.projectedLtv === null
                ? 'No churn in selected period'
                : 'ARPU ÷ Churn Rate'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-purple-500/18 to-indigo-500/10 border border-white/45 text-[#6D28D9] flex items-center justify-center shrink-0">
            <Gem className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-card glass-panel-hover overflow-hidden anim-card-stagger [animation-delay:130ms] rounded-2xl p-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#4C476B]">Avg Historical LTV</span>
              {!loading && ltv && (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums bg-purple-500/10 text-[#4C1D95]">
                  {ltv.totalOutletCount} outlet{ltv.totalOutletCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            {loading ? (
              <div className="h-8 w-32 glass-shimmer rounded-lg mt-2" />
            ) : (
              <div className="text-[24px] leading-tight font-bold text-[#1E1B4B] tracking-tight tabular-nums mt-1.5 truncate">
                {ltv ? formatIDR(ltv.avgHistoricalLtv) : '—'}
              </div>
            )}
            <div className="text-[11px] text-[#4C476B] mt-1 tabular-nums">
              {ltv ? `Avg lifespan: ${ltv.avgLifespanMonths.toFixed(1)} mo` : 'Cumulative net sales'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500/18 to-fuchsia-500/10 border border-white/45 text-[#4C1D95] flex items-center justify-center shrink-0">
            <CalendarRange className="w-4 h-4" />
          </div>
        </div>

        <div className="glass-card glass-panel-hover overflow-hidden anim-card-stagger [animation-delay:170ms] rounded-2xl p-5 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#4C476B]">ARPU (Active MRR)</span>
              {!loading && ltv && (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums bg-emerald-500/12 text-emerald-800">
                  {ltv.activeOutletCount} active
                </span>
              )}
            </div>
            {loading ? (
              <div className="h-8 w-32 glass-shimmer rounded-lg mt-2" />
            ) : (
              <div className="text-[24px] leading-tight font-bold text-[#1E1B4B] tracking-tight tabular-nums mt-1.5 truncate">
                {ltv ? `${formatIDR(ltv.arpu)} / mo` : '—'}
              </div>
            )}
            <div className="text-[11px] text-[#4C476B] mt-1">
              Avg per active outlet
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500/18 to-sky-500/10 border border-white/45 text-[#4C1D95] flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
        </div>
      </section>

      {/* Row 3: Monthly Churn vs. Retention Trend & Top Churn Reasons */}
      <ChurnAnalyticsSection
        churn={churn}
        loading={loading}
        onNavigateToSuspended={onNavigateToSuspended}
      />

      {/* Row 4: Top Value Merchants & LTV */}
      <LtvAnalyticsSection
        ltv={ltv}
        loading={loading}
        onNavigateToMerchant={onNavigateToMerchant}
      />
    </div>
  );
};
