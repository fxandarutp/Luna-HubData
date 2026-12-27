import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  AUDIT_ACTIONS,
  auditLogs,
  merchants,
  MODULE_KEYS,
  rolePermissions,
  USER_ROLES,
  users,
} from '../../db/schema.ts';
import {
  logAuditEvent,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { buildAuditLogsCsv, buildAuditLogsWorkbook } from '../excelService.ts';
import type {
  AuditAction,
  AuditFieldChange,
  AuditLogEntry,
  AuditModuleKey,
  SecurityActivityEvent,
  SecurityActivitySummary,
} from '../../shared/types.ts';

export const adminRouter = Router();

adminRouter.get(
  '/users',
  requireAuth,
  requirePermission('users', 'view'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          division: users.division,
          area: users.area,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));
      res.json({
        users: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      });
    } catch (err) {
      console.error('List users failed:', err);
      res.status(500).json({ error: 'Unable to load users.' });
    }
  },
);

const userCreateSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128).optional().or(z.literal('')),
  role: z.enum(USER_ROLES),
  division: z.string().min(1).max(80).default('Commercial'),
  area: z.string().min(1).max(80).default('Jakarta'),
  isActive: z.boolean().default(true),
});

adminRouter.post(
  '/users',
  requireAuth,
  requirePermission('users', 'create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = userCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data.' });
        return;
      }
      const d = parsed.data;
      const passwordHash = d.password ? await bcrypt.hash(d.password, 12) : null;
      const [created] = await db
        .insert(users)
        .values({
          name: d.name.trim(),
          email: d.email.trim().toLowerCase(),
          passwordHash,
          role: d.role,
          division: d.division,
          area: d.area,
          isActive: d.isActive,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          division: users.division,
          area: users.area,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });
      await logAuditEvent({
        req,
        action: 'CREATE',
        module_key: 'users',
        entity_type: 'user',
        entity_id: created.id,
        entity_label: `${created.name} (${created.email})`,
        record_id: created.id,
        before: null,
        after: {
          name: created.name,
          email: created.email,
          role: created.role,
          division: created.division,
          area: created.area,
          isActive: created.isActive,
          passwordHash: passwordHash ? '[REDACTED]' : null,
        },
        details: `Created user ${created.email} (${created.role})`,
      });
      res.status(201).json({ user: { ...created, createdAt: created.createdAt.toISOString() } });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'A user with this email already exists.' });
        return;
      }
      console.error('Create user failed:', err);
      res.status(500).json({ error: 'Unable to create user.' });
    }
  },
);

adminRouter.put(
  '/users/:id',
  requireAuth,
  requirePermission('users', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const parsed = userCreateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user update.' });
        return;
      }
      const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const d = parsed.data;
      const nextRole = d.role ?? existing.role;
      const nextIsActive = d.isActive ?? existing.isActive;
      if (
        existing.role === 'ADMIN' &&
        existing.isActive &&
        (nextRole !== 'ADMIN' || !nextIsActive)
      ) {
        const activeAdmins = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
        if (activeAdmins.length <= 1) {
          res.status(400).json({
            error: 'Cannot disable or demote the last active ADMIN account.',
          });
          return;
        }
      }
      const passwordHash = d.password ? await bcrypt.hash(d.password, 12) : existing.passwordHash;
      const [updated] = await db
        .update(users)
        .set({
          name: d.name ? d.name.trim() : existing.name,
          role: d.role ?? existing.role,
          division: d.division ?? existing.division,
          area: d.area ?? existing.area,
          isActive: d.isActive ?? existing.isActive,
          passwordHash,
        })
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          division: users.division,
          area: users.area,
          isActive: users.isActive,
          createdAt: users.createdAt,
        });
      await logAuditEvent({
        req,
        action: 'UPDATE',
        module_key: 'users',
        entity_type: 'user',
        entity_id: updated.id,
        entity_label: `${updated.name} (${updated.email})`,
        record_id: updated.id,
        before: {
          name: existing.name,
          email: existing.email,
          role: existing.role,
          division: existing.division,
          area: existing.area,
          isActive: existing.isActive,
          ...(d.password ? { passwordHash: existing.passwordHash ? 'previous' : null } : {}),
        },
        after: {
          name: updated.name,
          email: updated.email,
          role: updated.role,
          division: updated.division,
          area: updated.area,
          isActive: updated.isActive,
          ...(d.password ? { passwordHash: 'updated' } : {}),
        },
      });
      res.json({ user: { ...updated, createdAt: updated.createdAt.toISOString() } });
    } catch (err) {
      console.error('Update user failed:', err);
      res.status(500).json({ error: 'Unable to update user.' });
    }
  },
);

