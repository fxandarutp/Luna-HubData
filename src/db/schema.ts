import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const USER_ROLES = ['ADMIN', 'MANAGER', 'SALES', 'SUPPORT_DGP', 'FINANCE'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const MODULE_KEYS = [
  'dashboard',
  'deep_analytics',
  'merchants',
  'billing',
  'qris_mid',
  'backup',
  'references',
  'users',
  'audit_logs',
] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export const AUDIT_ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'IMPORT',
  'EXPORT',
  'LOGIN',
  'PERMISSION_CHANGE',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const REFERENCE_CATEGORIES = [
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
] as const;
export type ReferenceCategory = (typeof REFERENCE_CATEGORIES)[number];

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  firebaseUid: text('firebase_uid').unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('SALES'),
  division: text('division').notNull().default('Commercial'),
  area: text('area').notNull().default('Jakarta'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    role: text('role').notNull(),
    moduleKey: text('module_key').notNull(),
    canView: boolean('can_view').notNull().default(false),
    canCreate: boolean('can_create').notNull().default(false),
    canEdit: boolean('can_edit').notNull().default(false),
    canDelete: boolean('can_delete').notNull().default(false),
    canExport: boolean('can_export').notNull().default(false),
  },
  (table) => [
    uniqueIndex('role_permissions_role_module_uidx').on(table.role, table.moduleKey),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    userName: text('user_name').notNull().default('System'),
    userEmail: text('user_email').notNull().default(''),
    userRole: text('user_role').notNull().default('SYSTEM'),
    moduleKey: text('module_key').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull().default(''),
    entityId: text('entity_id'),
    entityLabel: text('entity_label').notNull().default(''),
    changes: jsonb('changes')
      .$type<Array<{ field: string; before: unknown; after: unknown }>>()
      .notNull()
      .default([]),
    ipAddress: text('ip_address').notNull().default(''),
    userAgent: text('user_agent').notNull().default(''),
    recordId: text('record_id'),
    details: text('details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_created_at_idx').on(table.createdAt),
    index('audit_logs_entity_id_idx').on(table.entityId),
    index('audit_logs_module_action_idx').on(table.moduleKey, table.action),
  ],
);

