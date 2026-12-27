import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { users } from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  buildAuthUser,
  clearSessionCookie,
  logAuditEvent,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifySessionToken,
  type AuthRequest,
} from '../../middleware/auth.ts';
import type { UserRole } from '../../shared/types.ts';

export const authRouter = Router();

authRouter.get('/setup-status', async (req: Request, res: Response) => {
  try {
    const envSet = Boolean(process.env['SEED_ADMIN_PASSWORD']?.trim());
    const admins = await db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.role, 'ADMIN'));

    const hasClaimedAdmin = admins.some((a) => Boolean(a.passwordHash));

    let sessionUser = null;
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (cookieToken) {
      try {
        const decoded = verifySessionToken(cookieToken);
        sessionUser = await buildAuthUser(decoded.sub);
      } catch {
        sessionUser = null;
      }
    }

    res.json({
      requiresBootstrap: !envSet && !hasClaimedAdmin,
      defaultAdminEmail: 'andaru@lunapos.id',
      sessionUser,
    });
  } catch (err) {
    console.error('Setup status error:', err);
    res.status(500).json({ error: 'Unable to check setup status.' });
  }
});

const bootstrapSchema = z.object({
  email: z.string().email().default('andaru@lunapos.id'),
  name: z.string().min(2).max(80).default('Andaru'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

authRouter.post('/bootstrap', async (req: Request, res: Response) => {
  try {
    if (process.env['SEED_ADMIN_PASSWORD']?.trim()) {
      res.status(403).json({ error: 'Admin password is managed by server environment.' });
      return;
    }
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup input.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);

    const claimResult = await db.transaction(async (tx) => {
      // Serialize concurrent bootstrap attempts across server instances
      await tx.execute(sql`SELECT pg_advisory_xact_lock(72819402)`);

      const existingAdmins = await tx
        .select({ id: users.id, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.role, 'ADMIN'));

      if (existingAdmins.some((a) => Boolean(a.passwordHash))) {
        return { alreadyClaimed: true as const };
      }

      const [existingByEmail] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existingByEmail) {
        const [updated] = await tx
          .update(users)
          .set({
            name: parsed.data.name.trim(),
            passwordHash,
            role: 'ADMIN',
            isActive: true,
          })
          .where(eq(users.id, existingByEmail.id))
          .returning({ id: users.id });
        return { alreadyClaimed: false as const, adminId: updated.id };
      }

      const [created] = await tx
        .insert(users)
        .values({
          name: parsed.data.name.trim(),
          email,
          passwordHash,
          role: 'ADMIN',
          division: 'Operations & IT',
          area: 'Head Office Jakarta',
          isActive: true,
        })
        .returning({ id: users.id });
      return { alreadyClaimed: false as const, adminId: created.id };
    });

    if (claimResult.alreadyClaimed) {
      res.status(403).json({ error: 'Initial admin account has already been claimed.' });
      return;
    }
    const adminId = claimResult.adminId;

    const authUser = await buildAuthUser(adminId);
    if (!authUser) {
      res.status(500).json({ error: 'Failed to load admin profile.' });
      return;
    }
    const token = signSessionToken({
      sub: authUser.id,
      email: authUser.email,
      role: authUser.role,
      authMethod: 'password',
    });
    setSessionCookie(res, token);
    await logAuditEvent({
      req,
      user: authUser,
      action: 'LOGIN',
      module_key: 'auth',
      entity_type: 'user',
      entity_id: authUser.id,
      entity_label: `${authUser.name} (${authUser.email})`,
      after: { method: 'bootstrap', outcome: 'SUCCESS', email: authUser.email, role: authUser.role },
      details: `Initial admin account claimed by ${authUser.email}`,
    });
    res.json({ user: authUser });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ error: 'Unable to complete initial setup.' });
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/login', async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!userRow || !userRow.passwordHash || !userRow.isActive) {
      await logAuditEvent({
        req,
        user: {
          id: userRow?.id ?? null,
          name: userRow?.name ?? email,
          email,
          role: userRow?.role ?? 'UNKNOWN',
        },
        action: 'LOGIN',
        module_key: 'auth',
        entity_type: 'user',
        entity_id: userRow?.id ?? null,
        entity_label: email,
        after: {
          method: 'password',
          outcome: 'FAILURE',
          email,
          reason: !userRow ? 'Account not found' : !userRow.isActive ? 'Account disabled' : 'Password login unavailable',
        },
        details: `Failed sign-in attempt for ${email}`,
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await bcrypt.compare(parsed.data.password, userRow.passwordHash);
    if (!valid) {
      await logAuditEvent({
        req,
        user: {
          id: userRow.id,
          name: userRow.name,
          email: userRow.email,
          role: userRow.role,
        },
        action: 'LOGIN',
        module_key: 'auth',
        entity_type: 'user',
        entity_id: userRow.id,
        entity_label: `${userRow.name} (${userRow.email})`,
        after: {
          method: 'password',
          outcome: 'FAILURE',
          email: userRow.email,
          reason: 'Invalid password',
        },
        details: `Failed password attempt for ${userRow.email}`,
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const authUser = await buildAuthUser(userRow.id);
    if (!authUser) {
      res.status(401).json({ error: 'Account is disabled.' });
      return;
    }

    const token = signSessionToken({
      sub: authUser.id,
      email: authUser.email,
      role: authUser.role,
      authMethod: 'password',
    });
    setSessionCookie(res, token);
    await logAuditEvent({
      req,
      user: authUser,
      action: 'LOGIN',
      module_key: 'auth',
      entity_type: 'user',
      entity_id: authUser.id,
      entity_label: `${authUser.name} (${authUser.email})`,
      after: { method: 'password', outcome: 'SUCCESS', email: authUser.email, role: authUser.role },
      details: `Signed in via email & password`,
    });
    res.json({ user: authUser });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

authRouter.post('/google', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Google ID token.' });
      return;
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email || '').trim().toLowerCase();
    if (!email || decoded.email_verified !== true) {
      res.status(400).json({ error: 'Google account must have a verified email address.' });
      return;
    }
    const displayName = decoded.name || email.split('@')[0];

    const [existingByUid] = await db
      .select()
      .from(users)
      .where(eq(users.firebaseUid, decoded.uid))
      .limit(1);

    let userId: string;
    if (existingByUid) {
      userId = existingByUid.id;
    } else {
      const [existingByEmail] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (existingByEmail) {
        if (!existingByEmail.isActive) {
          res.status(403).json({ error: 'Account is disabled by administrator.' });
          return;
        }
        const [linked] = await db
          .update(users)
          .set({ firebaseUid: decoded.uid })
          .where(eq(users.id, existingByEmail.id))
          .returning({ id: users.id });
        userId = linked.id;
      } else {
        // First Google sign-in or explicit OWNER_ADMIN_EMAIL becomes ADMIN
        const ownerEmail = (process.env['OWNER_ADMIN_EMAIL'] || '').trim().toLowerCase();
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, 'ADMIN'));
        const role: UserRole =
          (ownerEmail && email === ownerEmail) || admins.length === 0 ? 'ADMIN' : 'SALES';

        const [created] = await db
          .insert(users)
          .values({
            firebaseUid: decoded.uid,
            name: displayName,
            email,
            passwordHash: null,
            role,
            division: role === 'ADMIN' ? 'Operations & IT' : 'Commercial',
            area: 'Head Office Jakarta',
            isActive: true,
          })
          .onConflictDoUpdate({
            target: users.email,
            set: { firebaseUid: decoded.uid },
          })
          .returning({ id: users.id });
        userId = created.id;
      }
    }

    const authUser = await buildAuthUser(userId);
    if (!authUser) {
      res.status(403).json({ error: 'Account is disabled by administrator.' });
      return;
    }

    const token = signSessionToken({
      sub: authUser.id,
      email: authUser.email,
      role: authUser.role,
      authMethod: 'google',
    });
    setSessionCookie(res, token);
    await logAuditEvent({
      req,
      user: authUser,
      action: 'LOGIN',
      module_key: 'auth',
      entity_type: 'user',
      entity_id: authUser.id,
      entity_label: `${authUser.name} (${authUser.email})`,
      after: { method: 'google', outcome: 'SUCCESS', email: authUser.email, role: authUser.role },
      details: `Signed in via Google SSO`,
    });
    res.json({ user: authUser });
  } catch (err) {
    console.error('Google auth error:', err);
    await logAuditEvent({
      req,
      user: { name: 'Google SSO', email: '', role: 'UNKNOWN' },
      action: 'LOGIN',
      module_key: 'auth',
      entity_type: 'user',
      after: { method: 'google', outcome: 'FAILURE', reason: 'Token verification failed' },
      details: 'Failed Google SSO sign-in attempt',
    });
    res.status(401).json({ error: 'Google sign-in verification failed.' });
  }
});

authRouter.post('/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ user: req.authUser });
});