adminRouter.get(
  '/permissions',
  requireAuth,
  requirePermission('users', 'view'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(rolePermissions)
        .orderBy(rolePermissions.role, rolePermissions.moduleKey);
      res.json({ permissions: rows });
    } catch (err) {
      console.error('Fetch permissions failed:', err);
      res.status(500).json({ error: 'Unable to load permission matrix.' });
    }
  },
);

const permUpdateSchema = z.object({
  role: z.enum(USER_ROLES),
  moduleKey: z.enum(MODULE_KEYS),
  canView: z.boolean(),
  canCreate: z.boolean(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canExport: z.boolean(),
});

adminRouter.put(
  '/permissions',
  requireAuth,
  requirePermission('users', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = permUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid permission payload.' });
        return;
      }
      const d = parsed.data;
      // Guard: prevent accidental lockout of ADMIN from users module
      if (d.role === 'ADMIN' && d.moduleKey === 'users' && (!d.canView || !d.canEdit)) {
        res.status(400).json({ error: 'ADMIN must retain view and edit access to Users & RBAC.' });
        return;
      }
      const [beforePerm] = await db
        .select()
        .from(rolePermissions)
        .where(
          and(
            eq(rolePermissions.role, d.role),
            eq(rolePermissions.moduleKey, d.moduleKey),
          ),
        )
        .limit(1);

      const [updated] = await db
        .insert(rolePermissions)
        .values(d)
        .onConflictDoUpdate({
          target: [rolePermissions.role, rolePermissions.moduleKey],
          set: {
            canView: d.canView,
            canCreate: d.canCreate,
            canEdit: d.canEdit,
            canDelete: d.canDelete,
            canExport: d.canExport,
          },
        })
        .returning();
      await logAuditEvent({
        req,
        action: 'PERMISSION_CHANGE',
        module_key: 'users',
        entity_type: 'role_permission',
        entity_id: `${d.role}:${d.moduleKey}`,
        entity_label: `${d.role} → ${d.moduleKey}`,
        record_id: String(updated.id),
        before: beforePerm
          ? {
              canView: beforePerm.canView,
              canCreate: beforePerm.canCreate,
              canEdit: beforePerm.canEdit,
              canDelete: beforePerm.canDelete,
              canExport: beforePerm.canExport,
            }
          : {
              canView: false,
              canCreate: false,
              canEdit: false,
              canDelete: false,
              canExport: false,
            },
        after: {
          canView: updated.canView,
          canCreate: updated.canCreate,
          canEdit: updated.canEdit,
          canDelete: updated.canDelete,
          canExport: updated.canExport,
        },
        details: `Updated ${d.role} permissions for ${d.moduleKey}`,
      });
      res.json({ permission: updated });
    } catch (err) {
      console.error('Update permission failed:', err);
      res.status(500).json({ error: 'Unable to update permission.' });
    }
  },
);

function mapAuditRow(r: typeof auditLogs.$inferSelect): AuditLogEntry {
  const rawChanges = Array.isArray(r.changes) ? r.changes : [];
  return {
    id: r.id,
    userId: r.userId ?? null,
    userName: r.userName,
    userEmail: r.userEmail || '',
    userRole: r.userRole || '',
    moduleKey: r.moduleKey as AuditModuleKey,
    action: r.action as AuditAction,
    entityType: r.entityType || r.moduleKey,
    entityId: r.entityId ?? r.recordId ?? null,
    entityLabel: r.entityLabel || '',
    changes: rawChanges as AuditFieldChange[],
    ipAddress: r.ipAddress || '',
    userAgent: r.userAgent || '',
    recordId: r.recordId ?? null,
    details: r.details || '',
    createdAt: r.createdAt.toISOString(),
  };
}

