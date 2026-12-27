import { Router, type Response } from 'express';
import { z } from 'zod';
import {
  logAuditEvent,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { getTodayDateOnly } from '../../utils/renewals.ts';
import {
  fetchAllMerchantsWithDetails,
  filterMerchants,
} from '../merchantHelpers.ts';
import {
  fetchDashboardDataSql,
  fetchRegionalMapSql,
} from '../sqlAnalytics.ts';
import {
  buildRenewalsExportCsvSql,
  fetchRenewalsPageSql,
} from '../sqlRenewals.ts';
import {
  ANALYTICS_CACHE_KEYS,
  ANALYTICS_CACHE_TTL_MS,
  DASHBOARD_CACHE_TTL_MS,
  RENEWALS_CACHE_KEYS,
  apiQueryCache,
  buildCanonicalCacheKey,
} from '../apiCache.ts';
import { computeChurnAnalytics } from '../../utils/churnAnalytics.ts';
import { computeLtvAnalytics } from '../../utils/ltvAnalytics.ts';
import type { DeepAnalyticsData } from '../../shared/types.ts';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/dashboard/regional',
  requireAuth,
  requirePermission('dashboard', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const cacheKey = buildCanonicalCacheKey(
        'dashboard:regional',
        req.query as Record<string, unknown>,
        ANALYTICS_CACHE_KEYS,
      );
      const { value, hit } = await apiQueryCache.getOrLoad(
        cacheKey,
        () => fetchRegionalMapSql(req.query),
        DASHBOARD_CACHE_TTL_MS,
      );
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('Regional map aggregation failed:', err);
      res.status(500).json({ error: 'Unable to load regional coverage data.' });
    }
  },
);

dashboardRouter.get(
  '/dashboard',
  requireAuth,
  requirePermission('dashboard', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const cacheKey = buildCanonicalCacheKey(
        'dashboard:summary',
        req.query as Record<string, unknown>,
        ANALYTICS_CACHE_KEYS,
      );
      const { value, hit } = await apiQueryCache.getOrLoad(
        cacheKey,
        () => fetchDashboardDataSql(req.query),
        DASHBOARD_CACHE_TTL_MS,
      );
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('Dashboard aggregation failed:', err);
      res.status(500).json({ error: 'Unable to load dashboard analytics.' });
    }
  },
);

dashboardRouter.get(
  '/analytics',
  requireAuth,
  requirePermission('deep_analytics', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const today = getTodayDateOnly();
      const cacheKey = buildCanonicalCacheKey(
        'analytics:deep',
        req.query as Record<string, unknown>,
        ANALYTICS_CACHE_KEYS,
        today,
      );
      const { value, hit } = await apiQueryCache.getOrLoad(cacheKey, async () => {
        const { merchantsList } = await fetchAllMerchantsWithDetails();
        const dateFromParam = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
        const dateToParam = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';
        const churnBaseMerchants = filterMerchants(merchantsList, {
          ...req.query,
          dateFrom: '',
          dateTo: '',
          posStatus: 'ALL',
        });
        const churn = computeChurnAnalytics(churnBaseMerchants, {
          dateFrom: dateFromParam,
          dateTo: dateToParam,
          today,
          trendMonths: 6,
        });

        const effectiveTo = dateToParam || today;
        const ltvMerchants = filterMerchants(merchantsList, {
          ...req.query,
          dateFrom: '',
          dateTo: effectiveTo,
        });
        const ltv = computeLtvAnalytics(ltvMerchants, {
          outletChurnRatePct: churn.outletChurnRate,
          periodFrom: churn.periodFrom,
          periodTo: churn.periodTo,
          topLimit: 10,
        });

        const payload: DeepAnalyticsData = { churn, ltv };
        return payload;
      }, ANALYTICS_CACHE_TTL_MS);
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('Deep analytics aggregation failed:', err);
      res.status(500).json({ error: 'Unable to load deep analytics.' });
    }
  },
);

dashboardRouter.get(
  '/renewals',
  requireAuth,
  requirePermission('billing', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const today = getTodayDateOnly();
      const cacheKey = buildCanonicalCacheKey(
        'renewals:queue',
        req.query as Record<string, unknown>,
        RENEWALS_CACHE_KEYS,
        today,
      );
      const { value, hit } = await apiQueryCache.getOrLoad(
        cacheKey,
        () => fetchRenewalsPageSql(req.query, today),
        DASHBOARD_CACHE_TTL_MS,
      );
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('Renewals queue failed:', err);
      res.status(500).json({ error: 'Unable to load renewals and alerts.' });
    }
  },
);

dashboardRouter.get(
  '/renewals/export',
  requireAuth,
  requirePermission('billing', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const today = getTodayDateOnly();
      const { csv, rowCount } = await buildRenewalsExportCsvSql(req.query, today);
      const filename = `lunahd-renewals-${today}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Export-Count', String(rowCount));
      res.send(csv);
    } catch (err) {
      console.error('Renewals export failed:', err);
      res.status(500).json({ error: 'Unable to export renewal records.' });
    }
  },
);

const whatsappBatchSchema = z.object({
  merchantIds: z.array(z.string().uuid()).min(1, 'Select at least one outlet.').max(200),
  templateMode: z
    .enum(['AUTO', 'DUE_30', 'DUE_60', 'DUE_90', 'OVERDUE', 'SUSPEND_FU'])
    .optional()
    .default('AUTO'),
  action: z.enum(['COPY_ALL', 'BATCH_OPEN']).optional().default('COPY_ALL'),
});

dashboardRouter.post(
  '/renewals/whatsapp-batch',
  requireAuth,
  requirePermission('billing', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = whatsappBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch request.' });
        return;
      }

      const uniqueCount = new Set(parsed.data.merchantIds).size;
      await logAuditEvent({
        req,
        action: 'EXPORT',
        module_key: 'billing',
        entity_type: 'whatsapp_batch',
        entity_id: `batch:${uniqueCount}`,
        entity_label: `Batch WhatsApp (${uniqueCount} outlet${uniqueCount === 1 ? '' : 's'})`,
        before: null,
        after: {
          outletCount: uniqueCount,
          templateMode: parsed.data.templateMode,
          triggerAction: parsed.data.action,
        },
        details: `Triggered batch WhatsApp reminder (${parsed.data.action}, ${parsed.data.templateMode}) for ${uniqueCount} outlet${uniqueCount === 1 ? '' : 's'}`,
      });

      res.json({ ok: true, count: uniqueCount });
    } catch (err) {
      console.error('Batch WhatsApp trigger failed:', err);
      res.status(500).json({ error: 'Unable to process batch WhatsApp reminder trigger.' });
    }
  },
);
