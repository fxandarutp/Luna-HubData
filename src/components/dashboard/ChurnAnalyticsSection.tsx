import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { formatCompactIDR, formatIDR } from '../../utils/formatters';
import type { ChurnAnalyticsSummary } from '../../shared/types';

interface ChurnAnalyticsSectionProps {
  churn?: ChurnAnalyticsSummary;
  loading: boolean;
  onNavigateToSuspended?: () => void;
}

export const ChurnAnalyticsSection: React.FC<ChurnAnalyticsSectionProps> = ({
  churn,
  loading,
  onNavigateToSuspended,
}) => {
  const maxReasonCount = churn?.reasons.reduce((m, r) => Math.max(m, r.outletCount), 0) ?? 0;

  return (
    <section
      aria-label="Churn Trend and Reasons"
      className="grid grid-cols-1 xl:grid-cols-12 gap-4"
    >
      {/* Left Card — Monthly Churn vs. Retention Trend */}
      <div className="xl:col-span-7 glass-panel rounded-[24px] p-5 flex flex-col">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#1E1B4B]">Monthly Churn vs. Retention Trend</h2>
            <p className="text-xs text-[#4C476B] mt-0.5">
              Outlet churn rate (%) and churned MRR across recent months
            </p>
          </div>
          {!loading && churn && (
            <span className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums bg-purple-500/12 border border-purple-900/10 text-[#4C1D95]">
              Retention {churn.retentionRate.toFixed(1)}%
            </span>
          )}
        </div>

        <div className="h-64 w-full">
          {loading ? (
            <div className="h-full w-full rounded-xl glass-shimmer" />
          ) : !churn?.monthlyTrend.length ? (
            <div className="h-full flex items-center justify-center text-sm text-[#4C476B]">
              No churn history available for the selected filters.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={churn.monthlyTrend}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(109,40,217,0.09)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#4C476B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: '#4C476B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tickFormatter={(v) => formatCompactIDR(Number(v))}
                  tick={{ fill: '#4C476B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={78}
                />
                <Tooltip
                  formatter={(value, name) => {
                    if (name === 'Churned MRR') return formatIDR(Number(value));
                    return `${Number(value).toFixed(1)}%`;
                  }}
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
                <Bar
                  yAxisId="right"
                  dataKey="churnedMrr"
                  name="Churned MRR"
                  fill="rgba(225, 29, 72, 0.28)"
                  stroke="#E11D48"
                  strokeWidth={1}
                  radius={[6, 6, 0, 0]}
                  barSize={24}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="outletChurnRate"
                  name="Outlet Churn Rate"
                  stroke="#E11D48"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#E11D48', strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: '#BE123C' }}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="left"
                  type="monotone"
                  dataKey="retentionRate"
                  name="Retention Rate"
                  stroke="#6D28D9"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={{ r: 3, fill: '#6D28D9', strokeWidth: 0 }}
                  activeDot={{ r: 4.5, fill: '#4C1D95' }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Right Card — Top Churn Reasons */}
      <div className="xl:col-span-5 glass-panel rounded-[24px] p-5 flex flex-col">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#1E1B4B]">Top Churn Reasons</h2>
            <p className="text-xs text-[#4C476B] mt-0.5">
              Grouped by suspend note for the selected period
            </p>
          </div>
          {onNavigateToSuspended && (
            <button
              type="button"
              onClick={onNavigateToSuspended}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-[#5B21B6] bg-white/35 hover:bg-white/60 border border-purple-900/[0.08] transition-colors shrink-0 cursor-pointer"
            >
              <span>Follow up</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex-1 flex flex-col justify-center">
          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 rounded-2xl glass-shimmer" />
              ))}
            </div>
          ) : !churn?.reasons.length ? (
            <div className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] px-5 py-8 text-center">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/12 border border-emerald-600/15 text-emerald-700 flex items-center justify-center mx-auto mb-2.5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-[#1E1B4B]">No churned outlets</div>
              <p className="text-xs text-[#4C476B] mt-1">
                100% of starting active outlets remained retained in this period.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {churn.reasons.map((item) => {
                const widthPct =
                  maxReasonCount > 0 ? Math.max(12, Math.round((item.outletCount / maxReasonCount) * 100)) : 0;
                return (
                  <button
                    key={item.reason}
                    type="button"
                    onClick={onNavigateToSuspended}
                    disabled={!onNavigateToSuspended}
                    className={`w-full text-left rounded-2xl bg-white/30 hover:bg-white/50 border border-purple-900/[0.07] px-3.5 py-2.5 transition-colors group ${
                      onNavigateToSuspended ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className="text-[13px] font-semibold text-[#1E1B4B] truncate"
                        title={item.reason}
                      >
                        {item.reason}
                      </span>
                      <div className="flex items-center gap-2 shrink-0 text-[12px] tabular-nums">
                        <span className="font-bold text-rose-700">
                          {item.outletCount} outlet{item.outletCount === 1 ? '' : 's'}
                        </span>
                        <span className="text-purple-950/30">•</span>
                        <span className="font-medium text-[#4C476B]">
                          {formatIDR(item.lostMrr)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 h-2 w-full rounded-full bg-purple-950/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#E11D48] via-[#A855F7] to-[#7C3AED] transition-all duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#4C476B]">
                      <span className="tabular-nums">{item.sharePct.toFixed(1)}% of churned outlets</span>
                      {onNavigateToSuspended && (
                        <span className="text-[#5B21B6] font-medium opacity-75 group-hover:opacity-100 inline-flex items-center gap-0.5">
                          View suspended
                          <ArrowUpRight className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
