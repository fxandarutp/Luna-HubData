import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  MERCHANT_TABLE_COLUMNS,
  TOTAL_COLUMN_COUNT,
  getAllOptionalColumns,
  getDefaultOptionalColumns,
  getTotalVisibleColumnCount,
  isDefaultColumnSelection,
  type MerchantOptionalColumnKey,
} from '../../utils/merchantColumns';

interface ColumnVisibilityDropdownProps {
  visibleColumns: readonly MerchantOptionalColumnKey[];
  onToggle: (key: MerchantOptionalColumnKey) => void;
  onReset: () => void;
  onShowAll: () => void;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
}

export const ColumnVisibilityDropdown: React.FC<ColumnVisibilityDropdownProps> = ({
  visibleColumns,
  onToggle,
  onReset,
  onShowAll,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const visibleSet = new Set<MerchantOptionalColumnKey>(visibleColumns);
  const totalShown = getTotalVisibleColumnCount(visibleColumns);
  const isDefault = isDefaultColumnSelection(visibleColumns);
  const allShown = visibleColumns.length === getAllOptionalColumns().length;

  const coreCols = MERCHANT_TABLE_COLUMNS.filter((c) => c.group === 'core');
  const standardCols = MERCHANT_TABLE_COLUMNS.filter((c) => c.group === 'standard');
  const additionalCols = MERCHANT_TABLE_COLUMNS.filter((c) => c.group === 'additional');

  const updateCoords = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverWidth = Math.min(280, window.innerWidth - 24);
    const alignedLeft = rect.right - popoverWidth;
    const clampedLeft = Math.max(12, Math.min(alignedLeft, window.innerWidth - popoverWidth - 12));
    const maxBottom = window.innerHeight - 16;
    const estimatedTop = rect.bottom + 8;
    setCoords({
      top: Math.min(estimatedTop, Math.max(12, maxBottom - 260)),
      left: clampedLeft,
      width: popoverWidth,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleScrollOrResize = () => updateCoords();

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  const renderToggleRow = (col: (typeof MERCHANT_TABLE_COLUMNS)[number]) => {
    const key = col.key as MerchantOptionalColumnKey;
    const checked = visibleSet.has(key);
    return (
      <button
        key={col.key}
        type="button"
        role="menuitemcheckbox"
        aria-checked={checked}
        onClick={() => onToggle(key)}
        className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
          checked
            ? 'bg-purple-500/[0.08] text-[#1E1B4B] font-medium hover:bg-purple-500/[0.13]'
            : 'text-[#4C476B] hover:bg-purple-500/[0.06] hover:text-[#1E1B4B]'
        }`}
      >
        <span className="truncate">{col.label}</span>
        <span
          className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
            checked
              ? 'bg-[#6D28D9] border-[#6D28D9] text-white'
              : 'bg-[#FAF8FF]/65 border-purple-900/20'
          }`}
        >
          {checked && <Check className="w-3 h-3 stroke-[2.75]" />}
        </span>
      </button>
    );
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Toggle table columns"
        title="Customize visible columns"
        onClick={() => setOpen((prev) => !prev)}
        className={`h-9 inline-flex items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium border cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
          open || !isDefault
            ? 'bg-[#7C3AED]/12 border-[#7C3AED]/25 text-[#5B21B6]'
            : 'glass-filter-pill text-[#2E1065]/85'
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 opacity-70" />
        <span>Columns</span>
        <span className="text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded-md bg-purple-900/[0.07] text-[#4C1D95]/85">
          {totalShown}/{TOTAL_COLUMN_COUNT}
        </span>
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            aria-label="Visible columns"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="z-[10010] rounded-[22px] glass-panel-solid overflow-hidden flex flex-col max-h-[min(500px,calc(100dvh-28px))] anim-dropdown-in"
          >
            <div className="shrink-0 px-3.5 pt-3 pb-2.5 border-b border-purple-900/10 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1E1B4B]">Visible Columns</span>
              <span className="text-[10px] font-semibold text-[#4C476B] tabular-nums">
                {totalShown} of {TOTAL_COLUMN_COUNT} shown
              </span>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-3">
              <div>
                <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#4C476B]">
                  Standard
                </div>
                <div className="space-y-0.5">{standardCols.map(renderToggleRow)}</div>
              </div>

              <div className="pt-2 border-t border-purple-900/10">
                <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#4C476B]">
                  Additional Data
                </div>
                <div className="space-y-0.5">{additionalCols.map(renderToggleRow)}</div>
              </div>

              <div className="pt-2 border-t border-purple-900/10">
                <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#4C476B]">
                  Always Shown
                </div>
                <div className="px-2 flex flex-wrap gap-1.5">
                  {coreCols.map((col) => (
                    <span
                      key={col.key}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-900/[0.06] text-[10px] font-medium text-[#4C476B]"
                    >
                      <Lock className="w-2.5 h-2.5 opacity-70" />
                      {col.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="shrink-0 px-3 py-2.5 border-t border-purple-900/10 bg-[#F5F0FF]/55 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={isDefault}
                onClick={onReset}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4C476B] hover:text-[#4C1D95] px-2 py-1 rounded-lg hover:bg-purple-500/[0.08] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                title={`Reset to default (${getDefaultOptionalColumns().length + coreCols.length} columns)`}
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={allShown}
                  onClick={onShowAll}
                  className="text-[11px] font-semibold text-[#4C1D95] hover:bg-purple-500/[0.08] px-2 py-1 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Show All
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-[11px] font-semibold px-2.5 py-1 cursor-pointer transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
