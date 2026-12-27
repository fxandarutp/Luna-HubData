import { Router, type Response } from 'express';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  masterReferences,
  merchantQrisMids,
  merchants,
  subscriptions,
} from '../../db/schema.ts';
import {
  logAuditEvent,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { parseLegacyMasterWorkbook } from '../excelService.ts';
import {
  calculateBilling,
  calculateLifetimeMonths,
  formatContact62,
} from '../../utils/formatters.ts';
import { formatMerchantEntityLabel } from '../../utils/audit.ts';
import { validateCoordinates } from '../../utils/geo.ts';
import { buildBrandOverview } from '../../utils/brandOverview.ts';
import {
  ANALYTICS_CACHE_KEYS,
  apiQueryCache,
  buildCanonicalCacheKey,
} from '../apiCache.ts';
import {
  fetchAllMerchantsWithDetails,
  fetchMerchantWithDetailsById,
  fetchMerchantsPageSql,
  fetchSiblingOutletsById,
  filterMerchants,
  invalidateMerchantDataCache,
  syncMerchantSubscriptionSequence,
} from '../merchantHelpers.ts';
import type {
  MerchantGroupOption,
  SubscriptionTransactionType,
} from '../../shared/types.ts';
import type { ImportSummaryCounts } from '../../utils/excelImportRules.ts';

export const merchantRouter = Router();

// Safe memory upload for large Excel imports (<= 30 MB for 20,000+ rows)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.xlsx' && ext !== '.xls') {
      cb(new Error('Only Excel (.xlsx) files are supported.'));
      return;
    }
    cb(null, true);
  },
});

const OUTLET_IMPORT_BATCH_SIZE = 300;
const SUB_ROW_INSERT_BATCH_SIZE = 500;
const MAX_RETURNED_IMPORT_ERRORS = 500;

function runExcelUpload(req: AuthRequest, res: Response): Promise<boolean> {
  return new Promise((resolve) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) {
        resolve(true);
        return;
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Excel file exceeds the 30 MB upload limit.' });
        resolve(false);
        return;
      }
      const message = err instanceof Error ? err.message : 'Unable to upload Excel file.';
      res.status(400).json({ error: message });
      resolve(false);
    });
  });
}

merchantRouter.get(
  '/merchants',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const result = await fetchMerchantsPageSql(req.query);
      res.json(result);
    } catch (err) {
      console.error('List merchants failed:', err);
      res.status(500).json({ error: 'Unable to load merchants.' });
    }
  },
);

// Autocomplete options for existing parent Merchant IDs
merchantRouter.get(
  '/merchants/groups',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const cacheKey = buildCanonicalCacheKey('merchants:groups', {}, []);
      const { value, hit } = await apiQueryCache.getOrLoad(cacheKey, async () => {
        const rows = await db
          .select({
            merchantId: merchants.merchantId,
            merchantName: merchants.merchantName,
            createdAt: merchants.createdAt,
          })
          .from(merchants)
          .orderBy(desc(merchants.createdAt));

        const map = new Map<string, MerchantGroupOption>();
        for (const r of rows) {
          const code = (r.merchantId ?? '').trim();
          if (!code) continue;
          const key = code.toLowerCase();
          const existing = map.get(key);
          if (existing) {
            existing.outletCount += 1;
          } else {
            map.set(key, {
              merchantId: code,
              merchantName: r.merchantName,
              outletCount: 1,
            });
          }
        }
        const groups = Array.from(map.values()).sort((a, b) =>
          a.merchantId.localeCompare(b.merchantId),
        );
        return { groups };
      });
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('Load merchant groups failed:', err);
      res.status(500).json({ error: 'Unable to load merchant groups.' });
    }
  },
);

// Brand Overview: aggregates all outlets grouped under one parent merchant_id
merchantRouter.get(
  '/merchants/brands',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const cacheKey = buildCanonicalCacheKey(
        'merchants:brands',
        req.query as Record<string, unknown>,
        ANALYTICS_CACHE_KEYS,
      );
      const { value, hit } = await apiQueryCache.getOrLoad(cacheKey, async () => {
        const { merchantsList } = await fetchAllMerchantsWithDetails();
        const filtered = filterMerchants(merchantsList, req.query);
        return buildBrandOverview(filtered);
      });
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('Load brand overview failed:', err);
      res.status(500).json({ error: 'Unable to load brand overview.' });
    }
  },
);

// Sibling outlets sharing the same parent merchant_id
merchantRouter.get(
  '/merchants/:id/siblings',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const siblings = await fetchSiblingOutletsById(id);
      if (siblings === null) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }
      res.json({ siblings });
    } catch (err) {
      console.error('Fetch sibling outlets failed:', err);
      res.status(500).json({ error: 'Unable to load related outlets.' });
    }
  },
);

merchantRouter.get(
  '/merchants/check-duplicate',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : '';
      const outletId = typeof req.query.outletId === 'string' ? req.query.outletId.trim() : '';
      const contact = typeof req.query.contact === 'string' ? formatContact62(req.query.contact) : '';
      const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
      const pjpProvider =
        typeof req.query.pjpProvider === 'string' ? req.query.pjpProvider.trim().toUpperCase() : '';
      const mid = typeof req.query.mid === 'string' ? req.query.mid.trim() : '';

      const warnings: string[] = [];

      // Strictly check duplicate Outlet ID (merchant_id is intentionally non-unique!)
      if (outletId) {
        const rows = await db
          .select({ id: merchants.id, merchantName: merchants.merchantName })
          .from(merchants)
          .where(
            excludeId
              ? and(eq(merchants.outletId, outletId), ne(merchants.id, excludeId))
              : eq(merchants.outletId, outletId),
          )
          .limit(1);
        if (rows.length) warnings.push(`Outlet ID "${outletId}" already exists (${rows[0].merchantName}).`);
      }

      if (contact) {
        const rows = await db
          .select({ id: merchants.id, merchantName: merchants.merchantName })
          .from(merchants)
          .where(
            excludeId
              ? and(eq(merchants.contact62, contact), ne(merchants.id, excludeId))
              : eq(merchants.contact62, contact),
          )
          .limit(1);
        if (rows.length) warnings.push(`Contact "${contact}" is already used by ${rows[0].merchantName}.`);
      }

      if (email) {
        const rows = await db
          .select({ id: merchants.id, merchantName: merchants.merchantName })
          .from(merchants)
          .where(
            excludeId
              ? and(eq(merchants.email, email), ne(merchants.id, excludeId))
              : eq(merchants.email, email),
          )
          .limit(1);
        if (rows.length) warnings.push(`Email "${email}" is already used by ${rows[0].merchantName}.`);
      }

      if (outletId && pjpProvider && mid) {
        const rows = await db
          .select({ id: merchantQrisMids.id, outletId: merchantQrisMids.outletId })
          .from(merchantQrisMids)
          .where(
            and(
              eq(merchantQrisMids.outletId, outletId),
              eq(merchantQrisMids.pjpProvider, pjpProvider),
              eq(merchantQrisMids.mid, mid),
            ),
          )
          .limit(1);
        if (rows.length) {
          warnings.push(`MID "${mid}" under PJP "${pjpProvider}" is already registered on Outlet ${rows[0].outletId}.`);
        }
      }

      res.json({ hasDuplicates: warnings.length > 0, warnings });
    } catch (err) {
      console.error('Duplicate check failed:', err);
      res.status(500).json({ error: 'Duplicate check failed.' });
    }
  },
);

