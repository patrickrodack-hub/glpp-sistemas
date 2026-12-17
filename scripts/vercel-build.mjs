import { execFileSync } from 'node:child_process';

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

console.log('[vercel-build] Building Vite frontend...');
execFileSync(npxCmd, ['vite', 'build'], { stdio: 'inherit' });

const hasExternalDb = Boolean(
  process.env['DATABASE_URL'] ||
    process.env['POSTGRES_URL'] ||
    process.env['POSTGRES_URL_NON_POOLING'],
);

if (hasExternalDb && process.env['SKIP_DB_PUSH'] !== 'true') {
  console.log('[vercel-build] External PostgreSQL detected — syncing Drizzle schema...');
  execFileSync(
    npxCmd,
    ['drizzle-kit', 'push', '--config=src/db/drizzle.config.ts', '--force'],
    { stdio: 'inherit' },
  );
  console.log('[vercel-build] Schema sync complete.');
} else {
  console.log(
    '[vercel-build] Skipping automatic schema push (configure DATABASE_URL or POSTGRES_URL in Vercel Environment Variables and redeploy).',
  );
}
