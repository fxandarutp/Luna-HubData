import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, Check, ChevronDown } from 'lucide-react';
import {
  DATE_RANGE_PRESETS,
  detectDateRangePreset,
  formatDateRangeDisplay,
  getPresetDateRange,
  type DateRangePreset,
} from '../../utils/formatters';

interface DateRangePickerProps {
  dateFrom: string;
  dateTo: string;
  onChange: (next: { dateFrom: string; dateTo: string }) => void;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  dateFrom,
  dateTo,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeMode = detectDateRangePreset(dateFrom, dateTo);
  const display = formatDateRangeDisplay(dateFrom, dateTo);

  const updateCoords = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverWidth = Math.min(340, window.innerWidth - 24);
    const clampedLeft = Math.max(12, Math.min(rect.left, window.innerWidth - popoverWidth - 12));
    setCoords({
      top: rect.bottom + 8,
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

  const handleSelectPreset = (preset: DateRangePreset) => {
    onChange(getPresetDateRange(preset));
    setOpen(false);
  };

  const handleClear = () => {
    onChange({ dateFrom: '', dateTo: '' });
  };

  return (
    <div className="col-span-2 sm:col-span-2 xl:col-span-1 min-w-0">
      <label
        htmlFor="flt-date-range"
        className="glass-filter-label"
      >
        Date Range
      </label>
      <button
        id="flt-date-range"
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="glass-filter-control w-full rounded-xl px-2.5 py-[3.5px] text-left flex items-center gap-2 cursor-pointer transition-colors min-w-0"
      >
        <Calendar className="w-3.5 h-3.5 text-[#6D28D9]/70 shrink-0" />
        <span className="flex-1 min-w-0 leading-[1.15]">
          <span className="block text-[13px] font-medium text-[#2E1065]/90 truncate">
            {display.title}
          </span>
          <span className="block text-[10px] font-normal text-purple-950/50 tabular-nums truncate">
            {display.subtitle}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-purple-950/40 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#6D28D9]/75' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Select date range"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="z-[10010] rounded-[24px] glass-panel-solid p-3.5 anim-dropdown-in"
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4C476B] px-1 mb-2">
              Quick Filter
            </div>
            <div className="grid grid-cols-1 gap-1">
              {DATE_RANGE_PRESETS.map((preset) => {
                const isSelected = activeMode === preset.key;
                const range = getPresetDateRange(preset.key);
                const rangeSubtitle = formatDateRangeDisplay(range.dateFrom, range.dateTo).subtitle;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handleSelectPreset(preset.key)}
                    className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer border ${
                      isSelected
                        ? 'bg-[#EDE9FE] text-[#4C1D95] border-[#6D28D9]/25 font-semibold'
                        : 'bg-transparent text-[#1E1B4B] border-transparent hover:bg-[#F5F3FF]'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{preset.label}</span>
                      <span className="block text-[10px] font-normal text-[#4C476B] tabular-nums">
                        {rangeSubtitle}
                      </span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-[#6D28D9] shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="my-3 border-t border-purple-900/10" />

            <div className="text-[10px] font-bold uppercase tracking-wider text-[#4C476B] px-1 mb-2">
              Custom Range
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="flt-from"
                  className="block text-[10px] font-semibold text-[#4C476B] mb-1"
                >
                  From
                </label>
                <input
                  id="flt-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => onChange({ dateFrom: e.target.value, dateTo })}
                  className="glass-input w-full rounded-lg px-2 py-1.5 text-[11px]"
                />
              </div>
              <div>
                <label
                  htmlFor="flt-to"
                  className="block text-[10px] font-semibold text-[#4C476B] mb-1"
                >
                  To
                </label>
                <input
                  id="flt-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => onChange({ dateFrom, dateTo: e.target.value })}
                  className="glass-input w-full rounded-lg px-2 py-1.5 text-[11px]"
                />
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-purple-900/10 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleClear}
                className="text-[11px] font-semibold text-[#4C476B] hover:text-[#4C1D95] px-2 py-1 rounded-lg hover:bg-[#F5F3FF] cursor-pointer transition-colors"
              >
                All Time
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg bg-[#6D28D9] text-white text-[11px] font-semibold px-3 py-1.5 hover:bg-[#5B21B6] cursor-pointer transition-colors"
              >
                Done
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
