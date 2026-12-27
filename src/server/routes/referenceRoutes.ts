import { Router, type Response } from 'express';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { masterReferences, REFERENCE_CATEGORIES } from '../../db/schema.ts';
import {
  logAuditEvent,
  requireAuth,
  requirePermission,
  type AuthRequest,
} from '../../middleware/auth.ts';
import {
  REFERENCES_CACHE_KEYS,
  REFERENCES_CACHE_TTL_MS,
  apiQueryCache,
  buildCanonicalCacheKey,
  invalidateCacheScope,
} from '../apiCache.ts';
import type { MasterReference, ReferenceCategory } from '../../shared/types.ts';

export const referenceRouter = Router();

referenceRouter.get('/references', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const includeInactive = req.query.includeInactive === 'true';

    const cacheKey = buildCanonicalCacheKey(
      'references:list',
      req.query as Record<string, unknown>,
      REFERENCES_CACHE_KEYS,
    );
    const { value, hit } = await apiQueryCache.getOrLoad(
      cacheKey,
      async () => {
        const rows = await db
          .select()
          .from(masterReferences)
          .orderBy(masterReferences.category, masterReferences.value);

        const filtered = rows
          .filter((r) => (!category || r.category === category) && (includeInactive || r.isActive))
          .map((r): MasterReference => ({
            id: r.id,
            category: r.category as ReferenceCategory,
            value: r.value,
            description: r.description ?? '',
            isActive: r.isActive,
            createdAt: r.createdAt.toISOString(),
          }));

        return { references: filtered };
      },
      REFERENCES_CACHE_TTL_MS,
    );

    res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json(value);
  } catch (err) {
    console.error('Fetch references failed:', err);
    res.status(500).json({ error: 'Unable to load master references.' });
  }
});

const referenceSchema = z.object({
  category: z.enum(REFERENCE_CATEGORIES),
  value: z.string().min(1, 'Value is required.').max(140),
  description: z.string().max(240).optional().default(''),
  isActive: z.boolean().optional().default(true),
});

referenceRouter.post(
  '/references',
  requireAuth,
  requirePermission('references', 'create'),
  async (req: AuthRequest, res: Response) => {
    try {
      const parsed = referenceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reference input.' });
        return;
      }
      const [created] = await db
        .insert(masterReferences)
        .values({
          category: parsed.data.category,
          value: parsed.data.value.trim(),
          description: parsed.data.description,
          isActive: parsed.data.isActive,
        })
        .returning();
      await logAuditEvent({
        req,
        action: 'CREATE',
        module_key: 'references',
        entity_type: 'master_reference',
        entity_id: created.id,
        entity_label: `${created.category}: ${created.value}`,
        record_id: created.id,
        before: null,
        after: {
          category: created.category,
          value: created.value,
          description: created.description,
          isActive: created.isActive,
        },
        details: `Added reference ${created.category}: ${created.value}`,
      });
      invalidateCacheScope('references');
      res.status(201).json({ reference: created });
    } catch (err: unknown) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ||
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'This value already exists in the selected category.' });
        return;
      }
      console.error('Create reference failed:', err);
      res.status(500).json({ error: 'Unable to add reference.' });
    }
  },
);

referenceRouter.put(
  '/references/:id',
  requireAuth,
  requirePermission('references', 'edit'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const parsed = referenceSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update input.' });
        return;
      }
      const [existing] = await db
        .select()
        .from(masterReferences)
        .where(eq(masterReferences.id, id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Reference not found.' });
        return;
      }
      const [updated] = await db
        .update(masterReferences)
        .set({
          value: parsed.data.value ? parsed.data.value.trim() : existing.value,
          description: parsed.data.description ?? existing.description,
          isActive: parsed.data.isActive ?? existing.isActive,
        })
        .where(eq(masterReferences.id, id))
        .returning();
      await logAuditEvent({
        req,
        action: 'UPDATE',
        module_key: 'references',
        entity_type: 'master_reference',
        entity_id: updated.id,
        entity_label: `${updated.category}: ${updated.value}`,
        record_id: updated.id,
        before: {
          category: existing.category,
          value: existing.value,
          description: existing.description,
          isActive: existing.isActive,
        },
        after: {
          category: updated.category,
          value: updated.value,
          description: updated.description,
          isActive: updated.isActive,
        },
      });
      invalidateCacheScope('references');
      res.json({ reference: updated });
    } catch (err) {
      console.error('Update reference failed:', err);
      res.status(500).json({ error: 'Unable to update reference.' });
    }
  },
);

referenceRouter.delete(
  '/references/:id',
  requireAuth,
  requirePermission('references', 'delete'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const [deleted] = await db
        .delete(masterReferences)
        .where(eq(masterReferences.id, id))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'Reference not found.' });
        return;
      }
      await logAuditEvent({
        req,
        action: 'DELETE',
        module_key: 'references',
        entity_type: 'master_reference',
        entity_id: id,
        entity_label: `${deleted.category}: ${deleted.value}`,
        record_id: id,
        before: {
          category: deleted.category,
          value: deleted.value,
          description: deleted.description,
          isActive: deleted.isActive,
        },
        after: null,
        details: `Deleted reference ${deleted.category}: ${deleted.value}`,
      });
      invalidateCacheScope('references');
      res.json({ ok: true });
    } catch (err) {
      console.error('Delete reference failed:', err);
      res.status(500).json({ error: 'Unable to delete reference.' });
    }
  },
);
