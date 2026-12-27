import { Router, type Response } from 'express';
import { desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { backupLogs, masterReferences } from '../../db/schema.ts';
import {
  logAuditEvent,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  ALL_DATA_CSV_HEADER_LINE,
  buildBackupWorkbook,
  formatMerchantCsvLine,
} from '../excelService.ts';
import { isSafeWebhookUrl, summarizeMids } from '../../utils/formatters.ts';
import {
  fetchAllMerchantsWithDetails,
  fetchMerchantsPageSql,
} from '../merchantHelpers.ts';
import type { MasterReference, ReferenceCategory } from '../../shared/types.ts';

export const backupRouter = Router();

backupRouter.get(
  '/backup/logs',
  requireAuth,
  requirePermission('backup', 'view'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(backupLogs)
        .orderBy(desc(backupLogs.createdAt))
        .limit(50);

      res.json({
        logs: rows.map((r) => ({
          id: r.id,
          triggeredByName: r.triggeredByName,
          format: r.format,
          rowCount: r.rowCount,
          midCount: r.midCount,
          status: r.status,
          notes: r.notes,
          createdAt: r.createdAt.toISOString(),
        })),
        sheetsConfigured: Boolean(process.env['GOOGLE_SHEETS_WEBHOOK_URL']?.trim()),
        spreadsheetIdHint: process.env['GOOGLE_SHEETS_SPREADSHEET_ID']?.trim()
          ? `...${process.env['GOOGLE_SHEETS_SPREADSHEET_ID'].trim().slice(-6)}`
          : null,
      });
    } catch (err) {
      console.error('Fetch backup logs failed:', err);
      res.status(500).json({ error: 'Unable to load backup history.' });
    }
  },
);

backupRouter.get(
  '/backup/export-xlsx',
  requireAuth,
  requirePermission('backup', 'export'),
  async (req: AuthRequest, res: Response) => {
    try {
      const [{ merchantsList, allMids }, refRows] = await Promise.all([
        fetchAllMerchantsWithDetails(),
        db.select().from(masterReferences).orderBy(masterReferences.category, masterReferences.value),
      ]);

      const references: MasterReference[] = refRows.map((r) => ({
        id: r.id,
        category: r.category as ReferenceCategory,
        value: r.value,
        description: r.description ?? '',
        isActive: r.isActive,
      }));

      const buffer = await buildBackupWorkbook(merchantsList, allMids, references);
      const stamp = new Date().toISOString().slice(0, 10);

      await db.insert(backupLogs).values({
        triggeredBy: req.authUser?.id ?? null,
        triggeredByName: req.authUser?.name ?? 'User',
        format: 'XLSX',
        rowCount: merchantsList.length,
        midCount: allMids.length,
        status: 'SUCCESS',
        notes: `Exported multi-sheet workbook (${merchantsList.length} outlets, ${allMids.length} MIDs).`,
      });
      await logAuditEvent({
        req,
        action: 'EXPORT',
        module_key: 'backup',
        entity_type: 'backup_export',
        entity_id: `LUNAHD_Backup_${stamp}.xlsx`,
        entity_label: `Excel Backup (${merchantsList.length} outlets)`,
        before: null,
        after: {
          format: 'XLSX',
          filename: `LUNAHD_Backup_${stamp}.xlsx`,
          rowCount: merchantsList.length,
          midCount: allMids.length,
        },
        details: `Exported XLSX backup (${merchantsList.length} outlets, ${allMids.length} MIDs)`,
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="LUNAHD_Backup_${stamp}.xlsx"`);
      res.send(buffer);
    } catch (err) {
      console.error('Export XLSX failed:', err);
      res.status(500).json({ error: 'Unable to generate Excel backup.' });
    }
  },
);

backupRouter.get(
  '/backup/export-csv',
  requireAuth,
  requirePermission('backup', 'export'),
  async (req: AuthRequest, res: Response) => {
    const stamp = new Date().toISOString().slice(0, 10);
    const batchSize = 100;
    let headersSent = false;
    let rowCount = 0;
    let midCount = 0;

    try {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="LUNAHD_AllData_${stamp}.csv"`);
      res.write('\uFEFF' + ALL_DATA_CSV_HEADER_LINE);
      headersSent = true;

      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const batch = await fetchMerchantsPageSql({
          page: String(page),
          pageSize: String(batchSize),
          sortBy: 'createdAt',
          sortDir: 'desc',
        });
        for (const merchant of batch.items) {
          res.write('\r\n' + formatMerchantCsvLine(merchant));
          rowCount += 1;
          midCount += merchant.qrisMids.length;
        }
        hasMore = page < batch.totalPages && batch.items.length > 0;
        page += 1;
      }

      res.end();

      // Log export metadata asynchronously after completing stream
      await db.insert(backupLogs).values({
        triggeredBy: req.authUser?.id ?? null,
        triggeredByName: req.authUser?.name ?? 'User',
        format: 'CSV',
        rowCount,
        midCount,
        status: 'SUCCESS',
        notes: `Streamed All Data CSV (${rowCount} outlets).`,
      });
      await logAuditEvent({
        req,
        action: 'EXPORT',
        module_key: 'backup',
        entity_type: 'backup_export',
        entity_id: `LUNAHD_AllData_${stamp}.csv`,
        entity_label: `CSV Export (${rowCount} outlets)`,
        before: null,
        after: {
          format: 'CSV',
          filename: `LUNAHD_AllData_${stamp}.csv`,
          rowCount,
          midCount,
        },
        details: `Streamed CSV backup (${rowCount} outlets)`,
      });
    } catch (err) {
      console.error('Export CSV failed:', err);
      if (!headersSent) {
        res.status(500).json({ error: 'Unable to generate CSV export.' });
      } else {
        res.end();
      }
    }
  },
);