// Exact single-outlet lookup (must be registered after static /merchants/* routes).
merchantRouter.get(
  '/merchants/:id',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const target = await fetchMerchantWithDetailsById(id);
      if (!target) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }
      res.json({ merchant: target });
    } catch (err) {
      console.error('Fetch merchant failed:', err);
      res.status(500).json({ error: 'Unable to load merchant.' });
    }
  },
);

const merchantInputSchema = z.object({
  merchantId: z.string().max(64).optional().default(''),
  outletId: z.string().min(1, 'Outlet ID is required.').max(64),
  merchantName: z.string().min(1, 'Merchant name is required.').max(160),
  typeOfBusiness: z.string().max(100).optional().default(''),
  province: z.string().max(100).optional().default(''),
  city: z.string().max(120).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  latitude: z.number().min(-90, 'Latitude must be between -90 and 90.').max(90, 'Latitude must be between -90 and 90.').nullable().optional(),
  longitude: z.number().min(-180, 'Longitude must be between -180 and 180.').max(180, 'Longitude must be between -180 and 180.').nullable().optional(),
  ktpStatus: z.string().max(40).optional().default('Verified'),
  picName: z.string().max(120).optional().default(''),
  birthDate: z.string().nullable().optional(),
  contact: z.string().max(40).optional().default(''),
  email: z.string().max(160).optional().default(''),
  joinDate: z.string().nullable().optional(),
  lastLogin: z.string().nullable().optional(),
  subscription: z
    .object({
      invDate: z.string().nullable().optional(),
      endDate: z.string().nullable().optional(),
      durasi: z.coerce.number().min(0).max(120).default(12),
      renewal: z.boolean().default(false),
      merchantOnboard: z.boolean().default(false),
      posStatus: z.enum(['Active', 'Suspend', 'Process', 'Trial']).default('Process'),
      salesName: z.string().max(120).optional().default(''),
      leadSource: z.string().max(120).optional().default(''),
      salesRevenue: z.coerce.number().min(0).default(0),
      referralDevice: z.coerce.number().min(0).default(0),
      suspendFuDate: z.string().nullable().optional(),
      merchantSuspendNote: z.string().max(500).optional().default(''),
      suspendNote: z.string().max(240).optional().default(''),
    })
    .optional(),
});

merchantRouter.post(
  '/merchants',
  requireAuth,
  requirePermission('merchants', 'create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = merchantInputSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid merchant payload.' });
        return;
      }

      const d = parsed.data;
      const coordCheck = validateCoordinates(d.latitude, d.longitude);
      if (!coordCheck.valid) {
        res.status(400).json({ error: coordCheck.error || 'Invalid coordinates.' });
        return;
      }
      const contact62 = formatContact62(d.contact);

      const [created] = await db
        .insert(merchants)
        .values({
          merchantId: (d.merchantId ?? '').trim(),
          outletId: d.outletId.trim(),
          merchantName: d.merchantName.trim(),
          typeOfBusiness: d.typeOfBusiness,
          province: d.province,
          city: d.city?.trim() || null,
          address: d.address?.trim() || null,
          latitude: coordCheck.lat,
          longitude: coordCheck.lng,
          ktpStatus: d.ktpStatus,
          picName: d.picName,
          birthDate: d.birthDate || null,
          contact: d.contact,
          contact62,
          email: d.email.trim().toLowerCase(),
          joinDate: d.joinDate || null,
          lastLogin: d.lastLogin || null,
        })
        .returning();

      const subInput = d.subscription;
      const { netSales, mrr } = calculateBilling(
        subInput?.salesRevenue ?? 0,
        subInput?.referralDevice ?? 0,
        subInput?.durasi ?? 0,
      );
      const lifetime = calculateLifetimeMonths(subInput?.invDate, subInput?.endDate);

      const [createdSub] = await db
        .insert(subscriptions)
        .values({
          merchantId: created.id,
          transactionType: 'NEW_SUBSCRIPTION',
          periodSequence: 1,
          isCurrent: true,
          invDate: subInput?.invDate || null,
          endDate: subInput?.endDate || null,
          lifetime,
          durasi: subInput?.durasi ?? 0,
          renewal: false,
          merchantOnboard: subInput?.merchantOnboard ?? false,
          posStatus: subInput?.posStatus ?? 'Process',
          salesName: subInput?.salesName ?? '',
          leadSource: subInput?.leadSource ?? '',
          salesRevenue: subInput?.salesRevenue ?? 0,
          referralDevice: subInput?.referralDevice ?? 0,
          netSales,
          mrr,
          suspendFuDate: subInput?.suspendFuDate || null,
          merchantSuspendNote: subInput?.merchantSuspendNote ?? '',
          suspendNote: subInput?.suspendNote ?? '',
        })
        .returning();

      const entityLabel = formatMerchantEntityLabel(
        created.merchantName,
        created.merchantId,
        created.outletId,
      );
      await logAuditEvent({
        req,
        action: 'CREATE',
        module_key: 'merchants',
        entity_type: 'merchant',
        entity_id: created.outletId,
        entity_label: entityLabel,
        record_id: created.id,
        before: null,
        after: {
          merchantId: created.merchantId,
          outletId: created.outletId,
          merchantName: created.merchantName,
          typeOfBusiness: created.typeOfBusiness,
          province: created.province,
          city: created.city,
          address: created.address,
          latitude: created.latitude,
          longitude: created.longitude,
          ktpStatus: created.ktpStatus,
          picName: created.picName,
          birthDate: created.birthDate,
          contact: created.contact,
          contact62: created.contact62,
          email: created.email,
          joinDate: created.joinDate,
          lastLogin: created.lastLogin,
        },
        details: `Created outlet ${entityLabel}`,
      });
      await logAuditEvent({
        req,
        action: 'CREATE',
        module_key: 'billing',
        entity_type: 'subscription',
        entity_id: created.outletId,
        entity_label: entityLabel,
        record_id: createdSub.id,
        before: null,
        after: {
          transactionType: createdSub.transactionType,
          periodSequence: createdSub.periodSequence,
          posStatus: createdSub.posStatus,
          invDate: createdSub.invDate,
          endDate: createdSub.endDate,
          durasi: createdSub.durasi,
          salesName: createdSub.salesName,
          leadSource: createdSub.leadSource,
          salesRevenue: createdSub.salesRevenue,
          referralDevice: createdSub.referralDevice,
          netSales: createdSub.netSales,
          mrr: createdSub.mrr,
        },
        details: `Initialized ${createdSub.transactionType === 'RENEWAL' ? 'Renewal #1' : 'New Sub'} for ${created.outletId}`,
      });
      invalidateMerchantDataCache('all');
      const fresh = await fetchMerchantWithDetailsById(created.id);
      res.status(201).json({ merchant: fresh });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'Outlet ID already exists. Please use a unique Outlet ID.' });
        return;
      }
      console.error('Create merchant failed:', err);
      res.status(500).json({ error: 'Unable to create merchant.' });
    }
  },
);

