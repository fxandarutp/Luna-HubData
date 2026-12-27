import bcrypt from 'bcryptjs';
import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  backupLogs,
  masterReferences,
  merchantQrisMids,
  merchants,
  MODULE_KEYS,
  rolePermissions,
  subscriptions,
  USER_ROLES,
  users,
  type ModuleKey,
  type ReferenceCategory,
  type UserRole,
} from './schema.ts';
import { calculateBilling, calculateLifetimeMonths, formatContact62 } from '../utils/formatters.ts';

type PermSpec = [boolean, boolean, boolean, boolean, boolean]; // view, create, edit, delete, export

const DEFAULT_ROLE_MATRIX: Record<UserRole, Record<ModuleKey, PermSpec>> = {
  ADMIN: {
    dashboard: [true, true, true, true, true],
    deep_analytics: [true, true, true, true, true],
    merchants: [true, true, true, true, true],
    billing: [true, true, true, true, true],
    qris_mid: [true, true, true, true, true],
    backup: [true, true, true, true, true],
    references: [true, true, true, true, true],
    users: [true, true, true, true, true],
    audit_logs: [true, false, false, false, true],
  },
  MANAGER: {
    dashboard: [true, false, false, false, true],
    deep_analytics: [true, false, false, false, true],
    merchants: [true, true, true, false, true],
    billing: [true, true, true, false, true],
    qris_mid: [true, true, true, false, true],
    backup: [true, false, false, false, true],
    references: [true, true, true, false, false],
    users: [true, false, false, false, false],
    audit_logs: [false, false, false, false, false],
  },
  SALES: {
    dashboard: [true, false, false, false, false],
    deep_analytics: [false, false, false, false, false],
    merchants: [true, true, true, false, false],
    billing: [true, true, true, false, false],
    qris_mid: [true, true, false, false, false],
    backup: [false, false, false, false, false],
    references: [true, false, false, false, false],
    users: [false, false, false, false, false],
    audit_logs: [false, false, false, false, false],
  },
  SUPPORT_DGP: {
    dashboard: [true, false, false, false, false],
    deep_analytics: [false, false, false, false, false],
    merchants: [true, false, true, false, false],
    billing: [true, false, false, false, false],
    qris_mid: [true, true, true, true, true],
    backup: [false, false, false, false, false],
    references: [true, false, false, false, false],
    users: [false, false, false, false, false],
    audit_logs: [false, false, false, false, false],
  },
  FINANCE: {
    dashboard: [true, false, false, false, true],
    deep_analytics: [false, false, false, false, false],
    merchants: [true, false, false, false, true],
    billing: [true, true, true, false, true],
    qris_mid: [true, false, false, false, true],
    backup: [true, false, false, false, true],
    references: [true, false, false, false, false],
    users: [false, false, false, false, false],
    audit_logs: [false, false, false, false, false],
  },
};

