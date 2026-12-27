import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { ensureSeedData } from './src/db/seed.ts';
import {
  apiLimiter,
  authLimiter,
  backupLimiter,
  whatsappBatchLimiter,
} from './src/middleware/rateLimiters.ts';
import { authRouter } from './src/server/routes/authRoutes.ts';
import { dashboardRouter } from './src/server/routes/dashboardRoutes.ts';
import { merchantRouter } from './src/server/routes/merchantRoutes.ts';
import { referenceRouter } from './src/server/routes/referenceRoutes.ts';
import { backupRouter } from './src/server/routes/backupRoutes.ts';
import { adminRouter } from './src/server/routes/adminRoutes.ts';
import { qrisRouter } from './src/server/routes/qrisRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(
  compression({
    level: 6,
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      return compression.filter(req, res);
    },
  }),
);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// IP-based rate limits on sensitive endpoints (auth, backup/export/import, batch WhatsApp)
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/bootstrap', authLimiter);
app.use('/api/auth/google', authLimiter);
app.use('/api/backup/export-xlsx', backupLimiter);
app.use('/api/backup/export-csv', backupLimiter);
app.use('/api/backup/sync-sheets', backupLimiter);
app.use('/api/audit-logs/export', backupLimiter);
app.use('/api/merchants/import-excel', backupLimiter);
app.use('/api/renewals/whatsapp-batch', whatsappBatchLimiter);
app.use('/api', apiLimiter);

// Lazy seed trigger on first API request (never runs eager probe on server boot)
let seedInitialized = false;
app.use('/api', async (_req, _res, next) => {
  if (!seedInitialized) {
    try {
      await ensureSeedData();
      seedInitialized = true;
    } catch (err) {
      console.error('Deferred seed failed:', err);
    }
  }
  next();
});

// Mount domain routers
app.use('/api/auth', authRouter);
app.use('/api', dashboardRouter);
app.use('/api', merchantRouter);
app.use('/api', referenceRouter);
app.use('/api', backupRouter);
app.use('/api', adminRouter);
app.use('/api', qrisRouter);

// Express error handler (handles multer errors cleanly without leaking stack traces)
app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: err.message });
    return;
  }
  if (err instanceof Error && err.message.includes('Only Excel')) {
    res.status(400).json({ error: err.message });
    return;
  }
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

// Mount Vite in dev or serve built SPA in prod
async function startServer() {
  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      }),
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        index: false,
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env['PORT'] || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LUNAHD (HubData) listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
