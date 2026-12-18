import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { resolvePostgresConnectionUrl } from '../db/resolveDbUrl.ts';
import { companies, customers, users } from '../db/schema.ts';

export type UserRole =
  | 'super_admin'
  | 'admin'
  | 'financeiro'
  | 'comercial'
  | 'estoque'
  | 'producao'
  | 'cliente';

export const ALL_ERP_MODULES = [
  'dashboard',
  'messages',
  'orders',
  'sellers',
  'quotes',
  'customers',
  'products',
  'pricing',
  'raw-materials',
  'suppliers',
  'purchases',
  'production',
  'finance',
  'budgets',
  'reports',
  'website',
  'company',
  'security',
  'backup',
] as const;

export type ErpPermissionModule = (typeof ALL_ERP_MODULES)[number] | 'superadmin';

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, ErpPermissionModule[]> = {
  super_admin: [...ALL_ERP_MODULES, 'superadmin'],
  admin: [...ALL_ERP_MODULES],
  financeiro: ['dashboard', 'orders', 'sellers', 'customers', 'pricing', 'suppliers', 'purchases', 'finance', 'budgets', 'reports'],
  comercial: ['dashboard', 'messages', 'orders', 'sellers', 'quotes', 'customers', 'products', 'pricing', 'production', 'reports'],
  estoque: ['dashboard', 'orders', 'products', 'raw-materials', 'suppliers', 'purchases', 'reports'],
  producao: ['dashboard', 'messages', 'orders', 'raw-materials', 'production', 'reports'],
  cliente: [],
};

export interface DbUser {
  id: number;
  uid: string;
  username: string;
  email: string;
  name: string;
  phone: string;
  role: string;
  permissionsJson: string;
  tenantId: number | null;
  active: boolean;
}

export interface AuthRequest extends Request {
  dbUser?: DbUser;
  tenantId?: number;
  requestedTenantNotFound?: boolean;
}

// Runtime signing secret (env var, or deterministic HMAC derived from private server DB credentials
// so tokens stay valid across Vercel Serverless cold starts & restarts — never a hardcoded literal)
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  const explicit = process.env['SESSION_SECRET']?.trim();
  if (explicit) return explicit;

  const dbMaterial =
    resolvePostgresConnectionUrl() ||
    (process.env['SQL_HOST'] && process.env['SQL_PASSWORD']
      ? `${process.env['SQL_HOST']}:${process.env['SQL_USER'] || ''}:${process.env['SQL_PASSWORD']}`
      : '');
  if (dbMaterial) {
    return crypto
      .createHmac('sha256', dbMaterial)
      .update('grafikaos-session-hmac-key-v1')
      .digest('hex');
  }

  return EPHEMERAL_FALLBACK_SECRET;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface SessionPayload {
  sub: number;
  role: string;
  tid: number | null;
  iat: number;
  exp: number;
}