const SEED_REFERENCES: Record<ReferenceCategory, Array<{ value: string; description?: string }>> = {
  TYPE_OF_BUSINESS: [
    { value: 'Cafe & Coffee Shop', description: 'Specialty coffee, roastery, beverage bar' },
    { value: 'Restaurant / Dine-in', description: 'Full-service restaurant and eatery' },
    { value: 'Quick Service / Bakery', description: 'Fast casual, bakery, pastry kiosk' },
    { value: 'Retail & Minimarket', description: 'Fashion, convenience store, specialty shop' },
    { value: 'Barbershop & Salon', description: 'Grooming, beauty studio, spa' },
    { value: 'Laundry & Service', description: 'Laundry, repair, service counter' },
    { value: 'Pharmacy & Clinic', description: 'Apotek, clinic, wellness outlet' },
    { value: 'Food Court / Cloud Kitchen', description: 'Virtual kitchen, bazaar booth' },
  ],
  PROVINCE: [
    { value: 'DKI Jakarta' },
    { value: 'Jawa Barat' },
    { value: 'Banten' },
    { value: 'Jawa Tengah' },
    { value: 'DI Yogyakarta' },
    { value: 'Jawa Timur' },
    { value: 'Bali' },
    { value: 'Sumatera Utara' },
    { value: 'Sulawesi Selatan' },
    { value: 'Kalimantan Timur' },
    { value: 'Kepulauan Riau' },
  ],
  LEAD_SOURCE: [
    { value: 'Direct Sales' },
    { value: 'Instagram Ads' },
    { value: 'Google Search' },
    { value: 'Referral Merchant' },
    { value: 'Event / Exhibition' },
    { value: 'Partner PJP' },
    { value: 'Inbound Website' },
  ],
  SALES_NAME: [
    { value: 'Raka Pratama', description: 'Jabodetabek' },
    { value: 'Nadia Kusuma', description: 'Jawa Barat & Banten' },
    { value: 'Dimas Saputra', description: 'Jawa Timur & Bali' },
    { value: 'Sinta Maharani', description: 'Sumatera & Kalimantan' },
    { value: 'Bagus Wijaya', description: 'Enterprise & Key Account' },
  ],
  SALES_AREA: [
    { value: 'Jakarta Selatan' },
    { value: 'Jakarta Pusat & Utara' },
    { value: 'Bandung Raya' },
    { value: 'Surabaya' },
    { value: 'Denpasar & Badung' },
    { value: 'Medan' },
    { value: 'Makassar' },
    { value: 'Yogyakarta' },
    { value: 'Tangerang & Bekasi' },
  ],
  SUPPORT_NAME: [
    { value: 'Fajar Hidayat' },
    { value: 'Putri Wulandari' },
    { value: 'Reza Mahendra' },
    { value: 'Dewi Kartika' },
  ],
  SUPPORT_STATUS: [
    { value: 'Done' },
    { value: 'Hold' },
    { value: 'Reject' },
  ],
  SUPPORT_REASON: [
    { value: 'Dokumen lengkap & terverifikasi' },
    { value: 'Menunggu foto outlet & KTP jelas' },
    { value: 'Nama rekening tidak sesuai KTP' },
    { value: 'MCC kategori usaha perlu revisi' },
    { value: 'Pending verifikasi PJP' },
    { value: 'Merchant belum merespons FU' },
  ],
  SUSPEND_NOTE: [
    { value: 'Outlet tutup sementara' },
    { value: 'Belum perpanjang langganan' },
    { value: 'Migrasi ke sistem internal' },
    { value: 'Menunggu keputusan owner' },
    { value: 'Pindah lokasi usaha' },
  ],
  TRX_STATUS: [
    { value: 'In-use' },
    { value: 'Infrequent' },
    { value: 'Not Yet' },
    { value: 'No Longer' },
  ],
  QRIS_DANA_STATUS: [
    { value: 'On-boarding' },
    { value: 'Process' },
    { value: 'Testing' },
    { value: 'Active' },
    { value: 'Rejected' },
  ],
  PJP_PROVIDER: [
    { value: 'DANA', description: 'PT Espay Debit Indonesia Koe' },
    { value: 'NETZME', description: 'PT Netzme Kreasi Indonesia' },
    { value: 'OTHER', description: 'Bank / Third-party Acquirer' },
  ],
};

interface SeedMerchantSpec {
  merchantId?: string;
  outletId: string;
  merchantName: string;
  typeOfBusiness: string;
  province: string;
  ktpStatus: string;
  picName: string;
  birthDate: string;
  contact: string;
  email: string;
  joinDate: string;
  lastLogin: string;
  invDate: string;
  endDate: string;
  durasi: number;
  renewal: boolean;
  merchantOnboard: boolean;
  posStatus: 'Active' | 'Suspend' | 'Process' | 'Trial';
  salesName: string;
  leadSource: string;
  salesRevenue: number;
  referralDevice: number;
  suspendFuDate?: string;
  merchantSuspendNote?: string;
  suspendNote?: string;
  mids: Array<{
    pjpProvider: string;
    mid: string;
    nmid: string;
    qrisType: 'DYNAMIC' | 'STATIC';
    subDate: string;
    qrisStatus: 'On-boarding' | 'Process' | 'Active' | 'Testing' | 'Rejected';
    usageStatus: 'In-use' | 'No Longer' | 'Not Yet' | 'Infrequent';
    supportName: string;
    supportStatus: 'Done' | 'Reject' | 'Hold';
    supportReason: string;
    isPrimary: boolean;
  }>;
}

