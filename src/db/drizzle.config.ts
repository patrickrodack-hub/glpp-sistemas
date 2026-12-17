import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { resolvePostgresConnectionUrl } from './resolveDbUrl.ts';

dotenv.config();

const connectionUrl =
  process.env['POSTGRES_URL_NON_POOLING'] ||
  resolvePostgresConnectionUrl();

function resolveCredentials() {
  if (connectionUrl) {
    return { url: connectionUrl };
  }

  const sqlHost = process.env['SQL_HOST'];
  const sqlDbName = process.env['SQL_DB_NAME'];
  const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
  const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];

  if (!sqlHost) throw new Error('DATABASE_URL or SQL_HOST must be set in environment variables.');
  if (!sqlDbName) throw new Error('SQL_DB_NAME must be set in environment variables.');
  if (!user) throw new Error('SQL_ADMIN_USER must be set in environment variables.');
  if (!password) throw new Error('SQL_ADMIN_PASSWORD must be set in environment variables.');

  return {
    host: sqlHost,
    user,
    password,
    database: sqlDbName,
    ssl: process.env['DATABASE_SSL'] === 'true',
  };
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: resolveCredentials(),
  verbose: true,
});
