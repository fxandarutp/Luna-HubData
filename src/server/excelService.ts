import ExcelJS from 'exceljs';
import type {
  AuditLogEntry,
  MasterReference,
  MerchantWithDetails,
  QrisMidRecord,
  ReferenceCategory,
} from '../shared/types.ts';
import { formatAuditFieldLabel, formatAuditValue } from '../utils/audit.ts';
import {
  calculateBilling,
  calculateLifetimeMonths,
  cleanExcelValue,
  escapeCsvCell,
  normalizeHeaderKey,
  parseBoolSafe,
  parseDateSafe,
  parseNumberSafe,
  summarizeMids,
} from '../utils/formatters.ts';
import {
  cleanIdString,
  formatExcelPhone,
  groupAndSequenceOutletRows,
  normalizePosStatus,
  normalizeQrisDraft,
  normalizeTransactionType,
  parseOptionalCoord,
  type GroupedOutletImport,
  type ImportRowError,
  type NormalizedPosStatus,
  type NormalizedTransactionType,
  type ParsedSubscriptionRow,
} from '../utils/excelImportRules.ts';

export async function buildBackupWorkbook(
  merchantsList: MerchantWithDetails[],
  allMids: QrisMidRecord[],
  references: MasterReference[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LUNAHD (HubData) — PT Luna Aplikasi Indonesia';
  wb.created = new Date();

  const headerStyle: Partial<ExcelJS.Style> = {
    font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6D28D9' } },
    alignment: { vertical: 'middle', horizontal: 'left' },
    border: {
      bottom: { style: 'thin', color: { argb: 'FF4C1D95' } },
    },
  };

  // Sheet 1: All Data (1 row per merchant, NO Lark Name, adds Primary PJP, Primary MID, All MIDs Summary)
  const allDataSheet = wb.addWorksheet('All Data', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const allDataCols = [
    { header: 'Merchant ID', key: 'merchantId', width: 16 },
    { header: 'Outlet ID', key: 'outletId', width: 16 },
    { header: 'Merchant Name', key: 'merchantName', width: 28 },
    { header: 'Type of Business', key: 'typeOfBusiness', width: 24 },
    { header: 'Province', key: 'province', width: 18 },
    { header: 'City', key: 'city', width: 18 },
    { header: 'Address', key: 'address', width: 32 },
    { header: 'Latitude', key: 'latitude', width: 14 },
    { header: 'Longitude', key: 'longitude', width: 14 },
    { header: 'KTP Status', key: 'ktpStatus', width: 14 },
    { header: 'PIC Name', key: 'picName', width: 20 },
    { header: 'Birth Date', key: 'birthDate', width: 14 },
    { header: 'Contact', key: 'contact', width: 18 },
    { header: 'Contact 62', key: 'contact62', width: 18 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Join Date', key: 'joinDate', width: 14 },
    { header: 'Last Login', key: 'lastLogin', width: 14 },
    { header: 'Inv Date', key: 'invDate', width: 14 },
    { header: 'End Date', key: 'endDate', width: 14 },
    { header: 'Lifetime (mo)', key: 'lifetime', width: 14 },
    { header: 'Durasi (mo)', key: 'durasi', width: 13 },
    { header: 'Renewal', key: 'renewal', width: 11 },
    { header: 'Merchant Onboard', key: 'merchantOnboard', width: 17 },
    { header: 'POS Status', key: 'posStatus', width: 13 },
    { header: 'Sales Name', key: 'salesName', width: 20 },
    { header: 'Lead Source', key: 'leadSource', width: 18 },
    { header: 'Sales Revenue', key: 'salesRevenue', width: 16 },
    { header: 'Referral/Device', key: 'referralDevice', width: 16 },
    { header: 'Net Sales', key: 'netSales', width: 16 },
    { header: 'MRR', key: 'mrr', width: 15 },
    { header: 'Suspend FU Date', key: 'suspendFuDate', width: 15 },
    { header: 'Merchant Suspend Note', key: 'merchantSuspendNote', width: 28 },
    { header: 'Suspend Note', key: 'suspendNote', width: 22 },
    { header: 'Primary PJP', key: 'primaryPjp', width: 14 },
    { header: 'Primary MID', key: 'primaryMid', width: 22 },
    { header: 'All MIDs Summary', key: 'allMidsSummary', width: 44 },
  ];
  allDataSheet.columns = allDataCols;
  allDataSheet.getRow(1).eachCell((cell) => {
    Object.assign(cell, headerStyle);
  });
  allDataSheet.getRow(1).height = 24;

  for (const m of merchantsList) {
    const sub = m.subscription;
    const summary = summarizeMids(m.qrisMids);
    const row = allDataSheet.addRow({
      merchantId: m.merchantId || '',
      outletId: m.outletId,
      merchantName: m.merchantName,
      typeOfBusiness: m.typeOfBusiness,
      province: m.province,
      city: m.city ?? '',
      address: m.address ?? '',
      latitude: m.latitude ?? '',
      longitude: m.longitude ?? '',
      ktpStatus: m.ktpStatus,
      picName: m.picName,
      birthDate: m.birthDate ?? '',
      contact: m.contact,
      contact62: m.contact62,
      email: m.email,
      joinDate: m.joinDate ?? '',
      lastLogin: m.lastLogin ?? '',
      invDate: sub?.invDate ?? '',
      endDate: sub?.endDate ?? '',
      lifetime: m.totalLifetime || sub?.lifetime || 0,
      durasi: sub?.durasi ?? 0,
      renewal: sub?.renewal ? 'Yes' : 'No',
      merchantOnboard: sub?.merchantOnboard ? 'Yes' : 'No',
      posStatus: sub?.posStatus ?? '',
      salesName: sub?.salesName ?? '',
      leadSource: sub?.leadSource ?? '',
      salesRevenue: sub?.salesRevenue ?? 0,
      referralDevice: sub?.referralDevice ?? 0,
      netSales: sub?.netSales ?? 0,
      mrr: sub?.mrr ?? 0,
      suspendFuDate: sub?.suspendFuDate ?? '',
      merchantSuspendNote: sub?.merchantSuspendNote ?? '',
      suspendNote: sub?.suspendNote ?? '',
      primaryPjp: summary.primaryPjp,
      primaryMid: summary.primaryMid,
      allMidsSummary: summary.allSummary,
    });
    ['salesRevenue', 'referralDevice', 'netSales', 'mrr'].forEach((k) => {
      row.getCell(k).numFmt = '#,##0';
    });
  }

  // Sheet 2: QRIS MIDs
  const midsSheet = wb.addWorksheet('QRIS MIDs', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  midsSheet.columns = [
    { header: 'Merchant ID', key: 'merchantId', width: 16 },
    { header: 'Outlet ID', key: 'outletId', width: 16 },
    { header: 'PJP Provider', key: 'pjpProvider', width: 14 },
    { header: 'MID', key: 'mid', width: 24 },
    { header: 'NMID', key: 'nmid', width: 22 },
    { header: 'QRIS Type', key: 'qrisType', width: 13 },
    { header: 'Sub Date', key: 'subDate', width: 14 },
    { header: 'QRIS Status', key: 'qrisStatus', width: 15 },
    { header: 'Usage Status', key: 'usageStatus', width: 15 },
    { header: 'Support Name', key: 'supportName', width: 20 },
    { header: 'Support Status', key: 'supportStatus', width: 15 },
    { header: 'Support Reason', key: 'supportReason', width: 32 },
    { header: 'Is Primary', key: 'isPrimary', width: 12 },
  ];
  midsSheet.getRow(1).eachCell((cell) => {
    Object.assign(cell, headerStyle);
  });
  midsSheet.getRow(1).height = 24;

  const merchantCodeByUuid = new Map(merchantsList.map((m) => [m.id, m.merchantId || '']));
  for (const mid of allMids) {
    midsSheet.addRow({
      merchantId: mid.parentMerchantId ?? merchantCodeByUuid.get(mid.merchantId) ?? '',
      outletId: mid.outletId,
      pjpProvider: mid.pjpProvider,
      mid: mid.mid,
      nmid: mid.nmid,
      qrisType: mid.qrisType,
      subDate: mid.subDate ?? '',
      qrisStatus: mid.qrisStatus,
      usageStatus: mid.usageStatus,
      supportName: mid.supportName,
      supportStatus: mid.supportStatus,
      supportReason: mid.supportReason,
      isPrimary: mid.isPrimary ? 'Yes' : 'No',
    });
  }

  // Sheet 3: Subscription History (1 row per period linked by Merchant ID & Outlet ID)
  const historySheet = wb.addWorksheet('Subscription History', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  historySheet.columns = [
    { header: 'Merchant ID', key: 'merchantId', width: 16 },
    { header: 'Outlet ID', key: 'outletId', width: 16 },
    { header: 'Merchant Name', key: 'merchantName', width: 28 },
    { header: 'Type', key: 'type', width: 18 },
    { header: 'Sequence', key: 'sequence', width: 11 },
    { header: 'Invoice Date', key: 'invDate', width: 14 },
    { header: 'End Date', key: 'endDate', width: 14 },
    { header: 'Durasi', key: 'durasi', width: 10 },
    { header: 'Sales Revenue', key: 'salesRevenue', width: 16 },
    { header: 'Referral/Device', key: 'referralDevice', width: 16 },
    { header: 'Net Sales', key: 'netSales', width: 16 },
    { header: 'MRR', key: 'mrr', width: 15 },
    { header: 'Sales Name', key: 'salesName', width: 20 },
    { header: 'Lead Source', key: 'leadSource', width: 18 },
    { header: 'POS Status', key: 'posStatus', width: 13 },
  ];
  historySheet.getRow(1).eachCell((cell) => {
    Object.assign(cell, headerStyle);
  });
  historySheet.getRow(1).height = 24;

  for (const m of merchantsList) {
    const ordered = [...(m.subscriptions ?? [])].sort(
      (a, b) => a.periodSequence - b.periodSequence,
    );
    for (const s of ordered) {
      const hRow = historySheet.addRow({
        merchantId: m.merchantId || '',
        outletId: m.outletId,
        merchantName: m.merchantName,
        type: s.transactionType === 'RENEWAL' ? 'RENEWAL' : 'NEW_SUBSCRIPTION',
        sequence: s.periodSequence,
        invDate: s.invDate ?? '',
        endDate: s.endDate ?? '',
        durasi: s.durasi,
        salesRevenue: s.salesRevenue,
        referralDevice: s.referralDevice,
        netSales: s.netSales,
        mrr: s.mrr,
        salesName: s.salesName,
        leadSource: s.leadSource,
        posStatus: s.posStatus,
      });
      ['salesRevenue', 'referralDevice', 'netSales', 'mrr'].forEach((k) => {
        hRow.getCell(k).numFmt = '#,##0';
      });
    }
  }

  // Sheet 4: Dropdown List (from master_references)
  const refSheet = wb.addWorksheet('Dropdown List', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  refSheet.columns = [
    { header: 'Category', key: 'category', width: 24 },
    { header: 'Value', key: 'value', width: 34 },
    { header: 'Description', key: 'description', width: 38 },
    { header: 'Active', key: 'isActive', width: 12 },
  ];
  refSheet.getRow(1).eachCell((cell) => {
    Object.assign(cell, headerStyle);
  });
  refSheet.getRow(1).height = 24;

  for (const ref of references) {
    refSheet.addRow({
      category: ref.category,
      value: ref.value,
      description: ref.description,
      isActive: ref.isActive ? 'Yes' : 'No',
    });
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export const ALL_DATA_CSV_HEADERS = [
  'Merchant ID',
  'Outlet ID',
  'Merchant Name',
  'Type of Business',
  'Province',
  'City',
  'Address',
  'Latitude',
  'Longitude',
  'KTP Status',
  'PIC Name',
  'Birth Date',
  'Contact',
  'Contact 62',
  'Email',
  'Join Date',
  'Last Login',
  'Inv Date',
  'End Date',
  'Lifetime (mo)',
  'Durasi (mo)',
  'Renewal',
  'Merchant Onboard',
  'POS Status',
  'Sales Name',
  'Lead Source',
  'Sales Revenue',
  'Referral/Device',
  'Net Sales',
  'MRR',
  'Suspend FU Date',
  'Merchant Suspend Note',
  'Suspend Note',
  'Primary PJP',
  'Primary MID',
  'All MIDs Summary',
] as const;

export const ALL_DATA_CSV_HEADER_LINE = ALL_DATA_CSV_HEADERS.map(escapeCsvCell).join(',');

export function formatMerchantCsvLine(m: MerchantWithDetails): string {
  const sub = m.subscription;
  const summary = summarizeMids(m.qrisMids);
  const values = [
    m.merchantId || '',
    m.outletId,
    m.merchantName,
    m.typeOfBusiness,
    m.province,
    m.city ?? '',
    m.address ?? '',
    m.latitude ?? '',
    m.longitude ?? '',
    m.ktpStatus,
    m.picName,
    m.birthDate ?? '',
    m.contact,
    m.contact62,
    m.email,
    m.joinDate ?? '',
    m.lastLogin ?? '',
    sub?.invDate ?? '',
    sub?.endDate ?? '',
    sub?.lifetime ?? 0,
    sub?.durasi ?? 0,
    sub?.renewal ? 'Yes' : 'No',
    sub?.merchantOnboard ? 'Yes' : 'No',
    sub?.posStatus ?? '',
    sub?.salesName ?? '',
    sub?.leadSource ?? '',
    sub?.salesRevenue ?? 0,
    sub?.referralDevice ?? 0,
    sub?.netSales ?? 0,
    sub?.mrr ?? 0,
    sub?.suspendFuDate ?? '',
    sub?.merchantSuspendNote ?? '',
    sub?.suspendNote ?? '',
    summary.primaryPjp,
    summary.primaryMid,
    summary.allSummary,
  ];
  return values.map(escapeCsvCell).join(',');
}

export function buildAllDataCsv(merchantsList: MerchantWithDetails[]): string {
  const lines = [ALL_DATA_CSV_HEADER_LINE];
  for (const m of merchantsList) {
    lines.push(formatMerchantCsvLine(m));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export interface ParsedExcelImport {
  outletGroups: GroupedOutletImport[];
  references: Array<{ category: ReferenceCategory; value: string; description: string }>;
  totalRowsRead: number;
  statusCounts: Record<NormalizedPosStatus, number>;
  transactionCounts: Record<NormalizedTransactionType, number>;
  errors: ImportRowError[];
  ignoredLarkRows: number;
  cleanedErrorCells: number;
}

const VALID_REF_CATEGORIES = new Set<string>([
  'TYPE_OF_BUSINESS',
  'PROVINCE',
  'LEAD_SOURCE',
  'SALES_NAME',
  'SALES_AREA',
  'SUPPORT_NAME',
  'SUPPORT_STATUS',
  'SUPPORT_REASON',
  'SUSPEND_NOTE',
  'TRX_STATUS',
  'QRIS_DANA_STATUS',
  'PJP_PROVIDER',
]);

function mapCategoryHeader(header: string): ReferenceCategory | null {
  const k = normalizeHeaderKey(header);
  if (VALID_REF_CATEGORIES.has(k.toUpperCase())) return k.toUpperCase() as ReferenceCategory;
  if (k.includes('business')) return 'TYPE_OF_BUSINESS';
  if (k.includes('province') || k.includes('provinsi')) return 'PROVINCE';
  if (k.includes('lead')) return 'LEAD_SOURCE';
  if (k.includes('sales_name') || k === 'sales') return 'SALES_NAME';
  if (k.includes('area')) return 'SALES_AREA';
  if (k.includes('support_name')) return 'SUPPORT_NAME';
  if (k.includes('support_status')) return 'SUPPORT_STATUS';
  if (k.includes('support_reason') || k.includes('reason')) return 'SUPPORT_REASON';
  if (k.includes('suspend_note')) return 'SUSPEND_NOTE';
  if (k.includes('trx') || k.includes('usage')) return 'TRX_STATUS';
  if (k.includes('qris') && k.includes('status')) return 'QRIS_DANA_STATUS';
  if (k.includes('pjp')) return 'PJP_PROVIDER';
  return null;
}

const EXCEL_ERR_REGEX = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!)$/i;

function isExcelErrorCell(val: unknown): boolean {
  if (typeof val === 'string') return EXCEL_ERR_REGEX.test(val.trim());
  if (val && typeof val === 'object' && 'error' in val) {
    const errStr = String((val as { error?: unknown }).error ?? '');
    return EXCEL_ERR_REGEX.test(errStr.trim());
  }
  return false;
}

function isRowCompletelyBlank(row: ExcelJS.Row, colNumbers: number[]): boolean {
  for (const colNum of colNumbers) {
    const v = row.getCell(colNum).value;
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    if (typeof v === 'object' && 'result' in v) {
      const res = (v as { result?: unknown }).result;
      if (res === null || res === undefined || String(res).trim() === '') continue;
    }
    return false;
  }
  return true;
}

export async function parseLegacyMasterWorkbook(buffer: Buffer): Promise<ParsedExcelImport> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);

  const result: ParsedExcelImport = {
    outletGroups: [],
    references: [],
    totalRowsRead: 0,
    statusCounts: { Active: 0, Suspend: 0, Trial: 0, Process: 0 },
    transactionCounts: { NEW_SUBSCRIPTION: 0, RENEWAL: 0 },
    errors: [],
    ignoredLarkRows: 0,
    cleanedErrorCells: 0,
  };

  // Parse 'All Data' sheet (or first sheet fallback)
  const allDataSheet =
    wb.worksheets.find((s) => normalizeHeaderKey(s.name) === 'all_data') ?? wb.worksheets[0];

  const parsedRows: ParsedSubscriptionRow[] = [];

  if (allDataSheet) {
    const headerRow = allDataSheet.getRow(1);
    const colByKey = new Map<string, number[]>();
    const trackedCols: number[] = [];
    let hasLarkColumn = false;

    headerRow.eachCell((cell, colNumber) => {
      const raw = cleanExcelValue(cell.value).trim();
      const key = normalizeHeaderKey(raw);
      if (!key) return;
      // Explicitly ignore legacy Lark Name column
      if (key === 'lark_name' || key === 'lark') {
        hasLarkColumn = true;
        return;
      }
      const existing = colByKey.get(key);
      if (existing) {
        existing.push(colNumber);
      } else {
        colByKey.set(key, [colNumber]);
      }
      trackedCols.push(colNumber);
    });

    const getVal = (row: ExcelJS.Row, aliases: string[]): unknown => {
      let fallbackVal: unknown = '';
      for (const alias of aliases) {
        const cols = colByKey.get(alias);
        if (!cols) continue;
        for (const colNum of cols) {
          const rawVal = row.getCell(colNum).value;
          if (isExcelErrorCell(rawVal)) {
            result.cleanedErrorCells += 1;
            continue;
          }
          if (rawVal !== null && rawVal !== undefined && cleanExcelValue(rawVal) !== '') {
            return rawVal;
          }
          fallbackVal = rawVal;
        }
      }
      return fallbackVal;
    };

    allDataSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      if (isRowCompletelyBlank(row, trackedCols)) return;

      result.totalRowsRead += 1;

      const merchantId = cleanIdString(
        getVal(row, ['merchant_id', 'merchantid', 'parent_merchant_id', 'id_merchant', 'brand_id']),
      );
      const outletId = cleanIdString(getVal(row, ['outlet_id', 'outletid', 'id_outlet']));
      const merchantName = cleanExcelValue(
        getVal(row, ['merchant_name', 'merchant', 'nama_merchant', 'outlet_name']),
      );

      if (!outletId || !merchantName) {
        const missing = !outletId && !merchantName
          ? 'Missing outlet_id and merchant_name'
          : !outletId
            ? 'Missing outlet_id'
            : 'Missing merchant_name';
        result.errors.push({
          rowNumber,
          outletId,
          merchantName,
          reason: missing,
        });
        return;
      }

      if (hasLarkColumn) {
        result.ignoredLarkRows += 1;
      }

      const { contact, contact62 } = formatExcelPhone(
        getVal(row, ['contact', 'phone', 'no_hp', 'whatsapp']),
      );
      const invDate = parseDateSafe(getVal(row, ['inv_date', 'invoice_date', 'tgl_invoice']));
      const endDate = parseDateSafe(getVal(row, ['end_date', 'expired_date', 'tgl_berakhir']));
      const durasi = Math.max(0, Math.round(parseNumberSafe(getVal(row, ['durasi', 'duration', 'durasi_mo']))));
      const salesRevenue = parseNumberSafe(getVal(row, ['sales_revenue', 'revenue', 'gross_sales']));
      const referralDevice = parseNumberSafe(
        getVal(row, ['referral_device', 'referral', 'device', 'deduction']),
      );
      const { netSales, mrr } = calculateBilling(salesRevenue, referralDevice, durasi);
      const lifetime =
        Math.round(parseNumberSafe(getVal(row, ['lifetime', 'lifetime_mo']))) ||
        calculateLifetimeMonths(invDate, endDate);

      const posStatusRaw = getVal(row, ['pos_status', 'status_pos', 'status']);
      const merchantOnboardRaw = getVal(row, ['merchant_onboard', 'onboard']);
      const { posStatus, rawStatus } = normalizePosStatus(posStatusRaw, merchantOnboardRaw);

      const txTypeRaw = getVal(row, ['transaction_type', 'tx_type', 'type']);
      const renewalRaw = getVal(row, ['renewal', 'extend', 'paid_extend']);
      const transactionType = normalizeTransactionType(txTypeRaw, renewalRaw, rawStatus);
      const renewal = transactionType === 'RENEWAL' || parseBoolSafe(renewalRaw);

      const onboardText = cleanExcelValue(merchantOnboardRaw).toLowerCase();
      const merchantOnboard =
        onboardText === 'suspend' || onboardText === 'suspended'
          ? false
          : onboardText === 'active'
            ? true
            : parseBoolSafe(merchantOnboardRaw);

      const cityRaw = cleanExcelValue(getVal(row, ['city', 'kota', 'kabupaten']));
      const addressRaw = cleanExcelValue(getVal(row, ['address', 'alamat']));
      const latitude = parseOptionalCoord(getVal(row, ['latitude', 'lat']), -90, 90);
      const longitude = parseOptionalCoord(getVal(row, ['longitude', 'lng', 'lon']), -180, 180);

      const qris = normalizeQrisDraft({
        qrisStatusRaw: getVal(row, ['qris_dana_status', 'qris_status', 'dana_status']),
        midRaw: getVal(row, ['primary_mid', 'mid', 'qris_mid']),
        nmidRaw: getVal(row, ['nmid', 'qris_nmid']),
        pjpRaw: getVal(row, ['primary_pjp', 'pjp_provider', 'pjp']),
        qrisTypeRaw: getVal(row, ['qris_type']),
        subDate: parseDateSafe(getVal(row, ['sub_date', 'submission_date'])),
        usageRaw: getVal(row, ['usage_status', 'trx_status']),
        supportNameRaw: getVal(row, ['support_name', 'dgp_name']),
        supportStatusRaw: getVal(row, ['support_status']),
        supportReasonRaw: getVal(row, ['support_reason', 'reason']),
      });

      result.statusCounts[posStatus] += 1;
      result.transactionCounts[transactionType] += 1;

      parsedRows.push({
        rowNumber,
        merchantId,
        outletId,
        merchantName,
        typeOfBusiness: cleanExcelValue(getVal(row, ['type_of_business', 'business_type', 'jenis_usaha'])),
        province: cleanExcelValue(getVal(row, ['province', 'provinsi'])),
        city: cityRaw || null,
        address: addressRaw || null,
        latitude,
        longitude,
        ktpStatus: cleanExcelValue(getVal(row, ['ktp_status', 'status_ktp'])) || 'Pending',
        picName: cleanExcelValue(getVal(row, ['pic_name', 'pic', 'owner_name'])),
        birthDate: parseDateSafe(getVal(row, ['birth_date', 'dob', 'tgl_lahir'])),
        contact,
        contact62,
        email: cleanExcelValue(getVal(row, ['email', 'email_merchant'])).toLowerCase(),
        joinDate: parseDateSafe(getVal(row, ['join_date', 'tgl_join', 'created_date'])),
        lastLogin: parseDateSafe(getVal(row, ['last_login', 'login_terakhir'])),
        transactionType,
        invDate,
        endDate,
        lifetime,
        durasi,
        renewal,
        merchantOnboard,
        posStatus,
        salesName: cleanExcelValue(getVal(row, ['sales_name', 'sales', 'nama_sales'])),
        leadSource: cleanExcelValue(getVal(row, ['lead_source', 'source'])),
        salesRevenue,
        referralDevice,
        netSales,
        mrr,
        suspendFuDate: parseDateSafe(getVal(row, ['suspend_fu_date', 'fu_date'])),
        merchantSuspendNote: cleanExcelValue(getVal(row, ['merchant_suspend_note'])),
        suspendNote: cleanExcelValue(getVal(row, ['suspend_note'])),
        qris,
      });
    });

    result.outletGroups = groupAndSequenceOutletRows(parsedRows);
  }

  // Parse 'Dropdown List' sheet if present (deduplicated in-memory)
  const dropdownSheet = wb.worksheets.find((s) =>
    normalizeHeaderKey(s.name).includes('dropdown'),
  );
  if (dropdownSheet) {
    const headerRow = dropdownSheet.getRow(1);
    const headers: Record<number, string> = {};
    headerRow.eachCell((cell, colNumber) => {
      headers[colNumber] = cleanExcelValue(cell.value).trim();
    });

    const seenRefs = new Set<string>();
    const pushRef = (cat: ReferenceCategory | null, rawVal: string, desc: string) => {
      const val = rawVal.trim();
      if (!cat || !val) return;
      const key = `${cat}::${val}`;
      if (seenRefs.has(key)) return;
      seenRefs.add(key);
      result.references.push({ category: cat, value: val, description: desc.trim() });
    };

    const isVerticalFormat =
      Object.values(headers).some((h) => normalizeHeaderKey(h) === 'category') &&
      Object.values(headers).some((h) => normalizeHeaderKey(h) === 'value');

    if (isVerticalFormat) {
      let catCol = 1;
      let valCol = 2;
      let descCol = 3;
      for (const [idxStr, h] of Object.entries(headers)) {
        const key = normalizeHeaderKey(h);
        if (key === 'category') catCol = Number(idxStr);
        if (key === 'value') valCol = Number(idxStr);
        if (key === 'description') descCol = Number(idxStr);
      }
      dropdownSheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const cat = mapCategoryHeader(cleanExcelValue(row.getCell(catCol).value));
        const val = cleanExcelValue(row.getCell(valCol).value);
        const desc = cleanExcelValue(row.getCell(descCol).value);
        pushRef(cat, val, desc);
      });
    } else {
      // Legacy horizontal column-per-category sheet format
      dropdownSheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        for (const [colIdxStr, headerText] of Object.entries(headers)) {
          const cat = mapCategoryHeader(headerText);
          if (!cat) continue;
          const val = cleanExcelValue(row.getCell(Number(colIdxStr)).value);
          pushRef(cat, val, '');
        }
      });
    }
  }

  return result;
}

function formatDiffSummaryText(log: AuditLogEntry): string {
  if (!log.changes || log.changes.length === 0) return '';
  return log.changes
    .map((c) => {
      const label = formatAuditFieldLabel(c.field);
      if (log.action === 'CREATE' || log.action === 'IMPORT' || log.action === 'EXPORT' || log.action === 'LOGIN') {
        return `${label}: ${formatAuditValue(c.after)}`;
      }
      if (log.action === 'DELETE') {
        return `${label}: ${formatAuditValue(c.before)}`;
      }
      return `${label}: ${formatAuditValue(c.before)} -> ${formatAuditValue(c.after)}`;
    })
    .join('; ');
}

export async function buildAuditLogsWorkbook(logs: AuditLogEntry[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LUNAHD (HubData) — PT Luna Aplikasi Indonesia';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Audit Logs', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Timestamp', key: 'createdAt', width: 22 },
    { header: 'User Name', key: 'userName', width: 22 },
    { header: 'User Email', key: 'userEmail', width: 28 },
    { header: 'Role', key: 'userRole', width: 14 },
    { header: 'Action', key: 'action', width: 20 },
    { header: 'Module', key: 'moduleKey', width: 16 },
    { header: 'Entity Type', key: 'entityType', width: 18 },
    { header: 'Entity ID', key: 'entityId', width: 22 },
    { header: 'Entity Label', key: 'entityLabel', width: 32 },
    { header: 'Summary', key: 'details', width: 38 },
    { header: 'Field Diffs', key: 'diffs', width: 64 },
    { header: 'IP Address', key: 'ipAddress', width: 18 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6D28D9' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF4C1D95' } } };
  });

  for (const log of logs) {
    const row = sheet.addRow({
      createdAt: new Date(log.createdAt).toISOString().replace('T', ' ').slice(0, 19),
      userName: log.userName,
      userEmail: log.userEmail || '',
      userRole: log.userRole || '',
      action: log.action,
      moduleKey: log.moduleKey,
      entityType: log.entityType || '',
      entityId: log.entityId || '',
      entityLabel: log.entityLabel || '',
      details: log.details || '',
      diffs: formatDiffSummaryText(log),
      ipAddress: log.ipAddress || '',
    });
    row.getCell('diffs').alignment = { wrapText: true, vertical: 'top' };
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 12 },
  };

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function buildAuditLogsCsv(logs: AuditLogEntry[]): string {
  const headers = [
    'Timestamp',
    'User Name',
    'User Email',
    'Role',
    'Action',
    'Module',
    'Entity Type',
    'Entity ID',
    'Entity Label',
    'Summary',
    'Field Diffs',
    'IP Address',
  ];

  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const log of logs) {
    const values = [
      new Date(log.createdAt).toISOString().replace('T', ' ').slice(0, 19),
      log.userName,
      log.userEmail || '',
      log.userRole || '',
      log.action,
      log.moduleKey,
      log.entityType || '',
      log.entityId || '',
      log.entityLabel || '',
      log.details || '',
      formatDiffSummaryText(log),
      log.ipAddress || '',
    ];
    lines.push(values.map((v) => escapeCsvCell(v)).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

