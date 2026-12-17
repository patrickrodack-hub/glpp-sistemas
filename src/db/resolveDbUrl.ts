const PRIORITY_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'POSTGRES_URL_NON_POOLING',
  'NEON_DATABASE_URL',
  'SUPABASE_POSTGRES_URL',
  'SUPABASE_DB_URL',
];

function isPostgresUrl(val: string | undefined): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.startsWith('postgres://') || trimmed.startsWith('postgresql://');
}

/**
 * Resolves a PostgreSQL connection string from standard or Vercel Marketplace
 * prefixed environment variables (e.g. STORAGE_DATABASE_URL, NEON_POSTGRES_URL).
 */
export function resolvePostgresConnectionUrl(): string | undefined {
  for (const key of PRIORITY_ENV_KEYS) {
    const val = process.env[key];
    if (isPostgresUrl(val)) return val.trim();
  }

  for (const [key, val] of Object.entries(process.env)) {
    if (
      (key.endsWith('_DATABASE_URL') ||
        key.endsWith('_POSTGRES_URL') ||
        key.endsWith('_POSTGRES_PRISMA_URL')) &&
      isPostgresUrl(val)
    ) {
      return val.trim();
    }
  }

  return undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(resolvePostgresConnectionUrl() || process.env['SQL_HOST']);
}
