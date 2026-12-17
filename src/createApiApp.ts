import express from 'express';
import { erpRouter } from './routes/erpRoutes.ts';
import { isDatabaseConfigured } from './db/resolveDbUrl.ts';

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  // Mount REST API routes
  app.use('/api', erpRouter);

  // Health probe (no DB probe on startup)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      runtime: process.env['VERCEL'] === '1' ? 'vercel-serverless' : 'node-server',
      dbConfigured: isDatabaseConfigured(),
    });
  });

  return app;
}
