import express from 'express';
import { erpRouter } from './routes/erpRoutes.ts';

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Mount REST API routes
  app.use('/api', erpRouter);

  // Health probe (no DB probe on startup)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      runtime: process.env['VERCEL'] === '1' ? 'vercel-serverless' : 'node-server',
      dbConfigured: Boolean(
        process.env['DATABASE_URL'] ||
          process.env['POSTGRES_URL'] ||
          process.env['SQL_HOST'],
      ),
    });
  });

  return app;
}
