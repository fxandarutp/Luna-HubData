import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  CloudUpload,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, downloadFile } from '../lib/api';
import type { AuthUser, BackupLogEntry } from '../shared/types';

interface BackupViewProps {
  user: AuthUser;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const STATUS_STYLE: Record<string, string> = {
  SUCCESS: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  FAILED: 'text-rose-700 bg-rose-50 border-rose-200',
  CONFIG_REQUIRED: 'text-amber-700 bg-amber-50 border-amber-200',
};

export const BackupView: React.FC<BackupViewProps> = ({ user, onNotify }) => {
  const [logs, setLogs] = useState<BackupLogEntry[]>([]);
  const [sheetsConfigured, setSheetsConfigured] = useState(false);
  const [spreadsheetIdHint, setSpreadsheetIdHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');

  const canExport = user.permissions.backup.canExport;

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{
        logs: BackupLogEntry[];
        sheetsConfigured: boolean;
        spreadsheetIdHint: string | null;
      }>('/api/backup/logs');
      setLogs(res.logs);
      setSheetsConfigured(res.sheetsConfigured);
      setSpreadsheetIdHint(res.spreadsheetIdHint);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load backup history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleExportXlsx = async () => {
    setBusyAction('xlsx');
    try {
      await downloadFile('/api/backup/export-xlsx', 'LUNAHD_Backup.xlsx');
      onNotify('Multi-sheet Excel backup downloaded.');
      void loadLogs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Excel export failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    setBusyAction('csv');
    try {
      await downloadFile('/api/backup/export-csv', 'LUNAHD_AllData.csv');
      onNotify('CSV snapshot downloaded.');
      void loadLogs();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV export failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncSheets = async () => {
    setBusyAction('sheets');
    try {
      const res = await apiRequest<{ rowCount: number; midCount: number }>(
        '/api/backup/sync-sheets',
        { method: 'POST' },
      );
      onNotify(`Synced ${res.rowCount} outlets and ${res.midCount} MIDs to Google Sheets.`);
      void loadLogs();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Google Sheets sync failed.',
        'error',
      );
      void loadLogs();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* 3 Export / Sync Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-panel rounded-[24px] p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="w-11 h-11 rounded-xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center mb-4">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#1E1B4B]">Excel Workbook (.xlsx)</h2>
            <p className="text-xs text-[#4C476B] mt-1.5 leading-relaxed">
              Multi-sheet snapshot with <span className="font-semibold">All Data</span>, <span className="font-semibold">QRIS MIDs</span>, <span className="font-semibold">Subscription History</span> (all led by <span className="font-semibold">Merchant ID</span> &amp; <span className="font-semibold">Outlet ID</span>), and <span className="font-semibold">Dropdown List</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={!canExport || busyAction !== null}
            onClick={handleExportXlsx}
            className="w-full rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] disabled:opacity-50 text-white text-xs font-semibold py-2.5 px-4 shadow-[0_6px_16px_rgba(109,40,217,0.22)] cursor-pointer"
          >
            {busyAction === 'xlsx' ? 'Generating .xlsx...' : 'Download Excel (.xlsx)'}
          </button>
        </div>

        <div className="glass-panel rounded-[24px] p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="w-11 h-11 rounded-xl bg-indigo-50 text-[#4C1D95] flex items-center justify-center mb-4">
              <FileText className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#1E1B4B]">Flat CSV Snapshot (.csv)</h2>
            <p className="text-xs text-[#4C476B] mt-1.5 leading-relaxed">
              Formula-safe UTF-8 CSV of the consolidated All Data view, ready for BI tools, quick pivot analysis, or archival storage.
            </p>
          </div>
          <button
            type="button"
            disabled={!canExport || busyAction !== null}
            onClick={handleExportCsv}
            className="w-full rounded-xl bg-[#FAF8FF]/55 hover:bg-[#FAF8FF]/75 border border-[#6D28D9]/20 disabled:opacity-50 text-[#4C1D95] text-xs font-semibold py-2.5 px-4 cursor-pointer"
          >
            {busyAction === 'csv' ? 'Preparing CSV...' : 'Export to CSV'}
          </button>
        </div>

        <div className="glass-panel rounded-[24px] p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="w-11 h-11 rounded-xl bg-violet-50 text-[#6D28D9] flex items-center justify-center mb-4">
              <CloudUpload className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#1E1B4B]">Google Sheets Sync</h2>
            <p className="text-xs text-[#4C476B] mt-1.5 leading-relaxed">
              Push the latest live merchant & multi-MID snapshot to your configured Google Sheet via HTTPS webhook endpoint.
            </p>
            <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium">
              {sheetsConfigured ? (
                <span className="text-emerald-700 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Webhook connected {spreadsheetIdHint ? `(Sheet ${spreadsheetIdHint})` : ''}
                </span>
              ) : (
                <span className="text-amber-700 inline-flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Webhook not configured yet (Settings → Secrets)
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={!canExport || busyAction !== null}
            onClick={handleSyncSheets}
            className="w-full rounded-xl bg-[#4C1D95] hover:bg-[#6D28D9] disabled:opacity-50 text-white text-xs font-semibold py-2.5 px-4 cursor-pointer"
          >
            {busyAction === 'sheets' ? 'Syncing Snapshot...' : 'Sync to Google Sheets'}
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Backup history log */}
      <section className="glass-panel rounded-[24px] overflow-hidden">
        <div className="px-5 py-4 border-b border-purple-900/10 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#1E1B4B]">Backup History Log</h2>
            <p className="text-xs text-[#4C476B] mt-0.5">Recent Excel, CSV, and Google Sheets snapshot events</p>
          </div>
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[#4C1D95] hover:bg-[#EDE9FE] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-purple-900/10 text-[11px] font-semibold text-[#4C476B]">
                <th className="px-5 py-3 whitespace-nowrap">Timestamp</th>
                <th className="px-5 py-3 whitespace-nowrap">Triggered By</th>
                <th className="px-5 py-3 whitespace-nowrap">Format</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">Outlets</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">MIDs</th>
                <th className="px-5 py-3 whitespace-nowrap">Status</th>
                <th className="px-5 py-3 whitespace-nowrap">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-purple-950/[0.08] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-[#4C476B]">
                    Loading backup history...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-[#4C476B]">
                    No backup snapshots recorded yet. Run an export above to create your first log entry.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-purple-500/[0.06]">
                    <td className="px-5 py-3 whitespace-nowrap font-mono text-[#1E1B4B] tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-[#4C476B]" />
                        {new Date(log.createdAt).toLocaleString('en-GB', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap font-medium text-[#1E1B4B]">
                      {log.triggeredByName}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span className="font-mono text-[11px] font-semibold text-[#4C1D95] bg-[#EDE9FE] px-2 py-0.5 rounded">
                        {log.format}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums font-medium text-[#1E1B4B]">
                      {log.rowCount}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-[#4C476B]">
                      {log.midCount}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          STATUS_STYLE[log.status] || 'text-[#4C1D95] bg-[#EDE9FE] border-[#DDD6FE]'
                        }`}
                      >
                        {log.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-[#4C476B] max-w-xs truncate">
                      {log.notes || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