export function signSessionToken(user: {
  id: number;
  role: string;
  tenantId: number | null;
}): string {
  const now = Date.now();
  const payload: SessionPayload = {
    sub: user.id,
    role: user.role,
    tid: user.tenantId,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload || typeof payload.sub !== 'number' || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function sanitizeUser(row: typeof users.$inferSelect): DbUser {
  return {
    id: row.id,
    uid: row.uid,
    username: row.username || row.name || row.email || `usuario-${row.id}`,
    email: row.email || '',
    name: row.name || row.username || 'Usuário',
    phone: row.phone || '',
    role: row.role,
    permissionsJson: row.permissionsJson || '[]',
    tenantId: row.tenantId ?? null,
    active: row.active,
  };
}

export function getUserEffectivePermissions(user: DbUser): Set<string> {
  const role = user.role as UserRole;
  if (role === 'super_admin') {
    return new Set<string>([...ALL_ERP_MODULES, 'superadmin', '*']);
  }
  try {
    const parsed = JSON.parse(user.permissionsJson || '[]');
    if (Array.isArray(parsed) && parsed.length > 0) {
      if (parsed.includes('*')) {
        return new Set<string>(ALL_ERP_MODULES);
      }
      return new Set<string>(parsed.map((p) => String(p)));
    }
  } catch {
    // fall through to role defaults
  }
  return new Set<string>(DEFAULT_ROLE_PERMISSIONS[role] ?? []);
}

export async function getDefaultTenantId(): Promise<number> {
  const existing = await db.select({ id: companies.id }).from(companies).limit(1);
  if (existing.length > 0) {
    return existing[0].id;
  }
  const inserted = await db
    .insert(companies)
    .values({
      slug: 'estudio-croma',
      legalName: 'Estúdio Croma Artes Digitais e Impressão Ltda',
      tradeName: 'Estúdio Croma',
      cnpj: '42.819.304/0001-58',
      stateRegistration: '118.402.990.114',
      municipalRegistration: '7.482.109-2',
      address: 'Rua Mourato Coelho, 942 — Pinheiros',
      cep: '05417-001',
      city: 'São Paulo',
      state: 'SP',
      phone: '(11) 3042-8810',
      whatsapp: '(11) 99412-8810',
      email: 'contato@estudiocroma.com.br',
      website: 'https://estudiocroma.com.br',
      pixKey: 'financeiro@estudiocroma.com.br',
      taxRegime: 'Simples Nacional',
      defaultTaxRate: 6,
      currency: 'BRL',
      primaryColor: '#1D4ED8',
      accentColor: '#111317',
      plan: 'Enterprise',
      subscriptionStatus: 'active',
      isDemo: true,
    })
    .returning({ id: companies.id });
  return inserted[0].id;
}

export async function ensureCustomerForUser(dbUser: DbUser, fallbackTenantId?: number): Promise<void> {
  const tenantId = dbUser.tenantId ?? fallbackTenantId ?? (await getDefaultTenantId());
  const existingCustomer = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.userId, dbUser.id))
    .limit(1);

  if (existingCustomer.length === 0) {
    const code = `CLI-${String(dbUser.id).padStart(4, '0')}`;
    await db.insert(customers).values({
      tenantId,
      userId: dbUser.id,
      code,
      name: dbUser.name || dbUser.username,
      phone: dbUser.phone || '',
      whatsapp: dbUser.phone || '',
      email: dbUser.email || '',
      customerGroup: dbUser.role === 'cliente' ? 'Loja Virtual' : 'Equipe Interna',
      status: 'active',
    });
  }
}

export const HIDDEN_SYSTEM_USER_UIDS = new Set(['local:patrick-pessoa', 'local:adm']);
export const HIDDEN_SYSTEM_USERNAMES = new Set(['patrick pessoa', 'adm']);

export function isHiddenSystemAccount(account: {
  uid?: string | null;
  username?: string | null;
}): boolean {
  const uid = String(account.uid ?? '').trim().toLowerCase();
  const username = String(account.username ?? '').trim().toLowerCase();
  return HIDDEN_SYSTEM_USER_UIDS.has(uid) || HIDDEN_SYSTEM_USERNAMES.has(username);
}

let seededDefaultUsers = false;

