import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  RotateCcw,
  Download,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  X,
  Lock,
  ArrowRight,
  ShieldCheck,
  Eye,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { SecurityActivityCard } from './audit/SecurityActivityCard';
import {
  formatAuditFieldLabel,
  formatAuditValue,
  isSensitiveField,
} from '../utils/audit';
import {
  getWindowSearchParams,
  readPositiveIntParam,
  readStringParam,
  replaceUrlSearch,
} from '../utils/urlFilters';
import type {
  AuditAction,
  AuditLogEntry,
  AuditModuleKey,
  AuthUser,
} from '../shared/types';

interface AuditLogsViewProps {
  user: AuthUser;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

interface FilterUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

const ACTION_OPTIONS: AuditAction[] = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'IMPORT',
  'EXPORT',
  'LOGIN',
  'PERMISSION_CHANGE',
];

const MODULE_OPTIONS: Array<{ value: AuditModuleKey; label: string }> = [
  { value: 'merchants', label: 'Merchants' },
  { value: 'billing', label: 'Billing & Renewal' },
  { value: 'qris_mid', label: 'QRIS Multi-MID' },
  { value: 'backup', label: 'Backup & Export' },
  { value: 'references', label: 'Master References' },
  { value: 'users', label: 'Users & RBAC' },
  { value: 'auth', label: 'Authentication' },
  { value: 'audit_logs', label: 'Audit Logs' },
];