function buildAuditConditions(query: Request['query']) {
  const conditions = [];
  const dateFrom = typeof query.dateFrom === 'string' ? query.dateFrom.trim() : '';
  const dateTo = typeof query.dateTo === 'string' ? query.dateTo.trim() : '';
  const userId = typeof query.userId === 'string' ? query.userId.trim() : '';
  const moduleKey = typeof query.moduleKey === 'string' ? query.moduleKey.trim() : '';
  const action = typeof query.action === 'string' ? query.action.trim() : '';
  const entityId = typeof query.entityId === 'string' ? query.entityId.trim() : '';
  const search = typeof query.search === 'string' ? query.search.trim() : '';

  if (dateFrom) {
    const start = new Date(`${dateFrom}T00:00:00.000Z`);
    if (!Number.isNaN(start.getTime())) conditions.push(gte(auditLogs.createdAt, start));
  }
  if (dateTo) {
    const end = new Date(`${dateTo}T23:59:59.999Z`);
    if (!Number.isNaN(end.getTime())) conditions.push(lte(auditLogs.createdAt, end));
  }
  if (userId) {
    conditions.push(eq(auditLogs.userId, userId));
  }
  if (moduleKey && (MODULE_KEYS as readonly string[]).includes(moduleKey) || moduleKey === 'auth') {
    conditions.push(eq(auditLogs.moduleKey, moduleKey));
  }
  if (action && (AUDIT_ACTIONS as readonly string[]).includes(action)) {
    conditions.push(eq(auditLogs.action, action));
  }
  if (entityId) {
    conditions.push(or(eq(auditLogs.entityId, entityId), eq(auditLogs.recordId, entityId)));
  }
  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      or(
        ilike(auditLogs.entityId, pattern),
        ilike(auditLogs.entityLabel, pattern),
        ilike(auditLogs.userName, pattern),
        ilike(auditLogs.userEmail, pattern),
        ilike(auditLogs.details, pattern),
        sql`${auditLogs.changes}::text ILIKE ${pattern}`,
      ),
    );
  }
  return conditions;
}

// Per-merchant Activity timeline (scoped to merchants.view permission)
adminRouter.get(
  '/merchants/:id/activity',
  requireAuth,
  requirePermission('merchants', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const [merchant] = await db
        .select({ id: merchants.id, outletId: merchants.outletId })
        .from(merchants)
        .where(eq(merchants.id, id))
        .limit(1);
      if (!merchant) {
        res.status(404).json({ error: 'Merchant not found.' });
        return;
      }

      const rows = await db
        .select()
        .from(auditLogs)
        .where(
          or(
            eq(auditLogs.entityId, merchant.outletId),
            eq(auditLogs.entityId, merchant.id),
            eq(auditLogs.recordId, merchant.id),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);

      res.json({ logs: rows.map(mapAuditRow) });
    } catch (err) {
      console.error('Fetch merchant activity failed:', err);
      res.status(500).json({ error: 'Unable to load merchant activity history.' });
    }
  },
);

// Append-only Audit Trail: GET and EXPORT only (NO PUT, PATCH, or DELETE endpoints allowed)
adminRouter.get(
  '/audit-logs',
  requireAuth,
  requirePermission('audit_logs', 'view'),
  async (req: AuthRequest, res: Response) => {
    try {
      const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
      const pageSize = Math.min(100, Math.max(10, Number.parseInt(String(req.query.pageSize ?? '25'), 10) || 25));
      const offset = (page - 1) * pageSize;
      const conditions = buildAuditConditions(req.query);
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [rows, countResult, userRows] = await Promise.all([
        db
          .select()
          .from(auditLogs)
          .where(whereClause)
          .orderBy(desc(auditLogs.createdAt))
          .limit(pageSize)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(auditLogs)
          .where(whereClause),
        db
          .select({ id: users.id, name: users.name, email: users.email, role: users.role })
          .from(users)
          .orderBy(users.name),
      ]);

      res.json({
        logs: rows.map(mapAuditRow),
        total: countResult[0]?.count ?? 0,
        page,
        pageSize,
        users: userRows,
      });
    } catch (err) {
      console.error('Fetch audit logs failed:', err);
      res.status(500).json({ error: 'Unable to load audit logs.' });
    }
  },
);