merchantRouter.put(
  '/merchants/:id',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const canEditMerchant = Boolean(req.authUser?.permissions.merchants.canEdit);
      const canEditBilling = Boolean(req.authUser?.permissions.billing.canEdit);
      if (!canEditMerchant && !canEditBilling) {
        res.status(403).json({ error: 'Forbidden: Missing edit permission for merchants or billing.' });
        return;
      }

      const id = String(req.params.id);
      const parsed = merchantInputSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
        return;
      }

      const d = parsed.data;
      const [existing] = await db.select().from(merchants).where(eq(merchants.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }

      let updatedMerchantRow = existing;
      if (canEditMerchant) {
        const nextLat = d.latitude === undefined ? existing.latitude : d.latitude;
        const nextLng = d.longitude === undefined ? existing.longitude : d.longitude;
        const coordCheck = validateCoordinates(nextLat, nextLng);
        if (!coordCheck.valid) {
          res.status(400).json({ error: coordCheck.error || 'Invalid coordinates.' });
          return;
        }
        const contactVal = d.contact !== undefined ? d.contact : existing.contact;
        const newOutletId = d.outletId ? d.outletId.trim() : existing.outletId;
        const [uRow] = await db
          .update(merchants)
          .set({
            merchantId:
              d.merchantId !== undefined ? d.merchantId.trim() : existing.merchantId,
            outletId: newOutletId,
            merchantName: d.merchantName ? d.merchantName.trim() : existing.merchantName,
            typeOfBusiness: d.typeOfBusiness ?? existing.typeOfBusiness,
            province: d.province ?? existing.province,
            city: d.city === undefined ? existing.city : d.city?.trim() || null,
            address: d.address === undefined ? existing.address : d.address?.trim() || null,
            latitude: coordCheck.lat,
            longitude: coordCheck.lng,
            ktpStatus: d.ktpStatus ?? existing.ktpStatus,
            picName: d.picName ?? existing.picName,
            birthDate: d.birthDate === undefined ? existing.birthDate : d.birthDate || null,
            contact: contactVal,
            contact62: formatContact62(contactVal),
            email: d.email !== undefined ? d.email.trim().toLowerCase() : existing.email,
            joinDate: d.joinDate === undefined ? existing.joinDate : d.joinDate || null,
            lastLogin: d.lastLogin === undefined ? existing.lastLogin : d.lastLogin || null,
            updatedAt: new Date(),
          })
          .where(eq(merchants.id, id))
          .returning();
        if (uRow) updatedMerchantRow = uRow;

        // Keep denormalized outlet_id in sync on QRIS MIDs
        if (newOutletId !== existing.outletId) {
          await db
            .update(merchantQrisMids)
            .set({ outletId: newOutletId })
            .where(eq(merchantQrisMids.merchantId, id));
        }

        const beforeMerchant: Record<string, unknown> = {
          merchantId: existing.merchantId,
          outletId: existing.outletId,
          merchantName: existing.merchantName,
          typeOfBusiness: existing.typeOfBusiness,
          province: existing.province,
          city: existing.city,
          address: existing.address,
          latitude: existing.latitude,
          longitude: existing.longitude,
          ktpStatus: existing.ktpStatus,
          picName: existing.picName,
          birthDate: existing.birthDate,
          contact: existing.contact,
          contact62: existing.contact62,
          email: existing.email,
          joinDate: existing.joinDate,
          lastLogin: existing.lastLogin,
        };
        const afterMerchant: Record<string, unknown> = {
          merchantId: updatedMerchantRow.merchantId,
          outletId: updatedMerchantRow.outletId,
          merchantName: updatedMerchantRow.merchantName,
          typeOfBusiness: updatedMerchantRow.typeOfBusiness,
          province: updatedMerchantRow.province,
          city: updatedMerchantRow.city,
          address: updatedMerchantRow.address,
          latitude: updatedMerchantRow.latitude,
          longitude: updatedMerchantRow.longitude,
          ktpStatus: updatedMerchantRow.ktpStatus,
          picName: updatedMerchantRow.picName,
          birthDate: updatedMerchantRow.birthDate,
          contact: updatedMerchantRow.contact,
          contact62: updatedMerchantRow.contact62,
          email: updatedMerchantRow.email,
          joinDate: updatedMerchantRow.joinDate,
          lastLogin: updatedMerchantRow.lastLogin,
        };
        const merchantDiffLabel = formatMerchantEntityLabel(
          updatedMerchantRow.merchantName,
          updatedMerchantRow.merchantId,
          updatedMerchantRow.outletId,
        );
        const merchantChanged = Object.keys(afterMerchant).some(
          (k) => String(beforeMerchant[k] ?? '') !== String(afterMerchant[k] ?? ''),
        );
        if (merchantChanged) {
          await logAuditEvent({
            req,
            action: 'UPDATE',
            module_key: 'merchants',
            entity_type: 'merchant',
            entity_id: updatedMerchantRow.outletId,
            entity_label: merchantDiffLabel,
            record_id: updatedMerchantRow.id,
            before: beforeMerchant,
            after: afterMerchant,
          });
        }
      }

      if (canEditBilling && d.subscription) {
        const s = d.subscription;
        const { netSales, mrr } = calculateBilling(s.salesRevenue, s.referralDevice, s.durasi);
        const lifetime = calculateLifetimeMonths(s.invDate, s.endDate);

        const [currentSub] = await db
          .select()
          .from(subscriptions)
          .where(and(eq(subscriptions.merchantId, id), eq(subscriptions.isCurrent, true)))
          .orderBy(desc(subscriptions.periodSequence))
          .limit(1);

        const [fallbackSub] = currentSub
          ? [currentSub]
          : await db
              .select()
              .from(subscriptions)
              .where(eq(subscriptions.merchantId, id))
              .orderBy(desc(subscriptions.periodSequence), desc(subscriptions.createdAt))
              .limit(1);

        const entityLabel = formatMerchantEntityLabel(
          updatedMerchantRow.merchantName,
          updatedMerchantRow.merchantId,
          updatedMerchantRow.outletId,
        );

        if (fallbackSub) {
          const [updatedSub] = await db
            .update(subscriptions)
            .set({
              invDate: s.invDate || null,
              endDate: s.endDate || null,
              lifetime,
              durasi: s.durasi,
              renewal: s.renewal,
              merchantOnboard: s.merchantOnboard,
              posStatus: s.posStatus,
              salesName: s.salesName ?? '',
              leadSource: s.leadSource ?? '',
              salesRevenue: s.salesRevenue,
              referralDevice: s.referralDevice,
              netSales,
              mrr,
              suspendFuDate: s.suspendFuDate || null,
              merchantSuspendNote: s.merchantSuspendNote ?? '',
              suspendNote: s.suspendNote ?? '',
              isCurrent: true,
              updatedAt: new Date(),
            })
            .where(eq(subscriptions.id, fallbackSub.id))
            .returning();

          const beforeSub = {
            invDate: fallbackSub.invDate,
            endDate: fallbackSub.endDate,
            lifetime: fallbackSub.lifetime,
            durasi: fallbackSub.durasi,
            renewal: fallbackSub.renewal,
            merchantOnboard: fallbackSub.merchantOnboard,
            posStatus: fallbackSub.posStatus,
            salesName: fallbackSub.salesName,
            leadSource: fallbackSub.leadSource,
            salesRevenue: fallbackSub.salesRevenue,
            referralDevice: fallbackSub.referralDevice,
            netSales: fallbackSub.netSales,
            mrr: fallbackSub.mrr,
            suspendFuDate: fallbackSub.suspendFuDate,
            merchantSuspendNote: fallbackSub.merchantSuspendNote,
            suspendNote: fallbackSub.suspendNote,
          };
          const afterSub = {
            invDate: updatedSub.invDate,
            endDate: updatedSub.endDate,
            lifetime: updatedSub.lifetime,
            durasi: updatedSub.durasi,
            renewal: updatedSub.renewal,
            merchantOnboard: updatedSub.merchantOnboard,
            posStatus: updatedSub.posStatus,
            salesName: updatedSub.salesName,
            leadSource: updatedSub.leadSource,
            salesRevenue: updatedSub.salesRevenue,
            referralDevice: updatedSub.referralDevice,
            netSales: updatedSub.netSales,
            mrr: updatedSub.mrr,
            suspendFuDate: updatedSub.suspendFuDate,
            merchantSuspendNote: updatedSub.merchantSuspendNote,
            suspendNote: updatedSub.suspendNote,
          };
          const subChanged = Object.keys(afterSub).some(
            (k) => String((beforeSub as Record<string, unknown>)[k] ?? '') !== String((afterSub as Record<string, unknown>)[k] ?? ''),
          );
          if (subChanged) {
            await logAuditEvent({
              req,
              action: 'UPDATE',
              module_key: 'billing',
              entity_type: 'subscription',
              entity_id: updatedMerchantRow.outletId,
              entity_label: entityLabel,
              record_id: updatedSub.id,
              before: beforeSub,
              after: afterSub,
            });
          }
        } else {
          const [createdSub] = await db
            .insert(subscriptions)
            .values({
              merchantId: id,
              transactionType: s.renewal ? 'RENEWAL' : 'NEW_SUBSCRIPTION',
              periodSequence: 1,
              isCurrent: true,
              invDate: s.invDate || null,
              endDate: s.endDate || null,
              lifetime,
              durasi: s.durasi,
              renewal: s.renewal,
              merchantOnboard: s.merchantOnboard,
              posStatus: s.posStatus,
              salesName: s.salesName ?? '',
              leadSource: s.leadSource ?? '',
              salesRevenue: s.salesRevenue,
              referralDevice: s.referralDevice,
              netSales,
              mrr,
              suspendFuDate: s.suspendFuDate || null,
              merchantSuspendNote: s.merchantSuspendNote ?? '',
              suspendNote: s.suspendNote ?? '',
            })
            .returning();
          await logAuditEvent({
            req,
            action: 'CREATE',
            module_key: 'billing',
            entity_type: 'subscription',
            entity_id: updatedMerchantRow.outletId,
            entity_label: entityLabel,
            record_id: createdSub.id,
            before: null,
            after: {
              transactionType: createdSub.transactionType,
              periodSequence: createdSub.periodSequence,
              posStatus: createdSub.posStatus,
              invDate: createdSub.invDate,
              endDate: createdSub.endDate,
              durasi: createdSub.durasi,
              salesName: createdSub.salesName,
              salesRevenue: createdSub.salesRevenue,
              referralDevice: createdSub.referralDevice,
              netSales: createdSub.netSales,
              mrr: createdSub.mrr,
            },
          });
        }
      }

      invalidateMerchantDataCache('merchant');
      const fresh = await fetchMerchantWithDetailsById(id);
      res.json({ merchant: fresh });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'Outlet ID already exists on another merchant.' });
        return;
      }
      console.error('Update merchant failed:', err);
      res.status(500).json({ error: 'Unable to update merchant.' });
    }
  },
);

