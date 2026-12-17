import { execFileSync } from 'node:child_process';

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

console.log('[vercel-build] Building Vite frontend...');
execFileSync(npxCmd, ['vite', 'build'], { stdio: 'inherit' });

const hasExternalDb = Object.entries(process.env).some(([key, val]) => {
  if (!val) return false;
  const trimmed = val.trim();
  const isPg = trimmed.startsWith('postgres://') || trimmed.startsWith('postgresql://');
  return (
    isPg &&
    (key === 'DATABASE_URL' ||
      key === 'POSTGRES_URL' ||
      key === 'POSTGRES_PRISMA_URL' ||
      key === 'POSTGRES_URL_NON_POOLING' ||
      key.endsWith('_DATABASE_URL') ||
      key.endsWith('_POSTGRES_URL'))
  );
});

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
    '[vercel-build] Skipping automatic schema push (configure DATABASE_URL or connect Neon/Supabase in Vercel Storage and redeploy).',
  );
}
