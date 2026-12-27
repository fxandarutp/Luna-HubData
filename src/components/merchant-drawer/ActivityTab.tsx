import React from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Lock } from 'lucide-react';
import {
  formatAuditFieldLabel,
  formatAuditValue,
  isSensitiveField,
} from '../../utils/audit';
import { actionBadgeClasses, moduleLabel } from '../AuditLogsView';
import type { AuditLogEntry } from '../../shared/types';

export interface ActivityTabProps {
  outletId: string;
  logs: AuditLogEntry[];
  loading: boolean;
  error: string;
  expandedId: string | null;
  onToggleExpand: (id: string | null) => void;
}

export const ActivityTab: React.FC<ActivityTabProps> = ({
  outletId,
  logs,
  loading,
  error,
  expandedId,
  onToggleExpand,
}) => {
  return (
    <div className="space-y-3 anim-panel-enter">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#1E1B4B]">Outlet Audit Trail</h3>
          <p className="text-xs text-[#4C476B]">
            Chronological immutable log covering merchant details, subscriptions, and QRIS MIDs for{' '}
            <span className="font-mono font-semibold text-[#4C1D95]">{outletId}</span>.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#4C1D95] bg-[#EDE9FE] px-2.5 py-1 rounded-lg whitespace-nowrap">
          <Lock className="w-3 h-3" />
          Append-only
        </span>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-purple-900/[0.06] bg-purple-950/[0.03] p-8 text-center text-xs text-[#4C476B]">
          Loading activity history...
        </div>
      ) : logs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#6D28D9]/25 p-8 text-center text-xs text-[#4C476B]">
          No activity events recorded for this outlet yet. Edits to merchant details, billing, or QRIS MIDs will appear here automatically.
        </div>
      ) : (
        <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-[#6D28D9]/20">
          {logs.map((log) => {
            const expanded = expandedId === log.id;
            const hasChanges = log.changes && log.changes.length > 0;
            return (
              <div key={log.id} className="relative">
                <span
                  className={`absolute -left-[20px] top-4 w-3 h-3 rounded-full border-2 border-white shadow-sm ${
                    log.action === 'DELETE'
                      ? 'bg-rose-500'
                      : log.action === 'CREATE'
                        ? 'bg-emerald-500'
                        : 'bg-[#6D28D9]'
                  }`}
                />
                <div className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] shadow-[0_4px_16px_rgba(88,28,135,0.05)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onToggleExpand(expanded ? null : log.id)}
                    className="w-full text-left px-4 py-3 flex items-start justify-between gap-3 hover:bg-purple-500/[0.06] cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border ${actionBadgeClasses(
                            log.action,
                          )}`}
                        >
                          {log.action.replace('_', ' ')}
                        </span>
                        <span className="text-[11px] font-semibold text-[#4C1D95]">
                          {moduleLabel(log.moduleKey)}
                        </span>
                        <span className="text-[10px] text-[#94A3B8]">·</span>
                        <span className="font-mono text-[10px] text-[#4C476B] tabular-nums">
                          {new Date(log.createdAt).toLocaleString('en-GB', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-[#1E1B4B]">
                        {log.details || `${log.action} ${log.entityType}`}
                      </div>
                      <div className="text-[11px] text-[#4C476B] flex items-center gap-1.5 flex-wrap">
                        <span>By {log.userName}</span>
                        <span className="font-mono text-[10px] bg-[#EDE9FE] text-[#4C1D95] px-1.5 py-0.2 rounded">
                          {log.userRole || 'SYSTEM'}
                        </span>
                        {hasChanges && (
                          <span className="text-[#6D28D9] font-medium">
                            · {log.changes.length} field{log.changes.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                    </div>
                    {hasChanges && (
                      <span className="p-1 rounded-lg text-[#4C476B] shrink-0 mt-0.5">
                        {expanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    )}
                  </button>

                  {expanded && hasChanges && (
                    <div className="border-t border-purple-900/10 bg-[#F5F0FF]/55/70 px-4 py-3 space-y-2">
                      {log.changes.map((c, idx) => {
                        const redacted =
                          isSensitiveField(c.field) ||
                          c.before === '[REDACTED]' ||
                          c.after === '[REDACTED]';
                        return (
                          <div
                            key={`${log.id}-${c.field}-${idx}`}
                            className="grid grid-cols-[120px_1fr] gap-2 items-baseline text-[11px]"
                          >
                            <div className="font-semibold text-[#4C1D95] truncate" title={c.field}>
                              {formatAuditFieldLabel(c.field)}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                              {c.before !== null && c.before !== undefined && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200/80 line-through break-all tabular-nums">
                                  {redacted ? '[REDACTED]' : formatAuditValue(c.before)}
                                </span>
                              )}
                              {c.before !== null &&
                                c.before !== undefined &&
                                c.after !== null &&
                                c.after !== undefined && (
                                  <ArrowRight className="w-3 h-3 text-[#94A3B8] shrink-0" />
                                )}
                              {c.after !== null && c.after !== undefined && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200/80 font-medium break-all tabular-nums">
                                  {redacted ? '[REDACTED]' : formatAuditValue(c.after)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
