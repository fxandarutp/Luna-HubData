import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  MessageCircle,
  Copy,
  Check,
  RotateCcw,
  SlidersHorizontal,
  Send,
  AlertCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import {
  buildWhatsAppUrlFromMessage,
  DEFAULT_REMINDER_TEMPLATES,
  formatAlertCountdown,
  REMINDER_TEMPLATE_META,
  REMINDER_TEMPLATE_ORDER,
  REMINDER_TEMPLATE_PLACEHOLDERS,
  renderReminderMessage,
  resolveTemplateKey,
  type ReminderTemplateKey,
  type ReminderTemplates,
} from '../utils/renewals';
import { formatContact62 } from '../utils/formatters';
import type { RenewalQueueItem } from '../shared/types';

export type BatchTemplateMode = 'AUTO' | ReminderTemplateKey;

interface BatchWhatsAppModalProps {
  open: boolean;
  initialTab?: 'queue' | 'templates';
  items: RenewalQueueItem[];
  templates: ReminderTemplates;
  onTemplatesChange: (next: ReminderTemplates) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const TEMPLATE_BADGE_STYLE: Record<ReminderTemplateKey, string> = {
  DUE_30: 'text-amber-800 bg-amber-50 border-amber-200',
  DUE_60: 'text-[#6D28D9] bg-[#EDE9FE] border-[#DDD6FE]',
  DUE_90: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  OVERDUE: 'text-rose-700 bg-rose-50 border-rose-200',
  SUSPEND_FU: 'text-rose-800 bg-rose-50/90 border-rose-300/70',
};

export const BatchWhatsAppModal: React.FC<BatchWhatsAppModalProps> = ({
  open,
  initialTab = 'queue',
  items,
  templates,
  onTemplatesChange,
  onClose,
  onNotify,
}) => {
  const presence = useAnimatedPresence(open, 200);
  const [activeTab, setActiveTab] = useState<'queue' | 'templates'>(initialTab);
  const [templateMode, setTemplateMode] = useState<BatchTemplateMode>('AUTO');
  const [editingKey, setEditingKey] = useState<ReminderTemplateKey>('DUE_30');
  const [sentIds, setSentIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    if (items.length > 0) {
      setEditingKey(resolveTemplateKey(items[0].bucket));
    }
  }, [open, initialTab, items]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const queueEntries = useMemo(() => {
    return items.map((item) => {
      const m = item.merchant;
      const sub = m.subscription;
      const templateKey: ReminderTemplateKey =
        templateMode === 'AUTO' ? resolveTemplateKey(item.bucket) : templateMode;
      const template = templates[templateKey]?.trim() || DEFAULT_REMINDER_TEMPLATES[templateKey];
      const message = renderReminderMessage(template, {
        picName: m.picName,
        merchantName: m.merchantName,
        outletId: m.outletId,
        endDate: sub?.endDate ?? null,
        daysToEnd: item.daysToEnd,
        daysToSuspendFu: item.daysToSuspendFu,
        suspendNote: sub?.suspendNote ?? null,
      });
      const phoneDigits = formatContact62(m.contact62 || m.contact || '');
      const waUrl = buildWhatsAppUrlFromMessage(phoneDigits, message);
      const countdown = formatAlertCountdown(
        item.bucket,
        item.daysToEnd,
        item.daysToSuspendFu,
      );
      return {
        item,
        templateKey,
        message,
        phoneDigits,
        waUrl,
        countdown,
      };
    });
  }, [items, templateMode, templates]);

  if (!presence.mounted) return null;

  const readyCount = queueEntries.filter((e) => Boolean(e.waUrl)).length;
  const sentCount = queueEntries.filter((e) => sentIds.has(e.item.merchant.id) && e.waUrl).length;
  const progressPct = readyCount > 0 ? Math.round((sentCount / readyCount) * 100) : 0;

  const handleMarkSent = (merchantId: string) => {
    setSentIds((prev) => {
      const next = new Set(prev);
      next.add(merchantId);
      return next;
    });
  };

  const handleCopyMessage = async (merchantId: string, message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      setCopiedId(merchantId);
      setTimeout(() => setCopiedId((curr) => (curr === merchantId ? null : curr)), 1800);
    } catch {
      onNotify('Unable to copy message to clipboard.', 'error');
    }
  };

