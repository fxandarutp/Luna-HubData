import React from 'react';
import {
  AlertTriangle,
  Building2,
  GitBranch,
  Link2,
  MapPin,
} from 'lucide-react';
import { getPosStatusBadgeStyle } from '../../utils/uiConstants';
import type {
  MerchantGroupOption,
  SiblingOutletSummary,
} from '../../shared/types';

export interface OnboardingTabProps {
  isCreate: boolean;
  canEditMerchant: boolean;
  dupWarnings: string[];
  merchantId: string;
  setMerchantId: (v: string) => void;
  outletId: string;
  setOutletId: (v: string) => void;
  merchantName: string;
  setMerchantName: (v: string) => void;
  merchantGroups: MerchantGroupOption[];
  groupMenuOpen: boolean;
  setGroupMenuOpen: (v: boolean) => void;
  siblings: SiblingOutletSummary[];
  siblingsLoading: boolean;
  parentMerchantId: string;
  onSelectOutlet?: (merchantId: string) => void;
  typeOfBusiness: string;
  setTypeOfBusiness: (v: string) => void;
  typeOfBusinessOptions: string[];
  province: string;
  setProvince: (v: string) => void;
  provinceOptions: string[];
  picName: string;
  setPicName: (v: string) => void;
  ktpStatus: string;
  setKtpStatus: (v: string) => void;
  contact: string;
  setContact: (v: string) => void;
  liveContact62: string;
  email: string;
  setEmail: (v: string) => void;
  birthDate: string;
  setBirthDate: (v: string) => void;
  joinDate: string;
  setJoinDate: (v: string) => void;
  lastLogin: string;
  setLastLogin: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  address: string;
  setAddress: (v: string) => void;
  latitude: string;
  setLatitude: (v: string) => void;
  longitude: string;
  setLongitude: (v: string) => void;
  mapsUrlPaste: string;
  onMapsUrlChange: (v: string) => void;
  geoParseMsg: { tone: 'ok' | 'err'; text: string } | null;
  coordValidation: { valid: boolean; error?: string };
  onSubmit: (e: React.FormEvent) => void;
}

