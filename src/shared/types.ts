export type UserRole = 'ADMIN' | 'MANAGER' | 'SALES' | 'SUPPORT_DGP' | 'FINANCE';

export type ModuleKey =
  | 'dashboard'
  | 'deep_analytics'
  | 'merchants'
  | 'billing'
  | 'qris_mid'
  | 'backup'
  | 'references'
  | 'users'
  | 'audit_logs';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'IMPORT'
  | 'EXPORT'
  | 'LOGIN'
  | 'PERMISSION_CHANGE';

export type AuditModuleKey =
  | 'merchants'
  | 'billing'
  | 'qris_mid'
  | 'backup'
  | 'references'
  | 'users'
  | 'auth'
  | 'audit_logs';

export interface AuditFieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export type ReferenceCategory =
  | 'TYPE_OF_BUSINESS'
  | 'PROVINCE'
  | 'LEAD_SOURCE'
  | 'SALES_NAME'
  | 'SALES_AREA'
  | 'SUPPORT_NAME'
  | 'SUPPORT_STATUS'
  | 'SUPPORT_REASON'
  | 'SUSPEND_NOTE'
  | 'TRX_STATUS'
  | 'QRIS_DANA_STATUS'
  | 'PJP_PROVIDER';

export interface PermissionEntry {
  role: UserRole;
  moduleKey: ModuleKey;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
}

export interface ModulePermissions {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
}

export type PermissionMap = Record<ModuleKey, ModulePermissions>;

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  division: string;
  area: string;
  isActive: boolean;
  createdAt?: string;
  permissions: PermissionMap;
}

export type SubscriptionTransactionType = 'NEW_SUBSCRIPTION' | 'RENEWAL';