merchantRouter.delete(
  '/merchants/:id',
  requireAuth,
  requirePermission('merchants', 'delete'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const [deleted] = await db
        .delete(merchants)
        .where(eq(merchants.id, id))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }
      invalidateMerchantDataCache('all');
      const deletedLabel = formatMerchantEntityLabel(
        deleted.merchantName,
        deleted.merchantId,
        deleted.outletId,
      );
      await logAuditEvent({
        req,
        action: 'DELETE',
        module_key: 'merchants',
        entity_type: 'merchant',
        entity_id: deleted.outletId,
        entity_label: deletedLabel,
        record_id: deleted.id,
        before: {
          merchantId: deleted.merchantId,
          outletId: deleted.outletId,
          merchantName: deleted.merchantName,
          typeOfBusiness: deleted.typeOfBusiness,
          province: deleted.province,
          ktpStatus: deleted.ktpStatus,
          picName: deleted.picName,
          contact: deleted.contact,
          email: deleted.email,
        },
        after: null,
        details: `Deleted outlet ${deletedLabel}`,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete merchant failed:', err);
      res.status(500).json({ error: 'Unable to delete merchant.' });
    }
  },
);

// Subscription & Renewal History sub-routes (1-to-many per merchant)
const subscriptionPeriodSchema = z.object({
  transactionType: z.enum(['NEW_SUBSCRIPTION', 'RENEWAL']).default('RENEWAL'),
  invDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  durasi: z.coerce.number().min(0).max(120).default(12),
  merchantOnboard: z.boolean().optional().default(true),
  posStatus: z.enum(['Active', 'Suspend', 'Process', 'Trial']).default('Active'),
  salesName: z.string().max(120).optional().default(''),
  leadSource: z.string().max(120).optional().default(''),
  salesRevenue: z.coerce.number().min(0).default(0),
  referralDevice: z.coerce.number().min(0).default(0),
  suspendFuDate: z.string().nullable().optional(),
  merchantSuspendNote: z.string().max(500).optional().default(''),
  suspendNote: z.string().max(240).optional().default(''),
  isCurrent: z.boolean().optional(),
});