  const handleCopyAllLinks = async () => {
    const readyEntries = queueEntries.filter((e) => e.waUrl);
    if (readyEntries.length === 0) {
      onNotify('No valid 628... WhatsApp links to copy.', 'error');
      return;
    }
    try {
      await apiRequest<{ ok: boolean; count: number }>('/api/renewals/whatsapp-batch', {
        method: 'POST',
        body: JSON.stringify({
          merchantIds: readyEntries.map((e) => e.item.merchant.id),
          templateMode,
          action: 'COPY_ALL',
        }),
      });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to trigger batch WhatsApp reminder.',
        'error',
      );
      return;
    }
    const lines = readyEntries.map(
      (e) =>
        `${e.item.merchant.merchantName} (${e.item.merchant.outletId}) — ${REMINDER_TEMPLATE_META[e.templateKey].shortLabel}: ${e.waUrl}`,
    );
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedAll(true);
      onNotify(`Copied ${lines.length} WhatsApp reminder link${lines.length === 1 ? '' : 's'}.`);
      setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      onNotify('Unable to copy links to clipboard.', 'error');
    }
  };

  const handleInsertToken = (token: string) => {
    const current = templates[editingKey] ?? '';
    const sep = current.length > 0 && !/\s$/.test(current) ? ' ' : '';
    onTemplatesChange({
      ...templates,
      [editingKey]: `${current}${sep}${token}`,
    });
  };

  const handleResetTemplate = (key: ReminderTemplateKey) => {
    onTemplatesChange({
      ...templates,
      [key]: DEFAULT_REMINDER_TEMPLATES[key],
    });
    onNotify(`Reset ${REMINDER_TEMPLATE_META[key].label} template to default.`);
  };

  const previewSample = queueEntries[0]?.item;
  const sampleRendered = renderReminderMessage(templates[editingKey] ?? '', {
    picName: previewSample?.merchant.picName || 'Sari Dewi',
    merchantName: previewSample?.merchant.merchantName || 'Kopi Luna Senopati',
    outletId: previewSample?.merchant.outletId || 'LP-JKT-001',
    endDate: previewSample?.merchant.subscription?.endDate || '2027-01-23',
    daysToEnd:
      editingKey === 'DUE_30'
        ? 30
        : editingKey === 'DUE_60'
          ? 60
          : editingKey === 'DUE_90'
            ? 90
            : previewSample?.daysToEnd ?? 14,
    daysToSuspendFu: previewSample?.daysToSuspendFu ?? null,
    suspendNote:
      editingKey === 'SUSPEND_FU'
        ? previewSample?.merchant.subscription?.suspendNote || 'Menunggu keputusan owner'
        : null,
  });

  const isEditingCustom =
    (templates[editingKey] ?? '').trim() !== DEFAULT_REMINDER_TEMPLATES[editingKey].trim();

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-center justify-center p-4"
      role="presentation"
    >
      <div
        className={`fixed inset-0 glass-drawer-backdrop ${
          presence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
        }`}
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Batch WhatsApp Reminders"
        className={`relative z-10 w-full max-w-3xl max-h-[88dvh] flex flex-col glass-modal-surface rounded-2xl overflow-hidden ${
          presence.closing ? 'anim-modal-out' : 'anim-modal-in'
        }`}
      >
        {/* Header */}
        <div className="shrink-0 px-6 py-4 border-b border-purple-950/[0.07] bg-white/15 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <MessageCircle className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#1E1B4B] leading-tight">
                  Batch WhatsApp Reminders
                </h2>
                <p className="text-xs text-[#4C476B] mt-0.5">
                  Send personalized 30/60/90-day warnings across {items.length} selected outlet
                  {items.length === 1 ? '' : 's'} without leaving LUNAHD.
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1.5 rounded-xl text-purple-950/45 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-purple-950/[0.07] bg-white/15 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Batch reminder sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              onClick={() => setActiveTab('queue')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === 'queue'
                  ? 'bg-gradient-to-r from-[#6D28D9] to-[#8B5CF6] text-white shadow-sm'
                  : 'bg-white/30 text-purple-950/65 border border-purple-900/[0.07] hover:bg-white/50 hover:text-[#4C1D95]'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Reminder Queue ({readyCount})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'templates'}
              onClick={() => setActiveTab('templates')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === 'templates'
                  ? 'bg-gradient-to-r from-[#6D28D9] to-[#8B5CF6] text-white shadow-sm'
                  : 'bg-white/30 text-purple-950/65 border border-purple-900/[0.07] hover:bg-white/50 hover:text-[#4C1D95]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Warning Templates (30/60/90)</span>
            </button>
          </div>

          {activeTab === 'queue' && (
            <div className="flex items-center gap-2">
              <label htmlFor="batch-template-mode" className="text-[11px] font-medium text-[#4C476B]">
                Template
              </label>
              <select
                id="batch-template-mode"
                value={templateMode}
                onChange={(e) => setTemplateMode(e.target.value as BatchTemplateMode)}
                className="glass-drawer-input rounded-xl px-2.5 py-1.5 text-xs"
              >
                <option value="AUTO">Auto-match window</option>
                {REMINDER_TEMPLATE_ORDER.map((key) => (
                  <option key={key} value={key}>
                    Force: {REMINDER_TEMPLATE_META[key].label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {activeTab === 'queue' ? (
            <>
              {/* Progress & Bulk Controls */}
              <div className="rounded-2xl bg-[#EDE9FE]/55 border border-[#6D28D9]/14 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#1E1B4B]">
                      Batch Progress:{' '}
                      <span className="text-[#6D28D9] tabular-nums">
                        {sentCount} / {readyCount}
                      </span>{' '}
                      opened
                    </span>
                    <span className="text-[11px] text-[#4C476B] tabular-nums">{progressPct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-purple-950/[0.07] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#6D28D9] to-[#10B981] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyAllLinks()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/40 hover:bg-white/60 border border-purple-900/[0.08] text-[#4C1D95] text-xs font-semibold hover:bg-[#EDE9FE] cursor-pointer transition-colors"
                  >
                    {copiedAll ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedAll ? 'Copied!' : 'Copy All Links'}</span>
                  </button>
                  {sentCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setSentIds(new Set())}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#4C476B] hover:bg-[#FAF8FF]/75 hover:text-[#1E1B4B] cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* Outlet Queue Cards */}
              <div className="space-y-2.5">
                {queueEntries.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#6D28D9]/20 py-10 text-center text-sm text-[#4C476B]">
                    Select one or more outlets in the Renewals table to build a batch queue.
                  </div>
                ) : (
                  queueEntries.map(({ item, templateKey, message, phoneDigits, waUrl, countdown }) => {
                    const m = item.merchant;
                    const isSent = sentIds.has(m.id);
                    const isCopied = copiedId === m.id;
                    return (
                      <div
                        key={m.id}
                        className={`rounded-2xl border p-3.5 transition-colors ${
                          isSent
                            ? 'bg-emerald-50/45 border-emerald-200/80'
                            : 'bg-purple-950/[0.03] border-purple-900/[0.06]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#1E1B4B]">
                                {m.merchantName}
                              </span>
                              <span className="font-mono text-[11px] text-[#4C1D95]">
                                {m.outletId}
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${TEMPLATE_BADGE_STYLE[templateKey]}`}
                              >
                                {REMINDER_TEMPLATE_META[templateKey].shortLabel} · {countdown}
                              </span>
                              {isSent && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100/80 text-emerald-800 text-[10px] font-semibold">
                                  <Check className="w-3 h-3" />
                                  Opened
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#4C476B] mt-0.5 tabular-nums">
                              {m.picName || 'PIC —'} ·{' '}
                              {phoneDigits ? `+${phoneDigits}` : 'No valid 628... number'}
                              {m.subscription?.endDate ? ` · End: ${m.subscription.endDate}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(m.id, message)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/40 hover:bg-white/60 border border-purple-900/[0.08] text-[#4C476B] hover:text-[#4C1D95] hover:bg-[#EDE9FE]/60 text-[11px] font-semibold cursor-pointer"
                            >
                              {isCopied ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{isCopied ? 'Copied' : 'Copy'}</span>
                            </button>

                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleMarkSent(m.id)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-[11px] font-semibold shadow-sm transition-colors ${
                                  isSent
                                    ? 'bg-emerald-700 hover:bg-emerald-800'
                                    : 'bg-emerald-600 hover:bg-emerald-700'
                                }`}
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>{isSent ? 'Open Again' : 'Open WhatsApp'}</span>
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-medium border border-slate-200">
                                <AlertCircle className="w-3.5 h-3.5" />
                                <span>No WA</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="mt-2.5 rounded-xl bg-[#F5F0FF]/55 border border-purple-900/10 px-3 py-2 text-xs text-[#334155] leading-relaxed">
                          {message}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* Template Selector Strip */}
              <div className="flex flex-wrap items-center gap-1.5">
                {REMINDER_TEMPLATE_ORDER.map((key) => {
                  const active = editingKey === key;
                  const customized =
                    (templates[key] ?? '').trim() !== DEFAULT_REMINDER_TEMPLATES[key].trim();
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setEditingKey(key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#4C1D95] text-white shadow-sm'
                          : 'bg-white/30 text-purple-950/65 border border-purple-900/[0.07] hover:bg-white/50 hover:text-[#4C1D95]'
                      }`}
                    >
                      <span>{REMINDER_TEMPLATE_META[key].label}</span>
                      {customized && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            active ? 'bg-emerald-300' : 'bg-[#7C3AED]'
                          }`}
                          title="Customized"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Editor */}
              <div className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[#1E1B4B]">
                      {REMINDER_TEMPLATE_META[editingKey].label}
                    </div>
                    <div className="text-xs text-[#4C476B]">
                      {REMINDER_TEMPLATE_META[editingKey].description} Saved automatically in your browser.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isEditingCustom}
                    onClick={() => handleResetTemplate(editingKey)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-purple-950/45 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Default</span>
                  </button>
                </div>

                <div>
                  <label htmlFor="wa-template-editor" className="sr-only">
                    Message template for {REMINDER_TEMPLATE_META[editingKey].label}
                  </label>
                  <textarea
                    id="wa-template-editor"
                    rows={4}
                    value={templates[editingKey] ?? ''}
                    onChange={(e) =>
                      onTemplatesChange({
                        ...templates,
                        [editingKey]: e.target.value,
                      })
                    }
                    className="glass-drawer-input w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-[#4C476B]">Insert:</span>
                      {REMINDER_TEMPLATE_PLACEHOLDERS.map((p) => (
                        <button
                          key={p.token}
                          type="button"
                          onClick={() => handleInsertToken(p.token)}
                          className="px-2 py-0.5 rounded-lg bg-[#EDE9FE]/80 hover:bg-[#DDD6FE] text-[#4C1D95] text-[10px] font-mono font-semibold cursor-pointer transition-colors"
                          title={p.label}
                        >
                          {p.token}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-[#4C476B] tabular-nums">
                      {(templates[editingKey] ?? '').length} chars
                    </span>
                  </div>
                </div>

                {/* Live Preview */}
                <div className="pt-3 border-t border-purple-900/10">
                  <div className="text-[11px] font-medium text-purple-950/60 mb-1.5">
                    Live Preview
                  </div>
                  <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 px-3.5 py-2.5 text-xs text-[#1E293B] leading-relaxed">
                    {sampleRendered || 'Enter a message template above to see a preview.'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-6 py-3.5 border-t border-purple-950/[0.07] bg-white/15 flex items-center justify-between gap-3">
          <div className="text-[11px] text-[#4C476B]">
            Uses normalized <span className="font-mono text-[#4C1D95]">wa.me/628...</span> links · opens WhatsApp in a new tab per outlet
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-xs font-semibold shadow-[0_6px_16px_rgba(109,40,217,0.22)] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