export interface SubscriptionRecord {
  id: string;
  merchantId: string;
  transactionType: SubscriptionTransactionType;
  periodSequence: number;
  isCurrent: boolean;
  invDate: string | null;
  endDate: string | null;
  lifetime: number;
  durasi: number;
  renewal: boolean;
  merchantOnboard: boolean;
  posStatus: string;
  salesName: string;
  leadSource: string;
  salesRevenue: number;
  referralDevice: number;
  netSales: number;
  mrr: number;
  suspendFuDate: string | null;
  merchantSuspendNote: string;
  suspendNote: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface QrisMidRecord {
  id: string;
  merchantId: string;
  parentMerchantId?: string;
  outletId: string;
  pjpProvider: string;
  mid: string;
  nmid: string;
  qrisType: 'DYNAMIC' | 'STATIC' | string;
  subDate: string | null;
  qrisStatus: string;
  usageStatus: string;
  supportName: string;
  supportStatus: string;
  supportReason: string;
  isPrimary: boolean;
  updatedAt?: string;
}

export interface DuplicateFlags {
  outletId: boolean;
  contact: boolean;
  email: boolean;
  mid: boolean;
}

export interface MerchantGroupOption {
  merchantId: string;
  merchantName: string;
  outletCount: number;
}

export interface SiblingOutletSummary {
  id: string;
  merchantId: string;
  outletId: string;
  merchantName: string;
  province: string;
  posStatus: string;
  primaryPjp: string;
  primaryMid: string;
}

export interface MerchantWithDetails {
  id: string;
  merchantId: string;
  outletId: string;
  merchantName: string;
  merchantOutletCount?: number;
  typeOfBusiness: string;
  province: string;
  city: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  ktpStatus: string;
  picName: string;
  birthDate: string | null;
  contact: string;
  contact62: string;
  email: string;
  joinDate: string | null;
  lastLogin: string | null;
  createdAt: string;
  updatedAt: string;
  subscription: SubscriptionRecord | null;
  subscriptions: SubscriptionRecord[];
  totalLifetime: number;
  totalNetSales: number;
  qrisMids: QrisMidRecord[];
  primaryPjp: string;
  primaryMid: string;
  extraMidCount: number;
  duplicates?: DuplicateFlags;
}

export interface MasterReference {
  id: string;
  category: ReferenceCategory;
  value: string;
  description: string;
  isActive: boolean;
  createdAt?: string;
}

export interface BackupLogEntry {
  id: string;
  triggeredByName: string;
  format: string;
  rowCount: number;
  midCount: number;
  status: string;
  notes: string | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  userName: string;
  userEmail: string;
  userRole: string;
  moduleKey: string;
  action: AuditAction | string;
  entityType: string;
  entityId: string | null;
  entityLabel: string;
  changes: AuditFieldChange[];
  ipAddress: string;
  userAgent: string;
  recordId: string | null;
  details: string | null;
  createdAt: string;
}

export interface DashboardKPIs {
  mrr: number;
  totalNetSales: number;
  totalOutlet: number;
  uniqueMerchants: number;
  newOutlet: number;
  paidExtend: number;
  process: number;
  suspend: number;
  qrisTotalOutlet: number;
  qrisOnboarding: number;
}

export interface RegionalMapPoint {
  id: string;
  merchantId: string;
  outletId: string;
  merchantName: string;
  province: string;
  city: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
  posStatus: string;
  primaryPjp: string;
  primaryMid: string;
  mrr: number;
}

export interface ProvinceCoverageEntry {
  province: string;
  outletCount: number;
  activeMrr: number;
  mappedCount: number;
}

export interface ChurnTrendPoint {
  month: string;
  label: string;
  activeAtStart: number;
  churnedCount: number;
  churnedMrr: number;
  outletChurnRate: number;
  retentionRate: number;
}

export interface ChurnReasonEntry {
  reason: string;
  outletCount: number;
  lostMrr: number;
  sharePct: number;
}

export interface ChurnAnalyticsSummary {
  periodFrom: string;
  periodTo: string;
  activeAtStartCount: number;
  startingActiveMrr: number;
  churnedCount: number;
  churnedMrr: number;
  outletChurnRate: number;
  mrrChurnRate: number;
  retentionRate: number;
  monthlyTrend: ChurnTrendPoint[];
  reasons: ChurnReasonEntry[];
}

export interface LtvMerchantEntry {
  brandKey: string;
  merchantId: string;
  merchantName: string;
  isUnlinked: boolean;
  outletCount: number;
  activeOutletCount: number;
  totalLifetimeMonths: number;
  activeMrr: number;
  totalHistoricalLtv: number;
}

export interface LtvSegmentEntry {
  segment: string;
  outletCount: number;
  activeOutlets: number;
  avgHistoricalLtv: number;
  arpu: number;
  totalHistoricalLtv: number;
}

export interface LtvAnalyticsSummary {
  arpu: number;
  activeOutletCount: number;
  totalOutletCount: number;
  avgLifespanMonths: number;
  avgHistoricalLtv: number;
  projectedLtv: number | null;
  monthlyChurnRatePct: number;
  topMerchants: LtvMerchantEntry[];
  byBusinessType: LtvSegmentEntry[];
  byProvince: LtvSegmentEntry[];
  byLeadSource: LtvSegmentEntry[];
}

export interface DeepAnalyticsData {
  churn: ChurnAnalyticsSummary;
  ltv: LtvAnalyticsSummary;
}

export interface DashboardData {
  kpis: DashboardKPIs;
  monthlyTrend: Array<{
    month: string;
    mrr: number;
    netSales: number;
    newOutlets: number;
  }>;
  posStatusBreakdown: Array<{
    name: string;
    value: number;
    color: string;
  }>;
  qrisFunnelByPjp: Array<{
    pjp: string;
    onboarding: number;
    process: number;
    testing: number;
    active: number;
    rejected: number;
  }>;
  regionalMap: {
    totalOutlets: number;
    mappedCount: number;
    unmappedCount: number;
    points: RegionalMapPoint[];
    provinces: ProvinceCoverageEntry[];
  };
}

export type RenewalAlertBucket =
  | 'OVERDUE'
  | 'SUSPEND_FU'
  | 'DUE_30'
  | 'DUE_60'
  | 'DUE_90'
  | 'HEALTHY';

export interface RenewalQueueItem {
  merchant: MerchantWithDetails;
  bucket: RenewalAlertBucket;
  daysToEnd: number | null;
  daysToSuspendFu: number | null;
  isOverdueFu: boolean;
  urgencyRank: number;
  whatsappUrl: string | null;
}

export interface RenewalsSummary {
  overdueCount: number;
  due30Count: number;
  due60Count: number;
  due90Count: number;
  suspendCount: number;
  overdueFollowUps: number;
  overdueMrr: number;
  due30Mrr: number;
  due60Mrr: number;
  due90Mrr: number;
  suspendMrr: number;
  totalAlertCount: number;
  totalMrrAtRisk: number;
}

export interface RenewalsResponse {
  today: string;
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
  summary: RenewalsSummary;
  items: RenewalQueueItem[];
}

export type QrisSlaBucket =
  | 'BREACHED'
  | 'AT_RISK'
  | 'ON_TRACK'
  | 'UNKNOWN'
  | 'REJECTED'
  | 'COMPLETED';

export interface QrisQueueItem {
  mid: QrisMidRecord;
  merchantUuid: string;
  merchantId: string;
  outletId: string;
  merchantName: string;
  province: string;
  posStatus: string;
  picName: string;
  contact62: string;
  slaBucket: QrisSlaBucket;
  ageDays: number | null;
  urgencyRank: number;
}

export interface QrisQueueSummary {
  totalMids: number;
  pendingCount: number;
  onboardingCount: number;
  processCount: number;
  testingCount: number;
  activeCount: number;
  rejectedCount: number;
  holdOrRejectSupportCount: number;
  breachedCount: number;
  atRiskCount: number;
  onTrackCount: number;
  unknownSlaCount: number;
}

export interface QrisQueueResponse {
  today: string;
  summary: QrisQueueSummary;
  items: QrisQueueItem[];
}

export interface BrandOverviewOutlet {
  id: string;
  outletId: string;
  merchantName: string;
  province: string;
  city: string | null;
  posStatus: string;
  mrr: number;
  totalNetSales: number;
  totalLifetime: number;
  primaryPjp: string;
  primaryMid: string;
  midCount: number;
  endDate: string | null;
  salesName: string;
}

export interface BrandOverviewItem {
  brandKey: string;
  merchantId: string;
  brandName: string;
  isUnlinked: boolean;
  outletCount: number;
  activeOutlets: number;
  processOutlets: number;
  trialOutlets: number;
  suspendOutlets: number;
  activeMrr: number;
  totalNetSales: number;
  maxLifetime: number;
  totalMids: number;
  provinces: string[];
  pjpProviders: string[];
  outlets: BrandOverviewOutlet[];
}

export interface BrandsOverviewResponse {
  summary: {
    totalBrands: number;
    multiOutletBrands: number;
    totalOutlets: number;
    totalActiveMrr: number;
  };
  items: BrandOverviewItem[];
}

export interface SecurityActivityEvent {
  id: string;
  kind: 'LOGIN_SUCCESS' | 'LOGIN_FAILURE' | 'RATE_LIMIT_BLOCKED';
  actorName: string;
  actorEmail: string;
  actorRole: string;
  ipAddress: string;
  label: string;
  details: string;
  createdAt: string;
}

export interface SecurityActivitySummary {
  windowDays: number;
  successfulLogins7d: number;
  failedLogins7d: number;
  blockedEvents7d: number;
  uniqueUsers24h: number;
  recentEvents: SecurityActivityEvent[];
}

export const MODULE_LABELS: Record<ModuleKey, string> = {
  dashboard: 'Dashboard',
  deep_analytics: 'Deep Analytics',
  merchants: 'Merchants',
  billing: 'Billing & MRR',
  qris_mid: 'QRIS Multi-MID',
  backup: 'Backup & Export',
  references: 'Master References',
  users: 'Users & RBAC',
  audit_logs: 'Audit Logs',
};

export const REFERENCE_CATEGORY_LABELS: Record<ReferenceCategory, string> = {
  TYPE_OF_BUSINESS: 'Type of Business',
  PROVINCE: 'Province',
  LEAD_SOURCE: 'Lead Source',
  SALES_NAME: 'Sales Name',
  SALES_AREA: 'Sales Area',
  SUPPORT_NAME: 'Support Name (DGP)',
  SUPPORT_STATUS: 'Support Status',
  SUPPORT_REASON: 'Support Reason',
  SUSPEND_NOTE: 'Suspend Note',
  TRX_STATUS: 'TRX Usage Status',
  QRIS_DANA_STATUS: 'QRIS Status',
  PJP_PROVIDER: 'PJP Provider',
};
