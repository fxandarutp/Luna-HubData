import React, { useCallback } from 'react';
import { RotateCcw } from 'lucide-react';
import { getCurrentMonthToTodayRange } from '../../utils/formatters';
import { getActiveReferenceValues } from '../../utils/uiConstants';
import { DateRangePicker } from './DateRangePicker';
import type { MasterReference, ReferenceCategory } from '../../shared/types';

export interface AnalyticsFilters {
  dateFrom: string;
  dateTo: string;
  province: string;
  typeOfBusiness: string;
  salesName: string;
  leadSource: string;
  posStatus: string;
  pjpProvider: string;
}

export function getDefaultAnalyticsFilters(): AnalyticsFilters {
  const { dateFrom, dateTo } = getCurrentMonthToTodayRange();
  return {
    dateFrom,
    dateTo,
    province: 'ALL',
    typeOfBusiness: 'ALL',
    salesName: 'ALL',
    leadSource: 'ALL',
    posStatus: 'ALL',
    pjpProvider: 'ALL',
  };
}

interface GlobalAnalyticsFilterBarProps {
  filters: AnalyticsFilters;
  defaultFilters: AnalyticsFilters;
  references: MasterReference[];
  idPrefix?: string;
  onChange: (next: AnalyticsFilters) => void;
  onReset: () => void;
}

export const GlobalAnalyticsFilterBar: React.FC<GlobalAnalyticsFilterBarProps> = ({
  filters,
  defaultFilters,
  references,
  idPrefix = 'flt',
  onChange,
  onReset,
}) => {
  const refValues = useCallback(
    (category: ReferenceCategory) => getActiveReferenceValues(references, category),
    [references],
  );

  const updateFilter = (key: keyof AnalyticsFilters, val: string) => {
    onChange({ ...filters, [key]: val });
  };

  const hasActiveFilter = (Object.keys(defaultFilters) as Array<keyof AnalyticsFilters>).some(
    (k) => filters[k] !== defaultFilters[k],
  );

  return (
    <section className="glass-filter-bar rounded-2xl overflow-hidden px-4 py-3.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-[minmax(195px,1.55fr)_repeat(6,minmax(108px,1fr))_auto] gap-3 items-end">
        <DateRangePicker
          dateFrom={filters.dateFrom}
          dateTo={filters.dateTo}
          onChange={(next) => onChange({ ...filters, ...next })}
        />
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-prov`} className="glass-filter-label">
            Province
          </label>
          <select
            id={`${idPrefix}-prov`}
            value={filters.province}
            onChange={(e) => updateFilter('province', e.target.value)}
            className="glass-filter-control w-full rounded-xl pl-2.5 py-2 truncate"
          >
            <option value="ALL">All Provinces</option>
            {refValues('PROVINCE').map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-biz`} className="glass-filter-label">
            Business Type
          </label>
          <select
            id={`${idPrefix}-biz`}
            value={filters.typeOfBusiness}
            onChange={(e) => updateFilter('typeOfBusiness', e.target.value)}
            className="glass-filter-control w-full rounded-xl pl-2.5 py-2 truncate"
          >
            <option value="ALL">All Types</option>
            {refValues('TYPE_OF_BUSINESS').map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-sales`} className="glass-filter-label">
            Sales Name
          </label>
          <select
            id={`${idPrefix}-sales`}
            value={filters.salesName}
            onChange={(e) => updateFilter('salesName', e.target.value)}
            className="glass-filter-control w-full rounded-xl pl-2.5 py-2 truncate"
          >
            <option value="ALL">All Sales</option>
            {refValues('SALES_NAME').map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-lead`} className="glass-filter-label">
            Lead Source
          </label>
          <select
            id={`${idPrefix}-lead`}
            value={filters.leadSource}
            onChange={(e) => updateFilter('leadSource', e.target.value)}
            className="glass-filter-control w-full rounded-xl pl-2.5 py-2 truncate"
          >
            <option value="ALL">All Sources</option>
            {refValues('LEAD_SOURCE').map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-pos`} className="glass-filter-label">
            POS Status
          </label>
          <select
            id={`${idPrefix}-pos`}
            value={filters.posStatus}
            onChange={(e) => updateFilter('posStatus', e.target.value)}
            className="glass-filter-control w-full rounded-xl pl-2.5 py-2 truncate"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Process">Process</option>
            <option value="Trial">Trial</option>
            <option value="Suspend">Suspend</option>
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${idPrefix}-pjp`} className="glass-filter-label">
            PJP Provider
          </label>
          <select
            id={`${idPrefix}-pjp`}
            value={filters.pjpProvider}
            onChange={(e) => updateFilter('pjpProvider', e.target.value)}
            className="glass-filter-control w-full rounded-xl pl-2.5 py-2 truncate"
          >
            <option value="ALL">All PJP</option>
            {refValues('PJP_PROVIDER').map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          disabled={!hasActiveFilter}
          onClick={onReset}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium border whitespace-nowrap transition-colors ${
            hasActiveFilter
              ? 'bg-[#7C3AED]/12 text-[#5B21B6] border-[#7C3AED]/20 hover:bg-[#7C3AED]/20 hover:border-[#7C3AED]/30 cursor-pointer'
              : 'text-purple-950/45 bg-transparent border-transparent hover:text-purple-900 hover:bg-white/35 hover:border-purple-900/10 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:hover:text-purple-950/45 cursor-default'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>
    </section>
  );
};