merchantRouter.post(
  '/merchants/:id/subscriptions',
  requireAuth,
  requirePermission('billing', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const merchantId = String(req.params.id);
      const [merchant] = await db
        .select({
          id: merchants.id,
          parentMerchantId: merchants.merchantId,
          outletId: merchants.outletId,
          merchantName: merchants.merchantName,
        })
        .from(merchants)
        .where(eq(merchants.id, merchantId))
        .limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }

      const parsed = subscriptionPeriodSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid subscription period.' });
        return;
      }

      const d = parsed.data;
      const existingSubs = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.merchantId, merchantId));
      const maxSeq = existingSubs.reduce((m, s) => Math.max(m, s.periodSequence), 0);
      const nextSeq = maxSeq + 1;
      const txType: SubscriptionTransactionType =
        existingSubs.length === 0 ? d.transactionType : d.transactionType;
      const shouldBeCurrent = d.isCurrent !== false;

      if (shouldBeCurrent) {
        await db
          .update(subscriptions)
          .set({ isCurrent: false, updatedAt: new Date() })
          .where(eq(subscriptions.merchantId, merchantId));
      }

      const { netSales, mrr } = calculateBilling(d.salesRevenue, d.referralDevice, d.durasi);
      const lifetime = calculateLifetimeMonths(d.invDate, d.endDate) || d.durasi;

      const [created] = await db
        .insert(subscriptions)
        .values({
          merchantId,
          transactionType: txType,
          periodSequence: nextSeq,
          isCurrent: shouldBeCurrent,
          invDate: d.invDate || null,
          endDate: d.endDate || null,
          lifetime,
          durasi: d.durasi,
          renewal: txType === 'RENEWAL',
          merchantOnboard: d.merchantOnboard,
          posStatus: d.posStatus,
          salesName: d.salesName,
          leadSource: d.leadSource,
          salesRevenue: d.salesRevenue,
          referralDevice: d.referralDevice,
          netSales,
          mrr,
          suspendFuDate: d.suspendFuDate || null,
          merchantSuspendNote: d.merchantSuspendNote,
          suspendNote: d.suspendNote,
          updatedAt: new Date(),
        })
        .returning();

      const label = txType === 'RENEWAL' ? `Renewal #${Math.max(1, nextSeq - 1)}` : 'New Sub';
      await logAuditEvent({
        req,
        action: 'CREATE',
        module_key: 'billing',
        entity_type: 'subscription',
        entity_id: merchant.outletId,
        entity_label: formatMerchantEntityLabel(
          merchant.merchantName,
          merchant.parentMerchantId,
          merchant.outletId,
        ),
        record_id: created.id,
        before: null,
        after: {
          transactionType: created.transactionType,
          periodSequence: created.periodSequence,
          isCurrent: created.isCurrent,
          invDate: created.invDate,
          endDate: created.endDate,
          durasi: created.durasi,
          posStatus: created.posStatus,
          salesName: created.salesName,
          leadSource: created.leadSource,
          salesRevenue: created.salesRevenue,
          referralDevice: created.referralDevice,
          netSales: created.netSales,
          mrr: created.mrr,
          suspendFuDate: created.suspendFuDate,
          suspendNote: created.suspendNote,
          merchantSuspendNote: created.merchantSuspendNote,
        },
        details: `Added ${label} for ${merchant.outletId}`,
      });
      invalidateMerchantDataCache('billing');
      const fresh = await fetchMerchantWithDetailsById(merchantId);
      res.status(201).json({
        subscription: created,
        merchant: fresh,
      });
    } catch (err) {
      console.error('Create subscription period failed:', err);
      res.status(500).json({ error: 'Unable to log subscription period.' });
    }
  },
);

merchantRouter.put(
  '/merchants/:id/subscriptions/:subId',
  requireAuth,
  requirePermission('billing', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const merchantId = String(req.params.id);
      const subId = String(req.params.subId);
      const [existing] = await db
        .select()
        .from(subscriptions)
        .where(and(eq(subscriptions.id, subId), eq(subscriptions.merchantId, merchantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Subscription period not found.' });
        return;
      }

      const parsed = subscriptionPeriodSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
        return;
      }

      const d = parsed.data;
      const salesRevenue = d.salesRevenue ?? existing.salesRevenue;
      const referralDevice = d.referralDevice ?? existing.referralDevice;
      const durasi = d.durasi ?? existing.durasi;
      const invDate = d.invDate === undefined ? existing.invDate : d.invDate || null;
      const endDate = d.endDate === undefined ? existing.endDate : d.endDate || null;
      const txType: SubscriptionTransactionType =
        d.transactionType ?? (existing.transactionType === 'RENEWAL' ? 'RENEWAL' : 'NEW_SUBSCRIPTION');
      const { netSales, mrr } = calculateBilling(salesRevenue, referralDevice, durasi);
      const lifetime = calculateLifetimeMonths(invDate, endDate) || durasi;

      if (d.isCurrent === true) {
        await db
          .update(subscriptions)
          .set({ isCurrent: false, updatedAt: new Date() })
          .where(eq(subscriptions.merchantId, merchantId));
      }

      const [merchant] = await db
        .select({
          parentMerchantId: merchants.merchantId,
          outletId: merchants.outletId,
          merchantName: merchants.merchantName,
        })
        .from(merchants)
        .where(eq(merchants.id, merchantId))
        .limit(1);

      const [updatedSub] = await db
        .update(subscriptions)
        .set({
          transactionType: txType,
          isCurrent: d.isCurrent ?? existing.isCurrent,
          invDate,
          endDate,
          lifetime,
          durasi,
          renewal: txType === 'RENEWAL',
          merchantOnboard: d.merchantOnboard ?? existing.merchantOnboard,
          posStatus: d.posStatus ?? existing.posStatus,
          salesName: d.salesName ?? existing.salesName,
          leadSource: d.leadSource ?? existing.leadSource,
          salesRevenue,
          referralDevice,
          netSales,
          mrr,
          suspendFuDate:
            d.suspendFuDate === undefined ? existing.suspendFuDate : d.suspendFuDate || null,
          merchantSuspendNote: d.merchantSuspendNote ?? existing.merchantSuspendNote,
          suspendNote: d.suspendNote ?? existing.suspendNote,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, subId))
        .returning();

      const entityLabel = merchant
        ? formatMerchantEntityLabel(
            merchant.merchantName,
            merchant.parentMerchantId,
            merchant.outletId,
          )
        : existing.merchantId;
      await logAuditEvent({
        req,
        action: 'UPDATE',
        module_key: 'billing',
        entity_type: 'subscription',
        entity_id: merchant?.outletId ?? merchantId,
        entity_label: entityLabel,
        record_id: subId,
        before: {
          transactionType: existing.transactionType,
          isCurrent: existing.isCurrent,
          invDate: existing.invDate,
          endDate: existing.endDate,
          durasi: existing.durasi,
          posStatus: existing.posStatus,
          salesName: existing.salesName,
          leadSource: existing.leadSource,
          salesRevenue: existing.salesRevenue,
          referralDevice: existing.referralDevice,
          netSales: existing.netSales,
          mrr: existing.mrr,
          suspendFuDate: existing.suspendFuDate,
          suspendNote: existing.suspendNote,
          merchantSuspendNote: existing.merchantSuspendNote,
        },
        after: {
          transactionType: updatedSub.transactionType,
          isCurrent: updatedSub.isCurrent,
          invDate: updatedSub.invDate,
          endDate: updatedSub.endDate,
          durasi: updatedSub.durasi,
          posStatus: updatedSub.posStatus,
          salesName: updatedSub.salesName,
          leadSource: updatedSub.leadSource,
          salesRevenue: updatedSub.salesRevenue,
          referralDevice: updatedSub.referralDevice,
          netSales: updatedSub.netSales,
          mrr: updatedSub.mrr,
          suspendFuDate: updatedSub.suspendFuDate,
          suspendNote: updatedSub.suspendNote,
          merchantSuspendNote: updatedSub.merchantSuspendNote,
        },
      });
      invalidateMerchantDataCache('billing');
      const fresh = await fetchMerchantWithDetailsById(merchantId);
      res.json({ merchant: fresh });
    } catch (err) {
      console.error('Update subscription period failed:', err);
      res.status(500).json({ error: 'Unable to update subscription period.' });
    }
  },
);

