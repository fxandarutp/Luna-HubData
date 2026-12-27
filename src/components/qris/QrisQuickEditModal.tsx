import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Star, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';
import type { QrisQueueItem } from '../../shared/types';
import type { QrisMidFormState } from '../merchant-drawer/QrisMidsTab';

interface QrisQuickEditModalProps {
  open: boolean;
  item: QrisQueueItem | null;
  supportNameOptions: string[];
  supportReasonOptions: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

function toFormState(item: QrisQueueItem | null): QrisMidFormState {
  const m = item?.mid;
  return {
    pjpProvider: m?.pjpProvider || 'DANA',
    mid: m?.mid || '',
    nmid: m?.nmid || '',
    qrisType: (m?.qrisType === 'STATIC' ? 'STATIC' : 'DYNAMIC'),
    subDate: m?.subDate ? m.subDate.slice(0, 10) : '',
    qrisStatus: (m?.qrisStatus as QrisMidFormState['qrisStatus']) || 'On-boarding',
    usageStatus: (m?.usageStatus as QrisMidFormState['usageStatus']) || 'Not Yet',
    supportName: m?.supportName || '',
    supportStatus: (m?.supportStatus as QrisMidFormState['supportStatus']) || 'Hold',
    supportReason: m?.supportReason || '',
    isPrimary: Boolean(m?.isPrimary),
  };
}

export const QrisQuickEditModal: React.FC<QrisQuickEditModalProps> = ({
  open,
  item,
  supportNameOptions,
  supportReasonOptions,
  onClose,
  onSaved,
}) => {
  const [form, setForm] = useState<QrisMidFormState>(() => toFormState(item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && item) {
      setForm(toFormState(item));
      setError('');
    }
  }, [open, item]);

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

  const presence = useAnimatedPresence(open && Boolean(item), 200);
  if (!presence.mounted || !item) return null;

  const mergedSupportNames =
    form.supportName && !supportNameOptions.includes(form.supportName)
      ? [form.supportName, ...supportNameOptions]
      : supportNameOptions;
  const mergedReasons =
    form.supportReason && !supportReasonOptions.includes(form.supportReason)
      ? [form.supportReason, ...supportReasonOptions]
      : supportReasonOptions;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest(
        `/api/merchants/${item.merchantUuid}/qris-mids/${item.mid.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            nmid: form.nmid.trim(),
            qrisType: form.qrisType,
            subDate: form.subDate || null,
            qrisStatus: form.qrisStatus,
            usageStatus: form.usageStatus,
            supportName: form.supportName,
            supportStatus: form.supportStatus,
            supportReason: form.supportReason,
            isPrimary: form.isPrimary,
          }),
        },
      );
      onSaved(
        `Updated ${item.mid.pjpProvider} MID ${item.mid.mid} for ${item.merchantName}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update QRIS MID.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-center justify-center p-4"
      role="presentation"
    >
      <div
        className={`fixed inset-0 glass-drawer-backdrop ${
          presence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
        }`}
        onClick={() => !busy && onClose()}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Update QRIS MID"
        className={`relative z-10 w-full max-w-xl max-h-[90dvh] flex flex-col glass-modal-surface rounded-2xl overflow-hidden ${
          presence.closing ? 'anim-modal-out' : 'anim-modal-in'
        }`}
      >
        <div className="shrink-0 px-6 py-4 border-b border-purple-950/[0.07] flex items-start justify-between gap-4 bg-white/15">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-[#1E1B4B]">Update QRIS &amp; DGP</h2>
              <span className="text-[11px] font-bold text-[#4C1D95] bg-[#EDE9FE] px-2 py-0.5 rounded-md">
                {item.mid.pjpProvider}
              </span>
              {item.mid.isPrimary && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D28D9]">
                  <Star className="w-3 h-3 fill-[#6D28D9]" />
                  Primary
                </span>
              )}
            </div>
            <p className="text-xs text-[#4C476B] mt-0.5 truncate">
              {item.merchantName} · <span className="font-mono text-[#4C1D95]">{item.outletId}</span> · MID{' '}
              <span className="font-mono">{item.mid.mid}</span>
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

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="qe-status" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                QRIS Status
              </label>
              <select
                id="qe-status"
                value={form.qrisStatus}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    qrisStatus: e.target.value as QrisMidFormState['qrisStatus'],
                  }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="On-boarding">On-boarding</option>
                <option value="Process">Process</option>
                <option value="Testing">Testing</option>
                <option value="Active">Active</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            <div>
              <label htmlFor="qe-usage" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Usage Status
              </label>
              <select
                id="qe-usage"
                value={form.usageStatus}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    usageStatus: e.target.value as QrisMidFormState['usageStatus'],
                  }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="In-use">In-use</option>
                <option value="Infrequent">Infrequent</option>
                <option value="Not Yet">Not Yet</option>
                <option value="No Longer">No Longer</option>
              </select>
            </div>

            <div>
              <label htmlFor="qe-nmid" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                NMID
              </label>
              <input
                id="qe-nmid"
                type="text"
                value={form.nmid}
                onChange={(e) => setForm((f) => ({ ...f, nmid: e.target.value }))}
                placeholder="ID1026000..."
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="qe-subdate" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Submission Date
              </label>
              <input
                id="qe-subdate"
                type="date"
                value={form.subDate}
                onChange={(e) => setForm((f) => ({ ...f, subDate: e.target.value }))}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label htmlFor="qe-type" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                QRIS Type
              </label>
              <select
                id="qe-type"
                value={form.qrisType}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    qrisType: e.target.value as 'DYNAMIC' | 'STATIC',
                  }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="DYNAMIC">DYNAMIC</option>
                <option value="STATIC">STATIC</option>
              </select>
            </div>

            <div>
              <label htmlFor="qe-supname" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Support Name (DGP)
              </label>
              <select
                id="qe-supname"
                value={form.supportName}
                onChange={(e) => setForm((f) => ({ ...f, supportName: e.target.value }))}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="">Unassigned</option>
                {mergedSupportNames.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="qe-supstatus" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Support Status
              </label>
              <select
                id="qe-supstatus"
                value={form.supportStatus}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    supportStatus: e.target.value as QrisMidFormState['supportStatus'],
                  }))
                }
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="Done">Done</option>
                <option value="Hold">Hold</option>
                <option value="Reject">Reject</option>
              </select>
            </div>

            <div>
              <label htmlFor="qe-reason" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Support Reason
              </label>
              <select
                id="qe-reason"
                value={form.supportReason}
                onChange={(e) => setForm((f) => ({ ...f, supportReason: e.target.value }))}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs"
              >
                <option value="">Select reason...</option>
                {mergedReasons.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#1E1B4B] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.isPrimary}
              onChange={(e) => setForm((f) => ({ ...f, isPrimary: e.target.checked }))}
              className="w-4 h-4 rounded accent-[#6D28D9]"
            />
            <span>Set as Primary MID for this outlet</span>
          </label>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-purple-900/10">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-purple-950/[0.03] border border-purple-900/[0.06] text-xs font-semibold text-purple-950/65 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold shadow-[0_4px_12px_rgba(109,40,217,0.25)] cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{busy ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
};
