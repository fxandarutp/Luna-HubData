import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import { db } from '../db/index.ts';
import { auditLogs, MODULE_KEYS, rolePermissions, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { computeFieldDiff, summarizeAuditChanges } from '../utils/audit.ts';
import type {
  AuditAction,
  AuditFieldChange,
  AuditModuleKey,
  AuthUser,
  ModuleKey,
  ModulePermissions,
  PermissionMap,
  UserRole,
} from '../shared/types.ts';

export const SESSION_COOKIE_NAME = 'lunahd_session';

// Read signing key from env, or fall back to an ephemeral in-memory secret per boot.
const JWT_SECRET = process.env['JWT_SECRET']?.trim() || crypto.randomBytes(32).toString('hex');

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  authMethod: 'password' | 'google';
}

export interface AuthRequest extends Request {
  authUser?: AuthUser;
  authViaCookie?: boolean;
}

export function signSessionToken(payload: JwtPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '24h', algorithm: 'HS256' });
}

export function verifySessionToken(token: string): JwtPayload {
  return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export async function getPermissionsForRole(role: string): Promise<PermissionMap> {
  const rows = await db
    .select()
    .from(rolePermissions)
    .where(eq(rolePermissions.role, role));

  const empty: ModulePermissions = {
    canView: false,
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canExport: false,
  };

  const map = {} as PermissionMap;
  for (const key of MODULE_KEYS) {
    map[key] = { ...empty };
  }
  for (const row of rows) {
    const k = row.moduleKey as ModuleKey;
    if (k in map) {
      map[k] = {
        canView: row.canView,
        canCreate: row.canCreate,
        canEdit: row.canEdit,
        canDelete: row.canDelete,
        canExport: row.canExport,
      };
    }
  }
  return map;
}

export async function buildAuthUser(userId: string): Promise<AuthUser | null> {
  const [user] = await db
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
    .where(eq(users.id, userId))
    .limit(1);

  if (!user || !user.isActive) return null;
  const permissions = await getPermissionsForRole(user.role);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as UserRole,
    division: user.division,
    area: user.area,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    permissions,
  };
}

function isOriginValid(req: Request): boolean {
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }
  const xRequestedWith = req.headers['x-requested-with'];
  if (xRequestedWith && String(xRequestedWith).toLowerCase() === 'xmlhttprequest') {
    return true;
  }
  return false;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
        return;
      }

      // First try internal JWT; if invalid, verify as Firebase ID token
      try {
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
        const authUser = await buildAuthUser(decoded.sub);
        if (!authUser) {
          res.status(401).json({ error: 'Unauthorized: Account inactive or missing' });
          return;
        }
        req.authUser = authUser;
        req.authViaCookie = false;
        next();
        return;
      } catch {
        const fbToken = await adminAuth.verifyIdToken(token);
        const email = (fbToken.email || '').toLowerCase();
        const [matched] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.firebaseUid, fbToken.uid))
          .limit(1);
        let userId = matched?.id;
        if (!userId && email) {
          const [byEmail] = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, email))
            .limit(1);
          userId = byEmail?.id;
        }
        if (!userId) {
          res.status(401).json({ error: 'Unauthorized: Account not registered' });
          return;
        }
        const authUser = await buildAuthUser(userId);
        if (!authUser) {
          res.status(401).json({ error: 'Unauthorized: Account inactive' });
          return;
        }
        req.authUser = authUser;
        req.authViaCookie = false;
        next();
        return;
      }
    }

    if (cookieToken) {
      // CSRF defense on state-changing cookie-authenticated requests
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isOriginValid(req)) {
        res.status(403).json({ error: 'Forbidden: Invalid request origin' });
        return;
      }

      const decoded = jwt.verify(cookieToken, JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
      const authUser = await buildAuthUser(decoded.sub);
      if (!authUser) {
        clearSessionCookie(res);
        res.status(401).json({ error: 'Unauthorized: Session expired or account disabled' });
        return;
      }
      req.authUser = authUser;
      req.authViaCookie = true;
      next();
      return;
    }

    res.status(401).json({ error: 'Unauthorized: Sign-in required' });
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid credentials' });
  }
};

export function requirePermission(
  moduleKey: ModuleKey,
  action: 'view' | 'create' | 'edit' | 'delete' | 'export',
) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const perm = user.permissions[moduleKey];
    const allowed =
      (action === 'view' && perm?.canView) ||
      (action === 'create' && perm?.canCreate) ||
      (action === 'edit' && perm?.canEdit) ||
      (action === 'delete' && perm?.canDelete) ||
      (action === 'export' && perm?.canExport);

    if (!allowed) {
      res.status(403).json({
        error: `Forbidden: Role ${user.role} lacks ${action} access to ${moduleKey}.`,
      });
      return;
    }
    next();
  };
}

export interface AuditActorSnapshot {
  id?: string | null;
  name: string;
  email?: string;
  role?: string;
}

export interface LogAuditEventInput {
  req?: AuthRequest | Request;
  user?: AuthUser | AuditActorSnapshot | null;
  action: AuditAction;
  module_key: AuditModuleKey;
  entity_type: string;
  entity_id?: string | null;
  entity_label?: string;
  record_id?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  changes?: AuditFieldChange[];
  details?: string;
}

export function extractClientMeta(req?: Request): { ipAddress: string; userAgent: string } {
  if (!req) return { ipAddress: '', userAgent: '' };
  const forwarded = req.headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : '';
  const ipAddress = (firstForwarded || req.ip || req.socket?.remoteAddress || '')
    .trim()
    .slice(0, 64);
  const userAgent = String(req.headers['user-agent'] || '').trim().slice(0, 300);
  return { ipAddress, userAgent };
}

/**
 * Append-only audit trail writer with automatic field-level diffing and secret redaction.
 */
export async function logAuditEvent(input: LogAuditEventInput): Promise<void> {
  try {
    const reqUser = (input.req as AuthRequest | undefined)?.authUser;
    const actor = input.user ?? reqUser ?? null;
    const changes = input.changes ?? computeFieldDiff(input.before ?? null, input.after ?? null);
    const { ipAddress, userAgent } = extractClientMeta(input.req);
    const details = summarizeAuditChanges(input.action, changes, input.details);

    await db.insert(auditLogs).values({
      userId: actor?.id ?? null,
      userName: actor?.name ?? 'System',
      userEmail: actor?.email ?? '',
      userRole: actor?.role ?? 'SYSTEM',
      moduleKey: input.module_key,
      action: input.action,
      entityType: input.entity_type,
      entityId: input.entity_id ?? null,
      entityLabel: input.entity_label ?? '',
      changes,
      ipAddress,
      userAgent,
      recordId: input.record_id ?? input.entity_id ?? null,
      details,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function logAudit(
  user: AuthUser | undefined,
  moduleKey: ModuleKey,
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'EXPORT' | 'IMPORT',
  recordId: string | null,
  details?: string,
): Promise<void> {
  await logAuditEvent({
    user,
    module_key: moduleKey as AuditModuleKey,
    action,
    entity_type: moduleKey,
    entity_id: recordId,
    record_id: recordId,
    details,
  });
}