merchantRouter.delete(
  '/merchants/:id/subscriptions/:subId',
  requireAuth,
  requirePermission('billing', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const merchantId = String(req.params.id);
      const subId = String(req.params.subId);
      const [merchant] = await db
        .select({
          parentMerchantId: merchants.merchantId,
          outletId: merchants.outletId,
          merchantName: merchants.merchantName,
        })
        .from(merchants)
        .where(eq(merchants.id, merchantId))
        .limit(1);
      const [deleted] = await db
        .delete(subscriptions)
        .where(and(eq(subscriptions.id, subId), eq(subscriptions.merchantId, merchantId)))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'Subscription period not found.' });
        return;
      }

      await syncMerchantSubscriptionSequence(merchantId);
      await logAuditEvent({
        req,
        action: 'DELETE',
        module_key: 'billing',
        entity_type: 'subscription',
        entity_id: merchant?.outletId ?? merchantId,
        entity_label: merchant
          ? formatMerchantEntityLabel(
              merchant.merchantName,
              merchant.parentMerchantId,
              merchant.outletId,
            )
          : merchantId,
        record_id: deleted.id,
        before: {
          transactionType: deleted.transactionType,
          periodSequence: deleted.periodSequence,
          invDate: deleted.invDate,
          endDate: deleted.endDate,
          durasi: deleted.durasi,
          posStatus: deleted.posStatus,
          salesName: deleted.salesName,
          salesRevenue: deleted.salesRevenue,
          referralDevice: deleted.referralDevice,
          netSales: deleted.netSales,
          mrr: deleted.mrr,
        },
        after: null,
        details: `Deleted subscription period #${deleted.periodSequence}`,
      });
      invalidateMerchantDataCache('billing');
      const fresh = await fetchMerchantWithDetailsById(merchantId);
      res.json({ ok: true, merchant: fresh });
    } catch (err) {
      console.error('Delete subscription period failed:', err);
      res.status(500).json({ error: 'Unable to delete subscription period.' });
    }
  },
);

// QRIS Multi-MID sub-routes
const qrisMidSchema = z.object({
  pjpProvider: z.string().min(1, 'PJP Provider is required.').max(40),
  mid: z.string().min(1, 'MID is required.').max(80),
  nmid: z.string().max(80).optional().default(''),
  qrisType: z.enum(['DYNAMIC', 'STATIC']).default('DYNAMIC'),
  subDate: z.string().nullable().optional(),
  qrisStatus: z.enum(['On-boarding', 'Process', 'Active', 'Testing', 'Rejected']).default('On-boarding'),
  usageStatus: z.enum(['In-use', 'No Longer', 'Not Yet', 'Infrequent']).default('Not Yet'),
  supportName: z.string().max(100).optional().default(''),
  supportStatus: z.enum(['Done', 'Reject', 'Hold']).default('Hold'),
  supportReason: z.string().max(300).optional().default(''),
  isPrimary: z.boolean().default(false),
});

merchantRouter.post(
  '/merchants/:id/qris-mids',
  requireAuth,
  requirePermission('qris_mid', 'create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const merchantId = String(req.params.id);
      const [merchant] = await db
        .select({
          id: merchants.id,
          parentMerchantId: merchants.merchantId,
          outletId: merchants.outletId,
          merchantName: merchants.merchantName,
        })
        .from(merchants)
        .where(eq(merchants.id, merchantId))
        .limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }

      const parsed = qrisMidSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid QRIS MID input.' });
        return;
      }

      const d = parsed.data;
      const existingMids = await db
        .select({ id: merchantQrisMids.id })
        .from(merchantQrisMids)
        .where(eq(merchantQrisMids.merchantId, merchantId));
      const shouldBePrimary = d.isPrimary || existingMids.length === 0;

      if (shouldBePrimary) {
        await db
          .update(merchantQrisMids)
          .set({ isPrimary: false })
          .where(eq(merchantQrisMids.merchantId, merchantId));
      }

      const [created] = await db
        .insert(merchantQrisMids)
        .values({
          merchantId,
          outletId: merchant.outletId,
          pjpProvider: d.pjpProvider.trim().toUpperCase(),
          mid: d.mid.trim(),
          nmid: d.nmid.trim(),
          qrisType: d.qrisType,
          subDate: d.subDate || null,
          qrisStatus: d.qrisStatus,
          usageStatus: d.usageStatus,
          supportName: d.supportName,
          supportStatus: d.supportStatus,
          supportReason: d.supportReason,
          isPrimary: shouldBePrimary,
          updatedAt: new Date(),
        })
        .returning();

      await logAuditEvent({
        req,
        action: 'CREATE',
        module_key: 'qris_mid',
        entity_type: 'qris_mid',
        entity_id: merchant.outletId,
        entity_label: formatMerchantEntityLabel(
          merchant.merchantName,
          merchant.parentMerchantId,
          merchant.outletId,
        ),
        record_id: created.id,
        before: null,
        after: {
          pjpProvider: created.pjpProvider,
          mid: created.mid,
          nmid: created.nmid,
          qrisType: created.qrisType,
          subDate: created.subDate,
          qrisStatus: created.qrisStatus,
          usageStatus: created.usageStatus,
          supportName: created.supportName,
          supportStatus: created.supportStatus,
          supportReason: created.supportReason,
          isPrimary: created.isPrimary,
        },
        details: `Added ${created.pjpProvider} MID ${created.mid} for ${merchant.outletId}`,
      });
      invalidateMerchantDataCache('qris');
      const fresh = await fetchMerchantWithDetailsById(merchantId);
      res.status(201).json({
        mid: created,
        merchant: fresh,
      });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({
          error: 'Duplicate MID: This (Outlet ID, PJP Provider, MID) combination already exists on this outlet.',
        });
        return;
      }
      console.error('Create QRIS MID failed:', err);
      res.status(500).json({ error: 'Unable to add QRIS MID.' });
    }
  },
);