export const OnboardingTab: React.FC<OnboardingTabProps> = ({
  isCreate,
  canEditMerchant,
  dupWarnings,
  merchantId,
  setMerchantId,
  outletId,
  setOutletId,
  merchantName,
  setMerchantName,
  merchantGroups,
  groupMenuOpen,
  setGroupMenuOpen,
  siblings,
  siblingsLoading,
  parentMerchantId,
  onSelectOutlet,
  typeOfBusiness,
  setTypeOfBusiness,
  typeOfBusinessOptions,
  province,
  setProvince,
  provinceOptions,
  picName,
  setPicName,
  ktpStatus,
  setKtpStatus,
  contact,
  setContact,
  liveContact62,
  email,
  setEmail,
  birthDate,
  setBirthDate,
  joinDate,
  setJoinDate,
  lastLogin,
  setLastLogin,
  city,
  setCity,
  address,
  setAddress,
  latitude,
  setLatitude,
  longitude,
  setLongitude,
  mapsUrlPaste,
  onMapsUrlChange,
  geoParseMsg,
  coordValidation,
  onSubmit,
}) => {
  return (
    <>
      {dupWarnings.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Potential duplicate detected
          </div>
          {dupWarnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
      )}

      <form id="merchant-main-form" onSubmit={onSubmit} className="space-y-4 anim-panel-enter">
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="relative">
              <label htmlFor="m-merchant-id" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Merchant ID <span className="font-normal text-[#4C476B]">(Parent / Brand)</span>
              </label>
              <input
                id="m-merchant-id"
                type="text"
                autoComplete="off"
                disabled={!canEditMerchant}
                value={merchantId}
                onFocus={() => setGroupMenuOpen(true)}
                onBlur={() => setTimeout(() => setGroupMenuOpen(false), 160)}
                onChange={(e) => {
                  setMerchantId(e.target.value);
                  setGroupMenuOpen(true);
                }}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm font-mono disabled:opacity-60"
                placeholder="MRC-001 (non-unique)"
              />
              {groupMenuOpen && canEditMerchant && merchantGroups.length > 0 && (() => {
                const q = merchantId.trim().toLowerCase();
                const filteredGroups = merchantGroups
                  .filter(
                    (g) =>
                      !q ||
                      g.merchantId.toLowerCase().includes(q) ||
                      g.merchantName.toLowerCase().includes(q),
                  )
                  .slice(0, 8);
                if (!filteredGroups.length) return null;
                return (
                  <div
                    role="listbox"
                    aria-label="Existing Merchant IDs"
                    className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl bg-white/95 border border-purple-950/[0.1] shadow-[0_12px_28px_rgba(76,29,149,0.14)] overflow-hidden max-h-52 overflow-y-auto anim-dropdown-in"
                  >
                    <div className="px-3 py-1.5 text-[10px] font-semibold text-[#4C476B] border-b border-purple-900/10">
                      Existing Merchants (click to attach branch)
                    </div>
                    {filteredGroups.map((g) => (
                      <button
                        key={g.merchantId}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setMerchantId(g.merchantId);
                          if (!merchantName.trim()) setMerchantName(g.merchantName);
                          setGroupMenuOpen(false);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-[#EDE9FE]/70 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-[#4C1D95]">
                            {g.merchantId}
                          </div>
                          <div className="text-[11px] text-[#4C476B] truncate">
                            {g.merchantName}
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold text-[#6D28D9] bg-[#EDE9FE] px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                          {g.outletCount} {g.outletCount === 1 ? 'outlet' : 'outlets'}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>
            <div>
              <label htmlFor="m-outlet" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Outlet ID * <span className="font-normal text-[#4C476B]">(Unique)</span>
              </label>
              <input
                id="m-outlet"
                type="text"
                required
                disabled={!canEditMerchant}
                value={outletId}
                onChange={(e) => setOutletId(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm font-mono disabled:opacity-60"
                placeholder="LP-JKT-021"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="m-name" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Merchant Name *
              </label>
              <input
                id="m-name"
                type="text"
                required
                disabled={!canEditMerchant}
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                placeholder="Kopi Pagi Menteng"
              />
            </div>
            <div>
              <label htmlFor="m-biz" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Type of Business
              </label>
              <select
                id="m-biz"
                disabled={!canEditMerchant}
                value={typeOfBusiness}
                onChange={(e) => setTypeOfBusiness(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Select type...</option>
                {typeOfBusinessOptions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="m-prov" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Province
              </label>
              <select
                id="m-prov"
                disabled={!canEditMerchant}
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">Select province...</option>
                {provinceOptions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="m-pic" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                PIC / Owner Name
              </label>
              <input
                id="m-pic"
                type="text"
                disabled={!canEditMerchant}
                value={picName}
                onChange={(e) => setPicName(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                placeholder="Full name"
              />
            </div>
            <div>
              <label htmlFor="m-ktp" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                KTP Status
              </label>
              <select
                id="m-ktp"
                disabled={!canEditMerchant}
                value={ktpStatus}
                onChange={(e) => setKtpStatus(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="Verified">Verified</option>
                <option value="Pending">Pending</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label htmlFor="m-contact" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Contact (WhatsApp / HP)
              </label>
              <input
                id="m-contact"
                type="text"
                disabled={!canEditMerchant}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm font-mono disabled:opacity-60"
                placeholder="0812xxxxxxxx"
              />
              {liveContact62 && (
                <div className="text-[11px] text-[#6D28D9] mt-1 font-mono">
                  Auto-formatted: {liveContact62}
                </div>
              )}
            </div>
            <div>
              <label htmlFor="m-email" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Email Address
              </label>
              <input
                id="m-email"
                type="email"
                disabled={!canEditMerchant}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                placeholder="owner@outlet.id"
              />
            </div>
            <div>
              <label htmlFor="m-birth" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Birth Date
              </label>
              <input
                id="m-birth"
                type="date"
                disabled={!canEditMerchant}
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="m-join" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Join Date
              </label>
              <input
                id="m-join"
                type="date"
                disabled={!canEditMerchant}
                value={joinDate}
                onChange={(e) => setJoinDate(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="m-lastlogin" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                Last Login
              </label>
              <input
                id="m-lastlogin"
                type="date"
                disabled={!canEditMerchant}
                value={lastLogin}
                onChange={(e) => setLastLogin(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>
          </div>

          {/* Location & Coordinates (Optional, zero-API client-side Maps URL parser) */}
          <div className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#4C1D95]">
                <MapPin className="w-3.5 h-3.5 text-[#6D28D9]/75" />
                <span>Location &amp; Coordinates</span>
              </div>
              <span className="text-[10px] font-medium text-[#4C476B]">Optional · Used for regional heatmap</span>
            </div>

            <div>
              <label
                htmlFor="m-maps-url"
                className="flex items-center gap-1.5 text-[11px] font-medium text-purple-950/60 mb-1"
              >
                <Link2 className="w-3 h-3 text-purple-950/40" />
                <span>Paste Google Maps URL to auto-fill coordinates</span>
              </label>
              <input
                id="m-maps-url"
                type="text"
                disabled={!canEditMerchant}
                value={mapsUrlPaste}
                onChange={(e) => onMapsUrlChange(e.target.value)}
                className="glass-drawer-input w-full rounded-xl px-3 py-2 text-xs disabled:opacity-60"
                placeholder="https://www.google.com/maps/place/.../@-6.208763,106.845599,17z"
              />
              {geoParseMsg && (
                <div
                  className={`text-[11px] mt-1 font-medium ${
                    geoParseMsg.tone === 'ok' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {geoParseMsg.text}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="m-city" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                  City
                </label>
                <input
                  id="m-city"
                  type="text"
                  disabled={!canEditMerchant}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                  placeholder="Jakarta Selatan"
                />
              </div>
              <div>
                <label htmlFor="m-address" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                  Address
                </label>
                <input
                  id="m-address"
                  type="text"
                  disabled={!canEditMerchant}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-60"
                  placeholder="Jl. Kemang Raya No. 12"
                />
              </div>
              <div>
                <label htmlFor="m-lat" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                  Latitude <span className="font-normal text-[#4C476B]">(-90 to 90)</span>
                </label>
                <input
                  id="m-lat"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  disabled={!canEditMerchant}
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm font-mono tabular-nums disabled:opacity-60"
                  placeholder="-6.260712"
                />
              </div>
              <div>
                <label htmlFor="m-lng" className="block text-[11px] font-medium text-purple-950/60 mb-1">
                  Longitude <span className="font-normal text-[#4C476B]">(-180 to 180)</span>
                </label>
                <input
                  id="m-lng"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  disabled={!canEditMerchant}
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  className="glass-drawer-input w-full rounded-xl px-3 py-2 text-sm font-mono tabular-nums disabled:opacity-60"
                  placeholder="106.814123"
                />
              </div>
            </div>
            {!coordValidation.valid && (
              <div role="alert" className="text-[11px] font-medium text-rose-700">
                {coordValidation.error}
              </div>
            )}
          </div>

          {/* Other Outlets under this Merchant ID */}
          {!isCreate && parentMerchantId && (siblingsLoading || siblings.length > 0) && (
            <div className="rounded-2xl bg-purple-950/[0.03] border border-purple-900/[0.06] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#4C1D95]">
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Other Outlets under {parentMerchantId}</span>
                </div>
                {!siblingsLoading && (
                  <span className="font-mono text-[10px] font-semibold bg-white/40 text-[#6D28D9] px-2 py-0.5 rounded-md tabular-nums">
                    {siblings.length + 1} total branches
                  </span>
                )}
              </div>
              {siblingsLoading ? (
                <div className="text-[11px] text-[#4C476B]">Loading related outlets...</div>
              ) : (
                <div className="space-y-1.5">
                  {siblings.map((sib) => (
                    <button
                      key={sib.id}
                      type="button"
                      onClick={() => onSelectOutlet?.(sib.id)}
                      className="w-full rounded-xl bg-white/35 hover:bg-white/55 border border-purple-900/[0.07] px-3 py-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Building2 className="w-3.5 h-3.5 text-[#6D28D9] shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#4C1D95]">
                              {sib.outletId}
                            </span>
                            <span className="text-xs font-medium text-[#1E1B4B] truncate">
                              {sib.merchantName}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#4C476B] truncate">
                            {sib.province || 'No province'}
                            {sib.primaryMid ? ` · ${sib.primaryPjp}: ${sib.primaryMid}` : ''}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded border shrink-0 ${getPosStatusBadgeStyle(sib.posStatus)}`}
                      >
                        {sib.posStatus}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </form>
    </>
  );
};
