import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  MapPin,
  Store,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatIDR } from '../../utils/formatters';
import { getPosStatusBadgeStyle } from '../../utils/uiConstants';
import type { BrandsOverviewResponse } from '../../shared/types';

interface BrandsOverviewPanelProps {
  search: string;
  posFilter: string;
  pjpFilter: string;
  refreshToken: number;
  onOpenOutlet: (outletUuid: string) => void;
  onFilterBrandInOutlets: (merchantId: string) => void;
}

export const BrandsOverviewPanel: React.FC<BrandsOverviewPanelProps> = ({
  search,
  posFilter,
  pjpFilter,
  refreshToken,
  onOpenOutlet,
  onFilterBrandInOutlets,
}) => {
  const [data, setData] = useState<BrandsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  const loadBrands = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (posFilter !== 'ALL') qs.set('posStatus', posFilter);
      if (pjpFilter !== 'ALL') qs.set('pjpProvider', pjpFilter);
      const query = qs.toString();
      const res = await apiRequest<BrandsOverviewResponse>(
        query ? `/api/merchants/brands?${query}` : '/api/merchants/brands',
      );
      setData(res);
      // Auto-expand multi-outlet brands on initial load for immediate insight
      setExpandedKeys((prev) => {
        if (prev.size > 0) return prev;
        const firstMulti = res.items.find((b) => b.outletCount > 1);
        return firstMulti ? new Set([firstMulti.brandKey]) : new Set();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load brand overview.');
    } finally {
      setLoading(false);
    }
  }, [search, posFilter, pjpFilter]);

  useEffect(() => {
    void loadBrands();
  }, [loadBrands, refreshToken]);

  const toggleExpand = (brandKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(brandKey)) next.delete(brandKey);
      else next.add(brandKey);
      return next;
    });
  };

  const summary = data?.summary;
  const items = data?.items ?? [];

  const kpiCards = [
    {
      label: 'Total Brands',
      value: summary ? String(summary.totalBrands) : '—',
      subText: 'Grouped by Merchant ID',
      icon: Building2,
      iconBg: 'bg-[#EDE9FE] text-[#6D28D9]',
      textColor: 'text-[#4C1D95]',
    },
    {
      label: 'Multi-Outlet Brands',
      value: summary ? String(summary.multiOutletBrands) : '—',
      subText: '2+ branches linked',
      icon: GitBranch,
      iconBg: 'bg-indigo-50 text-indigo-600',
      textColor: 'text-indigo-700',
    },
    {
      label: 'Total Outlets',
      value: summary ? String(summary.totalOutlets) : '—',
      subText: 'Across matching filters',
      icon: Store,
      iconBg: 'bg-emerald-50 text-emerald-600',
      textColor: 'text-emerald-700',
    },
    {
      label: 'Active Brand MRR',
      value: summary ? formatIDR(summary.totalActiveMrr) : '—',
      subText: 'Combined recurring revenue',
      icon: TrendingUp,
      iconBg: 'bg-amber-50 text-amber-600',
      textColor: 'text-[#1E1B4B]',
    },
  ];

  return (
    <div className="space-y-4 anim-panel-enter">
      {/* Brand Summary KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {kpiCards.map((card, idx) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              style={{ animationDelay: `${idx * 45}ms` }}
              className="anim-card-stagger glass-panel rounded-2xl p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#4C476B]">{card.label}</span>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${card.iconBg}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className={`text-xl font-bold tabular-nums mt-2 truncate ${card.textColor}`}>
                {loading && !data ? '—' : card.value}
              </div>
              <div className="text-[11px] text-[#4C476B] mt-0.5 truncate">{card.subText}</div>
            </div>
          );
        })}
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Brand Hierarchy Table */}
      <section className="glass-panel rounded-[24px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                <th className="pl-4 pr-2 py-3 w-10" aria-label="Expand row" />
                <th className="px-2 py-3 whitespace-nowrap">Brand &amp; Merchant ID</th>
                <th className="px-2 py-3 whitespace-nowrap">Outlets &amp; Status</th>
                <th className="px-2 py-3 whitespace-nowrap">Coverage</th>
                <th className="px-2 py-3 text-right whitespace-nowrap">Active MRR</th>
                <th className="px-2 py-3 text-right whitespace-nowrap">Net Sales</th>
                <th className="pl-2 pr-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-950/[0.08] text-[13px]">
              {loading && !data ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="px-4 py-3.5">
                      <div className="h-6 w-full glass-shimmer rounded-md" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <div className="text-sm font-semibold text-[#1E1B4B]">No brands match these filters</div>
                    <div className="text-xs text-[#4C476B] mt-1">
                      Adjust your search, POS status, or PJP filter to see grouped brands.
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((brand) => {
                  const expanded = expandedKeys.has(brand.brandKey);
                  return (
                    <React.Fragment key={brand.brandKey}>
                      <tr
                        onClick={() => toggleExpand(brand.brandKey)}
                        className={`cursor-pointer transition-colors ${
                          expanded ? 'bg-purple-500/[0.09]' : 'hover:bg-purple-500/[0.06]'
                        }`}
                      >
                        <td className="pl-4 pr-2 py-3">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-[#6D28D9] hover:bg-[#EDE9FE]">
                            {expanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </span>
                        </td>

                        <td className="px-2 py-3 min-w-[210px]">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-[#1E1B4B] leading-snug">
                              {brand.brandName}
                            </span>
                            {brand.outletCount > 1 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#EDE9FE] text-[#6D28D9] text-[10px] font-bold">
                                <GitBranch className="w-2.5 h-2.5" />
                                {brand.outletCount} outlets
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-[#4C1D95] mt-0.5">
                            {brand.isUnlinked ? 'No Merchant ID' : brand.merchantId}
                            {brand.maxLifetime > 0 && (
                              <span className="font-sans text-[#4C476B]">
                                {' '}· Max {brand.maxLifetime} mo lifetime
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-2 py-3 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {brand.activeOutlets > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold tabular-nums ${getPosStatusBadgeStyle('Active')}`}
                              >
                                {brand.activeOutlets} Active
                              </span>
                            )}
                            {brand.processOutlets > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold tabular-nums ${getPosStatusBadgeStyle('Process')}`}
                              >
                                {brand.processOutlets} Process
                              </span>
                            )}
                            {brand.trialOutlets > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold tabular-nums ${getPosStatusBadgeStyle('Trial')}`}
                              >
                                {brand.trialOutlets} Trial
                              </span>
                            )}
                            {brand.suspendOutlets > 0 && (
                              <span
                                className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold tabular-nums ${getPosStatusBadgeStyle('Suspend')}`}
                              >
                                {brand.suspendOutlets} Suspend
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-2 py-3 max-w-[200px]">
                          <div className="flex items-center gap-1 text-xs text-[#1E1B4B] truncate">
                            <MapPin className="w-3 h-3 text-[#6D28D9] shrink-0" />
                            <span className="truncate">
                              {brand.provinces.length > 0 ? brand.provinces.join(', ') : '—'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#4C476B] mt-0.5 truncate">
                            {brand.totalMids} MID{brand.totalMids === 1 ? '' : 's'}
                            {brand.pjpProviders.length > 0
                              ? ` · ${brand.pjpProviders.join(', ')}`
                              : ''}
                          </div>
                        </td>

                        <td className="px-2 py-3 text-right font-semibold text-[#4C1D95] tabular-nums whitespace-nowrap">
                          {formatIDR(brand.activeMrr)}
                        </td>

                        <td className="px-2 py-3 text-right text-[#1E1B4B] tabular-nums whitespace-nowrap">
                          {formatIDR(brand.totalNetSales)}
                        </td>

                        <td
                          className="pl-2 pr-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!brand.isUnlinked ? (
                            <button
                              type="button"
                              onClick={() => onFilterBrandInOutlets(brand.merchantId)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#FAF8FF]/55 border border-[#6D28D9]/18 text-[#4C1D95] text-xs font-semibold hover:bg-[#EDE9FE]/80 cursor-pointer transition-colors"
                            >
                              View Outlets
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenOutlet(brand.outlets[0].id)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#FAF8FF]/55 border border-[#6D28D9]/18 text-[#4C1D95] text-xs font-semibold hover:bg-[#EDE9FE]/80 cursor-pointer transition-colors"
                            >
                              Open
                            </button>
                          )}
                        </td>
                      </tr>

                      {expanded && (
                        <tr className="bg-[#F5F0FF]/55">
                          <td colSpan={7} className="px-6 py-3">
                            <div className="rounded-xl border border-purple-900/10 bg-[#FAF8FF]/55 overflow-hidden">
                              <div className="px-3.5 py-2 border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B] flex items-center justify-between">
                                <span>
                                  Outlets under{' '}
                                  <span className="font-mono text-[#4C1D95]">
                                    {brand.isUnlinked ? brand.brandName : brand.merchantId}
                                  </span>{' '}
                                  ({brand.outletCount})
                                </span>
                                <span className="font-normal">Click any outlet to edit</span>
                              </div>
                              <div className="divide-y divide-purple-950/[0.08]">
                                {brand.outlets.map((outlet) => (
                                  <button
                                    key={outlet.id}
                                    type="button"
                                    onClick={() => onOpenOutlet(outlet.id)}
                                    className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-purple-500/[0.06] cursor-pointer transition-colors"
                                  >
                                    <div className="min-w-[190px]">
                                      <div className="text-xs font-semibold text-[#1E1B4B]">
                                        {outlet.merchantName}
                                      </div>
                                      <div className="text-[11px] text-[#4C476B] flex items-center gap-1.5 flex-wrap">
                                        <span className="font-mono text-[#4C1D95]">
                                          {outlet.outletId}
                                        </span>
                                        {(outlet.city || outlet.province) && (
                                          <>
                                            <span>·</span>
                                            <span>
                                              {[outlet.city, outlet.province]
                                                .filter(Boolean)
                                                .join(', ')}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-3 text-[11px] flex-wrap">
                                      <span
                                        className={`px-2 py-0.5 rounded-lg border font-semibold ${getPosStatusBadgeStyle(outlet.posStatus)}`}
                                      >
                                        {outlet.posStatus}
                                      </span>
                                      <span className="font-mono text-[#4C476B] min-w-[130px] text-right">
                                        {outlet.primaryPjp
                                          ? `${outlet.primaryPjp} · ${outlet.primaryMid}`
                                          : 'No MID'}
                                      </span>
                                      <span className="font-semibold text-[#4C1D95] tabular-nums min-w-[92px] text-right">
                                        {formatIDR(outlet.mrr)}
                                      </span>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
