import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Store,
  CreditCard,
  QrCode,
  Trash2,
  Save,
  Activity,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { parseGoogleMapsCoords, validateCoordinates } from '../utils/geo';
import {
  addMonthsToDate,
  computeSubscriptionSummary,
  formatContact62,
} from '../utils/formatters';
import {
  buildDefaultPeriodForm,
  getActiveReferenceValues,
} from '../utils/uiConstants';
import { SubscriptionPeriodModal } from './SubscriptionPeriodModal';
import { OnboardingTab } from './merchant-drawer/OnboardingTab';
import { BillingHistoryTab } from './merchant-drawer/BillingHistoryTab';
import { QrisMidsTab, type QrisMidFormState } from './merchant-drawer/QrisMidsTab';
import { ActivityTab } from './merchant-drawer/ActivityTab';
import type {
  AuditLogEntry,
  AuthUser,
  MasterReference,
  MerchantGroupOption,
  MerchantWithDetails,
  QrisMidRecord,
  ReferenceCategory,
  SiblingOutletSummary,
  SubscriptionRecord,
} from '../shared/types';

interface MerchantDrawerProps {
  open: boolean;
  merchant: MerchantWithDetails | null; // null = create mode
  user: AuthUser;
  references: MasterReference[];
  onClose: () => void;
  onSaved: (merchant: MerchantWithDetails, message: string) => void;
  onDeleted: (merchantId: string) => void;
  onSelectOutlet?: (merchantId: string) => void;
}

type TabKey = 'onboarding' | 'billing' | 'qris' | 'activity';

const DEFAULT_MID_FORM: QrisMidFormState = {
  pjpProvider: 'DANA',
  mid: '',
  nmid: '',
  qrisType: 'DYNAMIC',
  subDate: new Date().toISOString().slice(0, 10),
  qrisStatus: 'On-boarding',
  usageStatus: 'Not Yet',
  supportName: '',
  supportStatus: 'Hold',
  supportReason: '',
  isPrimary: false,
};

