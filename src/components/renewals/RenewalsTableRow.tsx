import React from 'react';
import { MessageCircle, Plus } from 'lucide-react';
import { formatIDR } from '../../utils/formatters';
import { formatAlertCountdown } from '../../utils/renewals';
import {
  getPosStatusBadgeStyle,
  RENEWAL_BUCKET_LABEL,
  RENEWAL_BUCKET_STYLE,
} from '../../utils/uiConstants';
import type { MerchantWithDetails, RenewalQueueItem } from '../../shared/types';

interface RenewalsTableRowProps {
  item: RenewalQueueItem;
  waUrl: string | null;
  selected: boolean;
  canEditBilling: boolean;
  onToggleSelect: (merchantId: string) => void;
  onOpenMerchant: (merchant: MerchantWithDetails) => void;
  onQuickRenew: (merchant: MerchantWithDetails) => void;
}

export const RenewalsTableRow: React.FC<RenewalsTableRowProps> = ({
  item,
  waUrl,
  selected,
  canEditBilling,
  onToggleSelect,
  onOpenMerchant,
  onQuickRenew,
}) => {
  const m = item.merchant;
  const sub = m.subscription;
  const posStatus = sub?.posStatus || 'Process';
  const countdown = formatAlertCountdown(
    item.bucket,
    item.daysToEnd,
    item.daysToSuspendFu,
  );
  const datePrimary =
    item.bucket === 'SUSPEND_FU' ? sub?.suspendFuDate || '—' : sub?.endDate || '—';
  const dateLabel = item.bucket === 'SUSPEND_FU' ? 'Follow-up' : 'End Date';

  return (
    <tr
      onClick={() => onOpenMerchant(m)}
      className={`cursor-pointer transition-colors ${
        selected ? 'bg-purple-500/[0.11] hover:bg-purple-500/[0.15]' : 'hover:bg-purple-500/[0.06]'
      }`}
    >
      {/* Checkbox */}
      <td
        className="pl-4 pr-1 py-3 w-10"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          type="checkbox"
          aria-label={`Select ${m.merchantName}`}
          checked={selected}
          onChange={() => onToggleSelect(m.id)}
          className="w-4 h-4 rounded accent-[#6D28D9] cursor-pointer align-middle"
        />
      </td>

      {/* Outlet */}
      <td className="pl-2 pr-2 py-3 min-w-[210px]">
        <div className="font-semibold text-[#1E1B4B] leading-snug">
          {m.merchantName}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[#4C476B]">
          <span className="font-mono text-[#4C1D95]">{m.outletId}</span>
          {m.merchantId && (
            <>
              <span>·</span>
              <span className="font-mono">{m.merchantId}</span>
            </>
          )}
          {m.picName && (
            <>
              <span>·</span>
              <span className="truncate max-w-[140px]">{m.picName}</span>
            </>
          )}
        </div>
      </td>

      {/* Alert & Countdown */}
      <td className="px-2 py-3 whitespace-nowrap">
        <div className="flex flex-col items-start gap-1">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${
              RENEWAL_BUCKET_STYLE[item.bucket]
            }`}
          >
            {RENEWAL_BUCKET_LABEL[item.bucket]}
          </span>
          <span className="text-[11px] text-[#4C476B] font-medium tabular-nums">
            {countdown}
          </span>
        </div>
      </td>

      {/* End / FU Date */}
      <td className="px-2 py-3 whitespace-nowrap">
        <div className="text-[12px] font-semibold text-[#1E1B4B] tabular-nums">
          {datePrimary}
        </div>
        <div className="text-[10px] text-[#4C476B] mt-0.5">
          {dateLabel}
          {item.bucket === 'SUSPEND_FU' && sub?.suspendNote
            ? ` · ${sub.suspendNote}`
            : ''}
        </div>
      </td>

      {/* Status & Sales */}
      <td className="px-2 py-3 whitespace-nowrap">
        <div className="flex flex-col items-start gap-1">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${getPosStatusBadgeStyle(posStatus)}`}
          >
            {posStatus}
          </span>
          <span className="text-[11px] text-[#4C476B]">
            {sub?.salesName || 'Unassigned'}
          </span>
        </div>
      </td>

      {/* MRR */}
      <td className="px-2 py-3 text-right whitespace-nowrap tabular-nums">
        <div className="font-semibold text-[#1E1B4B]">
          {formatIDR(sub?.mrr ?? 0)}
        </div>
        <div className="text-[10px] text-[#4C476B]">
          {sub?.durasi ? `${sub.durasi} mo` : '—'}
        </div>
      </td>

      {/* Actions */}
      <td
        className="pl-2 pr-4 py-3 text-right whitespace-nowrap"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="inline-flex items-center justify-end gap-1.5">
          {waUrl ? (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Send WhatsApp follow-up to ${m.merchantName}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shadow-sm transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </a>
          ) : (
            <span
              title="No valid 628... contact number on file"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100/80 text-slate-400 text-[11px] font-medium border border-slate-200/70"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>No WA</span>
            </span>
          )}

          {canEditBilling && (
            <button
              type="button"
              onClick={() => onQuickRenew(m)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-white text-[11px] font-semibold shadow-[0_4px_12px_rgba(109,40,217,0.2)] cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Renew</span>
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};
