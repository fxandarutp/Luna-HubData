import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  LogIn,
  ShieldAlert,
  ShieldBan,
  Users,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { SecurityActivityEvent, SecurityActivitySummary } from '../../shared/types';

interface SecurityActivityCardProps {
  refreshKey: number;
  onFilterLogins: () => void;
}

const EVENT_STYLE: Record<
  SecurityActivityEvent['kind'],
  { label: string; badge: string }
> = {
  LOGIN_SUCCESS: {
    label: 'Sign-In',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  LOGIN_FAILURE: {
    label: 'Failed Sign-In',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  RATE_LIMIT_BLOCKED: {
    label: 'Blocked (429)',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

export const SecurityActivityCard: React.FC<SecurityActivityCardProps> = ({
  refreshKey,
  onFilterLogins,
}) => {
  const [summary, setSummary] = useState<SecurityActivitySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(true);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SecurityActivitySummary>('/api/audit-logs/security-summary');
      setSummary(res);
    } catch {
      // Keep Audit Logs usable if summary fails transiently
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshKey]);

  const kpis = [
    {
      label: 'Sign-Ins (7d)',
      value: summary?.successfulLogins7d ?? 0,
      icon: LogIn,
      iconBg: 'bg-emerald-50 text-emerald-600',
      valueColor: 'text-emerald-700',
    },
    {
      label: 'Failed Sign-Ins (7d)',
      value: summary?.failedLogins7d ?? 0,
      icon: ShieldAlert,
      iconBg: 'bg-amber-50 text-amber-600',
      valueColor: 'text-amber-800',
    },
    {
      label: 'Blocked Events (7d)',
      value: summary?.blockedEvents7d ?? 0,
      icon: ShieldBan,
      iconBg: 'bg-rose-50 text-rose-600',
      valueColor: 'text-rose-700',
    },
    {
      label: 'Active Users (24h)',
      value: summary?.uniqueUsers24h ?? 0,
      icon: Users,
      iconBg: 'bg-[#EDE9FE] text-[#6D28D9]',
      valueColor: 'text-[#4C1D95]',
    },
  ];

  const events = summary?.recentEvents ?? [];

  return (
    <section className="glass-panel rounded-[24px] p-4 space-y-3 anim-panel-enter">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#EDE9FE] text-[#6D28D9] flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#1E1B4B] leading-tight">
              Recent Sign-Ins &amp; Blocked Events
            </h2>
            <p className="text-[11px] text-[#4C476B]">
              7-day rolling activity summary with throttled rate-limit logging
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onFilterLogins}
            className="px-2.5 py-1.5 rounded-xl bg-[#FAF8FF]/55 border border-[#6D28D9]/18 text-[#4C1D95] text-[11px] font-semibold hover:bg-[#EDE9FE]/70 cursor-pointer transition-colors"
          >
            Filter Sign-Ins
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse recent activity' : 'Expand recent activity'}
            className="p-1.5 rounded-xl text-[#4C476B] hover:bg-[#EDE9FE] hover:text-[#4C1D95] cursor-pointer"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 4 Compact KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div
              key={k.label}
              className="rounded-xl bg-[#FAF8FF]/55 border border-purple-900/10 px-3.5 py-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#4C476B] truncate">{k.label}</div>
                <div className={`text-xl font-bold tabular-nums mt-0.5 ${k.valueColor}`}>
                  {loading && !summary ? '—' : k.value}
                </div>
              </div>
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${k.iconBg}`}
              >
                <Icon className="w-4 h-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Sign-In & Blocked Feed */}
      {expanded && (
        <div className="rounded-xl border border-purple-900/10 bg-[#FAF8FF]/55 overflow-hidden">
          {loading && !summary ? (
            <div className="p-3.5 space-y-2">
              <div className="h-5 w-full glass-shimmer rounded-md" />
              <div className="h-5 w-3/4 glass-shimmer rounded-md" />
            </div>
          ) : events.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-[#4C476B]">
              No sign-in or blocked events recorded in the last 7 days.
            </div>
          ) : (
            <div className="divide-y divide-purple-950/[0.08]">
              {events.map((ev) => {
                const style = EVENT_STYLE[ev.kind];
                return (
                  <div
                    key={ev.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-semibold whitespace-nowrap ${style.badge}`}
                      >
                        {style.label}
                      </span>
                      <span className="font-semibold text-[#1E1B4B] truncate">
                        {ev.actorEmail || ev.actorName || ev.label}
                      </span>
                      {ev.details && (
                        <span className="hidden md:inline text-[#4C476B] truncate">
                          — {ev.details}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-[#4C476B] tabular-nums shrink-0">
                      {ev.ipAddress && <span className="font-mono">{ev.ipAddress}</span>}
                      <span>{formatShortTime(ev.createdAt)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