merchantRouter.put(
  '/merchants/:id/qris-mids/:midId',
  requireAuth,
  requirePermission('qris_mid', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const merchantId = String(req.params.id);
      const midId = String(req.params.midId);
      const parsed = qrisMidSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid QRIS MID payload.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(merchantQrisMids)
        .where(and(eq(merchantQrisMids.id, midId), eq(merchantQrisMids.merchantId, merchantId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'QRIS MID record not found.' });
        return;
      }

      const d = parsed.data;
      if (d.isPrimary) {
        await db
          .update(merchantQrisMids)
          .set({ isPrimary: false })
          .where(eq(merchantQrisMids.merchantId, merchantId));
      }

      const [updated] = await db
        .update(merchantQrisMids)
        .set({
          pjpProvider: d.pjpProvider ? d.pjpProvider.trim().toUpperCase() : existing.pjpProvider,
          mid: d.mid ? d.mid.trim() : existing.mid,
          nmid: d.nmid !== undefined ? d.nmid.trim() : existing.nmid,
          qrisType: d.qrisType ?? existing.qrisType,
          subDate: d.subDate === undefined ? existing.subDate : d.subDate || null,
          qrisStatus: d.qrisStatus ?? existing.qrisStatus,
          usageStatus: d.usageStatus ?? existing.usageStatus,
          supportName: d.supportName ?? existing.supportName,
          supportStatus: d.supportStatus ?? existing.supportStatus,
          supportReason: d.supportReason ?? existing.supportReason,
          isPrimary: d.isPrimary !== undefined ? d.isPrimary : existing.isPrimary,
          updatedAt: new Date(),
        })
        .where(eq(merchantQrisMids.id, midId))
        .returning();

      const [merchant] = await db
        .select({
          parentMerchantId: merchants.merchantId,
          outletId: merchants.outletId,
          merchantName: merchants.merchantName,
        })
        .from(merchants)
        .where(eq(merchants.id, merchantId))
        .limit(1);

      await logAuditEvent({
        req,
        action: 'UPDATE',
        module_key: 'qris_mid',
        entity_type: 'qris_mid',
        entity_id: merchant?.outletId ?? updated.outletId,
        entity_label: merchant
          ? formatMerchantEntityLabel(
              merchant.merchantName,
              merchant.parentMerchantId,
              merchant.outletId,
            )
          : updated.outletId,
        record_id: midId,
        before: {
          pjpProvider: existing.pjpProvider,
          mid: existing.mid,
          nmid: existing.nmid,
          qrisType: existing.qrisType,
          subDate: existing.subDate,
          qrisStatus: existing.qrisStatus,
          usageStatus: existing.usageStatus,
          supportName: existing.supportName,
          supportStatus: existing.supportStatus,
          supportReason: existing.supportReason,
          isPrimary: existing.isPrimary,
        },
        after: {
          pjpProvider: updated.pjpProvider,
          mid: updated.mid,
          nmid: updated.nmid,
          qrisType: updated.qrisType,
          subDate: updated.subDate,
          qrisStatus: updated.qrisStatus,
          usageStatus: updated.usageStatus,
          supportName: updated.supportName,
          supportStatus: updated.supportStatus,
          supportReason: updated.supportReason,
          isPrimary: updated.isPrimary,
        },
        details: !existing.isPrimary && updated.isPrimary
          ? `Set ${updated.pjpProvider} MID ${updated.mid} as primary`
          : undefined,
      });
      invalidateMerchantDataCache('qris');
      const fresh = await fetchMerchantWithDetailsById(merchantId);
      res.json({
        mid: updated,
        merchant: fresh,
      });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({
          error: 'Duplicate MID: This (Outlet ID, PJP Provider, MID) combination already exists on this outlet.',
        });
        return;
      }
      console.error('Update QRIS MID failed:', err);
      res.status(500).json({ error: 'Unable to update QRIS MID.' });
    }
  },
);

merchantRouter.delete(
  '/merchants/:id/qris-mids/:midId',
  requireAuth,
  requirePermission('qris_mid', 'delete'),
  async (req: AuthRequest, res: Response) => {
    try {
      const merchantId = String(req.params.id);
      const midId = String(req.params.midId);
      const [merchant] = await db
        .select({
          parentMerchantId: merchants.merchantId,
          outletId: merchants.outletId,
          merchantName: merchants.merchantName,
        })
        .from(merchants)
        .where(eq(merchants.id, merchantId))
        .limit(1);
      const [deleted] = await db
        .delete(merchantQrisMids)
        .where(and(eq(merchantQrisMids.id, midId), eq(merchantQrisMids.merchantId, merchantId)))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'QRIS MID not found.' });
        return;
      }
      // If deleted record was primary, promote another remaining MID
      if (deleted.isPrimary) {
        const remaining = await db
          .select({ id: merchantQrisMids.id })
          .from(merchantQrisMids)
          .where(eq(merchantQrisMids.merchantId, merchantId))
          .limit(1);
        if (remaining.length) {
          await db
            .update(merchantQrisMids)
            .set({ isPrimary: true })
            .where(eq(merchantQrisMids.id, remaining[0].id));
        }
      }
      await logAuditEvent({
        req,
        action: 'DELETE',
        module_key: 'qris_mid',
        entity_type: 'qris_mid',
        entity_id: merchant?.outletId ?? deleted.outletId,
        entity_label: merchant
          ? formatMerchantEntityLabel(
              merchant.merchantName,
              merchant.parentMerchantId,
              merchant.outletId,
            )
          : deleted.outletId,
        record_id: midId,
        before: {
          pjpProvider: deleted.pjpProvider,
          mid: deleted.mid,
          nmid: deleted.nmid,
          qrisType: deleted.qrisType,
          qrisStatus: deleted.qrisStatus,
          usageStatus: deleted.usageStatus,
          isPrimary: deleted.isPrimary,
        },
        after: null,
        details: `Deleted ${deleted.pjpProvider} MID ${deleted.mid}`,
      });
      invalidateMerchantDataCache('qris');
      const fresh = await fetchMerchantWithDetailsById(merchantId);
      res.json({ ok: true, merchant: fresh });
    } catch (err) {
      console.error('Delete QRIS MID failed:', err);
      res.status(500).json({ error: 'Unable to delete QRIS MID.' });
    }
  },
);

