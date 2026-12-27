import React from 'react';
import { Check, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import type { QrisMidRecord } from '../../shared/types';

export interface QrisMidFormState {
  pjpProvider: string;
  mid: string;
  nmid: string;
  qrisType: 'DYNAMIC' | 'STATIC';
  subDate: string;
  qrisStatus: 'On-boarding' | 'Process' | 'Active' | 'Testing' | 'Rejected';
  usageStatus: 'In-use' | 'No Longer' | 'Not Yet' | 'Infrequent';
  supportName: string;
  supportStatus: 'Done' | 'Reject' | 'Hold';
  supportReason: string;
  isPrimary: boolean;
}

export interface QrisMidsTabProps {
  isCreate: boolean;
  mids: QrisMidRecord[];
  midFormOpen: boolean;
  setMidFormOpen: (open: boolean) => void;
  editingMidId: string | null;
  midForm: QrisMidFormState;
  setMidForm: React.Dispatch<React.SetStateAction<QrisMidFormState>>;
  midError: string;
  midBusy: boolean;
  canCreateMid: boolean;
  canEditMid: boolean;
  canDeleteMid: boolean;
  pjpOptions: string[];
  supportNameOptions: string[];
  supportReasonOptions: string[];
  onAddMid: () => void;
  onEditMid: (item: QrisMidRecord) => void;
  onSaveMid: (e: React.FormEvent) => void;
  onSetPrimary: (item: QrisMidRecord) => void;
  onDeleteMid: (midId: string) => void;
}

export const QrisMidsTab: React.FC<QrisMidsTabProps> = ({
  isCreate,
  mids,
  midFormOpen,
  setMidFormOpen,
  editingMidId,
  midForm,
  setMidForm,
  midError,
  midBusy,
  canCreateMid,
  canEditMid,
  canDeleteMid,
  pjpOptions,
  supportNameOptions,
  supportReasonOptions,
  onAddMid,
  onEditMid,
  onSaveMid,
  onSetPrimary,
  onDeleteMid,
}) => {
  return (
    <div className="space-y-4 anim-panel-enter">
      {isCreate ? (
        <div className="rounded-2xl bg-[#EDE9FE]/55 border border-[#6D28D9]/15 p-5 text-sm text-[#4C1D95]">
          Save the merchant record first, then you can attach one or more QRIS MIDs (DANA, NETZME, or other acquirers) and designate a primary MID.
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#1E1B4B]">
                Registered QRIS MIDs ({mids.length})
              </h3>
              <p className="text-xs text-[#4C476B]">
                Unique per (Outlet ID, PJP Provider, MID) — brands may share a MID across outlets
              </p>
            </div>
            {canCreateMid && !midFormOpen && (
              <button
                type="button"
                onClick={onAddMid}
                className="flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-3.5 py-2 shadow-sm cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add QRIS MID</span>
              </button>
            )}
          </div>

          {midError && (
            <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
              {midError}
            </div>
          )}

          {midFormOpen && (
            <form
              onSubmit={onSaveMid}
              className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] p-4 space-y-3 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#4C1D95]">
                  {editingMidId ? 'Edit QRIS MID' : 'New QRIS MID'}
                </span>
                <button
                  type="button"
                  onClick={() => setMidFormOpen(false)}
                  className="text-xs text-[#4C476B] hover:text-[#1E1B4B] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="q-pjp" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    PJP Provider *
                  </label>
                  <select
                    id="q-pjp"
                    value={midForm.pjpProvider}
                    onChange={(e) => setMidForm((f) => ({ ...f, pjpProvider: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    {(pjpOptions.length ? pjpOptions : ['DANA', 'NETZME', 'OTHER']).map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="q-mid" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    MID *
                  </label>
                  <input
                    id="q-mid"
                    type="text"
                    required
                    value={midForm.mid}
                    onChange={(e) => setMidForm((f) => ({ ...f, mid: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs font-mono"
                    placeholder="216620001009999"
                  />
                </div>
                <div>
                  <label htmlFor="q-nmid" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    NMID (Optional)
                  </label>
                  <input
                    id="q-nmid"
                    type="text"
                    value={midForm.nmid}
                    onChange={(e) => setMidForm((f) => ({ ...f, nmid: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs font-mono"
                    placeholder="ID1026000..."
                  />
                </div>
                <div>
                  <label htmlFor="q-type" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    QRIS Type
                  </label>
                  <select
                    id="q-type"
                    value={midForm.qrisType}
                    onChange={(e) =>
                      setMidForm((f) => ({
                        ...f,
                        qrisType: e.target.value as 'DYNAMIC' | 'STATIC',
                      }))
                    }
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    <option value="DYNAMIC">DYNAMIC</option>
                    <option value="STATIC">STATIC</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="q-status" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    QRIS Status
                  </label>
                  <select
                    id="q-status"
                    value={midForm.qrisStatus}
                    onChange={(e) =>
                      setMidForm((f) => ({
                        ...f,
                        qrisStatus: e.target.value as QrisMidFormState['qrisStatus'],
                      }))
                    }
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    <option value="On-boarding">On-boarding</option>
                    <option value="Process">Process</option>
                    <option value="Testing">Testing</option>
                    <option value="Active">Active</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="q-usage" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    Usage Status
                  </label>
                  <select
                    id="q-usage"
                    value={midForm.usageStatus}
                    onChange={(e) =>
                      setMidForm((f) => ({
                        ...f,
                        usageStatus: e.target.value as QrisMidFormState['usageStatus'],
                      }))
                    }
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    <option value="In-use">In-use</option>
                    <option value="Infrequent">Infrequent</option>
                    <option value="Not Yet">Not Yet</option>
                    <option value="No Longer">No Longer</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="q-subdate" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    Submission Date
                  </label>
                  <input
                    id="q-subdate"
                    type="date"
                    value={midForm.subDate}
                    onChange={(e) => setMidForm((f) => ({ ...f, subDate: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="q-supname" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    Support Name (DGP)
                  </label>
                  <select
                    id="q-supname"
                    value={midForm.supportName}
                    onChange={(e) => setMidForm((f) => ({ ...f, supportName: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    <option value="">Unassigned</option>
                    {supportNameOptions.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="q-supstatus" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    Support Status
                  </label>
                  <select
                    id="q-supstatus"
                    value={midForm.supportStatus}
                    onChange={(e) =>
                      setMidForm((f) => ({
                        ...f,
                        supportStatus: e.target.value as 'Done' | 'Reject' | 'Hold',
                      }))
                    }
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    <option value="Done">Done</option>
                    <option value="Hold">Hold</option>
                    <option value="Reject">Reject</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="q-reason" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                    Support Reason
                  </label>
                  <select
                    id="q-reason"
                    value={midForm.supportReason}
                    onChange={(e) => setMidForm((f) => ({ ...f, supportReason: e.target.value }))}
                    className="glass-drawer-input w-full rounded-xl px-2.5 py-2 text-xs"
                  >
                    <option value="">Select reason...</option>
                    {supportReasonOptions.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 text-xs font-medium text-[#1E1B4B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={midForm.isPrimary}
                    onChange={(e) => setMidForm((f) => ({ ...f, isPrimary: e.target.checked }))}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                  <span>Set as Primary MID</span>
                </label>
                <button
                  type="submit"
                  disabled={midBusy}
                  className="flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold px-4 py-2 cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{midBusy ? 'Saving...' : editingMidId ? 'Update MID' : 'Save MID'}</span>
                </button>
              </div>
            </form>
          )}

          {mids.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#6D28D9]/25 p-8 text-center text-sm text-[#4C476B]">
              No QRIS MIDs attached yet. Click &ldquo;Add QRIS MID&rdquo; to register DANA, NETZME, or another acquirer.
            </div>
          ) : (
            <div className="space-y-3">
              {mids.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-2xl p-4 border transition-colors ${
                    item.isPrimary
                      ? 'bg-[#EDE9FE]/55 border-[#6D28D9]/30'
                      : 'bg-purple-950/[0.03] border-purple-900/[0.06]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#4C1D95] bg-[#EDE9FE] px-2 py-0.5 rounded-md">
                          {item.pjpProvider}
                        </span>
                        <span className="font-mono text-sm font-semibold text-[#1E1B4B]">
                          {item.mid}
                        </span>
                        {item.isPrimary && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D28D9]">
                            <Star className="w-3 h-3 fill-[#6D28D9]" />
                            Primary
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#4C476B] mt-1.5 flex items-center gap-2 flex-wrap">
                        <span>{item.qrisType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.qrisStatus}</span>
                        <span aria-hidden="true">·</span>
                        <span>Usage: {item.usageStatus}</span>
                        {item.nmid && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">NMID: {item.nmid}</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-[#4C476B] mt-1">
                        DGP: {item.supportName || 'Unassigned'} · {item.supportStatus}
                        {item.supportReason ? ` — ${item.supportReason}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!item.isPrimary && canEditMid && (
                        <button
                          type="button"
                          disabled={midBusy}
                          onClick={() => onSetPrimary(item)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#6D28D9] hover:bg-[#EDE9FE] cursor-pointer whitespace-nowrap"
                        >
                          Set Primary
                        </button>
                      )}
                      {canEditMid && (
                        <button
                          type="button"
                          aria-label={`Edit MID ${item.mid}`}
                          onClick={() => onEditMid(item)}
                          className="p-1.5 rounded-lg text-purple-950/45 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDeleteMid && (
                        <button
                          type="button"
                          aria-label={`Delete MID ${item.mid}`}
                          disabled={midBusy}
                          onClick={() => onDeleteMid(item.id)}
                          className="p-1.5 rounded-lg text-[#4C476B] hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