export const MerchantDrawer: React.FC<MerchantDrawerProps> = ({
  open,
  merchant,
  user,
  references,
  onClose,
  onSaved,
  onDeleted,
  onSelectOutlet,
}) => {
  const isCreate = !merchant;
  const drawerPresence = useAnimatedPresence(open, 220);
  const [activeTab, setActiveTab] = useState<TabKey>('onboarding');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dupWarnings, setDupWarnings] = useState<string[]>([]);

  // Tab 1: Merchant & Outlet fields (merchantId is non-unique parent; outletId is unique)
  const [merchantId, setMerchantId] = useState('');
  const [outletId, setOutletId] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [merchantGroups, setMerchantGroups] = useState<MerchantGroupOption[]>([]);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [siblings, setSiblings] = useState<SiblingOutletSummary[]>([]);
  const [siblingsLoading, setSiblingsLoading] = useState(false);
  const [typeOfBusiness, setTypeOfBusiness] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [mapsUrlPaste, setMapsUrlPaste] = useState('');
  const [geoParseMsg, setGeoParseMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [ktpStatus, setKtpStatus] = useState('Verified');
  const [picName, setPicName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [contact, setContact] = useState('');
  const [email, setEmail] = useState('');
  const [joinDate, setJoinDate] = useState('');
  const [lastLogin, setLastLogin] = useState('');

  // Tab 2: Billing fields (initial subscription defaults for create mode + fallback context)
  const [invDate, setInvDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [durasi, setDurasi] = useState(12);
  const [merchantOnboard, setMerchantOnboard] = useState(false);
  const [posStatus, setPosStatus] = useState<'Active' | 'Suspend' | 'Process' | 'Trial'>('Process');
  const [salesName, setSalesName] = useState('');
  const [leadSource, setLeadSource] = useState('');
  const [salesRevenue, setSalesRevenue] = useState(0);
  const [referralDevice, setReferralDevice] = useState(0);
  const [suspendFuDate, setSuspendFuDate] = useState('');
  const [merchantSuspendNote, setMerchantSuspendNote] = useState('');
  const [suspendNote, setSuspendNote] = useState('');

  // Tab 2: Subscription & Renewal History state
  const [history, setHistory] = useState<SubscriptionRecord[]>([]);
  const [periodFormOpen, setPeriodFormOpen] = useState(false);
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [periodForm, setPeriodForm] = useState(() =>
    buildDefaultPeriodForm(null, { transactionType: 'RENEWAL', forceActiveStatus: true }),
  );
  const [periodBusy, setPeriodBusy] = useState(false);
  const [periodError, setPeriodError] = useState('');
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);

  // Tab 3: Multi-MID state
  const [mids, setMids] = useState<QrisMidRecord[]>([]);
  const [midFormOpen, setMidFormOpen] = useState(false);
  const [editingMidId, setEditingMidId] = useState<string | null>(null);
  const [midForm, setMidForm] = useState<QrisMidFormState>(DEFAULT_MID_FORM);
  const [midError, setMidError] = useState('');
  const [midBusy, setMidBusy] = useState(false);
  const [confirmDeleteOutlet, setConfirmDeleteOutlet] = useState(false);

  // Tab 4: Per-merchant Activity timeline state
  const [activityLogs, setActivityLogs] = useState<AuditLogEntry[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null);

  const canEditMerchant = isCreate
    ? user.permissions.merchants.canCreate
    : user.permissions.merchants.canEdit;
  const canEditBilling = isCreate
    ? user.permissions.merchants.canCreate
    : user.permissions.billing.canEdit;
  const canCreateMid = user.permissions.qris_mid.canCreate;
  const canEditMid = user.permissions.qris_mid.canEdit;
  const canDeleteMid = user.permissions.qris_mid.canDelete;
  const canDeleteOutlet = user.permissions.merchants.canDelete;

  const refValues = (category: ReferenceCategory) =>
    getActiveReferenceValues(references, category);

  const syncCurrentSubFields = (sub: SubscriptionRecord | null | undefined) => {
    setInvDate(sub?.invDate || '');
    setEndDate(sub?.endDate || '');
    setDurasi(sub?.durasi ?? 12);
    setMerchantOnboard(Boolean(sub?.merchantOnboard));
    setPosStatus((sub?.posStatus as 'Active' | 'Suspend' | 'Process' | 'Trial') || 'Process');
    setSalesName(sub?.salesName || '');
    setLeadSource(sub?.leadSource || '');
    setSalesRevenue(sub?.salesRevenue ?? 0);
    setReferralDevice(sub?.referralDevice ?? 0);
    setSuspendFuDate(sub?.suspendFuDate || '');
    setMerchantSuspendNote(sub?.merchantSuspendNote || '');
    setSuspendNote(sub?.suspendNote || '');
  };

  useEffect(() => {
    if (!open) return;
    setError('');
    setMidError('');
    setPeriodError('');
    setDupWarnings([]);
    setMidFormOpen(false);
    setEditingMidId(null);
    setPeriodFormOpen(false);
    setEditingSubId(null);
    setConfirmDeleteSubId(null);
    setConfirmDeleteOutlet(false);
    setActivityLogs([]);
    setActivityError('');
    setExpandedActivityId(null);
    setGroupMenuOpen(false);
    setSiblings([]);
    setActiveTab('onboarding');

    if (merchant) {
      setMerchantId(merchant.merchantId || '');
      setOutletId(merchant.outletId);
      setMerchantName(merchant.merchantName);
      setTypeOfBusiness(merchant.typeOfBusiness);
      setProvince(merchant.province);
      setCity(merchant.city || '');
      setAddress(merchant.address || '');
      setLatitude(
        typeof merchant.latitude === 'number' && Number.isFinite(merchant.latitude)
          ? String(merchant.latitude)
          : '',
      );
      setLongitude(
        typeof merchant.longitude === 'number' && Number.isFinite(merchant.longitude)
          ? String(merchant.longitude)
          : '',
      );
      setMapsUrlPaste('');
      setGeoParseMsg(null);
      setKtpStatus(merchant.ktpStatus || 'Verified');
      setPicName(merchant.picName);
      setBirthDate(merchant.birthDate || '');
      setContact(merchant.contact);
      setEmail(merchant.email);
      setJoinDate(merchant.joinDate || '');
      setLastLogin(merchant.lastLogin || '');

      const subs = merchant.subscriptions?.length
        ? merchant.subscriptions
        : merchant.subscription
          ? [merchant.subscription]
          : [];
      setHistory(subs);
      syncCurrentSubFields(merchant.subscription ?? subs[0] ?? null);
      setMids(merchant.qrisMids);
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const nextYear = addMonthsToDate(today, 12);
      setMerchantId('');
      setOutletId('');
      setMerchantName('');
      setTypeOfBusiness(refValues('TYPE_OF_BUSINESS')[0] ?? '');
      setProvince(refValues('PROVINCE')[0] ?? '');
      setCity('');
      setAddress('');
      setLatitude('');
      setLongitude('');
      setMapsUrlPaste('');
      setGeoParseMsg(null);
      setKtpStatus('Verified');
      setPicName('');
      setBirthDate('');
      setContact('');
      setEmail('');
      setJoinDate(today);
      setLastLogin('');

      setHistory([]);
      setInvDate(today);
      setEndDate(nextYear);
      setDurasi(12);
      setMerchantOnboard(false);
      setPosStatus('Process');
      setSalesName(user.name);
      setLeadSource(refValues('LEAD_SOURCE')[0] ?? '');
      setSalesRevenue(0);
      setReferralDevice(0);
      setSuspendFuDate('');
      setMerchantSuspendNote('');
      setSuspendNote('');
      setMids([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, merchant?.id]);

  // Load existing parent Merchant IDs for autocomplete
  useEffect(() => {
    if (!open) return;
    let active = true;
    apiRequest<{ groups: MerchantGroupOption[] }>('/api/merchants/groups')
      .then((res) => {
        if (active) setMerchantGroups(res.groups);
      })
      .catch(() => {
        // Silent fail on autocomplete options
      });
    return () => {
      active = false;
    };
  }, [open, merchant?.id, merchant?.updatedAt]);

  // Load sibling outlets sharing the same parent Merchant ID
  useEffect(() => {
    if (!open || !merchant?.id || !merchant.merchantId?.trim()) {
      setSiblings([]);
      return;
    }
    let active = true;
    setSiblingsLoading(true);
    apiRequest<{ siblings: SiblingOutletSummary[] }>(`/api/merchants/${merchant.id}/siblings`)
      .then((res) => {
        if (active) setSiblings(res.siblings);
      })
      .catch(() => {
        if (active) setSiblings([]);
      })
      .finally(() => {
        if (active) setSiblingsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, merchant?.id, merchant?.merchantId, merchant?.updatedAt]);

  // Live duplicate check strictly on Outlet ID / Contact / Email (never merchantId!)
  useEffect(() => {
    if (!open || (!outletId && !contact && !email)) {
      setDupWarnings([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const qs = new URLSearchParams();
        if (merchant?.id) qs.set('excludeId', merchant.id);
        if (outletId.trim()) qs.set('outletId', outletId.trim());
        if (contact.trim()) qs.set('contact', contact.trim());
        if (email.trim()) qs.set('email', email.trim());
        const res = await apiRequest<{ warnings: string[] }>(
          `/api/merchants/check-duplicate?${qs.toString()}`,
        );
        setDupWarnings(res.warnings);
      } catch {
        // Silent fail on live check
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [open, outletId, contact, email, merchant?.id]);

  // Lazy-fetch per-merchant Activity timeline when tab is active
  useEffect(() => {
    if (!open || !merchant || activeTab !== 'activity') return;
    let active = true;
    const loadActivity = async () => {
      setActivityLoading(true);
      setActivityError('');
      try {
        const res = await apiRequest<{ logs: AuditLogEntry[] }>(
          `/api/merchants/${merchant.id}/activity`,
        );
        if (active) setActivityLogs(res.logs);
      } catch (err) {
        if (active) {
          setActivityError(
            err instanceof Error ? err.message : 'Unable to load activity history.',
          );
        }
      } finally {
        if (active) setActivityLoading(false);
      }
    };
    void loadActivity();
    return () => {
      active = false;
    };
  }, [open, merchant?.id, activeTab, history.length, mids.length, merchant?.updatedAt]);

  const historySummary = useMemo(() => computeSubscriptionSummary(history), [history]);
  const liveContact62 = useMemo(() => formatContact62(contact), [contact]);
  const coordValidation = useMemo(
    () => validateCoordinates(latitude, longitude),
    [latitude, longitude],
  );

  const handleMapsUrlChange = (value: string) => {
    setMapsUrlPaste(value);
    const trimmed = value.trim();
    if (!trimmed) {
      setGeoParseMsg(null);
      return;
    }
    const parsed = parseGoogleMapsCoords(trimmed);
    if (parsed) {
      setLatitude(String(parsed.lat));
      setLongitude(String(parsed.lng));
      setGeoParseMsg({
        tone: 'ok',
        text: `Auto-filled coordinates: ${parsed.lat}, ${parsed.lng}`,
      });
    } else {
      setGeoParseMsg({
        tone: 'err',
        text: 'No coordinates found. Try a Google Maps link with @lat,lng, ?q=lat,lng, or ll=lat,lng.',
      });
    }
  };

  if (!drawerPresence.mounted) return null;

  const handleSaveOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!outletId.trim() || !merchantName.trim()) {
      setError('Outlet ID and Merchant Name are required.');
      setActiveTab('onboarding');
      return;
    }
    const coords = validateCoordinates(latitude, longitude);
    if (!coords.valid) {
      setError(coords.error || 'Please check Latitude and Longitude values.');
      setActiveTab('onboarding');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        merchantId: merchantId.trim(),
        outletId: outletId.trim(),
        merchantName: merchantName.trim(),
        typeOfBusiness,
        province,
        city: city.trim() || null,
        address: address.trim() || null,
        latitude: coords.lat,
        longitude: coords.lng,
        ktpStatus,
        picName,
        birthDate: birthDate || null,
        contact,
        email,
        joinDate: joinDate || null,
        lastLogin: lastLogin || null,
      };
      // Only send initial subscription defaults when creating a new outlet;
      // existing outlets manage billing periods via the Billing & Renewal modal.
      if (!merchant) {
        payload.subscription = {
          invDate: invDate || null,
          endDate: endDate || null,
          durasi: Number(durasi) || 0,
          renewal: false,
          merchantOnboard,
          posStatus,
          salesName,
          leadSource,
          salesRevenue: Number(salesRevenue) || 0,
          referralDevice: Number(referralDevice) || 0,
          suspendFuDate: suspendFuDate || null,
          merchantSuspendNote,
          suspendNote,
        };
      }

      const res = merchant
        ? await apiRequest<{ merchant: MerchantWithDetails }>(`/api/merchants/${merchant.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiRequest<{ merchant: MerchantWithDetails }>('/api/merchants', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      const freshSubs = res.merchant.subscriptions?.length
        ? res.merchant.subscriptions
        : res.merchant.subscription
          ? [res.merchant.subscription]
          : [];
      setHistory(freshSubs);
      syncCurrentSubFields(res.merchant.subscription ?? freshSubs[0] ?? null);
      onSaved(res.merchant, merchant ? 'Merchant updated.' : 'New outlet created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save outlet.');
    } finally {
      setSaving(false);
    }
  };

  const openAddPeriodForm = () => {
    setPeriodError('');
    setEditingSubId(null);
    const latest = history[0] ?? historySummary.current;
    const defaultDuration = latest?.durasi && latest.durasi > 0 ? latest.durasi : durasi > 0 ? durasi : 12;
    const defaultInvDate =
      historySummary.suggestedInvDate || latest?.endDate || new Date().toISOString().slice(0, 10);
    setPeriodForm({
      ...buildDefaultPeriodForm(
        {
          durasi: defaultDuration,
          endDate: defaultInvDate,
          salesName: latest?.salesName || salesName || user.name,
          leadSource: latest?.leadSource || leadSource || refValues('LEAD_SOURCE')[0] || '',
          salesRevenue: latest?.salesRevenue && latest.salesRevenue > 0 ? latest.salesRevenue : 0,
        },
        { transactionType: 'RENEWAL', forceActiveStatus: true },
      ),
      referralDevice: 0,
    });
    setPeriodFormOpen(true);
  };

  const openEditPeriodForm = (item: SubscriptionRecord) => {
    setPeriodError('');
    setEditingSubId(item.id);
    setPeriodForm({
      transactionType: item.transactionType === 'RENEWAL' ? 'RENEWAL' : 'NEW_SUBSCRIPTION',
      invDate: item.invDate || '',
      endDate: item.endDate || '',
      durasi: item.durasi ?? 12,
      posStatus: (item.posStatus as 'Active' | 'Suspend' | 'Process' | 'Trial') || 'Active',
      salesName: item.salesName || '',
      leadSource: item.leadSource || '',
      salesRevenue: item.salesRevenue ?? 0,
      referralDevice: item.referralDevice ?? 0,
      merchantOnboard: Boolean(item.merchantOnboard),
      suspendFuDate: item.suspendFuDate || '',
      suspendNote: item.suspendNote || '',
      merchantSuspendNote: item.merchantSuspendNote || '',
      isCurrent: item.isCurrent,
    });
    setPeriodFormOpen(true);
  };

  const handleSavePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchant) return;
    setPeriodError('');
    if (!periodForm.invDate || !periodForm.endDate) {
      setPeriodError('Invoice Date and End Date are required.');
      return;
    }
    setPeriodBusy(true);
    try {
      const url = editingSubId
        ? `/api/merchants/${merchant.id}/subscriptions/${editingSubId}`
        : `/api/merchants/${merchant.id}/subscriptions`;
      const method = editingSubId ? 'PUT' : 'POST';
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(url, {
        method,
        body: JSON.stringify({
          ...periodForm,
          durasi: Number(periodForm.durasi) || 0,
          salesRevenue: Number(periodForm.salesRevenue) || 0,
          referralDevice: Number(periodForm.referralDevice) || 0,
          suspendFuDate: periodForm.suspendFuDate || null,
        }),
      });
      const updatedSubs = res.merchant.subscriptions ?? [];
      setHistory(updatedSubs);
      syncCurrentSubFields(res.merchant.subscription ?? updatedSubs[0] ?? null);
      setPeriodFormOpen(false);
      setEditingSubId(null);
      onSaved(
        res.merchant,
        editingSubId ? 'Subscription period updated.' : 'New subscription period recorded.',
      );
    } catch (err) {
      setPeriodError(err instanceof Error ? err.message : 'Unable to save subscription period.');
    } finally {
      setPeriodBusy(false);
    }
  };

  const handleDeletePeriod = async (subId: string) => {
    if (!merchant) return;
    setPeriodBusy(true);
    setPeriodError('');
    try {
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(
        `/api/merchants/${merchant.id}/subscriptions/${subId}`,
        { method: 'DELETE' },
      );
      const updatedSubs = res.merchant.subscriptions ?? [];
      setHistory(updatedSubs);
      syncCurrentSubFields(res.merchant.subscription ?? updatedSubs[0] ?? null);
      setConfirmDeleteSubId(null);
      onSaved(res.merchant, 'Subscription period removed.');
    } catch (err) {
      setPeriodError(err instanceof Error ? err.message : 'Unable to delete subscription period.');
    } finally {
      setPeriodBusy(false);
    }
  };

  const handleDeleteOutlet = async () => {
    if (!merchant) return;
    setSaving(true);
    try {
      await apiRequest(`/api/merchants/${merchant.id}`, { method: 'DELETE' });
      onDeleted(merchant.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete outlet.');
    } finally {
      setSaving(false);
    }
  };

  const openAddMidForm = () => {
    setMidError('');
    setEditingMidId(null);
    setMidForm({
      ...DEFAULT_MID_FORM,
      pjpProvider: refValues('PJP_PROVIDER')[0] ?? 'DANA',
      supportName: refValues('SUPPORT_NAME')[0] ?? '',
      isPrimary: mids.length === 0,
    });
    setMidFormOpen(true);
  };

  const openEditMidForm = (item: QrisMidRecord) => {
    setMidError('');
    setEditingMidId(item.id);
    setMidForm({
      pjpProvider: item.pjpProvider,
      mid: item.mid,
      nmid: item.nmid,
      qrisType: item.qrisType === 'STATIC' ? 'STATIC' : 'DYNAMIC',
      subDate: item.subDate || '',
      qrisStatus: (item.qrisStatus as QrisMidFormState['qrisStatus']) || 'On-boarding',
      usageStatus: (item.usageStatus as QrisMidFormState['usageStatus']) || 'Not Yet',
      supportName: item.supportName,
      supportStatus: (item.supportStatus as QrisMidFormState['supportStatus']) || 'Hold',
      supportReason: item.supportReason,
      isPrimary: item.isPrimary,
    });
    setMidFormOpen(true);
  };

  const handleSaveMid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchant) return;
    setMidError('');
    if (!midForm.mid.trim()) {
      setMidError('MID is required.');
      return;
    }
    setMidBusy(true);
    try {
      const url = editingMidId
        ? `/api/merchants/${merchant.id}/qris-mids/${editingMidId}`
        : `/api/merchants/${merchant.id}/qris-mids`;
      const method = editingMidId ? 'PUT' : 'POST';
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(url, {
        method,
        body: JSON.stringify(midForm),
      });
      setMids(res.merchant.qrisMids);
      setMidFormOpen(false);
      setEditingMidId(null);
      onSaved(res.merchant, editingMidId ? 'QRIS MID updated.' : 'QRIS MID added.');
    } catch (err) {
      setMidError(err instanceof Error ? err.message : 'Unable to save QRIS MID.');
    } finally {
      setMidBusy(false);
    }
  };

  const handleSetPrimary = async (item: QrisMidRecord) => {
    if (!merchant || item.isPrimary) return;
    setMidBusy(true);
    setMidError('');
    try {
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(
        `/api/merchants/${merchant.id}/qris-mids/${item.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({ isPrimary: true }),
        },
      );
      setMids(res.merchant.qrisMids);
      onSaved(res.merchant, `${item.pjpProvider} · ${item.mid} set as primary.`);
    } catch (err) {
      setMidError(err instanceof Error ? err.message : 'Failed to update primary MID.');
    } finally {
      setMidBusy(false);
    }
  };

  const handleDeleteMid = async (midId: string) => {
    if (!merchant) return;
    setMidBusy(true);
    setMidError('');
    try {
      const res = await apiRequest<{ merchant: MerchantWithDetails }>(
        `/api/merchants/${merchant.id}/qris-mids/${midId}`,
        { method: 'DELETE' },
      );
      setMids(res.merchant.qrisMids);
      onSaved(res.merchant, 'QRIS MID removed.');
    } catch (err) {
      setMidError(err instanceof Error ? err.message : 'Failed to delete QRIS MID.');
    } finally {
      setMidBusy(false);
    }
  };

  const tabs: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }>; visible: boolean }> = [
    { key: 'onboarding', label: 'Merchant', icon: Store, visible: true },
    { key: 'billing', label: 'Billing & Renewal', icon: CreditCard, visible: user.permissions.billing.canView || isCreate },
    { key: 'qris', label: 'QRIS Multi-MID', icon: QrCode, visible: user.permissions.qris_mid.canView },
    { key: 'activity', label: 'Activity', icon: Activity, visible: !isCreate && user.permissions.merchants.canView },
  ];

  return (
    <>
      {createPortal(
        <>
          <div
            className={`fixed inset-0 z-[9990] glass-drawer-backdrop ${
              drawerPresence.closing ? 'anim-backdrop-out' : 'anim-backdrop-in'
            }`}
            onClick={onClose}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isCreate ? 'Add New Outlet' : `Edit ${merchant.merchantName}`}
            className={`fixed top-0 right-0 bottom-0 z-[9999] h-screen h-[100dvh] w-full max-w-[600px] flex flex-col glass-drawer-surface ${
              drawerPresence.closing ? 'anim-drawer-out' : 'anim-drawer-in'
            }`}
          >
            {/* Transparent frosted Header */}
            <div className="shrink-0 px-6 py-4 bg-white/15 border-b border-purple-950/[0.07] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#6D28D9]/85 tracking-wide">
                  {isCreate
                    ? 'New Outlet Registration'
                    : merchant.merchantId
                      ? `Merchant · ${merchant.merchantId}  ·  Outlet · ${merchant.outletId}`
                      : `Outlet · ${merchant.outletId}`}
                </div>
                <h2 className="text-lg font-bold text-[#1E1B4B] truncate">
                  {isCreate ? 'Create Merchant Record' : merchant.merchantName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={onClose}
                className="p-2 rounded-xl text-purple-950/45 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Sleek Pill Tab Bar */}
            <div className="shrink-0 px-6 py-2.5 bg-white/15 border-b border-purple-950/[0.07]">
              <div
                className="inline-flex items-center gap-1 p-1 rounded-2xl bg-purple-950/[0.05] max-w-full overflow-x-auto"
                role="tablist"
              >
                {tabs.filter((t) => t.visible).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.key)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#6D28D9] to-[#8B5CF6] text-white shadow-sm'
                          : 'text-purple-950/60 hover:bg-white/40 hover:text-[#4C1D95]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                      {tab.key === 'billing' && !isCreate && history.length > 0 && (
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md ${
                            active ? 'bg-white/20 text-white' : 'bg-purple-950/[0.07] text-[#4C1D95]'
                          }`}
                        >
                          {history.length}
                        </span>
                      )}
                      {tab.key === 'qris' && !isCreate && (
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md ${
                            active ? 'bg-white/20 text-white' : 'bg-purple-950/[0.07] text-[#4C1D95]'
                          }`}
                        >
                          {mids.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5 space-y-4">
            {error && (
              <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
                {error}
              </div>
            )}

            {activeTab === 'onboarding' && (
              <OnboardingTab
                isCreate={isCreate}
                canEditMerchant={canEditMerchant}
                dupWarnings={dupWarnings}
                merchantId={merchantId}
                setMerchantId={setMerchantId}
                outletId={outletId}
                setOutletId={setOutletId}
                merchantName={merchantName}
                setMerchantName={setMerchantName}
                merchantGroups={merchantGroups}
                groupMenuOpen={groupMenuOpen}
                setGroupMenuOpen={setGroupMenuOpen}
                siblings={siblings}
                siblingsLoading={siblingsLoading}
                parentMerchantId={merchant?.merchantId || ''}
                onSelectOutlet={onSelectOutlet}
                typeOfBusiness={typeOfBusiness}
                setTypeOfBusiness={setTypeOfBusiness}
                typeOfBusinessOptions={refValues('TYPE_OF_BUSINESS')}
                province={province}
                setProvince={setProvince}
                provinceOptions={refValues('PROVINCE')}
                picName={picName}
                setPicName={setPicName}
                ktpStatus={ktpStatus}
                setKtpStatus={setKtpStatus}
                contact={contact}
                setContact={setContact}
                liveContact62={liveContact62}
                email={email}
                setEmail={setEmail}
                birthDate={birthDate}
                setBirthDate={setBirthDate}
                joinDate={joinDate}
                setJoinDate={setJoinDate}
                lastLogin={lastLogin}
                setLastLogin={setLastLogin}
                city={city}
                setCity={setCity}
                address={address}
                setAddress={setAddress}
                latitude={latitude}
                setLatitude={setLatitude}
                longitude={longitude}
                setLongitude={setLongitude}
                mapsUrlPaste={mapsUrlPaste}
                onMapsUrlChange={handleMapsUrlChange}
                geoParseMsg={geoParseMsg}
                coordValidation={coordValidation}
                onSubmit={handleSaveOutlet}
              />
            )}

            {activeTab === 'billing' && (
              <BillingHistoryTab
                isCreate={isCreate}
                canEditBilling={canEditBilling}
                history={history}
                historySummary={historySummary}
                periodBusy={periodBusy}
                periodError={periodError}
                periodFormOpen={periodFormOpen}
                confirmDeleteSubId={confirmDeleteSubId}
                setConfirmDeleteSubId={setConfirmDeleteSubId}
                onAddPeriod={openAddPeriodForm}
                onEditPeriod={openEditPeriodForm}
                onDeletePeriod={handleDeletePeriod}
              />
            )}

            {activeTab === 'qris' && (
              <QrisMidsTab
                isCreate={isCreate}
                mids={mids}
                midFormOpen={midFormOpen}
                setMidFormOpen={setMidFormOpen}
                editingMidId={editingMidId}
                midForm={midForm}
                setMidForm={setMidForm}
                midError={midError}
                midBusy={midBusy}
                canCreateMid={canCreateMid}
                canEditMid={canEditMid}
                canDeleteMid={canDeleteMid}
                pjpOptions={refValues('PJP_PROVIDER')}
                supportNameOptions={refValues('SUPPORT_NAME')}
                supportReasonOptions={refValues('SUPPORT_REASON')}
                onAddMid={openAddMidForm}
                onEditMid={openEditMidForm}
                onSaveMid={handleSaveMid}
                onSetPrimary={handleSetPrimary}
                onDeleteMid={handleDeleteMid}
              />
            )}

            {activeTab === 'activity' && !isCreate && (
              <ActivityTab
                outletId={merchant.outletId}
                logs={activityLogs}
                loading={activityLoading}
                error={activityError}
                expandedId={expandedActivityId}
                onToggleExpand={setExpandedActivityId}
              />
            )}
          </div>

          {/* Sticky transparent footer actions */}
          <div className="shrink-0 px-6 py-4 border-t border-purple-950/[0.07] bg-white/15 flex items-center justify-between gap-3">
            <div>
              {!isCreate && canDeleteOutlet && (
                confirmDeleteOutlet ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDeleteOutlet}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOutlet(false)}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-purple-950/60 hover:text-[#1E1B4B] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOutlet(true)}
                    className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Outlet</span>
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-purple-950/65 hover:bg-white/40 hover:text-[#4C1D95] cursor-pointer transition-colors"
              >
                Close
              </button>
              {(activeTab === 'onboarding' || (isCreate && activeTab === 'billing')) &&
                canEditMerchant && (
                  <button
                    type="submit"
                    form="merchant-main-form"
                    disabled={saving}
                    className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-xs font-semibold shadow-[0_6px_16px_rgba(109,40,217,0.25)] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : isCreate ? 'Create Outlet' : 'Save Changes'}</span>
                  </button>
                )}
            </div>
          </div>
          </div>
        </>,
        document.body,
      )}

      <SubscriptionPeriodModal
        open={periodFormOpen}
        mode={editingSubId ? 'edit' : 'create'}
        form={periodForm}
        setForm={setPeriodForm}
        busy={periodBusy}
        error={periodError}
        salesOptions={refValues('SALES_NAME')}
        leadSourceOptions={refValues('LEAD_SOURCE')}
        suspendNoteOptions={refValues('SUSPEND_NOTE')}
        onClose={() => {
          setPeriodFormOpen(false);
          setEditingSubId(null);
          setPeriodError('');
        }}
        onSubmit={handleSavePeriod}
      />
    </>
  );
};
