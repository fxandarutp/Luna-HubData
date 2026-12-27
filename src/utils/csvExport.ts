import { escapeCsvCell, formatSubscriptionLabel } from './formatters.ts';
import type {
  BrandOverviewItem,
  MerchantWithDetails,
  QrisQueueItem,
  RenewalQueueItem,
} from '../shared/types.ts';

/**
 * Serializes tabular headers and rows into RFC 4180 CSV with UTF-8 BOM and formula-injection escaping.
 */
export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Generates a clean dated CSV filename (YYYY-MM-DD in local time).
 */
export function buildExportFilename(prefix: string, referenceDate: Date = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const d = String(referenceDate.getDate()).padStart(2, '0');
  const safePrefix = prefix.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${safePrefix}-${y}-${m}-${d}.csv`;
}

/**
 * Builds CSV export for the filtered Master Data Outlets list.
 */
export function buildMerchantsCsv(items: MerchantWithDetails[]): string {
  const headers = [
    'Merchant ID',
    'Outlet ID',
    'Merchant Name',
    'Business Type',
    'Province',
    'City',
    'PIC Name',
    'Contact (628)',
    'Email',
    'POS Status',
    'Latest Period',
    'Invoice Date',
    'End Date',
    'Lifetime (Mo)',
    'Total Net Sales',
    'MRR',
    'Sales Name',
    'Lead Source',
    'Primary PJP',
    'Primary MID',
    'Total MIDs',
    'KTP Status',
    'Join Date',
    'Last Login',
  ];

  const rows = items.map((m) => {
    const sub = m.subscription;
    return [
      m.merchantId || '',
      m.outletId,
      m.merchantName,
      m.typeOfBusiness,
      m.province,
      m.city ?? '',
      m.picName,
      m.contact62 || m.contact,
      m.email,
      sub?.posStatus ?? '',
      sub ? formatSubscriptionLabel(sub.transactionType, sub.periodSequence) : '',
      sub?.invDate ?? '',
      sub?.endDate ?? '',
      m.totalLifetime || sub?.lifetime || 0,
      m.totalNetSales || sub?.netSales || 0,
      sub?.mrr ?? 0,
      sub?.salesName ?? '',
      sub?.leadSource ?? '',
      m.primaryPjp,
      m.primaryMid,
      m.qrisMids.length,
      m.ktpStatus,
      m.joinDate ?? '',
      m.lastLogin ?? '',
    ];
  });

  return buildCsv(headers, rows);
}

/**
 * Builds CSV export for the filtered Master Data Brands overview list.
 */
export function buildBrandsCsv(items: BrandOverviewItem[]): string {
  const headers = [
    'Merchant ID',
    'Brand Name',
    'Outlets',
    'Active',
    'Process',
    'Trial',
    'Suspend',
    'Active MRR',
    'Total Net Sales',
    'Max Lifetime (Mo)',
    'Total MIDs',
    'Provinces',
    'PJP Providers',
  ];

  const rows = items.map((b) => [
    b.isUnlinked ? '' : b.merchantId,
    b.brandName,
    b.outletCount,
    b.activeOutlets,
    b.processOutlets,
    b.trialOutlets,
    b.suspendOutlets,
    b.activeMrr,
    b.totalNetSales,
    b.maxLifetime,
    b.totalMids,
    b.provinces.join('; '),
    b.pjpProviders.join('; '),
  ]);

  return buildCsv(headers, rows);
}

/**
 * Builds CSV export for the filtered Renewals & Alerts list.
 */
export function buildRenewalsCsv(
  items: RenewalQueueItem[],
  whatsappUrlResolver?: (item: RenewalQueueItem) => string | null,
): string {
  const headers = [
    'Alert Bucket',
    'Merchant ID',
    'Outlet ID',
    'Merchant Name',
    'POS Status',
    'PIC Name',
    'Contact (628)',
    'Sales Name',
    'Province',
    'End Date',
    'Days to End',
    'Suspend FU Date',
    'Days to FU',
    'MRR',
    'Suspend Note',
    'WhatsApp Link',
  ];

  const rows = items.map((item) => {
    const m = item.merchant;
    const sub = m.subscription;
    const waUrl = whatsappUrlResolver ? whatsappUrlResolver(item) : item.whatsappUrl;
    return [
      item.bucket,
      m.merchantId || '',
      m.outletId,
      m.merchantName,
      sub?.posStatus ?? '',
      m.picName,
      m.contact62 || m.contact,
      sub?.salesName ?? '',
      m.province,
      sub?.endDate ?? '',
      item.daysToEnd ?? '',
      sub?.suspendFuDate ?? '',
      item.daysToSuspendFu ?? '',
      sub?.mrr ?? 0,
      sub?.suspendNote ?? '',
      waUrl ?? '',
    ];
  });

  return buildCsv(headers, rows);
}

/**
 * Builds CSV export for the filtered QRIS & DGP Onboarding Queue.
 */
export function buildQrisQueueCsv(items: QrisQueueItem[]): string {
  const headers = [
    'Outlet ID',
    'Merchant ID',
    'Merchant Name',
    'Province',
    'POS Status',
    'PJP Provider',
    'MID',
    'NMID',
    'QRIS Type',
    'QRIS Status',
    'Usage Status',
    'Sub Date',
    'Age (Days)',
    'SLA Bucket',
    'DGP Support',
    'Support Status',
    'Support Reason',
    'PIC Name',
    'Contact (628)',
  ];

  const rows = items.map((item) => [
    item.outletId,
    item.merchantId || '',
    item.merchantName,
    item.province,
    item.posStatus,
    item.mid.pjpProvider,
    item.mid.mid,
    item.mid.nmid,
    item.mid.qrisType,
    item.mid.qrisStatus,
    item.mid.usageStatus,
    item.mid.subDate ?? '',
    item.ageDays ?? '',
    item.slaBucket,
    item.mid.supportName,
    item.mid.supportStatus,
    item.mid.supportReason,
    item.picName,
    item.contact62,
  ]);

  return buildCsv(headers, rows);
}

/**
 * Triggers a browser download for a generated CSV string without using popups.
 */
export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
