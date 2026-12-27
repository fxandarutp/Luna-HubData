import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Check, Calendar, Calculator } from 'lucide-react';
import { addMonthsToDate, calculateBilling, formatIDR } from '../utils/formatters';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import type { SubscriptionTransactionType } from '../shared/types';

export interface SubscriptionPeriodFormState {
  transactionType: SubscriptionTransactionType;
  invDate: string;
  endDate: string;
  durasi: number;
  posStatus: 'Active' | 'Suspend' | 'Process' | 'Trial';
  salesName: string;
  leadSource: string;
  salesRevenue: number;
  referralDevice: number;
  merchantOnboard: boolean;
  suspendFuDate: string;
  suspendNote: string;
  merchantSuspendNote: string;
  isCurrent: boolean;
}

interface SubscriptionPeriodModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  form: SubscriptionPeriodFormState;
  setForm: React.Dispatch<React.SetStateAction<SubscriptionPeriodFormState>>;
  busy: boolean;
  error: string;
  salesOptions: string[];
  leadSourceOptions: string[];
  suspendNoteOptions: string[];
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export const SubscriptionPeriodModal: React.FC<SubscriptionPeriodModalProps> = ({
  open,
  mode,
  form,
  setForm,
  busy,
  error,
  salesOptions,
  leadSourceOptions,
  suspendNoteOptions,
  onClose,
  onSubmit,
}) => {
  const preview = useMemo(
    () =>
      calculateBilling(
        Number(form.salesRevenue),
        Number(form.referralDevice),
        Number(form.durasi),
      ),
    [form.salesRevenue, form.referralDevice, form.durasi],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, busy, onClose]);

  const presence = useAnimatedPresence(open, 200);

  if (!presence.mounted) return null;

  const isEdit = mode === 'edit';
  const mergedSales =
    form.salesName && !salesOptions.includes(form.salesName)
      ? [form.salesName, ...salesOptions]
      : salesOptions;
  const mergedLeadSources =
    form.leadSource && !leadSourceOptions.includes(form.leadSource)
      ? [form.leadSource, ...leadSourceOptions]
      : leadSourceOptions;
  const mergedSuspendNotes =
    form.suspendNote && !suspendNoteOptions.includes(form.suspendNote)
      ? [form.suspendNote, ...suspendNoteOptions]
      : suspendNoteOptions;

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-center justify-center p-4"
      role="presentation"
    >
      {/* Translucent backdrop */}
      <div
        className={`fixed inset-0 glass-drawer-backdrop ${
          presence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
        }`}
        onClick={() => !busy && onClose()}
      />

      {/* Crystal UI / Liquid Glass centered modal */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit Subscription Period' : 'Add Renewal Period'}
        className={`relative z-10 w-full max-w-xl max-h-[90dvh] flex flex-col glass-modal-surface rounded-2xl overflow-hidden ${
          presence.closing ? 'anim-modal-out' : 'anim-modal-in'
        }`}
      >
        {/* Header */}
        <div className="shrink-0 px-6 py-4 border-b border-purple-950/[0.07] flex items-start justify-between gap-4 bg-white/15">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#1E1B4B]">
              {isEdit ? 'Edit Subscription Period' : 'Add Renewal Period'}
            </h2>
            <p className="text-xs text-[#4C476B] mt-0.5">
              {isEdit
                ? 'Updating this period automatically recalculates Net Sales, MRR, and Total Lifetime.'
                : 'Defaults to Renewal and sets this period as the active subscription.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded-xl text-purple-950/45 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable form body */}
        <form
          id="subscription-period-modal-form"
          onSubmit={onSubmit}
          className="flex-1 overflow-y-auto overscroll-contain px-6 py-4 space-y-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
            >
              {error}
            </div>
          )}

          {/* Live auto-calculated preview strip */}
          <div className="rounded-2xl bg-purple-950/[0.04] border border-purple-900/[0.07] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#4C1D95]">
              <Calculator className="w-4 h-4 text-[#6D28D9] shrink-0" />
              <span>Auto-Calculated Preview</span>
            </div>
            <div className="flex items-center gap-5 tabular-nums">
              <div>
                <div className="text-[10px] font-medium text-[#4C476B]">Net Sales</div>
                <div className="text-sm font-bold text-[#1E1B4B]">
                  {formatIDR(preview.netSales)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium text-[#4C476B]">MRR</div>
                <div className="text-sm font-bold text-[#6D28D9]">
                  {formatIDR(preview.mrr)}
                </div>
              </div>
            </div>
          </div>

          {/* Primary Period Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="modal-p-type"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Transaction Type *
              </label>
              <select
                id="modal-p-type"
                value={form.transactionType}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    transactionType: e.target.value as SubscriptionTransactionType,
                  }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="RENEWAL">Renewal</option>
                <option value="NEW_SUBSCRIPTION">New Subscription</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-p-pos"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                POS Status
              </label>
              <select
                id="modal-p-pos"
                value={form.posStatus}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    posStatus: e.target.value as 'Active' | 'Suspend' | 'Process' | 'Trial',
                  }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="Active">Active</option>
                <option value="Process">Process</option>
                <option value="Trial">Trial</option>
                <option value="Suspend">Suspend</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-p-inv"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Invoice Date *
              </label>
              <input
                id="modal-p-inv"
                type="date"
                required
                value={form.invDate}
                onChange={(e) => {
                  const nextInv = e.target.value;
                  setForm((f) => ({
                    ...f,
                    invDate: nextInv,
                    endDate: nextInv ? addMonthsToDate(nextInv, Number(f.durasi) || 0) : f.endDate,
                  }));
                }}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label
                htmlFor="modal-p-durasi"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Durasi (Months) *
              </label>
              <input
                id="modal-p-durasi"
                type="number"
                min={0}
                max={120}
                required
                value={form.durasi}
                onChange={(e) => {
                  const nextDurasi = Number(e.target.value);
                  setForm((f) => ({
                    ...f,
                    durasi: nextDurasi,
                    endDate: f.invDate ? addMonthsToDate(f.invDate, nextDurasi || 0) : f.endDate,
                  }));
                }}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="modal-p-end"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                End Date *{' '}
                <span className="font-normal text-[#4C476B]">
                  (auto-calculated from Invoice Date + Durasi)
                </span>
              </label>
              <input
                id="modal-p-end"
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label
                htmlFor="modal-p-sales"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Sales Name
              </label>
              <select
                id="modal-p-sales"
                value={form.salesName}
                onChange={(e) => setForm((f) => ({ ...f, salesName: e.target.value }))}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="">Select sales...</option>
                {mergedSales.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-p-lead"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Lead Source
              </label>
              <select
                id="modal-p-lead"
                value={form.leadSource}
                onChange={(e) => setForm((f) => ({ ...f, leadSource: e.target.value }))}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="">Select lead source...</option>
                {mergedLeadSources.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="modal-p-rev"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Sales Revenue (IDR)
              </label>
              <input
                id="modal-p-rev"
                type="number"
                min={0}
                step={1000}
                value={form.salesRevenue}
                onChange={(e) =>
                  setForm((f) => ({ ...f, salesRevenue: Number(e.target.value) }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="modal-p-ref"
                className="block text-[11px] font-medium text-purple-950/60 mb-1"
              >
                Referral / Device (IDR)
              </label>
              <input
                id="modal-p-ref"
                type="number"
                min={0}
                step={1000}
                value={form.referralDevice}
                onChange={(e) =>
                  setForm((f) => ({ ...f, referralDevice: Number(e.target.value) }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          {/* Optional Follow-Up & Remarks */}
          <div className="pt-3 border-t border-purple-900/10 space-y-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#4C476B]">
              <Calendar className="w-3.5 h-3.5 text-[#6D28D9]" />
              <span>Optional Follow-Up &amp; Remarks</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="modal-p-sfu"
                  className="block text-[11px] font-medium text-purple-950/60 mb-1"
                >
                  Suspend Follow-Up Date
                </label>
                <input
                  id="modal-p-sfu"
                  type="date"
                  value={form.suspendFuDate}
                  onChange={(e) => setForm((f) => ({ ...f, suspendFuDate: e.target.value }))}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-p-snote"
                  className="block text-[11px] font-medium text-purple-950/60 mb-1"
                >
                  Suspend Note Category
                </label>
                <select
                  id="modal-p-snote"
                  value={form.suspendNote}
                  onChange={(e) => setForm((f) => ({ ...f, suspendNote: e.target.value }))}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  <option value="">None</option>
                  {mergedSuspendNotes.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="modal-p-remarks"
                  className="block text-[11px] font-medium text-purple-950/60 mb-1"
                >
                  Remarks
                </label>
                <textarea
                  id="modal-p-remarks"
                  rows={2}
                  value={form.merchantSuspendNote}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, merchantSuspendNote: e.target.value }))
                  }
                  placeholder="Optional renewal or suspend remarks"
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#1E1B4B] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.isCurrent}
              onChange={(e) => setForm((f) => ({ ...f, isCurrent: e.target.checked }))}
              className="w-4 h-4 accent-[#6D28D9]"
            />
            <span>Set as active current period</span>
          </label>
        </form>

        {/* Footer */}
        <div className="shrink-0 px-6 py-3.5 border-t border-purple-950/[0.07] bg-white/15 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[#4C476B] hover:bg-[#EDE9FE]/70 hover:text-[#4C1D95] cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="subscription-period-modal-form"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold shadow-[0_6px_16px_rgba(109,40,217,0.24)] cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              {busy ? 'Saving...' : isEdit ? 'Save Changes' : 'Save Renewal'}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
