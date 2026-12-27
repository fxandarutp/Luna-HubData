import React from 'react';
import { MessageCircle, SlidersHorizontal, X } from 'lucide-react';
import { useAnimatedPresence } from '../../hooks/useAnimatedPresence';

interface RenewalsFloatingBarProps {
  selectedCount: number;
  readyCount: number;
  onOpenBatchQueue: () => void;
  onOpenTemplates: () => void;
  onClear: () => void;
}

export const RenewalsFloatingBar: React.FC<RenewalsFloatingBarProps> = ({
  selectedCount,
  readyCount,
  onOpenBatchQueue,
  onOpenTemplates,
  onClear,
}) => {
  const presence = useAnimatedPresence(selectedCount > 0, 200);
  if (!presence.mounted) return null;

  return (
    <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-3 pointer-events-none lg:pl-64">
      <div
        role="region"
        aria-label="Batch renewal actions"
        className={`pointer-events-auto max-w-full glass-panel-solid border border-[#6D28D9]/25 shadow-[0_18px_42px_rgba(76,29,149,0.22)] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 ${
          presence.closing ? 'anim-toast-out' : 'anim-toast-in'
        }`}
      >
        <div className="flex items-center gap-2 pr-1">
          <span className="inline-flex items-center justify-center min-w-[26px] h-6 px-2 rounded-lg bg-[#6D28D9] text-white text-xs font-bold tabular-nums">
            {selectedCount}
          </span>
          <div className="leading-tight">
            <div className="text-xs font-bold text-[#1E1B4B] whitespace-nowrap">
              Selected Outlet{selectedCount === 1 ? '' : 's'}
            </div>
            <div className="text-[10px] text-[#4C476B] tabular-nums whitespace-nowrap">
              {readyCount} WA ready
            </div>
          </div>
        </div>

        <div className="hidden sm:block h-6 w-px bg-[#6D28D9]/15" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenBatchQueue}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm cursor-pointer transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>Batch WhatsApp</span>
        </button>

        <button
          type="button"
          onClick={onOpenTemplates}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/90 hover:bg-[#EDE9FE] border border-[#6D28D9]/20 text-[#4C1D95] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Edit 30/60/90 Templates</span>
        </button>

        <button
          type="button"
          aria-label="Clear selection"
          onClick={onClear}
          className="p-1.5 rounded-xl text-[#4C476B] hover:bg-rose-50 hover:text-rose-600 cursor-pointer transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
