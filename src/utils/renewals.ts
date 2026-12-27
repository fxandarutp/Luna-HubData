import { formatContact62 } from './formatters.ts';
import type { MerchantWithDetails, RenewalAlertBucket } from '../shared/types.ts';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseDateOnlyUtc(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ts = Date.UTC(year, month - 1, day);
  return Number.isFinite(ts) ? ts : null;
}

export function getTodayDateOnly(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes calendar-day difference (target - today).
 * Returns negative numbers for past dates and null when missing/invalid.
 */
export function computeDaysUntil(
  dateStr: string | null | undefined,
  todayStr: string = getTodayDateOnly(),
): number | null {
  const targetTs = parseDateOnlyUtc(dateStr);
  const todayTs = parseDateOnlyUtc(todayStr);
  if (targetTs === null || todayTs === null) return null;
  return Math.round((targetTs - todayTs) / MS_PER_DAY);
}

export interface RenewalClassification {
  bucket: RenewalAlertBucket;
  daysToEnd: number | null;
  daysToSuspendFu: number | null;
  isOverdueFu: boolean;
  urgencyRank: number;
}

/**
 * Classifies an outlet into its primary Renewal & Suspend follow-up bucket:
 * - SUSPEND_FU: suspended outlets needing follow-up
 * - OVERDUE: active/trial/process outlets whose endDate has already passed
 * - DUE_30 / DUE_60 / DUE_90: upcoming renewals within 30, 60, or 90 days
 * - HEALTHY: more than 90 days left or no endDate set
 */
export function classifyRenewalAlert(
  merchant: Pick<MerchantWithDetails, 'subscription'>,
  todayStr: string = getTodayDateOnly(),
): RenewalClassification {
  const sub = merchant.subscription;
  const status = sub?.posStatus ?? 'Process';
  const daysToEnd = computeDaysUntil(sub?.endDate ?? null, todayStr);
  const daysToSuspendFu = computeDaysUntil(sub?.suspendFuDate ?? null, todayStr);
  const isOverdueFu = status === 'Suspend' && daysToSuspendFu !== null && daysToSuspendFu <= 0;

  if (status === 'Suspend') {
    return {
      bucket: 'SUSPEND_FU',
      daysToEnd,
      daysToSuspendFu,
      isOverdueFu,
      urgencyRank: isOverdueFu ? 1 : 2,
    };
  }

  if (daysToEnd !== null) {
    if (daysToEnd < 0) {
      return {
        bucket: 'OVERDUE',
        daysToEnd,
        daysToSuspendFu,
        isOverdueFu: false,
        urgencyRank: 0,
      };
    }
    if (daysToEnd <= 30) {
      return {
        bucket: 'DUE_30',
        daysToEnd,
        daysToSuspendFu,
        isOverdueFu: false,
        urgencyRank: 3,
      };
    }
    if (daysToEnd <= 60) {
      return {
        bucket: 'DUE_60',
        daysToEnd,
        daysToSuspendFu,
        isOverdueFu: false,
        urgencyRank: 4,
      };
    }
    if (daysToEnd <= 90) {
      return {
        bucket: 'DUE_90',
        daysToEnd,
        daysToSuspendFu,
        isOverdueFu: false,
        urgencyRank: 5,
      };
    }
  }

  return {
    bucket: 'HEALTHY',
    daysToEnd,
    daysToSuspendFu,
    isOverdueFu: false,
    urgencyRank: 6,
  };
}

export function formatAlertCountdown(
  bucket: RenewalAlertBucket,
  daysToEnd: number | null,
  daysToSuspendFu: number | null,
): string {
  if (bucket === 'SUSPEND_FU') {
    if (daysToSuspendFu === null) return 'Follow-up needed';
    if (daysToSuspendFu === 0) return 'FU due today';
    if (daysToSuspendFu < 0) return `FU overdue ${Math.abs(daysToSuspendFu)}d`;
    return `FU in ${daysToSuspendFu}d`;
  }
  if (daysToEnd === null) return 'No end date';
  if (daysToEnd < 0) return `Overdue ${Math.abs(daysToEnd)}d`;
  if (daysToEnd === 0) return 'Expires today';
  return `In ${daysToEnd}d`;
}

export type ReminderTemplateKey =
  | 'DUE_30'
  | 'DUE_60'
  | 'DUE_90'
  | 'OVERDUE'
  | 'SUSPEND_FU';

export type ReminderTemplates = Record<ReminderTemplateKey, string>;

export const REMINDER_TEMPLATE_META: Record<
  ReminderTemplateKey,
  { label: string; shortLabel: string; description: string }
> = {
  DUE_30: {
    label: '30-Day Warning',
    shortLabel: '30d',
    description: 'Urgent reminder for outlets expiring within 30 days.',
  },
  DUE_60: {
    label: '60-Day Warning',
    shortLabel: '60d',
    description: 'Planning reminder for outlets expiring in 31–60 days.',
  },
  DUE_90: {
    label: '90-Day Warning',
    shortLabel: '90d',
    description: 'Early check-in for outlets expiring in 61–90 days.',
  },
  OVERDUE: {
    label: 'Overdue Notice',
    shortLabel: 'Overdue',
    description: 'Follow-up for subscriptions whose end date has passed.',
  },
  SUSPEND_FU: {
    label: 'Suspend Follow-Up',
    shortLabel: 'Suspend',
    description: 'Check-in for suspended outlets requiring reactivation.',
  },
};

export const REMINDER_TEMPLATE_ORDER: ReminderTemplateKey[] = [
  'DUE_30',
  'DUE_60',
  'DUE_90',
  'OVERDUE',
  'SUSPEND_FU',
];

export const REMINDER_TEMPLATE_PLACEHOLDERS: Array<{
  token: string;
  label: string;
}> = [
  { token: '{pic_name}', label: 'PIC Name' },
  { token: '{merchant_name}', label: 'Merchant' },
  { token: '{outlet_id}', label: 'Outlet ID' },
  { token: '{end_date}', label: 'End Date' },
  { token: '{days_left}', label: 'Days Left' },
  { token: '{suspend_note}', label: 'Suspend Note' },
];

export const DEFAULT_REMINDER_TEMPLATES: ReminderTemplates = {
  DUE_30:
    'Halo {pic_name}, pengingat penting: masa aktif langganan LUNAPOS untuk outlet {merchant_name} ({outlet_id}) akan berakhir dalam {days_left} hari (pada {end_date}). Yuk perpanjang lebih awal agar kasir dan laporan tetap berjalan tanpa jeda. Balas pesan ini untuk kami bantu prosesnya ya!',
  DUE_60:
    'Halo {pic_name}, menginformasikan bahwa masa aktif langganan LUNAPOS untuk outlet {merchant_name} ({outlet_id}) akan berakhir dalam {days_left} hari pada {end_date}. Silakan hubungi kami kapan saja jika ingin menyiapkan perpanjangan atau penyesuaian paket. Terima kasih!',
  DUE_90:
    'Halo {pic_name}, salam hangat dari tim LUNAPOS! Sekadar info awal bahwa langganan outlet {merchant_name} ({outlet_id}) akan jatuh tempo pada {end_date} ({days_left} hari lagi). Jika ada kebutuhan fitur, tambahan outlet, atau pertanyaan seputar perpanjangan, tim kami siap membantu.',
  OVERDUE:
    'Halo {pic_name}, mengingatkan bahwa masa aktif langganan LUNAPOS untuk outlet {merchant_name} ({outlet_id}) telah berakhir pada {end_date}. Yuk segera lakukan perpanjangan agar layanan kasir & operasional tetap berjalan lancar. Ada yang bisa kami bantu untuk proses perpanjangannya?',
  SUSPEND_FU:
    'Halo {pic_name}, kami dari tim LUNAPOS ingin melakukan follow-up terkait status outlet {merchant_name} ({outlet_id}) yang saat ini dalam status Suspend{suspend_note}. Apakah ada kendala yang bisa kami bantu agar outlet dapat aktif kembali? Terima kasih.',
};

export const REMINDER_TEMPLATES_STORAGE_KEY = 'lunahd_wa_reminder_templates_v1';

export function resolveTemplateKey(bucket: RenewalAlertBucket): ReminderTemplateKey {
  if (bucket === 'DUE_30' || bucket === 'DUE_60' || bucket === 'DUE_90' || bucket === 'OVERDUE' || bucket === 'SUSPEND_FU') {
    return bucket;
  }
  return 'DUE_90';
}

export interface ReminderRenderContext {
  picName?: string | null;
  merchantName: string;
  outletId: string;
  endDate?: string | null;
  daysToEnd?: number | null;
  daysToSuspendFu?: number | null;
  suspendNote?: string | null;
}

export function renderReminderMessage(
  template: string,
  ctx: ReminderRenderContext,
): string {
  const picName = (ctx.picName || '').trim() || 'Kak';
  const endDate = (ctx.endDate || '').trim() || '-';
  const rawDays = ctx.daysToEnd ?? ctx.daysToSuspendFu;
  const daysLeft =
    rawDays === null || rawDays === undefined ? '-' : String(Math.max(0, rawDays));
  const cleanNote = (ctx.suspendNote || '').trim();
  const suspendNote = cleanNote ? ` (catatan: ${cleanNote})` : '';

  return template
    .replaceAll('{pic_name}', picName)
    .replaceAll('{merchant_name}', ctx.merchantName.trim())
    .replaceAll('{outlet_id}', ctx.outletId.trim())
    .replaceAll('{end_date}', endDate)
    .replaceAll('{days_left}', daysLeft)
    .replaceAll('{suspend_note}', suspendNote)
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function buildWhatsAppUrlFromMessage(
  phone: string | null | undefined,
  message: string,
): string | null {
  const digits = formatContact62(phone || '');
  if (!digits || digits.length < 10) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function loadReminderTemplates(): ReminderTemplates {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_REMINDER_TEMPLATES };
    }
    const raw = window.localStorage.getItem(REMINDER_TEMPLATES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_REMINDER_TEMPLATES };
    const parsed = JSON.parse(raw) as Partial<Record<ReminderTemplateKey, unknown>>;
    const result: ReminderTemplates = { ...DEFAULT_REMINDER_TEMPLATES };
    for (const key of REMINDER_TEMPLATE_ORDER) {
      const value = parsed?.[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return { ...DEFAULT_REMINDER_TEMPLATES };
  }
}

export function saveReminderTemplates(templates: ReminderTemplates): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(REMINDER_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage quota or privacy-mode failures
  }
}

/**
 * Builds a ready-to-send WhatsApp deep link using normalized 628... number.
 * Returns null if no valid Indonesian mobile number is present.
 */
export function buildWhatsAppFollowUpUrl(
  merchant: {
    contact62?: string | null;
    contact?: string | null;
    merchantName: string;
    outletId: string;
    picName?: string | null;
    endDate?: string | null;
    suspendNote?: string | null;
    daysToEnd?: number | null;
    daysToSuspendFu?: number | null;
  },
  bucket: RenewalAlertBucket,
  customTemplates?: Partial<ReminderTemplates>,
): string | null {
  const key = resolveTemplateKey(bucket);
  const template = customTemplates?.[key]?.trim() || DEFAULT_REMINDER_TEMPLATES[key];
  const message = renderReminderMessage(template, {
    picName: merchant.picName,
    merchantName: merchant.merchantName,
    outletId: merchant.outletId,
    endDate: merchant.endDate,
    daysToEnd: merchant.daysToEnd,
    daysToSuspendFu: merchant.daysToSuspendFu,
    suspendNote: merchant.suspendNote,
  });
  return buildWhatsAppUrlFromMessage(merchant.contact62 || merchant.contact || '', message);
}

/**
 * Generates compact page number items with ellipsis for pagination controls.
 * Always includes page 1, the last page, and a +/-1 window around currentPage.
 */
export function buildPaginationItems(
  currentPage: number,
  totalPages: number,
): Array<number | 'ellipsis'> {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const safeCurrent = Math.min(safeTotal, Math.max(1, Math.floor(currentPage)));

  if (safeTotal <= 7) {
    return Array.from({ length: safeTotal }, (_, i) => i + 1);
  }

  const items: Array<number | 'ellipsis'> = [1];
  const windowStart = Math.max(2, safeCurrent - 1);
  const windowEnd = Math.min(safeTotal - 1, safeCurrent + 1);

  if (windowStart > 2) {
    items.push('ellipsis');
  }
  for (let p = windowStart; p <= windowEnd; p += 1) {
    items.push(p);
  }
  if (windowEnd < safeTotal - 1) {
    items.push('ellipsis');
  }

  items.push(safeTotal);
  return items;
}

