import { Router, type Response } from 'express';
import {
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { getTodayDateOnly } from '../../utils/renewals.ts';
import {
  QRIS_PENDING_STATUSES,
  classifyQrisSla,
  compareQrisQueueItems,
} from '../../utils/qrisQueue.ts';
import { fetchAllMerchantsWithDetails } from '../merchantHelpers.ts';
import {
  QRIS_CACHE_KEYS,
  apiQueryCache,
  buildCanonicalCacheKey,
} from '../apiCache.ts';
import type {
  QrisQueueItem,
  QrisQueueResponse,
  QrisQueueSummary,
} from '../../shared/types.ts';

export const qrisRouter = Router();

qrisRouter.get(
  '/qris',
  requireAuth,
  requirePermission('qris_mid', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const today = getTodayDateOnly();
      const statusParam =
        typeof req.query.status === 'string' && req.query.status.trim()
          ? req.query.status.trim()
          : 'ALL_PENDING';
      const pjpParam =
        typeof req.query.pjpProvider === 'string' && req.query.pjpProvider !== 'ALL'
          ? req.query.pjpProvider.trim().toUpperCase()
          : '';
      const supportNameParam =
        typeof req.query.supportName === 'string' && req.query.supportName !== 'ALL'
          ? req.query.supportName.trim()
          : '';
      const supportStatusParam =
        typeof req.query.supportStatus === 'string' && req.query.supportStatus !== 'ALL'
          ? req.query.supportStatus.trim()
          : '';
      const slaParam =
        typeof req.query.sla === 'string' && req.query.sla !== 'ALL'
          ? req.query.sla.trim().toUpperCase()
          : '';
      const searchParam =
        typeof req.query.search === 'string'
          ? req.query.search.trim().toLowerCase()
          : '';

      const cacheKey = buildCanonicalCacheKey(
        'qris:queue',
        req.query as Record<string, unknown>,
        QRIS_CACHE_KEYS,
        today,
      );
      const { value, hit } = await apiQueryCache.getOrLoad(cacheKey, async () => {
        const { merchantsList } = await fetchAllMerchantsWithDetails();

      // Flatten all QRIS MIDs enriched with parent merchant details & SLA aging
      const baseFiltered: QrisQueueItem[] = [];
      for (const merchant of merchantsList) {
        const posStatus = merchant.subscription?.posStatus ?? 'Process';
        for (const mid of merchant.qrisMids) {
          if (pjpParam && (mid.pjpProvider || '').toUpperCase() !== pjpParam) continue;
          if (supportNameParam) {
            const actualName = (mid.supportName || '').trim();
            if (supportNameParam === '__UNASSIGNED__') {
              if (actualName !== '') continue;
            } else if (actualName !== supportNameParam) {
              continue;
            }
          }
          if (supportStatusParam && (mid.supportStatus || '') !== supportStatusParam) continue;

          if (searchParam) {
            const hay = [
              merchant.merchantId,
              merchant.outletId,
              merchant.merchantName,
              merchant.picName,
              merchant.province,
              mid.pjpProvider,
              mid.mid,
              mid.nmid,
              mid.supportName,
              mid.supportReason,
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(searchParam)) continue;
          }

          const { slaBucket, ageDays, urgencyRank } = classifyQrisSla(mid, today);
          baseFiltered.push({
            mid,
            merchantUuid: merchant.id,
            merchantId: merchant.merchantId || '',
            outletId: merchant.outletId,
            merchantName: merchant.merchantName,
            province: merchant.province || '',
            posStatus,
            picName: merchant.picName || '',
            contact62: merchant.contact62 || '',
            slaBucket,
            ageDays,
            urgencyRank,
          });
        }
      }

      // Compute KPI summary across base-filtered set so KPI cards remain stable when toggling status/SLA tabs
      const summary: QrisQueueSummary = {
        totalMids: baseFiltered.length,
        pendingCount: 0,
        onboardingCount: 0,
        processCount: 0,
        testingCount: 0,
        activeCount: 0,
        rejectedCount: 0,
        holdOrRejectSupportCount: 0,
        breachedCount: 0,
        atRiskCount: 0,
        onTrackCount: 0,
        unknownSlaCount: 0,
      };

      for (const item of baseFiltered) {
        const s = item.mid.qrisStatus;
        if (s === 'On-boarding') summary.onboardingCount += 1;
        else if (s === 'Process') summary.processCount += 1;
        else if (s === 'Testing') summary.testingCount += 1;
        else if (s === 'Active') summary.activeCount += 1;
        else if (s === 'Rejected') summary.rejectedCount += 1;

        if (QRIS_PENDING_STATUSES.has(s)) {
          summary.pendingCount += 1;
        }
        if (item.mid.supportStatus === 'Hold' || item.mid.supportStatus === 'Reject') {
          summary.holdOrRejectSupportCount += 1;
        }

        if (item.slaBucket === 'BREACHED') summary.breachedCount += 1;
        else if (item.slaBucket === 'AT_RISK') summary.atRiskCount += 1;
        else if (item.slaBucket === 'ON_TRACK') summary.onTrackCount += 1;
        else if (item.slaBucket === 'UNKNOWN') summary.unknownSlaCount += 1;
      }

      // Apply status tab and SLA filter
      const items = baseFiltered
        .filter((item) => {
          if (statusParam === 'ALL_PENDING') {
            if (!QRIS_PENDING_STATUSES.has(item.mid.qrisStatus)) return false;
          } else if (statusParam === 'HOLD_REJECT_DGP') {
            if (item.mid.supportStatus !== 'Hold' && item.mid.supportStatus !== 'Reject') {
              return false;
            }
          } else if (statusParam !== 'ALL') {
            if (item.mid.qrisStatus !== statusParam) return false;
          }

          if (slaParam && item.slaBucket !== slaParam) return false;
          return true;
        })
        .sort(compareQrisQueueItems);

      const payload: QrisQueueResponse = {
        today,
        summary,
        items,
      };
        return payload;
      });
      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json(value);
    } catch (err) {
      console.error('QRIS queue load failed:', err);
      res.status(500).json({ error: 'Unable to load QRIS onboarding queue.' });
    }
  },
);