// 1-Click Legacy Excel Import (batched transactional upsert with multi-period subscription history)
merchantRouter.post(
  '/merchants/import-excel',
  requireAuth,
  requirePermission('merchants', 'create'),
  async (req: AuthRequest, res: Response) => {
    const uploaded = await runExcelUpload(req, res);
    if (!uploaded) return;

    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please select an Excel (.xlsx) file to import.' });
        return;
      }

      const parsed = await parseLegacyMasterWorkbook(req.file.buffer);
      let outletsCreated = 0;
      let outletsUpdated = 0;
      let subscriptionsImported = 0;
      let qrisRecords = 0;
      let referencesAdded = 0;

      // 1. Batch upsert Dropdown List -> master_references (ignore duplicates)
      for (let i = 0; i < parsed.references.length; i += SUB_ROW_INSERT_BATCH_SIZE) {
        const refChunk = parsed.references.slice(i, i + SUB_ROW_INSERT_BATCH_SIZE);
        const inserted = await db
          .insert(masterReferences)
          .values(
            refChunk.map((ref) => ({
              category: ref.category,
              value: ref.value,
              description: ref.description,
              isActive: true,
            })),
          )
          .onConflictDoNothing({ target: [masterReferences.category, masterReferences.value] })
          .returning({ id: masterReferences.id });
        referencesAdded += inserted.length;
      }

      // 2. Process outlets in safe transactional batches (300 outlets per transaction)
      for (let i = 0; i < parsed.outletGroups.length; i += OUTLET_IMPORT_BATCH_SIZE) {
        const groupChunk = parsed.outletGroups.slice(i, i + OUTLET_IMPORT_BATCH_SIZE);
        const chunkOutletIds = groupChunk.map((g) => g.outletId);

        const batchStats = await db.transaction(async (tx) => {
          const existingRows = await tx
            .select({ outletId: merchants.outletId })
            .from(merchants)
            .where(inArray(merchants.outletId, chunkOutletIds));
          const existingSet = new Set(existingRows.map((r) => r.outletId));
          const updatedCount = existingSet.size;
          const createdCount = groupChunk.length - updatedCount;

          const now = new Date();
          const upsertedRows = await tx
            .insert(merchants)
            .values(
              groupChunk.map((g) => ({
                merchantId: g.merchantId || '',
                outletId: g.outletId,
                merchantName: g.merchantName,
                typeOfBusiness: g.typeOfBusiness,
                province: g.province,
                city: g.city,
                address: g.address,
                latitude: g.latitude,
                longitude: g.longitude,
                ktpStatus: g.ktpStatus || 'Pending',
                picName: g.picName,
                birthDate: g.birthDate,
                contact: g.contact,
                contact62: g.contact62,
                email: g.email,
                joinDate: g.joinDate,
                lastLogin: g.lastLogin,
                updatedAt: now,
              })),
            )
            .onConflictDoUpdate({
              target: merchants.outletId,
              set: {
                merchantId: sql`excluded.merchant_id`,
                merchantName: sql`excluded.merchant_name`,
                typeOfBusiness: sql`excluded.type_of_business`,
                province: sql`excluded.province`,
                city: sql`coalesce(excluded.city, ${merchants.city})`,
                address: sql`coalesce(excluded.address, ${merchants.address})`,
                latitude: sql`coalesce(excluded.latitude, ${merchants.latitude})`,
                longitude: sql`coalesce(excluded.longitude, ${merchants.longitude})`,
                ktpStatus: sql`excluded.ktp_status`,
                picName: sql`excluded.pic_name`,
                birthDate: sql`excluded.birth_date`,
                contact: sql`excluded.contact`,
                contact62: sql`excluded.contact_62`,
                email: sql`excluded.email`,
                joinDate: sql`excluded.join_date`,
                lastLogin: sql`excluded.last_login`,
                updatedAt: sql`excluded.updated_at`,
              },
            })
            .returning({ id: merchants.id, outletId: merchants.outletId });

          const uuidByOutletId = new Map<string, string>();
          for (const row of upsertedRows) {
            uuidByOutletId.set(row.outletId, row.id);
          }

          const merchantUuids = upsertedRows.map((r) => r.id);
          if (merchantUuids.length > 0) {
            // Replace subscription history per outlet so re-imports stay strictly idempotent
            await tx.delete(subscriptions).where(inArray(subscriptions.merchantId, merchantUuids));
          }

          const subValues: Array<typeof subscriptions.$inferInsert> = [];
          const qrisValues: Array<typeof merchantQrisMids.$inferInsert> = [];

          for (const g of groupChunk) {
            const merchantUuid = uuidByOutletId.get(g.outletId);
            if (!merchantUuid) continue;
            for (const sub of g.subscriptions) {
              subValues.push({
                merchantId: merchantUuid,
                transactionType: sub.transactionType,
                periodSequence: sub.periodSequence,
                isCurrent: sub.isCurrent,
                invDate: sub.invDate,
                endDate: sub.endDate,
                lifetime: sub.lifetime,
                durasi: sub.durasi,
                renewal: sub.renewal,
                merchantOnboard: sub.merchantOnboard,
                posStatus: sub.posStatus,
                salesName: sub.salesName,
                leadSource: sub.leadSource,
                salesRevenue: sub.salesRevenue,
                referralDevice: sub.referralDevice,
                netSales: sub.netSales,
                mrr: sub.mrr,
                suspendFuDate: sub.suspendFuDate,
                merchantSuspendNote: sub.merchantSuspendNote,
                suspendNote: sub.suspendNote,
                updatedAt: now,
              });
            }
            for (const mid of g.qrisMids) {
              qrisValues.push({
                merchantId: merchantUuid,
                outletId: g.outletId,
                pjpProvider: mid.pjpProvider,
                mid: mid.mid,
                nmid: mid.nmid,
                qrisType: mid.qrisType,
                subDate: mid.subDate,
                qrisStatus: mid.qrisStatus,
                usageStatus: mid.usageStatus,
                supportName: mid.supportName,
                supportStatus: mid.supportStatus,
                supportReason: mid.supportReason,
                isPrimary: mid.isPrimary,
                updatedAt: now,
              });
            }
          }

          for (let j = 0; j < subValues.length; j += SUB_ROW_INSERT_BATCH_SIZE) {
            const subBatch = subValues.slice(j, j + SUB_ROW_INSERT_BATCH_SIZE);
            await tx.insert(subscriptions).values(subBatch);
          }

          let insertedQrisCount = 0;
          for (let j = 0; j < qrisValues.length; j += SUB_ROW_INSERT_BATCH_SIZE) {
            const qrisBatch = qrisValues.slice(j, j + SUB_ROW_INSERT_BATCH_SIZE);
            const midRes = await tx
              .insert(merchantQrisMids)
              .values(qrisBatch)
              .onConflictDoNothing({
                target: [
                  merchantQrisMids.outletId,
                  merchantQrisMids.pjpProvider,
                  merchantQrisMids.mid,
                ],
              })
              .returning({ id: merchantQrisMids.id });
            insertedQrisCount += midRes.length;
          }

          return {
            createdCount,
            updatedCount,
            subsCount: subValues.length,
            insertedQrisCount,
          };
        });

        outletsCreated += batchStats.createdCount;
        outletsUpdated += batchStats.updatedCount;
        subscriptionsImported += batchStats.subsCount;
        qrisRecords += batchStats.insertedQrisCount;
      }

      if (outletsCreated > 0 || outletsUpdated > 0 || qrisRecords > 0 || referencesAdded > 0) {
        invalidateMerchantDataCache('all');
      }

      const summary: ImportSummaryCounts = {
        totalRowsRead: parsed.totalRowsRead,
        outletsCreated,
        outletsUpdated,
        subscriptionsImported,
        statusCounts: parsed.statusCounts,
        transactionCounts: parsed.transactionCounts,
        qrisRecords,
        referencesAdded,
        skippedErrors: parsed.errors.length,
        cleanedErrorCells: parsed.cleanedErrorCells,
        ignoredLarkRows: parsed.ignoredLarkRows,
        errors: parsed.errors.slice(0, MAX_RETURNED_IMPORT_ERRORS),
      };

      await logAuditEvent({
        req,
        action: 'IMPORT',
        module_key: 'merchants',
        entity_type: 'excel_import',
        entity_id: req.file.originalname,
        entity_label: req.file.originalname,
        before: null,
        after: {
          filename: req.file.originalname,
          totalRowsRead: summary.totalRowsRead,
          rowsAdded: summary.outletsCreated,
          rowsUpdated: summary.outletsUpdated,
          subscriptionsImported: summary.subscriptionsImported,
          statusCounts: summary.statusCounts,
          transactionCounts: summary.transactionCounts,
          midsAdded: summary.qrisRecords,
          referencesAdded: summary.referencesAdded,
          rowsSkipped: summary.skippedErrors,
          cleanedErrorCells: summary.cleanedErrorCells,
        },
        details: `Imported ${req.file.originalname}: ${summary.totalRowsRead} rows read, ${summary.outletsCreated} outlets created, ${summary.outletsUpdated} updated, ${summary.subscriptionsImported} subscriptions, ${summary.qrisRecords} QRIS records, ${summary.skippedErrors} skipped/errors`,
      });

      res.json(summary);
    } catch (err) {
      console.error('Excel import failed:', err);
      res.status(400).json({ error: 'Unable to import Excel workbook. Ensure valid .xlsx format and schema.' });
    }
  },
);
