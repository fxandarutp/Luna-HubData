import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { HeatLayer } from 'leaflet.heat';
import { Map as MapIcon, BarChart3, MapPin } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatIDR } from '../utils/formatters';
import type { DashboardData, RegionalMapPoint } from '../shared/types';

type HeatmapMode = 'heatmap' | 'province';

type RegionalMapData = DashboardData['regionalMap'];

interface RegionalHeatmapCardProps {
  baseFilters: Record<string, string>;
  pjpOptions: string[];
  initialData?: RegionalMapData;
}

const INDONESIA_CENTER: [number, number] = [-2.5, 118.0];
const INDONESIA_ZOOM = 5;

const STATUS_DOT_COLOR: Record<string, string> = {
  Active: '#6D28D9',
  Process: '#F59E0B',
  Trial: '#A855F7',
  Suspend: '#E11D48',
};

const QUICK_POS_OPTIONS = ['ALL', 'Active', 'Suspend', 'Trial', 'Process'];

function buildPopupElement(point: RegionalMapPoint): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'min-w-[200px] space-y-1.5 text-xs';

  const title = document.createElement('div');
  title.className = 'font-bold text-[#1E1B4B] text-[13px] leading-snug';
  title.textContent = point.merchantName;
  wrap.appendChild(title);

  const idsRow = document.createElement('div');
  idsRow.className = 'font-mono text-[11px] text-[#4C1D95] space-y-0.5';

  if (point.merchantId) {
    const mLine = document.createElement('div');
    mLine.textContent = `Merchant ID: ${point.merchantId}`;
    idsRow.appendChild(mLine);
  }
  const oLine = document.createElement('div');
  oLine.textContent = `Outlet ID: ${point.outletId}`;
  idsRow.appendChild(oLine);
  wrap.appendChild(idsRow);

  const meta = document.createElement('div');
  meta.className = 'pt-1.5 mt-1 border-t border-purple-100 space-y-1 text-[11px] text-[#4C476B]';

  const addMetaRow = (label: string, value: string, emphasize?: boolean) => {
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between gap-3';
    const lEl = document.createElement('span');
    lEl.className = 'text-[#4C476B]';
    lEl.textContent = label;
    const vEl = document.createElement('span');
    vEl.className = emphasize
      ? 'font-semibold text-[#1E1B4B] text-right'
      : 'font-medium text-[#1E1B4B] font-mono text-right';
    vEl.textContent = value;
    row.appendChild(lEl);
    row.appendChild(vEl);
    meta.appendChild(row);
  };

  addMetaRow('POS Status', point.posStatus || '—', true);
  const pjpSummary =
    point.primaryPjp || point.primaryMid
      ? `${point.primaryPjp || 'PJP'} / ${point.primaryMid || '—'}`
      : 'No MID';
  addMetaRow('Primary PJP / MID', pjpSummary);

  if (point.city || point.province) {
    addMetaRow('Location', [point.city, point.province].filter(Boolean).join(', '), true);
  }

  wrap.appendChild(meta);
  return wrap;
}