export function actionBadgeClasses(action: AuditAction | string): string {
  switch (action) {
    case 'CREATE':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'UPDATE':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'DELETE':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'IMPORT':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'EXPORT':
      return 'bg-[#EDE9FE] text-[#4C1D95] border-[#C4B5FD]';
    case 'LOGIN':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'PERMISSION_CHANGE':
      return 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
}

export function moduleLabel(key: string): string {
  return MODULE_OPTIONS.find((m) => m.value === key)?.label ?? key;
}

export const AuditLogsView: React.FC<AuditLogsViewProps> = ({
  user,
  onNotify,
}) => {
  const [initialParams] = useState(() => getWindowSearchParams());
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(() => readPositiveIntParam(initialParams, 'page', 1));
  const [pageDir, setPageDir] = useState<'next' | 'prev'>('next');
  const pageSize = 25;
  const [usersList, setUsersList] = useState<FilterUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);

  const [dateFrom, setDateFrom] = useState(() => readStringParam(initialParams, 'dateFrom', ''));
  const [dateTo, setDateTo] = useState(() => readStringParam(initialParams, 'dateTo', ''));
  const [userId, setUserId] = useState(() => readStringParam(initialParams, 'userId', ''));
  const [moduleKey, setModuleKey] = useState(() => readStringParam(initialParams, 'moduleKey', ''));
  const [action, setAction] = useState(() => readStringParam(initialParams, 'action', ''));
  const [search, setSearch] = useState(() => readStringParam(initialParams, 'search', ''));
  const [debouncedSearch, setDebouncedSearch] = useState(() =>
    readStringParam(initialParams, 'search', ''),
  );

  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [renderedLog, setRenderedLog] = useState<AuditLogEntry | null>(null);
  const diffPresence = useAnimatedPresence(Boolean(selectedLog), 200);

  useEffect(() => {
    if (selectedLog) setRenderedLog(selectedLog);
  }, [selectedLog]);

  const canExport = Boolean(user.permissions.audit_logs?.canExport);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === debouncedSearch) return;
    const t = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search, debouncedSearch]);

  useEffect(() => {
    if (window.location.pathname === '/settings/audit-logs') {
      replaceUrlSearch(
        {
          dateFrom,
          dateTo,
          userId,
          moduleKey,
          action,
          search: debouncedSearch,
          page,
        },
        {
          dateFrom: '',
          dateTo: '',
          userId: '',
          moduleKey: '',
          action: '',
          search: '',
          page: 1,
        },
      );
    }
  }, [dateFrom, dateTo, userId, moduleKey, action, debouncedSearch, page]);

  const buildQueryParams = useCallback(
    (includePaging: boolean) => {
      const params = new URLSearchParams();
      if (includePaging) {
        params.set('page', String(page));
        params.set('pageSize', String(pageSize));
      }
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (userId) params.set('userId', userId);
      if (moduleKey) params.set('moduleKey', moduleKey);
      if (action) params.set('action', action);
      if (debouncedSearch) params.set('search', debouncedSearch);
      return params.toString();
    },
    [page, dateFrom, dateTo, userId, moduleKey, action, debouncedSearch],
  );

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryParams(true);
      const res = await apiRequest<{
        logs: AuditLogEntry[];
        total: number;
        page: number;
        pageSize: number;
        users: FilterUser[];
      }>(`/api/audit-logs?${qs}`);
      setLogs(res.logs);
      setTotal(res.total);
      setUsersList(res.users);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load audit logs.', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, onNotify]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleExport = useCallback(
    async (format: 'csv' | 'xlsx') => {
      setExporting(format);
      try {
        const qs = buildQueryParams(false);
        const resp = await fetch(`/api/audit-logs/export?format=${format}&${qs}`, {
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (!resp.ok) {
          const payload = (await resp.json().catch(() => null)) as { error?: string } | null;
          throw new Error(payload?.error || `Export failed (HTTP ${resp.status})`);
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const stamp = new Date().toISOString().slice(0, 10);
        const a = document.createElement('a');
        a.href = url;
        a.download = `LUNAHD_AuditLogs_${stamp}.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        onNotify(`Exported audit logs as .${format}.`);
        void loadLogs();
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Unable to export audit logs.', 'error');
      } finally {
        setExporting(null);
      }
    },
    [buildQueryParams, onNotify, loadLogs],
  );

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setUserId('');
    setModuleKey('');
    setAction('');
    setSearch('');
    setDebouncedSearch('');
    setPage(1);
  };

  const hasFilters = Boolean(dateFrom || dateTo || userId || moduleKey || action || search);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {/* Append-only assurance banner */}
      <div className="glass-panel rounded-[24px] px-5 py-3.5 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#1E1B4B]">Immutable Append-Only Activity Log</div>
            <div className="text-xs text-[#4C476B]">
              Every create, update, delete, import, export, sign-in, and permission change is permanently recorded with masked credentials.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#4C1D95] bg-[#EDE9FE]/80 border border-[#C4B5FD]/60 px-3 py-1.5 rounded-xl whitespace-nowrap">
            <Lock className="w-3.5 h-3.5" />
            <span className="tabular-nums">{total.toLocaleString('id-ID')} events logged</span>
          </div>
          {canExport && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExport('csv')}
                disabled={exporting !== null}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FAF8FF]/55 hover:bg-[#FAF8FF]/85 border border-[#6D28D9]/20 text-[#4C1D95] text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exporting === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExport('xlsx')}
                disabled={exporting !== null}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold shadow-[0_6px_16px_rgba(109,40,217,0.22)] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{exporting === 'xlsx' ? 'Exporting...' : 'Export Excel'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Recent Sign-Ins & Blocked Events Summary */}
      <SecurityActivityCard
        refreshKey={total}
        onFilterLogins={() => {
          setAction('LOGIN');
          setModuleKey('auth');
          setPage(1);
        }}
      />

      {/* Filter bar */}
      <section className="glass-filter-bar rounded-2xl px-4 py-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          <div className="xl:col-span-2 relative">
            <Search className="w-4 h-4 text-purple-950/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Outlet ID, merchant, user, or field..."
              className="glass-filter-control w-full rounded-xl pl-9 pr-3 py-2"
            />
          </div>

          <input
            type="date"
            aria-label="Date from"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="glass-filter-control rounded-xl px-3 py-2"
          />
          <input
            type="date"
            aria-label="Date to"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="glass-filter-control rounded-xl px-3 py-2"
          />

          <select
            aria-label="Filter by user"
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setPage(1);
            }}
            className="glass-filter-control rounded-xl pl-3 py-2"
          >
            <option value="">All Users</option>
            {usersList.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <select
              aria-label="Filter by module"
              value={moduleKey}
              onChange={(e) => {
                setModuleKey(e.target.value);
                setPage(1);
              }}
              className="glass-filter-control rounded-xl pl-3 py-2 flex-1 min-w-0"
            >
              <option value="">All Modules</option>
              {MODULE_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap pt-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setAction('');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer border transition-colors ${
                action === ''
                  ? 'bg-[#6D28D9] text-white font-semibold border-[#6D28D9]'
                  : 'glass-filter-pill'
              }`}
            >
              All Actions
            </button>
            {ACTION_OPTIONS.map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => {
                  setAction(act);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-medium cursor-pointer border transition-colors ${
                  action === act
                    ? 'bg-[#6D28D9] text-white font-semibold border-[#6D28D9]'
                    : 'glass-filter-pill'
                }`}
              >
                {act.replace('_', ' ')}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!hasFilters}
            onClick={resetFilters}
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium border whitespace-nowrap transition-colors ${
              hasFilters
                ? 'bg-[#7C3AED]/12 text-[#5B21B6] border-[#7C3AED]/20 hover:bg-[#7C3AED]/20 hover:border-[#7C3AED]/30 cursor-pointer'
                : 'text-purple-950/45 bg-transparent border-transparent disabled:cursor-default'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </section>

      {/* Glass audit table */}
      <section className="glass-panel rounded-[24px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                <th className="px-3.5 py-3.5 whitespace-nowrap">Timestamp</th>
                <th className="px-3.5 py-3.5 whitespace-nowrap">User</th>
                <th className="px-3 py-3.5 whitespace-nowrap">Action</th>
                <th className="px-3 py-3.5 whitespace-nowrap">Module</th>
                <th className="px-3.5 py-3.5 whitespace-nowrap">Entity / Outlet</th>
                <th className="px-3.5 py-3.5">Summary of Changes</th>
                <th className="px-3.5 py-3.5 text-right whitespace-nowrap">Diff</th>
              </tr>
            </thead>
            <tbody
              key={loading ? 'loading' : `audit-page-${page}`}
              className={`divide-y divide-purple-950/[0.08] text-xs ${
                loading ? '' : pageDir === 'prev' ? 'anim-page-row-prev' : 'anim-page-row-next'
              }`}
            >
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-[#4C476B]">
                    Loading immutable audit logs...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-[#4C476B]">
                    No audit events match your current filters.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr
                    key={log.id}
                    onClick={() => setSelectedLog(log)}
                    className="hover:bg-purple-500/[0.06] cursor-pointer transition-colors"
                  >
                    <td className="px-3.5 py-3 font-mono text-[11px] text-[#4C476B] whitespace-nowrap tabular-nums">
                      {new Date(log.createdAt).toLocaleString('en-GB', {
                        dateStyle: 'short',
                        timeStyle: 'medium',
                      })}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div className="font-semibold text-[#1E1B4B] leading-tight">
                        {log.userName}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[10px] font-semibold text-[#4C1D95] bg-[#EDE9FE] px-1.5 py-0.5 rounded">
                          {log.userRole || 'SYSTEM'}
                        </span>
                        {log.userEmail && (
                          <span className="text-[10px] text-[#4C476B] truncate max-w-[125px]">
                            {log.userEmail}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${actionBadgeClasses(
                          log.action,
                        )}`}
                      >
                        {log.action.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-[#4C1D95] font-medium">
                      {moduleLabel(log.moduleKey)}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#1E1B4B] max-w-[180px] truncate">
                        {log.entityLabel || log.entityId || '—'}
                      </div>
                      {log.entityId && log.entityLabel !== log.entityId && (
                        <div className="font-mono text-[10px] text-[#4C476B] max-w-[180px] truncate">
                          {log.entityId}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-[#4C476B] max-w-[230px]">
                      <div className="truncate">{log.details || '—'}</div>
                      {log.changes.length > 0 && (
                        <div className="text-[10px] text-[#6D28D9] mt-0.5 tabular-nums">
                          {log.changes.length} field{log.changes.length === 1 ? '' : 's'} captured
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-3 text-right whitespace-nowrap">
                      <span
                        aria-label="Inspect diff"
                        className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#EDE9FE]/70 text-[#6D28D9] hover:bg-[#6D28D9] hover:text-white transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3.5 border-t border-purple-900/10 flex items-center justify-between gap-4 text-xs text-[#4C476B]">
          <div className="tabular-nums">
            Showing {logs.length === 0 ? 0 : (page - 1) * pageSize + 1}–
            {Math.min(page * pageSize, total)} of {total.toLocaleString('id-ID')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                setPageDir('prev');
                setPage((p) => Math.max(1, p - 1));
              }}
              className="p-1.5 rounded-lg border border-[#6D28D9]/15 bg-[#FAF8FF]/55 hover:bg-[#EDE9FE] disabled:opacity-40 cursor-pointer"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-semibold text-[#1E1B4B] tabular-nums min-w-[5rem] text-center">
              Page <span key={page} className="anim-page-num-pop">{page}</span> / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => {
                setPageDir('next');
                setPage((p) => Math.min(totalPages, p + 1));
              }}
              className="p-1.5 rounded-lg border border-[#6D28D9]/15 bg-[#FAF8FF]/55 hover:bg-[#EDE9FE] disabled:opacity-40 cursor-pointer"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Diff Detail Modal */}
      {diffPresence.mounted && renderedLog && createPortal(
        <div className="fixed inset-0 z-[10010] flex items-center justify-center p-4">
          <div
            className={`fixed inset-0 glass-drawer-backdrop ${
              diffPresence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
            }`}
            onClick={() => setSelectedLog(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Audit Event Diff Details"
            className={`relative z-10 w-full max-w-3xl max-h-[88dvh] glass-modal-surface rounded-3xl flex flex-col overflow-hidden ${
              diffPresence.closing ? 'anim-modal-out' : 'anim-modal-in'
            }`}
          >
            {/* Modal Header */}
            <div className="shrink-0 px-6 py-4 border-b border-purple-900/10 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded border ${actionBadgeClasses(
                      renderedLog.action,
                    )}`}
                  >
                    {renderedLog.action.replace('_', ' ')}
                  </span>
                  <span className="text-xs font-semibold text-[#4C1D95]">
                    {moduleLabel(renderedLog.moduleKey)}
                  </span>
                  <span className="text-[11px] text-[#4C476B] font-mono tabular-nums">
                    {new Date(renderedLog.createdAt).toLocaleString('en-GB', {
                      dateStyle: 'medium',
                      timeStyle: 'medium',
                    })}
                  </span>
                </div>
                <h3 className="text-base font-bold text-[#1E1B4B] mt-1.5 truncate">
                  {renderedLog.entityLabel || renderedLog.entityId || renderedLog.details || 'Audit Event'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close diff modal"
                onClick={() => setSelectedLog(null)}
                className="p-1.5 rounded-xl text-[#4C476B] hover:bg-[#EDE9FE] hover:text-[#4C1D95] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5">
              {/* Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-[#FAF8FF]/55 border border-purple-900/10 rounded-xl p-3">
                  <div className="text-[10px] font-semibold text-[#4C476B] uppercase tracking-wide">
                    Actor
                  </div>
                  <div className="font-semibold text-[#1E1B4B] mt-1">{renderedLog.userName}</div>
                  <div className="text-[11px] text-[#4C476B] truncate">
                    {renderedLog.userEmail || '—'}
                  </div>
                </div>
                <div className="bg-[#FAF8FF]/55 border border-purple-900/10 rounded-xl p-3">
                  <div className="text-[10px] font-semibold text-[#4C476B] uppercase tracking-wide">
                    Role Snapshot
                  </div>
                  <div className="font-mono font-semibold text-[#4C1D95] mt-1">
                    {renderedLog.userRole || 'SYSTEM'}
                  </div>
                  <div className="text-[11px] text-[#4C476B]">{renderedLog.entityType}</div>
                </div>
                <div className="bg-[#FAF8FF]/55 border border-purple-900/10 rounded-xl p-3">
                  <div className="text-[10px] font-semibold text-[#4C476B] uppercase tracking-wide">
                    Entity ID
                  </div>
                  <div className="font-mono text-[#1E1B4B] mt-1 break-all">
                    {renderedLog.entityId || '—'}
                  </div>
                </div>
                <div className="bg-[#FAF8FF]/55 border border-purple-900/10 rounded-xl p-3">
                  <div className="text-[10px] font-semibold text-[#4C476B] uppercase tracking-wide">
                    IP Address
                  </div>
                  <div className="font-mono text-[#1E1B4B] mt-1">
                    {renderedLog.ipAddress || '—'}
                  </div>
                </div>
              </div>

              {renderedLog.details && (
                <div className="text-xs text-[#1E1B4B] bg-[#EDE9FE]/50 border border-[#C4B5FD]/40 rounded-xl px-4 py-2.5">
                  <span className="font-semibold text-[#4C1D95]">Summary: </span>
                  {renderedLog.details}
                </div>
              )}

              {/* Field-level Before -> After diff table */}
              <div>
                <h4 className="text-xs font-bold text-[#1E1B4B] mb-2.5">
                  Field-Level Changes ({renderedLog.changes.length})
                </h4>
                {renderedLog.changes.length === 0 ? (
                  <div className="rounded-xl border border-purple-900/10 bg-[#FAF8FF]/55 p-6 text-center text-xs text-[#4C476B]">
                    No field-level diff entries attached to this event.
                  </div>
                ) : (
                  <div className="rounded-2xl border border-purple-900/10 overflow-hidden bg-[#FAF8FF]/55">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#EDE9FE]/50 border-b border-purple-900/10 text-[11px] font-semibold text-[#4C1D95]">
                          <th className="px-4 py-2.5 w-1/4">Field</th>
                          <th className="px-4 py-2.5 w-[35%]">Before</th>
                          <th className="px-2 py-2.5 w-6 text-center" aria-hidden="true" />
                          <th className="px-4 py-2.5 w-[35%]">After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-purple-950/[0.08]">
                        {renderedLog.changes.map((c, idx) => {
                          const redacted =
                            isSensitiveField(c.field) ||
                            c.before === '[REDACTED]' ||
                            c.after === '[REDACTED]';
                          return (
                            <tr key={`${c.field}-${idx}`}>
                              <td className="px-4 py-2.5 font-semibold text-[#1E1B4B] align-top">
                                <div>{formatAuditFieldLabel(c.field)}</div>
                                <div className="font-mono text-[10px] text-[#4C476B] font-normal">
                                  {c.field}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 align-top break-words">
                                {c.before === null || c.before === undefined ? (
                                  <span className="text-[#94A3B8]">—</span>
                                ) : redacted ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                    <Lock className="w-2.5 h-2.5" />
                                    [REDACTED]
                                  </span>
                                ) : (
                                  <span className="inline-block px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200/80 line-through tabular-nums">
                                    {formatAuditValue(c.before)}
                                  </span>
                                )}
                              </td>
                              <td className="px-2 py-2.5 text-center align-top text-[#94A3B8]">
                                <ArrowRight className="w-3.5 h-3.5 mx-auto mt-1" />
                              </td>
                              <td className="px-4 py-2.5 align-top break-words">
                                {c.after === null || c.after === undefined ? (
                                  <span className="text-[#94A3B8]">—</span>
                                ) : redacted ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                    <Lock className="w-2.5 h-2.5" />
                                    [REDACTED]
                                  </span>
                                ) : (
                                  <span className="inline-block px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200/80 font-medium tabular-nums">
                                    {formatAuditValue(c.after)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {renderedLog.userAgent && (
                <div className="text-[11px] text-[#4C476B] font-mono break-all bg-[#FAF8FF]/55 rounded-xl px-3.5 py-2 border border-purple-900/10">
                  <span className="font-semibold text-[#4C1D95]">User-Agent: </span>
                  {renderedLog.userAgent}
                </div>
              )}
            </div>

            <div className="shrink-0 px-6 py-3.5 border-t border-purple-900/10 flex items-center justify-between bg-white/15">
              <div className="flex items-center gap-1.5 text-[11px] text-[#4C476B]">
                <Lock className="w-3.5 h-3.5" />
                <span>Immutable record · ID: <span className="font-mono">{renderedLog.id}</span></span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-4 py-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