const SEED_MERCHANTS: SeedMerchantSpec[] = [
  {
    outletId: 'LP-JKT-001',
    merchantName: 'Kopi Senja Kemang',
    typeOfBusiness: 'Cafe & Coffee Shop',
    province: 'DKI Jakarta',
    ktpStatus: 'Verified',
    picName: 'Andi Suryadi',
    birthDate: '1991-04-12',
    contact: '081280011001',
    email: 'owner@kopisenjakemang.id',
    joinDate: '2026-07-08',
    lastLogin: '2026-12-21',
    invDate: '2026-07-08',
    endDate: '2027-07-08',
    durasi: 12,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Raka Pratama',
    leadSource: 'Direct Sales',
    salesRevenue: 4800000,
    referralDevice: 600000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001004512', nmid: 'ID102600014512', qrisType: 'DYNAMIC', subDate: '2026-07-10', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
      { pjpProvider: 'NETZME', mid: 'NZM880100231', nmid: 'ID202600088231', qrisType: 'STATIC', subDate: '2026-09-02', qrisStatus: 'Active', usageStatus: 'Infrequent', supportName: 'Putri Wulandari', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: false },
    ],
  },
  {
    outletId: 'LP-JKT-002',
    merchantName: 'Bakmi Harapan Menteng',
    typeOfBusiness: 'Restaurant / Dine-in',
    province: 'DKI Jakarta',
    ktpStatus: 'Verified',
    picName: 'Hendra Gunawan',
    birthDate: '1985-09-24',
    contact: '081311223302',
    email: 'hendra@bakmiharapan.id',
    joinDate: '2026-07-19',
    lastLogin: '2026-12-20',
    invDate: '2026-07-19',
    endDate: '2027-07-19',
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Raka Pratama',
    leadSource: 'Referral Merchant',
    salesRevenue: 3600000,
    referralDevice: 300000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001004889', nmid: 'ID102600014889', qrisType: 'DYNAMIC', subDate: '2026-07-22', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BDG-003',
    merchantName: 'Roti Sourdough Dago',
    typeOfBusiness: 'Quick Service / Bakery',
    province: 'Jawa Barat',
    ktpStatus: 'Verified',
    picName: 'Maya Puspita',
    birthDate: '1993-01-15',
    contact: '081599004403',
    email: 'maya@sourdoughdago.id',
    joinDate: '2026-08-03',
    lastLogin: '2026-12-22',
    invDate: '2026-08-03',
    endDate: '2027-02-03',
    durasi: 6,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Nadia Kusuma',
    leadSource: 'Instagram Ads',
    salesRevenue: 2400000,
    referralDevice: 200000,
    mids: [
      { pjpProvider: 'NETZME', mid: 'NZM880100445', nmid: 'ID202600088445', qrisType: 'DYNAMIC', subDate: '2026-08-05', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Putri Wulandari', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
      { pjpProvider: 'DANA', mid: '216620001005110', nmid: 'ID102600015110', qrisType: 'STATIC', subDate: '2026-10-12', qrisStatus: 'Testing', usageStatus: 'Not Yet', supportName: 'Reza Mahendra', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: false },
    ],
  },
  {
    outletId: 'LP-SBY-004',
    merchantName: 'Sate Klopo Tunjungan',
    typeOfBusiness: 'Restaurant / Dine-in',
    province: 'Jawa Timur',
    ktpStatus: 'Verified',
    picName: 'Budi Santoso',
    birthDate: '1988-06-30',
    contact: '081744556604',
    email: 'budi@sateklopotunjungan.id',
    joinDate: '2026-08-14',
    lastLogin: '2026-12-19',
    invDate: '2026-08-14',
    endDate: '2027-08-14',
    durasi: 12,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Dimas Saputra',
    leadSource: 'Direct Sales',
    salesRevenue: 5400000,
    referralDevice: 900000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001005390', nmid: 'ID102600015390', qrisType: 'DYNAMIC', subDate: '2026-08-16', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Dewi Kartika', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BAL-005',
    merchantName: 'Casa Verde Canggu',
    typeOfBusiness: 'Cafe & Coffee Shop',
    province: 'Bali',
    ktpStatus: 'Verified',
    picName: 'Made Wirawan',
    birthDate: '1990-11-08',
    contact: '081822334405',
    email: 'finance@casaverdecanggu.id',
    joinDate: '2026-08-26',
    lastLogin: '2026-12-22',
    invDate: '2026-08-26',
    endDate: '2027-08-26',
    durasi: 12,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Dimas Saputra',
    leadSource: 'Partner PJP',
    salesRevenue: 7200000,
    referralDevice: 1200000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001005722', nmid: 'ID102600015722', qrisType: 'DYNAMIC', subDate: '2026-08-28', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Dewi Kartika', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
      { pjpProvider: 'NETZME', mid: 'NZM880100722', nmid: 'ID202600088722', qrisType: 'DYNAMIC', subDate: '2026-09-14', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: false },
      { pjpProvider: 'OTHER', mid: 'BNK440100722', nmid: 'ID302600044722', qrisType: 'STATIC', subDate: '2026-11-05', qrisStatus: 'Process', usageStatus: 'Not Yet', supportName: 'Putri Wulandari', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: false },
    ],
  },
  {
    outletId: 'LP-JKT-006',
    merchantName: 'Grooming Lab SCBD',
    typeOfBusiness: 'Barbershop & Salon',
    province: 'DKI Jakarta',
    ktpStatus: 'Verified',
    picName: 'Kevin Hartono',
    birthDate: '1994-03-19',
    contact: '081277665506',
    email: 'kevin@groominglab.id',
    joinDate: '2026-09-02',
    lastLogin: '2026-12-18',
    invDate: '2026-09-02',
    endDate: '2027-03-02',
    durasi: 6,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Bagus Wijaya',
    leadSource: 'Inbound Website',
    salesRevenue: 3000000,
    referralDevice: 0,
    mids: [
      { pjpProvider: 'NETZME', mid: 'NZM880100810', nmid: 'ID202600088810', qrisType: 'DYNAMIC', subDate: '2026-09-04', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Reza Mahendra', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-MDN-007',
    merchantName: 'Apotek Sehat Polonia',
    typeOfBusiness: 'Pharmacy & Clinic',
    province: 'Sumatera Utara',
    ktpStatus: 'Verified',
    picName: 'Rina Siregar',
    birthDate: '1987-12-03',
    contact: '081366778807',
    email: 'rina@apotekpolonia.id',
    joinDate: '2026-09-11',
    lastLogin: '2026-10-28',
    invDate: '2026-09-11',
    endDate: '2026-12-11',
    durasi: 3,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Suspend',
    salesName: 'Sinta Maharani',
    leadSource: 'Google Search',
    salesRevenue: 1200000,
    referralDevice: 150000,
    suspendFuDate: '2026-12-28',
    merchantSuspendNote: 'Owner konfirmasi sedang renovasi ruang apotek.',
    suspendNote: 'Outlet tutup sementara',
    mids: [
      { pjpProvider: 'DANA', mid: '216620001006101', nmid: 'ID102600016101', qrisType: 'STATIC', subDate: '2026-09-13', qrisStatus: 'Active', usageStatus: 'No Longer', supportName: 'Reza Mahendra', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-YGY-008',
    merchantName: 'Bumi Kopi Prawirotaman',
    typeOfBusiness: 'Cafe & Coffee Shop',
    province: 'DI Yogyakarta',
    ktpStatus: 'Verified',
    picName: 'Teguh Nugroho',
    birthDate: '1992-07-22',
    contact: '085611220008',
    email: 'teguh@bumikopi.id',
    joinDate: '2026-09-20',
    lastLogin: '2026-12-21',
    invDate: '2026-09-20',
    endDate: '2027-09-20',
    durasi: 12,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Nadia Kusuma',
    leadSource: 'Referral Merchant',
    salesRevenue: 4200000,
    referralDevice: 450000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001006420', nmid: 'ID102600016420', qrisType: 'DYNAMIC', subDate: '2026-09-23', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BTN-009',
    merchantName: 'Martabak Sultan BSD',
    typeOfBusiness: 'Quick Service / Bakery',
    province: 'Banten',
    ktpStatus: 'Pending',
    picName: 'Ferry Salim',
    birthDate: '1989-10-14',
    contact: '081900112209',
    email: 'ferry@martabaksultan.id',
    joinDate: '2026-10-05',
    lastLogin: '2026-12-17',
    invDate: '2026-10-05',
    endDate: '2027-04-05',
    durasi: 6,
    renewal: false,
    merchantOnboard: false,
    posStatus: 'Process',
    salesName: 'Raka Pratama',
    leadSource: 'Instagram Ads',
    salesRevenue: 2100000,
    referralDevice: 100000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001007009', nmid: '', qrisType: 'DYNAMIC', subDate: '2026-10-07', qrisStatus: 'On-boarding', usageStatus: 'Not Yet', supportName: 'Putri Wulandari', supportStatus: 'Hold', supportReason: 'Menunggu foto outlet & KTP jelas', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-MKS-010',
    merchantName: 'Coto Losari Utama',
    typeOfBusiness: 'Restaurant / Dine-in',
    province: 'Sulawesi Selatan',
    ktpStatus: 'Verified',
    picName: 'Arif Rahman',
    birthDate: '1986-02-27',
    contact: '081244332210',
    email: 'arif@cotolosari.id',
    joinDate: '2026-10-12',
    lastLogin: '2026-12-20',
    invDate: '2026-10-12',
    endDate: '2027-10-12',
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Sinta Maharani',
    leadSource: 'Event / Exhibition',
    salesRevenue: 4500000,
    referralDevice: 500000,
    mids: [
      { pjpProvider: 'NETZME', mid: 'NZM880101010', nmid: 'ID202600089010', qrisType: 'DYNAMIC', subDate: '2026-10-15', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Dewi Kartika', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BDG-011',
    merchantName: 'Kilo Laundry Buah Batu',
    typeOfBusiness: 'Laundry & Service',
    province: 'Jawa Barat',
    ktpStatus: 'Verified',
    picName: 'Sari Dewi',
    birthDate: '1995-05-06',
    contact: '082133445511',
    email: 'sari@kilolaundry.id',
    joinDate: '2026-10-19',
    lastLogin: '2026-12-01',
    invDate: '2026-10-19',
    endDate: '2027-01-19',
    durasi: 3,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Suspend',
    salesName: 'Nadia Kusuma',
    leadSource: 'Google Search',
    salesRevenue: 900000,
    referralDevice: 0,
    suspendFuDate: '2026-12-26',
    merchantSuspendNote: 'Menunggu konfirmasi perpindahan ruko baru.',
    suspendNote: 'Pindah lokasi usaha',
    mids: [
      { pjpProvider: 'DANA', mid: '216620001007311', nmid: 'ID102600017311', qrisType: 'STATIC', subDate: '2026-10-21', qrisStatus: 'Rejected', usageStatus: 'No Longer', supportName: 'Reza Mahendra', supportStatus: 'Reject', supportReason: 'Nama rekening tidak sesuai KTP', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-JKT-012',
    merchantName: 'Toko Serba Guna Cikini',
    typeOfBusiness: 'Retail & Minimarket',
    province: 'DKI Jakarta',
    ktpStatus: 'Verified',
    picName: 'Lina Marlina',
    birthDate: '1984-08-18',
    contact: '081677889912',
    email: 'lina@tokocikini.id',
    joinDate: '2026-10-28',
    lastLogin: '2026-12-22',
    invDate: '2026-10-28',
    endDate: '2027-10-28',
    durasi: 12,
    renewal: true,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Bagus Wijaya',
    leadSource: 'Direct Sales',
    salesRevenue: 6000000,
    referralDevice: 750000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001007612', nmid: 'ID102600017612', qrisType: 'DYNAMIC', subDate: '2026-10-30', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
      { pjpProvider: 'OTHER', mid: 'BNK440101612', nmid: 'ID302600044612', qrisType: 'STATIC', subDate: '2026-11-18', qrisStatus: 'Active', usageStatus: 'Infrequent', supportName: 'Dewi Kartika', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: false },
    ],
  },
  {
    outletId: 'LP-SBY-013',
    merchantName: 'Dapur Nusantara Rungkut',
    typeOfBusiness: 'Food Court / Cloud Kitchen',
    province: 'Jawa Timur',
    ktpStatus: 'Verified',
    picName: 'Agus Setiawan',
    birthDate: '1990-01-29',
    contact: '081233221113',
    email: 'agus@dapurnusantara.id',
    joinDate: '2026-11-04',
    lastLogin: '2026-12-21',
    invDate: '2026-11-04',
    endDate: '2027-05-04',
    durasi: 6,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Dimas Saputra',
    leadSource: 'Partner PJP',
    salesRevenue: 2700000,
    referralDevice: 300000,
    mids: [
      { pjpProvider: 'NETZME', mid: 'NZM880101313', nmid: 'ID202600089313', qrisType: 'DYNAMIC', subDate: '2026-11-06', qrisStatus: 'Testing', usageStatus: 'Infrequent', supportName: 'Putri Wulandari', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-JKT-014',
    merchantName: 'Atelier Matcha Senopati',
    typeOfBusiness: 'Cafe & Coffee Shop',
    province: 'DKI Jakarta',
    ktpStatus: 'Verified',
    picName: 'Clara Tan',
    birthDate: '1996-09-11',
    contact: '081199887714',
    email: 'clara@ateliermatcha.id',
    joinDate: '2026-11-11',
    lastLogin: '2026-12-22',
    invDate: '2026-11-11',
    endDate: '2027-11-11',
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Bagus Wijaya',
    leadSource: 'Inbound Website',
    salesRevenue: 8400000,
    referralDevice: 1000000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001008014', nmid: 'ID102600018014', qrisType: 'DYNAMIC', subDate: '2026-11-12', qrisStatus: 'Active', usageStatus: 'In-use', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
      { pjpProvider: 'NETZME', mid: 'NZM880101414', nmid: 'ID202600089414', qrisType: 'DYNAMIC', subDate: '2026-11-22', qrisStatus: 'Process', usageStatus: 'Not Yet', supportName: 'Reza Mahendra', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: false },
    ],
  },
  {
    outletId: 'LP-BAL-015',
    merchantName: 'Bistro Laut Sanur',
    typeOfBusiness: 'Restaurant / Dine-in',
    province: 'Bali',
    ktpStatus: 'Pending',
    picName: 'Komang Adi',
    birthDate: '1991-06-05',
    contact: '081800998815',
    email: 'komang@bistrolaut.id',
    joinDate: '2026-11-19',
    lastLogin: '2026-12-16',
    invDate: '2026-11-19',
    endDate: '2027-05-19',
    durasi: 6,
    renewal: false,
    merchantOnboard: false,
    posStatus: 'Process',
    salesName: 'Dimas Saputra',
    leadSource: 'Event / Exhibition',
    salesRevenue: 3300000,
    referralDevice: 400000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001008315', nmid: '', qrisType: 'DYNAMIC', subDate: '2026-11-20', qrisStatus: 'On-boarding', usageStatus: 'Not Yet', supportName: 'Dewi Kartika', supportStatus: 'Hold', supportReason: 'MCC kategori usaha perlu revisi', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BPP-016',
    merchantName: 'Warung Kepiting Balikpapan',
    typeOfBusiness: 'Restaurant / Dine-in',
    province: 'Kalimantan Timur',
    ktpStatus: 'Verified',
    picName: 'Darmawan Putra',
    birthDate: '1983-04-23',
    contact: '081255443316',
    email: 'darmawan@kepitingbpn.id',
    joinDate: '2026-11-25',
    lastLogin: '2026-12-21',
    invDate: '2026-11-25',
    endDate: '2027-11-25',
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Sinta Maharani',
    leadSource: 'Direct Sales',
    salesRevenue: 5100000,
    referralDevice: 600000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001008616', nmid: 'ID102600018616', qrisType: 'DYNAMIC', subDate: '2026-11-27', qrisStatus: 'Process', usageStatus: 'Not Yet', supportName: 'Putri Wulandari', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-SMG-017',
    merchantName: 'Roti Bakar Simpang Lima',
    typeOfBusiness: 'Quick Service / Bakery',
    province: 'Jawa Tengah',
    ktpStatus: 'Verified',
    picName: 'Wahyu Utomo',
    birthDate: '1994-11-30',
    contact: '085722334417',
    email: 'wahyu@rotibakarsl.id',
    joinDate: '2026-12-02',
    lastLogin: '2026-12-22',
    invDate: '2026-12-02',
    endDate: '2027-03-02',
    durasi: 3,
    renewal: false,
    merchantOnboard: false,
    posStatus: 'Trial',
    salesName: 'Nadia Kusuma',
    leadSource: 'Instagram Ads',
    salesRevenue: 750000,
    referralDevice: 0,
    mids: [
      { pjpProvider: 'OTHER', mid: 'BNK440101717', nmid: '', qrisType: 'STATIC', subDate: '2026-12-03', qrisStatus: 'On-boarding', usageStatus: 'Not Yet', supportName: 'Reza Mahendra', supportStatus: 'Hold', supportReason: 'Menunggu foto outlet & KTP jelas', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BTM-018',
    merchantName: 'Harbour Mart Nagoya',
    typeOfBusiness: 'Retail & Minimarket',
    province: 'Kepulauan Riau',
    ktpStatus: 'Verified',
    picName: 'Hendy Lim',
    birthDate: '1988-07-04',
    contact: '081377665518',
    email: 'hendy@harbourmart.id',
    joinDate: '2026-12-06',
    lastLogin: '2026-12-22',
    invDate: '2026-12-06',
    endDate: '2027-12-06',
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Sinta Maharani',
    leadSource: 'Partner PJP',
    salesRevenue: 6600000,
    referralDevice: 600000,
    mids: [
      { pjpProvider: 'NETZME', mid: 'NZM880101818', nmid: 'ID202600089818', qrisType: 'DYNAMIC', subDate: '2026-12-07', qrisStatus: 'Testing', usageStatus: 'Infrequent', supportName: 'Fajar Hidayat', supportStatus: 'Done', supportReason: 'Dokumen lengkap & terverifikasi', isPrimary: true },
      { pjpProvider: 'DANA', mid: '216620001009018', nmid: '', qrisType: 'DYNAMIC', subDate: '2026-12-09', qrisStatus: 'On-boarding', usageStatus: 'Not Yet', supportName: 'Putri Wulandari', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: false },
    ],
  },
  {
    outletId: 'LP-JKT-019',
    merchantName: 'Gelato Cortado Pantai Indah',
    typeOfBusiness: 'Cafe & Coffee Shop',
    province: 'DKI Jakarta',
    ktpStatus: 'Verified',
    picName: 'Jessica Wijaya',
    birthDate: '1997-02-14',
    contact: '081299001119',
    email: 'jessica@gelatocortado.id',
    joinDate: '2026-12-11',
    lastLogin: '2026-12-22',
    invDate: '2026-12-11',
    endDate: '2027-12-11',
    durasi: 12,
    renewal: false,
    merchantOnboard: false,
    posStatus: 'Process',
    salesName: 'Raka Pratama',
    leadSource: 'Referral Merchant',
    salesRevenue: 4800000,
    referralDevice: 300000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001009419', nmid: '', qrisType: 'DYNAMIC', subDate: '2026-12-12', qrisStatus: 'On-boarding', usageStatus: 'Not Yet', supportName: 'Fajar Hidayat', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: true },
    ],
  },
  {
    outletId: 'LP-BTN-020',
    merchantName: 'Klinik Cantik Bintaro',
    typeOfBusiness: 'Pharmacy & Clinic',
    province: 'Banten',
    ktpStatus: 'Verified',
    picName: 'Dr. Nadia Sari',
    birthDate: '1986-09-09',
    contact: '081188776620',
    email: 'admin@klinikbintaro.id',
    joinDate: '2026-12-15',
    lastLogin: '2026-12-22',
    invDate: '2026-12-15',
    endDate: '2027-12-15',
    durasi: 12,
    renewal: false,
    merchantOnboard: true,
    posStatus: 'Active',
    salesName: 'Bagus Wijaya',
    leadSource: 'Direct Sales',
    salesRevenue: 9000000,
    referralDevice: 1200000,
    mids: [
      { pjpProvider: 'DANA', mid: '216620001009820', nmid: 'ID102600019820', qrisType: 'DYNAMIC', subDate: '2026-12-16', qrisStatus: 'Process', usageStatus: 'Not Yet', supportName: 'Dewi Kartika', supportStatus: 'Hold', supportReason: 'Pending verifikasi PJP', isPrimary: true },
      { pjpProvider: 'NETZME', mid: 'NZM880102020', nmid: '', qrisType: 'STATIC', subDate: '2026-12-18', qrisStatus: 'On-boarding', usageStatus: 'Not Yet', supportName: 'Putri Wulandari', supportStatus: 'Hold', supportReason: 'Menunggu foto outlet & KTP jelas', isPrimary: false },
    ],
  },
];

let seedPromise: Promise<void> | null = null;

export async function ensureSeedData(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeedInternal().catch((err) => {
    seedPromise = null;
    console.error('Seed initialization failed:', err);
  });
  return seedPromise;
}

async function runSeedInternal(): Promise<void> {
  // 1. Seed default role permissions (idempotent)
  const permRows = USER_ROLES.flatMap((role) =>
    MODULE_KEYS.map((moduleKey) => {
      const [canView, canCreate, canEdit, canDelete, canExport] = DEFAULT_ROLE_MATRIX[role][moduleKey];
      return { role, moduleKey, canView, canCreate, canEdit, canDelete, canExport };
    }),
  );
  await db
    .insert(rolePermissions)
    .values(permRows)
    .onConflictDoNothing({ target: [rolePermissions.role, rolePermissions.moduleKey] });

  // 2. Seed master references (idempotent)
  const refRows = Object.entries(SEED_REFERENCES).flatMap(([category, items]) =>
    items.map((item) => ({
      category,
      value: item.value,
      description: item.description ?? '',
      isActive: true,
    })),
  );
  await db
    .insert(masterReferences)
    .values(refRows)
    .onConflictDoNothing({ target: [masterReferences.category, masterReferences.value] });

  // 3. Seed admin account ONLY if SEED_ADMIN_PASSWORD env var is set
  const envAdminPass = process.env['SEED_ADMIN_PASSWORD']?.trim();
  if (envAdminPass) {
    const hash = await bcrypt.hash(envAdminPass, 12);
    const existingAdmin = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'andaru@lunapos.id'))
      .limit(1);
    if (!existingAdmin.length) {
      await db.insert(users).values({
        name: 'Andaru',
        email: 'andaru@lunapos.id',
        passwordHash: hash,
        role: 'ADMIN',
        division: 'Operations & IT',
        area: 'Head Office Jakarta',
        isActive: true,
      });
    } else {
      await db
        .update(users)
        .set({ passwordHash: hash, role: 'ADMIN', isActive: true })
        .where(eq(users.id, existingAdmin[0].id));
    }
  }

  // 4. Seed team directory records (passwordHash null = cannot log in via password until Admin sets it)
  await db
    .insert(users)
    .values([
      {
        name: 'Raka Pratama',
        email: 'raka.pratama@lunapos.id',
        passwordHash: null,
        role: 'SALES',
        division: 'Commercial',
        area: 'Jakarta Selatan',
        isActive: true,
      },
      {
        name: 'Nadia Kusuma',
        email: 'nadia.kusuma@lunapos.id',
        passwordHash: null,
        role: 'MANAGER',
        division: 'Commercial',
        area: 'Bandung Raya',
        isActive: true,
      },
      {
        name: 'Fajar Hidayat',
        email: 'fajar.hidayat@lunapos.id',
        passwordHash: null,
        role: 'SUPPORT_DGP',
        division: 'Digital Payment (DGP)',
        area: 'Head Office Jakarta',
        isActive: true,
      },
      {
        name: 'Rina Anggraini',
        email: 'rina.finance@lunapos.id',
        passwordHash: null,
        role: 'FINANCE',
        division: 'Finance & Billing',
        area: 'Head Office Jakarta',
        isActive: true,
      },
    ])
    .onConflictDoNothing({ target: users.email });

  // 5. Seed initial merchants ONLY when explicitly opted in via SEED_SAMPLE_MERCHANTS=true
  // (keeps a cleaned/empty merchants table from silently repopulating on restart)
  const shouldSeedSampleMerchants = process.env.SEED_SAMPLE_MERCHANTS === 'true';
  const [{ value: merchantCount }] = await db.select({ value: count() }).from(merchants);
  if (shouldSeedSampleMerchants && Number(merchantCount) === 0) {
    let totalMids = 0;
    for (const [idx, spec] of SEED_MERCHANTS.entries()) {
      const parentMerchantId = spec.merchantId ?? `MRC-${String(idx + 1).padStart(3, '0')}`;
      const [insertedMerchant] = await db
        .insert(merchants)
        .values({
          merchantId: parentMerchantId,
          outletId: spec.outletId,
          merchantName: spec.merchantName,
          typeOfBusiness: spec.typeOfBusiness,
          province: spec.province,
          ktpStatus: spec.ktpStatus,
          picName: spec.picName,
          birthDate: spec.birthDate,
          contact: spec.contact,
          contact62: formatContact62(spec.contact),
          email: spec.email,
          joinDate: spec.joinDate,
          lastLogin: spec.lastLogin,
        })
        .onConflictDoNothing({ target: merchants.outletId })
        .returning({ id: merchants.id });

      if (!insertedMerchant) continue;

      const { netSales, mrr } = calculateBilling(
        spec.salesRevenue,
        spec.referralDevice,
        spec.durasi,
      );
      const lifetime = calculateLifetimeMonths(spec.invDate, spec.endDate);

      if (spec.renewal) {
        const prevRev = Math.max(0, Math.round((spec.salesRevenue * 0.9) / 10000) * 10000);
        const prevRef = Math.max(0, Math.round((spec.referralDevice * 0.8) / 10000) * 10000);
        const prevBilling = calculateBilling(prevRev, prevRef, spec.durasi);
        const invD = new Date(`${spec.invDate}T00:00:00Z`);
        invD.setUTCMonth(invD.getUTCMonth() - spec.durasi);
        const prevInvDate = invD.toISOString().slice(0, 10);

        await db.insert(subscriptions).values([
          {
            merchantId: insertedMerchant.id,
            transactionType: 'NEW_SUBSCRIPTION',
            periodSequence: 1,
            isCurrent: false,
            invDate: prevInvDate,
            endDate: spec.invDate,
            lifetime: spec.durasi,
            durasi: spec.durasi,
            renewal: false,
            merchantOnboard: true,
            posStatus: 'Active',
            salesName: spec.salesName,
            leadSource: spec.leadSource,
            salesRevenue: prevRev,
            referralDevice: prevRef,
            netSales: prevBilling.netSales,
            mrr: prevBilling.mrr,
            suspendFuDate: null,
            merchantSuspendNote: '',
            suspendNote: '',
          },
          {
            merchantId: insertedMerchant.id,
            transactionType: 'RENEWAL',
            periodSequence: 2,
            isCurrent: true,
            invDate: spec.invDate,
            endDate: spec.endDate,
            lifetime,
            durasi: spec.durasi,
            renewal: true,
            merchantOnboard: spec.merchantOnboard,
            posStatus: spec.posStatus,
            salesName: spec.salesName,
            leadSource: spec.leadSource,
            salesRevenue: spec.salesRevenue,
            referralDevice: spec.referralDevice,
            netSales,
            mrr,
            suspendFuDate: spec.suspendFuDate ?? null,
            merchantSuspendNote: spec.merchantSuspendNote ?? '',
            suspendNote: spec.suspendNote ?? '',
          },
        ]);
      } else {
        await db.insert(subscriptions).values({
          merchantId: insertedMerchant.id,
          transactionType: 'NEW_SUBSCRIPTION',
          periodSequence: 1,
          isCurrent: true,
          invDate: spec.invDate,
          endDate: spec.endDate,
          lifetime,
          durasi: spec.durasi,
          renewal: false,
          merchantOnboard: spec.merchantOnboard,
          posStatus: spec.posStatus,
          salesName: spec.salesName,
          leadSource: spec.leadSource,
          salesRevenue: spec.salesRevenue,
          referralDevice: spec.referralDevice,
          netSales,
          mrr,
          suspendFuDate: spec.suspendFuDate ?? null,
          merchantSuspendNote: spec.merchantSuspendNote ?? '',
          suspendNote: spec.suspendNote ?? '',
        });
      }

      if (spec.mids.length > 0) {
        await db
          .insert(merchantQrisMids)
          .values(
            spec.mids.map((m) => ({
              merchantId: insertedMerchant.id,
              outletId: spec.outletId,
              pjpProvider: m.pjpProvider,
              mid: m.mid,
              nmid: m.nmid,
              qrisType: m.qrisType,
              subDate: m.subDate,
              qrisStatus: m.qrisStatus,
              usageStatus: m.usageStatus,
              supportName: m.supportName,
              supportStatus: m.supportStatus,
              supportReason: m.supportReason,
              isPrimary: m.isPrimary,
            })),
          )
          .onConflictDoNothing({
            target: [
              merchantQrisMids.outletId,
              merchantQrisMids.pjpProvider,
              merchantQrisMids.mid,
            ],
          });
        totalMids += spec.mids.length;
      }
    }

    await db.insert(backupLogs).values({
      triggeredByName: 'System Migration',
      format: 'XLSX',
      rowCount: SEED_MERCHANTS.length,
      midCount: totalMids,
      status: 'SUCCESS',
      notes: 'Initial Luna POS Master Data snapshot imported into LUNAHD.',
    });

    await db.insert(auditLogs).values({
      userName: 'System Migration',
      moduleKey: 'merchants',
      action: 'IMPORT',
      recordId: 'INITIAL_SEED',
      details: `Seeded ${SEED_MERCHANTS.length} outlets and ${totalMids} QRIS MID records.`,
    });
  }
}
