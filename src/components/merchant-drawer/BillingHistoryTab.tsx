import React from 'react';
import { ArrowRight, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatIDR, formatSubscriptionLabel } from '../../utils/formatters';
import { getPosStatusBadgeStyle } from '../../utils/uiConstants';
import type { SubscriptionRecord } from '../../shared/types';

interface SubscriptionSummary {
  current: SubscriptionRecord | null;
  totalNetSales: number;
  totalLifetime: number;
  lifetimeBreakdown: string;
}

export interface BillingHistoryTabProps {
  isCreate: boolean;
  canEditBilling: boolean;
  history: SubscriptionRecord[];
  historySummary: SubscriptionSummary;
  periodBusy: boolean;
  periodError: string;
  periodFormOpen: boolean;
  confirmDeleteSubId: string | null;
  setConfirmDeleteSubId: (id: string | null) => void;
  onAddPeriod: () => void;
  onEditPeriod: (item: SubscriptionRecord) => void;
  onDeletePeriod: (subId: string) => void;
}

export const BillingHistoryTab: React.FC<BillingHistoryTabProps> = ({
  isCreate,
  canEditBilling,
  history,
  historySummary,
  periodBusy,
  periodError,
  periodFormOpen,
  confirmDeleteSubId,
  setConfirmDeleteSubId,
  onAddPeriod,
  onEditPeriod,
  onDeletePeriod,
}) => {
  return (
    <div className="space-y-4 anim-panel-enter">
      {/* Top Row: 3 compact summary KPIs */}
      <div className="rounded-2xl bg-[#EDE9FE]/70 p-4 grid grid-cols-3 gap-4 border border-[#6D28D9]/15">
        <div>
          <div className="text-[11px] font-semibold text-[#4C1D95]">Net Sales (Active)</div>
          <div className="text-base sm:text-lg font-bold text-[#1E1B4B] tabular-nums mt-0.5">
            {formatIDR(isCreate ? 0 : (historySummary.current?.netSales ?? 0))}
          </div>
          {!isCreate && history.length > 1 && (
            <div className="text-[11px] text-[#4C476B] tabular-nums mt-0.5">
              Total: {formatIDR(historySummary.totalNetSales)}
            </div>
          )}
        </div>
        <div>
          <div className="text-[11px] font-semibold text-[#4C1D95]">MRR (Auto)</div>
          <div className="text-base sm:text-lg font-bold text-[#6D28D9] tabular-nums mt-0.5">
            {formatIDR(isCreate ? 0 : (historySummary.current?.mrr ?? 0))}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-semibold text-[#4C1D95]">Total Lifetime</div>
          <div className="text-base sm:text-lg font-bold text-[#1E1B4B] tabular-nums mt-0.5">
            {isCreate ? 12 : historySummary.totalLifetime} mo
          </div>
          {!isCreate && history.length > 1 && historySummary.lifetimeBreakdown && (
            <div className="text-[11px] text-[#4C476B] tabular-nums mt-0.5">
              {historySummary.lifetimeBreakdown} mo
            </div>
          )}
        </div>
      </div>

      {isCreate ? (
        <div className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] p-5 space-y-2">
          <div className="text-sm font-bold text-[#4C1D95]">
            Initial New Sub Created Automatically
          </div>
          <p className="text-xs text-[#4C476B] leading-relaxed">
            Saving this outlet automatically generates its initial{' '}
            <span className="font-semibold text-[#1E1B4B]">New Sub</span> subscription period
            (12 months, marked as current). You can then edit it or log renewals here using the{' '}
            <span className="font-semibold text-[#6D28D9]">+ Add Renewal</span> pop-up modal.
          </p>
        </div>
      ) : (
        <>
          {/* Action Bar */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#6D28D9] shrink-0" />
                <h3 className="text-sm font-bold text-[#1E1B4B] truncate">
                  Subscription &amp; Renewal History ({history.length})
                </h3>
              </div>
              <p className="text-[11px] text-[#4C476B] mt-0.5 pl-6">
                Newest first · {historySummary.totalLifetime} mo accumulated
              </p>
            </div>
            {canEditBilling && (
              <button
                type="button"
                onClick={onAddPeriod}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-3.5 py-2 shadow-[0_8px_20px_rgba(109,40,217,0.28)] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Renewal</span>
              </button>
            )}
          </div>

          {periodError && !periodFormOpen && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
            >
              {periodError}
            </div>
          )}

          {/* History Timeline Cards */}
          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#6D28D9]/25 p-6 text-center text-xs text-[#4C476B]">
              No subscription periods recorded yet. Click &ldquo;+ Add Renewal&rdquo; to log one.
            </div>
          ) : (
            <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-[7px] before:top-3 before:bottom-3 before:w-px before:bg-[#6D28D9]/20">
              {history.map((item) => {
                const isRenewal = item.transactionType === 'RENEWAL';
                const label = formatSubscriptionLabel(
                  item.transactionType,
                  item.periodSequence,
                );
                const hasRemarks = Boolean(
                  item.suspendFuDate || item.suspendNote || item.merchantSuspendNote,
                );
                return (
                  <div
                    key={item.id}
                    className={`relative rounded-2xl p-3.5 border transition-colors ${
                      item.isCurrent
                        ? 'bg-[#EDE9FE]/55 border-[#6D28D9]/30 shadow-[0_6px_20px_rgba(88,28,135,0.06)]'
                        : 'bg-purple-950/[0.03] border-purple-900/[0.06]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[18px] top-4 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                        item.isCurrent
                          ? 'bg-[#6D28D9]'
                          : isRenewal
                            ? 'bg-emerald-500'
                            : 'bg-indigo-400'
                      }`}
                    />

                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            isRenewal
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          }`}
                        >
                          {label}
                        </span>
                        {item.isCurrent && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#EDE9FE] border border-[#DDD6FE] text-[10px] font-semibold text-[#4C1D95]">
                            Current
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${getPosStatusBadgeStyle(item.posStatus)}`}
                        >
                          {item.posStatus}
                        </span>
                      </div>

                      {canEditBilling && (
                        <div className="flex items-center gap-1 shrink-0">
                          {confirmDeleteSubId === item.id ? (
                            <>
                              <button
                                type="button"
                                disabled={periodBusy}
                                onClick={() => onDeletePeriod(item.id)}
                                className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSubId(null)}
                                className="px-1.5 py-1 rounded-lg text-[10px] text-[#4C476B] hover:text-[#1E1B4B] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`Edit ${label}`}
                                onClick={() => onEditPeriod(item)}
                                className="p-1.5 rounded-lg text-purple-950/45 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${label}`}
                                disabled={periodBusy}
                                onClick={() => setConfirmDeleteSubId(item.id)}
                                className="p-1.5 rounded-lg text-[#4C476B] hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#1E1B4B] tabular-nums flex-wrap">
                      <span>{item.invDate || '—'}</span>
                      <ArrowRight className="w-3 h-3 text-[#4C476B] shrink-0" />
                      <span>{item.endDate || '—'}</span>
                      <span className="text-[#4C476B]">({item.durasi} mo)</span>
                      <span className="text-[#4C476B]" aria-hidden="true">·</span>
                      <span className="text-[#4C1D95]">
                        {item.salesName || 'Unassigned'}
                      </span>
                      {item.leadSource && (
                        <>
                          <span className="text-[#4C476B]" aria-hidden="true">·</span>
                          <span className="text-[#4C476B]">{item.leadSource}</span>
                        </>
                      )}
                    </div>

                    <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums pt-2 border-t border-purple-900/10">
                      <div>
                        <div className="text-[#4C476B]">Revenue</div>
                        <div className="font-semibold text-[#1E1B4B]">
                          {formatIDR(item.salesRevenue)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#4C476B]">Referral / Dev</div>
                        <div className="font-semibold text-[#1E1B4B]">
                          {formatIDR(item.referralDevice)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#4C476B]">Net Sales</div>
                        <div className="font-bold text-[#1E1B4B]">
                          {formatIDR(item.netSales)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#4C476B]">MRR</div>
                        <div className="font-bold text-[#6D28D9]">
                          {formatIDR(item.mrr)}
                        </div>
                      </div>
                    </div>

                    {hasRemarks && (
                      <div className="mt-2 pt-2 border-t border-purple-900/10 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#4C476B]">
                        {item.suspendFuDate && (
                          <span className="tabular-nums">
                            Follow-up: <strong className="text-[#1E1B4B]">{item.suspendFuDate}</strong>
                          </span>
                        )}
                        {item.suspendNote && (
                          <span>
                            Category: <strong className="text-[#1E1B4B]">{item.suspendNote}</strong>
                          </span>
                        )}
                        {item.merchantSuspendNote && (
                          <span className="text-[#4C476B] italic">
                            {item.merchantSuspendNote}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