adminRouter.get(
  '/audit-logs/security-summary',
  requireAuth,
  requirePermission('audit_logs', 'view'),
  async (_req: AuthRequest, res: Response) => {
    try {
      const now = Date.now();
      const since7d = new Date(now - 7 * 24 * 60 * 60 * 1000);
      const since24hMs = now - 24 * 60 * 60 * 1000;

      const rows = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            gte(auditLogs.createdAt, since7d),
            or(eq(auditLogs.action, 'LOGIN'), eq(auditLogs.entityType, 'rate_limit')),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(200);

      let successfulLogins7d = 0;
      let failedLogins7d = 0;
      let blockedEvents7d = 0;
      const activeUsers24h = new Set<string>();
      const recentEvents: SecurityActivityEvent[] = [];

      for (const r of rows) {
        const changes = Array.isArray(r.changes) ? (r.changes as AuditFieldChange[]) : [];
        const outcomeChange = changes.find((c) => c.field === 'outcome');
        const outcome = typeof outcomeChange?.after === 'string' ? outcomeChange.after : '';

        let kind: SecurityActivityEvent['kind'] | null = null;
        if (r.entityType === 'rate_limit' || outcome === 'BLOCKED') {
          blockedEvents7d += 1;
          kind = 'RATE_LIMIT_BLOCKED';
        } else if (r.action === 'LOGIN' && outcome === 'FAILURE') {
          failedLogins7d += 1;
          kind = 'LOGIN_FAILURE';
        } else if (r.action === 'LOGIN') {
          successfulLogins7d += 1;
          kind = 'LOGIN_SUCCESS';
          if (r.createdAt.getTime() >= since24hMs && (r.userEmail || r.userId)) {
            activeUsers24h.add(r.userEmail || r.userId || r.userName);
          }
        }

        if (kind && recentEvents.length < 8) {
          recentEvents.push({
            id: r.id,
            kind,
            actorName: r.userName,
            actorEmail: r.userEmail || '',
            actorRole: r.userRole || '',
            ipAddress: r.ipAddress || '',
            label: r.entityLabel || r.entityId || '',
            details: r.details || '',
            createdAt: r.createdAt.toISOString(),
          });
        }
      }

      const payload: SecurityActivitySummary = {
        windowDays: 7,
        successfulLogins7d,
        failedLogins7d,
        blockedEvents7d,
        uniqueUsers24h: activeUsers24h.size,
        recentEvents,
      };
      res.json(payload);
    } catch (err) {
      console.error('Security activity summary failed:', err);
      res.status(500).json({ error: 'Unable to load security activity summary.' });
    }
  },
);

adminRouter.get(
  '/audit-logs/export',
  requireAuth,
  requirePermission('audit_logs', 'export'),
  async (req: AuthRequest, res: Response) => {
    try {
      const format = String(req.query.format || 'csv').toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
      const conditions = buildAuditConditions(req.query);
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const rows = await db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(5000);

      const mapped = rows.map(mapAuditRow);
      const stamp = new Date().toISOString().slice(0, 10);

      await logAuditEvent({
        req,
        action: 'EXPORT',
        module_key: 'audit_logs',
        entity_type: 'audit_log_export',
        entity_id: `LUNAHD_AuditLogs_${stamp}.${format}`,
        entity_label: `Audit Logs ${format.toUpperCase()} (${mapped.length} events)`,
        before: null,
        after: {
          format: format.toUpperCase(),
          rowCount: mapped.length,
        },
        details: `Exported ${mapped.length} audit log events as ${format.toUpperCase()}`,
      });

      if (format === 'xlsx') {
        const buffer = await buildAuditLogsWorkbook(mapped);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader('Content-Disposition', `attachment; filename="LUNAHD_AuditLogs_${stamp}.xlsx"`);
        res.send(buffer);
      } else {
        const csv = buildAuditLogsCsv(mapped);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="LUNAHD_AuditLogs_${stamp}.csv"`);
        res.send(csv);
      }
    } catch (err) {
      console.error('Export audit logs failed:', err);
      res.status(500).json({ error: 'Unable to export audit logs.' });
    }
  },
);