export const RegionalHeatmapCard: React.FC<RegionalHeatmapCardProps> = ({
  baseFilters,
  pjpOptions,
  initialData,
}) => {
  const [mode, setMode] = useState<HeatmapMode>('heatmap');
  const [posQuick, setPosQuick] = useState<string>('ALL');
  const [pjpQuick, setPjpQuick] = useState<string>('ALL');
  const [regional, setRegional] = useState<RegionalMapData | null>(initialData ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const heatLayerRef = useRef<L.Layer | null>(null);
  const markerGroupRef = useRef<L.LayerGroup | null>(null);

  const combinedPjpOptions = useMemo(() => {
    const base = ['DANA', 'NETZME', 'OTHER'];
    const seen = new Set(base);
    for (const opt of pjpOptions) {
      const clean = opt.trim().toUpperCase();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        base.push(opt.trim());
      }
    }
    return ['ALL', ...base];
  }, [pjpOptions]);

  const baseKey = JSON.stringify(baseFilters);

  const fetchRegional = useCallback(async () => {
    const qs = new URLSearchParams();
    Object.entries(baseFilters).forEach(([k, v]) => {
      if (v && v !== 'ALL') qs.set(k, v);
    });
    if (posQuick !== 'ALL') {
      qs.set('posStatus', posQuick);
    } else if (!baseFilters.posStatus || baseFilters.posStatus === 'ALL') {
      qs.delete('posStatus');
    }
    if (pjpQuick !== 'ALL') {
      qs.set('pjpProvider', pjpQuick);
    } else if (!baseFilters.pjpProvider || baseFilters.pjpProvider === 'ALL') {
      qs.delete('pjpProvider');
    }

    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<RegionalMapData>(`/api/dashboard/regional?${qs.toString()}`);
      setRegional(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load regional coverage data.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseKey, posQuick, pjpQuick]);

  useEffect(() => {
    // Use initial dashboard payload when quick filters are untouched
    if (posQuick === 'ALL' && pjpQuick === 'ALL' && initialData) {
      setRegional(initialData);
      return;
    }
    void fetchRegional();
  }, [initialData, posQuick, pjpQuick, fetchRegional]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: INDONESIA_CENTER,
      zoom: INDONESIA_ZOOM,
      minZoom: 3,
      maxZoom: 18,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'grayscale-[65%] brightness-[1.05] contrast-[0.93]',
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    const markerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    markerGroupRef.current = markerGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      heatLayerRef.current = null;
      markerGroupRef.current = null;
    };
  }, []);

  // Re-sync heat layer & clickable circle markers whenever data changes
  useEffect(() => {
    const map = mapRef.current;
    const markerGroup = markerGroupRef.current;
    if (!map || !markerGroup) return;

    if (heatLayerRef.current) {
      map.removeLayer(heatLayerRef.current);
      heatLayerRef.current = null;
    }
    markerGroup.clearLayers();

    const points = regional?.points ?? [];
    if (points.length === 0) {
      map.setView(INDONESIA_CENTER, INDONESIA_ZOOM);
      return;
    }

    const heatPoints: Array<[number, number, number]> = points.map((p) => {
      const weight = p.posStatus === 'Active' ? 1.0 : p.posStatus === 'Trial' ? 0.7 : 0.55;
      return [p.latitude, p.longitude, weight];
    });

    const heatLayer = new HeatLayer(heatPoints, {
      radius: 34,
      blur: 24,
      maxZoom: 10,
      max: 1.0,
      minOpacity: 0.42,
      gradient: {
        0.2: '#EDE9FE',
        0.45: '#A855F7',
        0.75: '#6D28D9',
        1.0: '#EC4899',
      },
    }) as unknown as L.Layer;
    heatLayer.addTo(map);
    heatLayerRef.current = heatLayer;

    for (const p of points) {
      const dotColor = STATUS_DOT_COLOR[p.posStatus] ?? '#6D28D9';
      const marker = L.circleMarker([p.latitude, p.longitude], {
        radius: 6,
        color: '#FFFFFF',
        weight: 1.75,
        fillColor: dotColor,
        fillOpacity: 0.92,
      });
      marker.bindPopup(buildPopupElement(p), { maxWidth: 280 });
      marker.addTo(markerGroup);
    }

    if (points.length === 1) {
      map.setView([points[0].latitude, points[0].longitude], 10);
    } else {
      const bounds = L.latLngBounds(points.map((p) => [p.latitude, p.longitude] as [number, number]));
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 10 });
      }
    }
  }, [regional]);

  // Ensure Leaflet calculates dimensions properly when toggling back from Province View
  useEffect(() => {
    if (mode !== 'heatmap' || !mapRef.current) return;
    const timer = window.setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [mode]);

  const mappedCount = regional?.mappedCount ?? 0;
  const totalOutlets = regional?.totalOutlets ?? 0;
  const unmappedCount = regional?.unmappedCount ?? 0;
  const provinces = regional?.provinces ?? [];
  const maxOutletCount = Math.max(1, ...provinces.map((p) => p.outletCount));

  return (
    <section className="glass-panel rounded-[24px] p-5 space-y-4">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-[#1E1B4B]">Merchant Regional Heatmap</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8FF]/55 border border-purple-900/10 text-[#4C1D95] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
              <MapPin className="w-3 h-3 text-[#6D28D9]" />
              Mapped: {mappedCount} / {totalOutlets} outlets ({unmappedCount} without GPS)
            </span>
          </div>
          <p className="text-xs text-[#4C476B] mt-0.5">
            Open-source Indonesia coverage map powered by Leaflet &amp; OpenStreetMap (no API key required)
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0">
          {/* Quick filter: POS Status */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="hm-pos-filter" className="text-[11px] font-semibold text-[#4C476B]">
              POS
            </label>
            <select
              id="hm-pos-filter"
              value={posQuick}
              onChange={(e) => setPosQuick(e.target.value)}
              className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium"
            >
              {QUICK_POS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 'ALL' ? 'All Statuses' : opt}
                </option>
              ))}
            </select>
          </div>

          {/* Quick filter: PJP Provider */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="hm-pjp-filter" className="text-[11px] font-semibold text-[#4C476B]">
              PJP
            </label>
            <select
              id="hm-pjp-filter"
              value={pjpQuick}
              onChange={(e) => setPjpQuick(e.target.value)}
              className="glass-input rounded-xl px-2.5 py-1.5 text-xs font-medium"
            >
              {combinedPjpOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 'ALL' ? 'All PJP' : opt}
                </option>
              ))}
            </select>
          </div>

          {/* View toggle */}
          <div
            role="group"
            aria-label="Regional view mode"
            className="inline-flex rounded-xl bg-[#FAF8FF]/55 p-0.5 border border-purple-900/10"
          >
            <button
              type="button"
              onClick={() => setMode('heatmap')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-semibold cursor-pointer whitespace-nowrap transition-all duration-200 ${
                mode === 'heatmap'
                  ? 'glass-nav-active text-white'
                  : 'text-[#4C1D95] hover:bg-[#FAF8FF]/75'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Heatmap Points</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('province')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-semibold cursor-pointer whitespace-nowrap transition-all duration-200 ${
                mode === 'province'
                  ? 'glass-nav-active text-white'
                  : 'text-[#4C1D95] hover:bg-[#FAF8FF]/75'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Province View</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700 anim-dropdown-in">
          {error}
        </div>
      )}

      {/* Heatmap Points container (kept mounted so Leaflet state stays instant on toggle) */}
      <div className={mode === 'heatmap' ? 'space-y-2.5 anim-panel-enter' : 'hidden'}>
        <div className="relative h-[400px] w-full rounded-2xl overflow-hidden border border-[#6D28D9]/15 bg-[#F4F2FA]">
          <div ref={mapContainerRef} className="h-full w-full z-0" />
          {!loading && mappedCount === 0 && (
            <div className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center p-4 anim-panel-enter">
              <div className="pointer-events-auto max-w-md rounded-2xl bg-white/95 border border-purple-950/[0.1] shadow-[0_12px_32px_rgba(76,29,149,0.12)] px-5 py-4 text-center space-y-1.5">
                <div className="text-sm font-bold text-[#1E1B4B]">No GPS coordinates in this view yet</div>
                <p className="text-xs text-[#4C476B]">
                  Add Latitude &amp; Longitude or paste a Google Maps URL inside a merchant&apos;s Details drawer, or switch to Province View to see all {totalOutlets} outlets.
                </p>
                <button
                  type="button"
                  onClick={() => setMode('province')}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] text-white px-3 py-1.5 text-xs font-semibold hover:bg-[#5B21B6] cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Open Province View</span>
                </button>
              </div>
            </div>
          )}
          {loading && (
            <div className="absolute top-3 right-3 z-[460] rounded-full bg-white/95 border border-purple-950/[0.1] px-3 py-1 text-[11px] font-semibold text-[#4C1D95] shadow-sm">
              Refreshing...
            </div>
          )}
        </div>

        {/* Compact legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#4C476B] px-1">
          <div className="flex flex-wrap items-center gap-3">
            {Object.entries(STATUS_DOT_COLOR).map(([label, color]) => (
              <span key={label} className="inline-flex items-center gap-1.5 font-medium text-[#1E1B4B]">
                <span className="w-2.5 h-2.5 rounded-full border border-white shadow-sm" style={{ backgroundColor: color }} />
                {label}
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span>Low density</span>
            <span
              className="h-2 w-24 rounded-full"
              style={{
                background: 'linear-gradient(90deg, #EDE9FE 0%, #A855F7 45%, #6D28D9 75%, #EC4899 100%)',
              }}
            />
            <span>High density</span>
          </div>
        </div>
      </div>

      {/* Province View: Horizontal ranking chart/grid */}
      {mode === 'province' && (
        <div className="space-y-2 anim-panel-enter">
          {loading ? (
            <div className="space-y-2.5 py-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-xl glass-shimmer" />
              ))}
            </div>
          ) : provinces.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-[#4C476B]">
              No outlets match the selected filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
              {provinces.map((entry, idx) => {
                const widthPct = Math.max(4, Math.round((entry.outletCount / maxOutletCount) * 100));
                const sharePct = totalOutlets > 0 ? Math.round((entry.outletCount / totalOutlets) * 100) : 0;
                return (
                  <div
                    key={entry.province}
                    className="rounded-xl bg-[#FAF8FF]/55 border border-purple-900/10 p-3.5 space-y-2 hover:bg-[#FAF8FF]/75 hover:border-purple-950/[0.12] hover:shadow-[0_6px_18px_rgba(76,29,149,0.08)] hover:-translate-y-0.5 transition-all duration-300"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono font-bold text-[#6D28D9] tabular-nums">
                            #{idx + 1}
                          </span>
                          <span className="text-sm font-bold text-[#1E1B4B] truncate">
                            {entry.province}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#4C476B] tabular-nums mt-0.5">
                          {entry.mappedCount} of {entry.outletCount} mapped with GPS
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold text-[#4C1D95] tabular-nums">
                          {entry.outletCount} {entry.outletCount === 1 ? 'outlet' : 'outlets'}
                          <span className="text-[11px] font-medium text-[#4C476B] ml-1">({sharePct}%)</span>
                        </div>
                        <div className="text-[11px] font-semibold text-[#6D28D9] tabular-nums">
                          MRR {formatIDR(entry.activeMrr)}
                        </div>
                      </div>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-purple-950/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full anim-bar-grow transition-all duration-300"
                        style={{
                          width: `${widthPct}%`,
                          background: 'linear-gradient(90deg, #A855F7 0%, #6D28D9 70%, #EC4899 100%)',
                        }}
                      />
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
