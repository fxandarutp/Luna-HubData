import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ArrowUpRight, Building2 } from 'lucide-react';
import { formatCompactIDR, formatIDR } from '../../utils/formatters';
import type { LtvAnalyticsSummary } from '../../shared/types';

type SegmentDimension = 'businessType' | 'province' | 'leadSource';

interface LtvAnalyticsSectionProps {
  ltv?: LtvAnalyticsSummary;
  loading: boolean;
  onNavigateToMerchant?: (merchantId: string) => void;
}

const SEGMENT_TABS: ReadonlyArray<{ key: SegmentDimension; label: string }> = [
  { key: 'businessType', label: 'Business Type' },
  { key: 'province', label: 'Province' },
  { key: 'leadSource', label: 'Lead Source' },
];

export const LtvAnalyticsSection: React.FC<LtvAnalyticsSectionProps> = ({
  ltv,
  loading,
  onNavigateToMerchant,
}) => {
  const [dimension, setDimension] = useState<SegmentDimension>('businessType');

  const segmentData = useMemo(() => {
    if (!ltv) return [];
    const source =
      dimension === 'businessType'
        ? ltv.byBusinessType
        : dimension === 'province'
          ? ltv.byProvince
          : ltv.byLeadSource;
    return source.slice(0, 8);
  }, [ltv, dimension]);

  const chartHeight = Math.max(270, segmentData.length * 44 + 54);

  return (
    <section
      aria-label="Top Value Merchants and LTV"
      className="grid grid-cols-1 xl:grid-cols-12 gap-4"
    >
      {/* Left Card — LTV by Business Type / Province / Lead Source */}
      <div className="xl:col-span-6 glass-panel rounded-[24px] p-5 flex flex-col">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#1E1B4B]">LTV &amp; ARPU by Segment</h2>
            <p className="text-xs text-[#4C476B] mt-0.5">
              Average historical LTV (bottom axis) vs. active ARPU (top axis)
            </p>
          </div>
          <div
            role="tablist"
            aria-label="LTV segment breakdown dimension"
            className="inline-flex items-center gap-0.5 rounded-2xl bg-purple-950/[0.06] p-1 shrink-0"
          >
            {SEGMENT_TABS.map((tab) => {
              const active = dimension === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDimension(tab.key)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#6D28D9] to-[#8B5CF6] text-white shadow-sm'
                      : 'text-[#4C476B] hover:text-[#1E1B4B]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="w-full flex-1 min-h-[420px]" style={{ minHeight: `${chartHeight}px` }}>
          {loading ? (
            <div className="h-full w-full rounded-xl glass-shimmer" />
          ) : !segmentData.length ? (
            <div className="h-full flex items-center justify-center text-sm text-[#4C476B]">
              No segment LTV data matches the selected filters.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={segmentData}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
                barGap={4}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(109,40,217,0.09)"
                  horizontal={false}
                />
                <XAxis
                  xAxisId="ltv"
                  type="number"
                  orientation="bottom"
                  tickFormatter={(v) => formatCompactIDR(Number(v))}
                  tick={{ fill: '#4C1D95', fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <XAxis
                  xAxisId="arpu"
                  type="number"
                  orientation="top"
                  tickFormatter={(v) => formatCompactIDR(Number(v))}
                  tick={{ fill: '#7C3AED', fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="segment"
                  width={158}
                  tick={{ fill: '#1E1B4B', fontSize: 11, fontWeight: 500 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val: string) =>
                    val.length > 26 ? `${val.slice(0, 25)}…` : val
                  }
                />
                <Tooltip
                  formatter={(val, name) =>
                    name === 'ARPU' ? `${formatIDR(Number(val))} / mo` : formatIDR(Number(val))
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
                  wrapperStyle={{ fontSize: '11px' }}
                  formatter={(value) => <span className="text-[#4C476B] font-medium">{value}</span>}
                />
                <Bar
                  xAxisId="ltv"
                  dataKey="avgHistoricalLtv"
                  name="Avg Historical LTV"
                  fill="#6D28D9"
                  radius={[0, 6, 6, 0]}
                  barSize={12}
                  isAnimationActive={false}
                />
                <Bar
                  xAxisId="arpu"
                  dataKey="arpu"
                  name="ARPU"
                  fill="#C084FC"
                  radius={[0, 6, 6, 0]}
                  barSize={10}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Right Card — Top 10 Highest-Value Merchants (by merchant_id) */}
      <div className="xl:col-span-6 glass-panel rounded-[24px] p-5 flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#1E1B4B]">Top 10 Highest-Value Merchants</h2>
            <p className="text-xs text-[#4C476B] mt-0.5">
              Grouped by parent <span className="font-semibold text-[#4C1D95]">merchant_id</span> across all branches
            </p>
          </div>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500/15 to-indigo-500/10 border border-white/45 text-[#6D28D9] flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
        </div>

        <div className="flex-1 overflow-x-auto -mx-2 px-2">
          {loading ? (
            <div className="space-y-2 py-1">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 rounded-xl glass-shimmer" />
              ))}
            </div>
          ) : !ltv?.topMerchants.length ? (
            <div className="py-12 text-center text-sm text-[#4C476B]">
              No merchant LTV records match the selected filters.
            </div>
          ) : (
            <table className="w-full text-left border-collapse min-w-[520px]">
              <thead>
                <tr className="border-b border-purple-950/[0.08] text-[10px] font-semibold uppercase tracking-wide text-[#4C476B]">
                  <th className="py-2 pr-3">Merchant (ID)</th>
                  <th className="py-2 px-2 text-right">Outlets</th>
                  <th className="py-2 px-2 text-right">Lifetime</th>
                  <th className="py-2 px-2 text-right">Active MRR</th>
                  <th className="py-2 pl-2 text-right">Total LTV</th>
                </tr>
              </thead>
              <tbody>
                {ltv.topMerchants.map((item) => {
                  const canJump = Boolean(onNavigateToMerchant && item.merchantId);
                  return (
                    <tr
                      key={item.brandKey}
                      onClick={canJump ? () => onNavigateToMerchant?.(item.merchantId) : undefined}
                      onKeyDown={
                        canJump
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onNavigateToMerchant?.(item.merchantId);
                              }
                            }
                          : undefined
                      }
                      tabIndex={canJump ? 0 : undefined}
                      role={canJump ? 'button' : undefined}
                      className={`border-b border-purple-950/[0.06] last:border-b-0 transition-colors group ${
                        canJump
                          ? 'hover:bg-purple-500/[0.07] focus:outline-none focus:bg-purple-500/[0.08] cursor-pointer'
                          : ''
                      }`}
                    >
                      <td className="py-2.5 pr-3 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold text-[#1E1B4B] truncate max-w-[180px]" title={item.merchantName}>
                            {item.merchantName}
                          </span>
                          {canJump && (
                            <ArrowUpRight className="w-3 h-3 text-[#6D28D9] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                          )}
                        </div>
                        <div className="text-[10.5px] font-medium text-[#5B21B6]/80 tabular-nums">
                          {item.merchantId}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right text-[12px] font-medium text-[#1E1B4B] tabular-nums whitespace-nowrap">
                        {item.outletCount}
                      </td>
                      <td className="py-2.5 px-2 text-right text-[12px] text-[#4C476B] tabular-nums whitespace-nowrap">
                        {item.totalLifetimeMonths} mo
                      </td>
                      <td className="py-2.5 px-2 text-right text-[12px] font-medium text-[#4C1D95] tabular-nums whitespace-nowrap">
                        {formatCompactIDR(item.activeMrr)}
                      </td>
                      <td className="py-2.5 pl-2 text-right text-[12.5px] font-bold text-[#1E1B4B] tabular-nums whitespace-nowrap">
                        {formatIDR(item.totalHistoricalLtv)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
};