backupRouter.post(
  '/backup/sync-sheets',
  requireAuth,
  requirePermission('backup', 'export'),
  async (req: AuthRequest, res: Response) => {
    try {
      const webhookUrl = process.env['GOOGLE_SHEETS_WEBHOOK_URL']?.trim() || '';
      const spreadsheetId = process.env['GOOGLE_SHEETS_SPREADSHEET_ID']?.trim() || '';
      const { merchantsList, allMids } = await fetchAllMerchantsWithDetails();

      if (!webhookUrl) {
        await db.insert(backupLogs).values({
          triggeredBy: req.authUser?.id ?? null,
          triggeredByName: req.authUser?.name ?? 'User',
          format: 'GOOGLE_SHEETS',
          rowCount: merchantsList.length,
          midCount: allMids.length,
          status: 'CONFIG_REQUIRED',
          notes: 'Set GOOGLE_SHEETS_WEBHOOK_URL in server secrets to enable live push.',
        });
        res.status(400).json({
          error:
            'Google Sheets webhook is not configured yet. Set GOOGLE_SHEETS_WEBHOOK_URL and GOOGLE_SHEETS_SPREADSHEET_ID in server secrets.',
          configRequired: true,
        });
        return;
      }

      if (!isSafeWebhookUrl(webhookUrl)) {
        res.status(400).json({ error: 'Configured webhook URL must be a valid public HTTPS endpoint.' });
        return;
      }

      const payload = {
        spreadsheetId,
        generatedAt: new Date().toISOString(),
        triggeredBy: req.authUser?.email,
        allData: merchantsList.map((m) => ({
          merchantId: m.merchantId || '',
          outletId: m.outletId,
          merchantName: m.merchantName,
          typeOfBusiness: m.typeOfBusiness,
          province: m.province,
          city: m.city ?? '',
          address: m.address ?? '',
          latitude: m.latitude ?? '',
          longitude: m.longitude ?? '',
          posStatus: m.subscription?.posStatus ?? '',
          salesName: m.subscription?.salesName ?? '',
          totalLifetime: m.totalLifetime || m.subscription?.lifetime || 0,
          netSales: m.subscription?.netSales ?? 0,
          totalNetSales: m.totalNetSales || m.subscription?.netSales || 0,
          mrr: m.subscription?.mrr ?? 0,
          primaryPjp: m.primaryPjp,
          primaryMid: m.primaryMid,
          allMidsSummary: summarizeMids(m.qrisMids).allSummary,
        })),
        subscriptionHistory: merchantsList.flatMap((m) =>
          (m.subscriptions ?? []).map((sub) => ({
            merchantId: m.merchantId || '',
            outletId: m.outletId,
            merchantName: m.merchantName,
            transactionType: sub.transactionType,
            periodSequence: sub.periodSequence,
            isCurrent: sub.isCurrent,
            invDate: sub.invDate ?? '',
            endDate: sub.endDate ?? '',
            durasi: sub.durasi,
            salesRevenue: sub.salesRevenue,
            referralDevice: sub.referralDevice,
            netSales: sub.netSales,
            mrr: sub.mrr,
            salesName: sub.salesName,
            leadSource: sub.leadSource,
            posStatus: sub.posStatus,
          })),
        ),
        qrisMids: allMids.map((mid) => ({
          merchantId: mid.parentMerchantId ?? '',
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
          isPrimary: mid.isPrimary,
        })),
      };

      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });

      if (!resp.ok) {
        await db.insert(backupLogs).values({
          triggeredBy: req.authUser?.id ?? null,
          triggeredByName: req.authUser?.name ?? 'User',
          format: 'GOOGLE_SHEETS',
          rowCount: merchantsList.length,
          midCount: allMids.length,
          status: 'FAILED',
          notes: `Webhook returned HTTP ${resp.status}.`,
        });
        res.status(502).json({ error: `Google Sheets webhook responded with HTTP ${resp.status}.` });
        return;
      }

      await db.insert(backupLogs).values({
        triggeredBy: req.authUser?.id ?? null,
        triggeredByName: req.authUser?.name ?? 'User',
        format: 'GOOGLE_SHEETS',
        rowCount: merchantsList.length,
        midCount: allMids.length,
        status: 'SUCCESS',
        notes: `Pushed snapshot (${merchantsList.length} outlets, ${allMids.length} MIDs) to Google Sheets.`,
      });
      await logAuditEvent({
        req,
        action: 'EXPORT',
        module_key: 'backup',
        entity_type: 'google_sheets_sync',
        entity_id: spreadsheetId || 'webhook',
        entity_label: `Google Sheets Sync (${merchantsList.length} outlets)`,
        before: null,
        after: {
          format: 'GOOGLE_SHEETS',
          rowCount: merchantsList.length,
          midCount: allMids.length,
        },
        details: `Synced Google Sheets (${merchantsList.length} outlets, ${allMids.length} MIDs)`,
      });
      res.json({ ok: true, rowCount: merchantsList.length, midCount: allMids.length });
    } catch (err) {
      console.error('Google Sheets sync failed:', err);
      res.status(500).json({ error: 'Google Sheets sync failed. Check webhook endpoint and retry.' });
    }
  },
);