export async function ensureDefaultStaffUsers(tenantId?: number): Promise<void> {
  if (seededDefaultUsers) return;
  const tid = tenantId ?? (await getDefaultTenantId());

  const initialStaff: Array<{
    uid: string;
    username: string;
    name: string;
    password: string;
    role: UserRole;
    permissions: string[];
  }> = [
    {
      uid: 'local:patrick-pessoa',
      username: 'Patrick Pessoa',
      name: 'Patrick Pessoa (Desenvolvedor)',
      password: process.env['DEV_INITIAL_PASSWORD'] || '190996',
      role: 'super_admin',
      permissions: [...ALL_ERP_MODULES, 'superadmin'],
    },
    {
      uid: 'local:adm',
      username: 'ADM',
      name: 'Administrador',
      password: process.env['ADMIN_INITIAL_PASSWORD'] || '123',
      role: 'admin',
      permissions: [...ALL_ERP_MODULES],
    },
  ];

  for (const account of initialStaff) {
    const existing = await db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = lower(${account.username}) OR ${users.uid} = ${account.uid}`)
      .limit(1);

    if (existing.length === 0) {
      await db.insert(users).values({
        uid: account.uid,
        username: account.username,
        passwordHash: hashPassword(account.password),
        email: '',
        name: account.name,
        role: account.role,
        permissionsJson: JSON.stringify(account.permissions),
        tenantId: tid,
        active: true,
      });
    } else if (!existing[0].passwordHash || !existing[0].username) {
      await db
        .update(users)
        .set({
          username: account.username,
          passwordHash: existing[0].passwordHash || hashPassword(account.password),
          role: account.role,
          permissionsJson:
            existing[0].permissionsJson && existing[0].permissionsJson !== '[]'
              ? existing[0].permissionsJson
              : JSON.stringify(account.permissions),
          active: true,
        })
        .where(eq(users.id, existing[0].id));
    }
  }

  seededDefaultUsers = true;
}

export async function resolveTenantId(req: AuthRequest): Promise<number> {
  // Strict SaaS isolation: authenticated non-super_admin users are ALWAYS locked to their own tenant ID
  if (req.dbUser && req.dbUser.role !== 'super_admin' && req.dbUser.tenantId) {
    return req.dbUser.tenantId;
  }

  const headerTenant = req.headers['x-tenant-id'];
  const headerSlug = req.headers['x-tenant-slug'];
  const queryTenant = req.query['tenantId'] ?? req.query['tenant'];
  const querySlug = req.query['empresa'] ?? req.query['slug'];

  let refererTenant: string | undefined;
  let refererSlug: string | undefined;
  if (!headerTenant && !queryTenant && !headerSlug && !querySlug && typeof req.headers.referer === 'string') {
    try {
      const refUrl = new URL(req.headers.referer);
      refererTenant = refUrl.searchParams.get('tenant') || refUrl.searchParams.get('tenantId') || undefined;
      refererSlug = refUrl.searchParams.get('empresa') || refUrl.searchParams.get('slug') || undefined;
      if (!refererTenant) {
        const m = refUrl.pathname.match(/^\/(?:t|tenant|empresa)\/(\d+)\/?$/i);
        if (m?.[1]) refererTenant = m[1];
      }
    } catch {
      // Ignore malformed referer
    }
  }

  const requestedIdRaw =
    typeof headerTenant === 'string'
      ? headerTenant.trim()
      : typeof queryTenant === 'string'
        ? queryTenant.trim()
        : refererTenant?.trim();

  const requestedSlugRaw =
    typeof headerSlug === 'string'
      ? headerSlug.trim().toLowerCase()
      : typeof querySlug === 'string'
        ? querySlug.trim().toLowerCase()
        : refererSlug?.trim().toLowerCase();

  if (requestedIdRaw) {
    const parsed = Number.parseInt(requestedIdRaw, 10);
    if (Number.isInteger(parsed) && parsed > 0) {
      const found = await db
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.id, parsed))
        .limit(1);
      if (found.length > 0) return found[0].id;
      req.requestedTenantNotFound = true;
      return -1;
    }
  }

  if (requestedSlugRaw) {
    const foundBySlug = await db
      .select({ id: companies.id })
      .from(companies)
      .where(sql`lower(${companies.slug}) = ${requestedSlugRaw}`)
      .limit(1);
    if (foundBySlug.length > 0) return foundBySlug[0].id;
    req.requestedTenantNotFound = true;
    return -1;
  }

  if (req.dbUser?.tenantId) {
    return req.dbUser.tenantId;
  }
  return getDefaultTenantId();
}

async function resolveUserFromBearer(authHeader?: string): Promise<DbUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const payload = verifySessionToken(token);
  if (!payload) return null;

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, payload.sub))
    .limit(1);

  if (rows.length === 0) return null;
  const found = sanitizeUser(rows[0]);
  if (!found.active) return null;
  return found;
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const found = await resolveUserFromBearer(req.headers.authorization);
    if (found) {
      req.dbUser = found;
    }
  } catch (err) {
    console.warn('Optional auth verification failed:', err);
  }
  try {
    req.tenantId = await resolveTenantId(req);
  } catch (err) {
    console.error('Failed to resolve tenant:', err);
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação necessária. Informe seu usuário e senha.' });
    return;
  }

  try {
    const found = await resolveUserFromBearer(authHeader);
    if (!found) {
      res.status(401).json({ error: 'Sessão inválida, expirada ou usuário desativado. Faça login novamente.' });
      return;
    }
    req.dbUser = found;
    req.tenantId = await resolveTenantId(req);
    next();
  } catch (error) {
    console.error('Error verifying session token:', error);
    res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
  }
};

export const requireRole = (allowedRoles: UserRole[], requiredModule?: ErpPermissionModule) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Autenticação necessária.' });
      return;
    }
    const role = req.dbUser.role as UserRole;
    if (role === 'super_admin') {
      next();
      return;
    }
    if (requiredModule) {
      const perms = getUserEffectivePermissions(req.dbUser);
      if (perms.has(requiredModule) || perms.has('*')) {
        next();
        return;
      }
      res.status(403).json({
        error: 'Acesso restrito. Seu usuário não possui permissão para este módulo.',
      });
      return;
    }
    if (allowedRoles.includes(role)) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Acesso restrito. Seu perfil não possui permissão para este módulo.',
    });
  };
};