export const backupLogs = pgTable('backup_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  triggeredBy: uuid('triggered_by').references(() => users.id, { onDelete: 'set null' }),
  triggeredByName: text('triggered_by_name').notNull().default('System'),
  format: text('format').notNull(),
  rowCount: integer('row_count').notNull().default(0),
  midCount: integer('mid_count').notNull().default(0),
  status: text('status').notNull().default('SUCCESS'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const masterReferences = pgTable(
  'master_references',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    category: text('category').notNull(),
    value: text('value').notNull(),
    description: text('description').default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('master_references_category_value_uidx').on(table.category, table.value),
  ],
);

export const merchants = pgTable(
  'merchants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: text('merchant_id').notNull().default(''),
    outletId: text('outlet_id').notNull().unique(),
    merchantName: text('merchant_name').notNull(),
    typeOfBusiness: text('type_of_business').default(''),
    province: text('province').default(''),
    city: text('city'),
    address: text('address'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    ktpStatus: text('ktp_status').default('Verified'),
    picName: text('pic_name').default(''),
    birthDate: text('birth_date'),
    contact: text('contact').default(''),
    contact62: text('contact_62').default(''),
    email: text('email').default(''),
    joinDate: text('join_date'),
    lastLogin: text('last_login'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('merchants_merchant_id_idx').on(table.merchantId),
    index('merchants_created_at_id_idx').on(table.createdAt.desc(), table.id.asc()),
    index('merchants_province_idx').on(table.province),
    index('merchants_type_of_business_idx').on(table.typeOfBusiness),
    index('merchants_join_date_idx').on(table.joinDate),
    index('merchants_contact_62_idx').on(table.contact62),
    index('merchants_email_idx').on(table.email),
    index('merchants_merchant_id_lower_idx').on(sql`lower(trim(coalesce(${table.merchantId}, '')))`),
    index('merchants_outlet_id_lower_idx').on(sql`lower(trim(${table.outletId}))`),
    index('merchants_merchant_id_outlet_idx').on(table.merchantId, table.outletId),
    index('merchants_name_trgm_idx').using('gin', sql`${table.merchantName} gin_trgm_ops`),
    index('merchants_outlet_trgm_idx').using('gin', sql`${table.outletId} gin_trgm_ops`),
    index('merchants_code_trgm_idx').using('gin', sql`${table.merchantId} gin_trgm_ops`),
    index('merchants_email_trgm_idx').using('gin', sql`${table.email} gin_trgm_ops`),
  ],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .references(() => merchants.id, { onDelete: 'cascade' })
      .notNull(),
    transactionType: text('transaction_type').notNull().default('NEW_SUBSCRIPTION'),
    periodSequence: integer('period_sequence').notNull().default(1),
    isCurrent: boolean('is_current').notNull().default(true),
    invDate: text('inv_date'),
    endDate: text('end_date'),
    lifetime: integer('lifetime').notNull().default(0),
    durasi: integer('durasi').notNull().default(0),
    renewal: boolean('renewal').notNull().default(false),
    merchantOnboard: boolean('merchant_onboard').notNull().default(false),
    posStatus: text('pos_status').notNull().default('Process'),
    salesName: text('sales_name').default(''),
    leadSource: text('lead_source').default(''),
    salesRevenue: doublePrecision('sales_revenue').notNull().default(0),
    referralDevice: doublePrecision('referral_device').notNull().default(0),
    netSales: doublePrecision('net_sales').notNull().default(0),
    mrr: doublePrecision('mrr').notNull().default(0),
    suspendFuDate: text('suspend_fu_date'),
    merchantSuspendNote: text('merchant_suspend_note').default(''),
    suspendNote: text('suspend_note').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('subscriptions_merchant_current_idx').on(
      table.merchantId,
      table.isCurrent.desc(),
      table.periodSequence.desc(),
      table.invDate.desc(),
      table.createdAt.desc(),
    ),
    index('subscriptions_merchant_net_sales_idx').on(table.merchantId, table.netSales),
    index('subscriptions_pos_status_merchant_idx').on(table.posStatus, table.merchantId),
    index('subscriptions_sales_name_idx').on(table.salesName),
    index('subscriptions_lead_source_idx').on(table.leadSource),
    index('subscriptions_inv_date_idx').on(table.invDate),
    index('subscriptions_inv_date_merchant_idx').on(table.invDate, table.merchantId),
    index('subscriptions_merchant_inv_date_idx').on(table.merchantId, table.invDate),
    index('subscriptions_end_date_idx').on(table.endDate),
    index('subscriptions_sales_trgm_idx').using('gin', sql`${table.salesName} gin_trgm_ops`),
  ],
);

export const merchantQrisMids = pgTable(
  'merchant_qris_mids',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    merchantId: uuid('merchant_id')
      .references(() => merchants.id, { onDelete: 'cascade' })
      .notNull(),
    outletId: text('outlet_id').notNull(),
    pjpProvider: text('pjp_provider').notNull(),
    mid: text('mid').notNull(),
    nmid: text('nmid').default(''),
    qrisType: text('qris_type').notNull().default('DYNAMIC'),
    subDate: text('sub_date'),
    qrisStatus: text('qris_status').notNull().default('On-boarding'),
    usageStatus: text('usage_status').notNull().default('Not Yet'),
    supportName: text('support_name').default(''),
    supportStatus: text('support_status').notNull().default('Hold'),
    supportReason: text('support_reason').default(''),
    isPrimary: boolean('is_primary').notNull().default(false),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('merchant_qris_mids_outlet_pjp_mid_uidx').on(
      table.outletId,
      table.pjpProvider,
      table.mid,
    ),
    index('merchant_qris_mids_merchant_primary_idx').on(
      table.merchantId,
      table.isPrimary.desc(),
      table.updatedAt.desc(),
    ),
    index('merchant_qris_mids_merchant_pjp_idx').on(table.merchantId, table.pjpProvider),
    index('merchant_qris_mids_pjp_status_idx').on(table.pjpProvider, table.qrisStatus),
    index('merchant_qris_mids_mid_trgm_idx').using('gin', sql`${table.mid} gin_trgm_ops`),
    index('merchant_qris_mids_nmid_trgm_idx').using('gin', sql`${table.nmid} gin_trgm_ops`),
  ],
);

export const merchantsRelations = relations(merchants, ({ many }) => ({
  subscriptions: many(subscriptions),
  qrisMids: many(merchantQrisMids),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  merchant: one(merchants, {
    fields: [subscriptions.merchantId],
    references: [merchants.id],
  }),
}));

export const merchantQrisMidsRelations = relations(merchantQrisMids, ({ one }) => ({
  merchant: one(merchants, {
    fields: [merchantQrisMids.merchantId],
    references: [merchants.id],
  }),
}));
