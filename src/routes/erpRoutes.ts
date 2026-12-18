import { Router } from 'express';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { isDatabaseConfigured } from '../db/resolveDbUrl.ts';
import {
  auditLogs,
  bankAccounts,
  budgetPlans,
  categories,
  companies,
  customers,
  financialPeople,
  financialTransactions,
  inboxMessages,
  kitItems,
  orderItems,
  orders,
  priceTables,
  productBom,
  productionOrders,
  products,
  purchaseOrders,
  quotes,
  rawMaterials,
  sellers,
  stockMovements,
  suppliers,
  supportTickets,
  users,
} from '../db/schema.ts';
import {
  addMonthsToIsoDate,
  buildDueDateForCompetence,
  computeCashFlowSeries,
  computeCategoryBreakdown,
  computeDreReport,
  computePersonPayroll,
  roundMoney,
} from './financeEngine.ts';
import { clearDemoRecords, ensureInitialSeed, seedDemoTenant } from '../db/seed.ts';
import {
  ALL_ERP_MODULES,
  DEFAULT_ROLE_PERMISSIONS,
  ensureCustomerForUser,
  ensureDefaultStaffUsers,
  hashPassword,
  isHiddenSystemAccount,
  optionalAuth,
  requireAuth,
  requireRole,
  resolveTenantId,
  sanitizeUser,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
  type UserRole,
} from '../middleware/auth.ts';

export const erpRouter = Router();

const STAFF_ROLES = ['admin', 'financeiro', 'comercial', 'estoque', 'producao'] as const;

async function logAudit(
  req: AuthRequest,
  action: string,
  entity: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      tenantId: req.tenantId ?? null,
      userId: req.dbUser?.id ?? null,
      userEmail: req.dbUser?.username || req.dbUser?.name || req.dbUser?.email || 'sistema',
      action,
      entity,
      entityId: String(entityId),
      detailsJson: JSON.stringify(details),
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

function safeParseJson<T>(val: string | null | undefined, fallback: T): T {
  if (!val) return fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function sanitizeError(res: any, err: unknown, fallback = 'Erro interno ao processar operação.') {
  console.error('[API Error]', err);
  res.status(500).json({ error: fallback });
}

function mapProductionStageToOrderStatus(stage: string): string {
  switch (stage) {
    case 'Pedido recebido':
      return 'Pagamento confirmado';
    case 'Análise dos arquivos':
    case 'Preparação da arte':
      return 'Em análise';
    case 'Aprovação do cliente':
      return 'Aguardando arquivos';
    case 'Impressão':
      return 'Em produção';
    case 'Acabamento':
    case 'Conferência de qualidade':
      return 'Em acabamento';
    case 'Embalagem':
    case 'Expedição':
      return 'Pronto para envio';
    default:
      return 'Em produção';
  }
}

const MAX_DATA_URI_LENGTH = 2_400_000; // ~1.7MB decoded raster image (logos, products, banners)
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_ATTACHMENT_DATA_LENGTH = 3_800_000; // ~2.8MB decoded file attachment
const SAFE_ATTACHMENT_RE =
  /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/pdf|application\/zip|application\/x-zip-compressed|text\/plain);base64,[A-Za-z0-9+/=]+$/i;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '169.254.169.254' ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

function sanitizeBrandImageUrl(raw: unknown, allowLocalAsset = false): string {
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (allowLocalAsset && (val.startsWith('/assets/') || val.startsWith('/src/assets/'))) {
    if (val.includes('..') || val.includes('\\')) {
      throw new Error('Caminho de imagem local inválido.');
    }
    return val;
  }
  if (val.startsWith('data:')) {
    if (val.length > MAX_DATA_URI_LENGTH) {
      throw new Error('A imagem enviada excede o limite de tamanho permitido. Escolha uma imagem menor.');
    }
    if (!SAFE_DATA_IMAGE_RE.test(val)) {
      throw new Error('Formato de imagem inválido. Utilize PNG, JPG, WEBP ou GIF.');
    }
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('A URL da imagem deve começar com https:// ou http://.');
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      throw new Error('URL de imagem inválida ou endereço de rede local não permitido.');
    }
    return parsed.toString();
  } catch (err: any) {
    throw new Error(err?.message || 'URL de imagem inválida. Informe uma URL https:// válida ou carregue do computador.');
  }
}

interface SanitizedAttachment {
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

function sanitizeAttachments(raw: unknown): SanitizedAttachment[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > 5) {
    throw new Error('Máximo de 5 arquivos por envio.');
  }
  const result: SanitizedAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name ?? 'arquivo').trim().slice(0, 140) || 'arquivo';
    const dataUrl = String(obj.dataUrl ?? '').trim();
    if (!dataUrl) continue;
    if (dataUrl.length > MAX_ATTACHMENT_DATA_LENGTH) {
      throw new Error(`O arquivo "${name}" excede o limite de 2,5 MB.`);
    }
    if (/^https?:\/\//i.test(dataUrl)) {
      if (dataUrl.length > 2048) {
        throw new Error(`A URL do anexo "${name}" é muito longa.`);
      }
      try {
        const parsed = new URL(dataUrl);
        if (isPrivateOrLoopbackHost(parsed.hostname)) {
          throw new Error(`Endereço de rede local não permitido em "${name}".`);
        }
        const safeUrl = parsed.toString();
        const type = String(obj.type ?? '').startsWith('image/')
          ? String(obj.type).toLowerCase()
          : 'image/url';
        result.push({ name, type, size: 0, dataUrl: safeUrl });
        continue;
      } catch (err: any) {
        throw new Error(err?.message || `URL inválida no anexo "${name}".`);
      }
    }
    if (!SAFE_ATTACHMENT_RE.test(dataUrl)) {
      throw new Error(`Tipo de arquivo não permitido em "${name}". Envie PNG, JPG, WEBP, GIF, PDF, ZIP, TXT ou uma URL https://.`);
    }
    const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/i);
    const type = mimeMatch ? mimeMatch[1].toLowerCase() : String(obj.type ?? 'application/octet-stream');
    const size = Number(obj.size ?? Math.floor((dataUrl.length * 3) / 4));
    result.push({ name, type, size, dataUrl });
  }
  return result;
}

// ============================================================
// 1. PUBLIC BOOTSTRAP, DYNAMIC TENANT ICON & PWA MANIFEST
// ============================================================
erpRouter.get('/company/icon', optionalAuth, async (req: AuthRequest, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.redirect(302, '/pwa-512x512.png');
      return;
    }
    if (req.requestedTenantNotFound) {
      res.status(404).end();
      return;
    }
    const tenantId = req.tenantId ?? (await ensureInitialSeed());
    const [company] = await db
      .select({ appIconUrl: companies.appIconUrl, logoUrl: companies.logoUrl })
      .from(companies)
      .where(eq(companies.id, tenantId))
      .limit(1);

    const iconSource = (company?.appIconUrl || company?.logoUrl || '').trim();
    if (!iconSource) {
      res.redirect(302, '/pwa-512x512.png');
      return;
    }

    const dataMatch = iconSource.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
    if (dataMatch) {
      const ext = dataMatch[1].toLowerCase() === 'jpg' ? 'jpeg' : dataMatch[1].toLowerCase();
      const buf = Buffer.from(dataMatch[2], 'base64');
      res.setHeader('Content-Type', `image/${ext}`);
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(buf);
      return;
    }

    try {
      const parsed = new URL(iconSource);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !isPrivateOrLoopbackHost(parsed.hostname)
      ) {
        res.redirect(302, parsed.toString());
        return;
      }
    } catch {
      // Fallback below
    }

    res.redirect(302, '/pwa-512x512.png');
  } catch (err) {
    console.error('[Company Icon Error]', err);
    res.redirect(302, '/pwa-512x512.png');
  }
});

erpRouter.get('/manifest.webmanifest', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const defaultManifest = {
      id: '/',
      name: 'ERP & Loja Virtual',
      short_name: 'ERP',
      description: 'Plataforma ERP e Loja Virtual',
      theme_color: '#111317',
      background_color: '#FAF9F7',
      display: 'standalone',
      start_url: '/',
      scope: '/',
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    };

    if (!isDatabaseConfigured() || req.requestedTenantNotFound) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json(defaultManifest);
      return;
    }

    const tenantId = req.tenantId ?? (await ensureInitialSeed());
    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, tenantId))
      .limit(1);

    if (!company) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json(defaultManifest);
      return;
    }

    const versionTag = company.updatedAt
      ? Math.floor(new Date(company.updatedAt).getTime() / 1000)
      : company.id;
    const iconSource = (company.appIconUrl || company.logoUrl || '').trim();
    const hasCustomIcon = Boolean(iconSource);
    const hasDedicatedAppIcon = Boolean((company.appIconUrl || '').trim());
    const iconMimeMatch = iconSource.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,/i);
    const iconMime = iconMimeMatch
      ? iconMimeMatch[1].toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : iconMimeMatch[1].toLowerCase()
      : 'image/png';
    const iconEndpoint = `/api/company/icon?tenant=${company.id}&v=${versionTag}`;
    const brandName = (company.tradeName || company.legalName || `Empresa #${company.id}`).trim();
    const shortName = brandName.length > 12 ? brandName.slice(0, 12).trim() : brandName;
    const startUrl = `/?tenant=${company.id}`;

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      id: startUrl,
      name: brandName,
      short_name: shortName,
      description: `${brandName} — Loja Virtual, Portal do Cliente e ERP`,
      theme_color: company.primaryColor || '#111317',
      background_color: '#FAF9F7',
      display: 'standalone',
      start_url: startUrl,
      scope: '/',
      icons: hasCustomIcon
        ? [
            { src: iconEndpoint, sizes: '192x192', type: iconMime, purpose: 'any' },
            { src: iconEndpoint, sizes: '512x512', type: iconMime, purpose: 'any' },
            {
              src: hasDedicatedAppIcon ? iconEndpoint : '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: hasDedicatedAppIcon ? iconMime : 'image/png',
              purpose: 'maskable',
            },
          ]
        : defaultManifest.icons,
    });
  } catch (err) {
    console.error('[Dynamic Manifest Error]', err);
    res.status(500).json({ error: 'Falha ao gerar manifesto da empresa.' });
  }
});
erpRouter.get('/bootstrap', optionalAuth, async (req: AuthRequest, res) => {
  try {
    if (!isDatabaseConfigured()) {
      res.status(503).json({
        error:
          'Banco de dados não configurado neste servidor. Na Vercel, conecte um banco PostgreSQL (Neon/Supabase em Storage) ou adicione DATABASE_URL em Environment Variables e faça Redeploy.',
      });
      return;
    }
    if (req.requestedTenantNotFound) {
      res.status(404).json({
        error: 'Empresa não encontrada para o ID SaaS informado no banco de dados.',
      });
      return;
    }
    const seededTenantId = await ensureInitialSeed();
    const tenantId = req.tenantId && req.tenantId > 0 ? req.tenantId : seededTenantId;
    await ensureDefaultStaffUsers(tenantId);

    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, tenantId))
      .limit(1);

    if (!company) {
      res.status(404).json({ error: 'Cadastro da empresa não encontrado para este ID.' });
      return;
    }

    const allCats = await db
      .select()
      .from(categories)
      .where(eq(categories.tenantId, tenantId))
      .orderBy(categories.name);

    const allProducts = await db
      .select()
      .from(products)
      .where(and(eq(products.tenantId, tenantId), eq(products.active, true)))
      .orderBy(desc(products.featured), desc(products.id));

    const allKitItems = await db
      .select()
      .from(kitItems)
      .where(eq(kitItems.tenantId, tenantId));

    const allPriceTables = await db
      .select()
      .from(priceTables)
      .where(and(eq(priceTables.tenantId, tenantId), eq(priceTables.active, true)));

    let tenantsList: any[] = [];
    if (req.dbUser?.role === 'super_admin') {
      tenantsList = await db.select().from(companies).orderBy(companies.id);
    } else if (company) {
      tenantsList = [company];
    }

    res.json({
      company: company ?? null,
      user: req.dbUser ?? null,
      categories: allCats,
      products: allProducts,
      kitItems: allKitItems,
      priceTables: allPriceTables,
      tenants: tenantsList,
    });
  } catch (err) {
    sanitizeError(res, err, 'Não foi possível carregar os dados iniciais da plataforma.');
  }
});

erpRouter.post('/auth/login', async (req: AuthRequest, res) => {
  try {
    const defaultTenantId = await ensureInitialSeed();
    const requestedTenantId = await resolveTenantId(req);
    const activeTenantId = requestedTenantId > 0 ? requestedTenantId : defaultTenantId;
    await ensureDefaultStaffUsers(activeTenantId);

    const rawUsername = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!rawUsername || !password) {
      res.status(400).json({ error: 'Informe o usuário e a senha para entrar.' });
      return;
    }

    // Prefer user belonging to the identified SaaS tenant first (or super_admin)
    const candidateRows = await db
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = lower(${rawUsername})`);

    if (candidateRows.length === 0) {
      res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      return;
    }

    const row =
      candidateRows.find((u) => u.tenantId === activeTenantId) ||
      candidateRows.find((u) => u.role === 'super_admin') ||
      candidateRows[0];

    if (!row.active) {
      res.status(403).json({ error: 'Este usuário está desativado. Contate o administrador.' });
      return;
    }

    if (!verifyPassword(password, row.passwordHash)) {
      res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      return;
    }

    const safeUser = sanitizeUser(row);
    const effectiveTenantId =
      safeUser.role === 'super_admin' ? activeTenantId : safeUser.tenantId ?? activeTenantId;
    await ensureCustomerForUser(safeUser, effectiveTenantId);
    const token = signSessionToken(safeUser);

    req.tenantId = effectiveTenantId;
    req.dbUser = safeUser;
    await logAudit(req, 'LOGIN_SUCCESS', 'users', safeUser.id, {
      username: safeUser.username,
      role: safeUser.role,
      tenantId: effectiveTenantId,
    });

    res.json({ token, user: safeUser });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao autenticar usuário.');
  }
});

erpRouter.post('/auth/register', async (req: AuthRequest, res) => {
  try {
    const defaultTenantId = await ensureInitialSeed();
    const resolvedTenantId = await resolveTenantId(req);
    if (req.requestedTenantNotFound || resolvedTenantId <= 0) {
      res.status(404).json({ error: 'ID da empresa não encontrado para criar esta conta.' });
      return;
    }
    const tenantId = resolvedTenantId || defaultTenantId;
    await ensureDefaultStaffUsers(tenantId);

    const name = String(req.body?.name ?? '').trim();
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const phone = String(req.body?.phone ?? '').trim();

    if (!name || !username || password.length < 3) {
      res.status(400).json({ error: 'Preencha nome, usuário e uma senha com pelo menos 3 caracteres.' });
      return;
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.username}) = lower(${username})`)
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'Este nome de usuário já está em uso. Escolha outro.' });
      return;
    }

    const uid = `local:${username.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        username,
        passwordHash: hashPassword(password),
        email: '',
        name,
        phone,
        role: 'cliente',
        permissionsJson: '[]',
        tenantId,
        active: true,
      })
      .returning();

    const safeUser = sanitizeUser(created);
    await ensureCustomerForUser(safeUser, tenantId);
    const token = signSessionToken(safeUser);

    req.tenantId = tenantId;
    req.dbUser = safeUser;
    await logAudit(req, 'REGISTER_CUSTOMER', 'users', safeUser.id, { username: safeUser.username });

    res.status(201).json({ token, user: safeUser });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao criar conta de cliente.');
  }
});

erpRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = req.dbUser!;
    const [customer] = await db
      .select()
      .from(customers)
      .where(eq(customers.userId, dbUser.id))
      .limit(1);

    res.json({
      user: dbUser,
      customer: customer ?? null,
      tenantId: req.tenantId,
    });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao carregar perfil autenticado.');
  }
});

// ============================================================
// 2. SUPERADMIN SAAS (MULTI-TENANT COMPANIES)
// ============================================================
erpRouter.get(
  '/superadmin/companies',
  requireAuth,
  requireRole(['super_admin']),
  async (_req: AuthRequest, res) => {
    try {
      const list = await db.select().from(companies).orderBy(companies.id);
      res.json({ companies: list });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar empresas.');
    }
  },
);

erpRouter.post(
  '/superadmin/companies',
  requireAuth,
  requireRole(['super_admin']),
  async (req: AuthRequest, res) => {
    try {
      const {
        legalName,
        tradeName,
        cnpj,
        email,
        primaryColor,
        plan,
        pixKey,
        pixConfig,
        logoUrl,
        appIconUrl,
      } = req.body;
      if (!legalName || !tradeName) {
        res.status(400).json({ error: 'Razão social e nome fantasia são obrigatórios.' });
        return;
      }
      const slug = `${String(tradeName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')}-${Date.now().toString().slice(-4)}`;

      const normalizedPixKey = String(pixConfig?.pixKey ?? pixKey ?? '').trim();
      const pixConfigJson =
        pixConfig && typeof pixConfig === 'object'
          ? JSON.stringify({ ...pixConfig, pixKey: normalizedPixKey })
          : normalizedPixKey
            ? JSON.stringify({
                enabled: true,
                pixKey: normalizedPixKey,
                merchantName: String(tradeName).trim(),
              })
            : '{}';

      const safeLogoUrl = logoUrl ? sanitizeBrandImageUrl(logoUrl) : '';
      const safeAppIconUrl = appIconUrl ? sanitizeBrandImageUrl(appIconUrl) : '';

      const [created] = await db
        .insert(companies)
        .values({
          slug,
          legalName: String(legalName).trim(),
          tradeName: String(tradeName).trim(),
          cnpj: String(cnpj ?? ''),
          email: String(email ?? ''),
          logoUrl: safeLogoUrl,
          appIconUrl: safeAppIconUrl,
          pixKey: normalizedPixKey,
          pixConfigJson,
          primaryColor: String(primaryColor ?? '#1D4ED8'),
          plan: String(plan ?? 'Pro'),
          subscriptionStatus: 'active',
        })
        .returning();

      // Seed default categories & price table for the new tenant
      await db.insert(categories).values([
        { tenantId: created.id, name: 'Impressos', slug: 'impressos', description: 'Materiais impressos' },
        { tenantId: created.id, name: 'Artes Digitais', slug: 'artes-digitais', description: 'Arquivos digitais' },
        { tenantId: created.id, name: 'Kits', slug: 'kits', description: 'Kits promocionais' },
      ]);
      await db.insert(priceTables).values({
        tenantId: created.id,
        name: 'Tabela Varejo Padrão',
        tableType: 'varejo',
        pricingMode: 'margin',
        percentValue: 50,
      });

      await logAudit(req, 'CREATE_TENANT', 'companies', created.id, { tradeName });
      res.status(201).json({ company: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar nova empresa contratante.');
    }
  },
);

erpRouter.patch(
  '/superadmin/companies/:id',
  requireAuth,
  requireRole(['super_admin']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }
      const { plan, subscriptionStatus } = req.body;
      const [updated] = await db
        .update(companies)
        .set({
          ...(plan ? { plan: String(plan) } : {}),
          ...(subscriptionStatus ? { subscriptionStatus: String(subscriptionStatus) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(companies.id, id))
        .returning();

      await logAudit(req, 'UPDATE_TENANT_SUBSCRIPTION', 'companies', id, { plan, subscriptionStatus });
      res.json({ company: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar assinatura da empresa.');
    }
  },
);

// ============================================================
// 3. COMPANY CONFIGURATION & VISUAL IDENTITY
// ============================================================
erpRouter.put(
  '/company',
  requireAuth,
  requireRole(['admin'], 'company'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;

      let validatedLogoUrl = '';
      let validatedAppIconUrl = '';
      try {
        validatedLogoUrl = sanitizeBrandImageUrl(b.logoUrl);
        validatedAppIconUrl = sanitizeBrandImageUrl(b.appIconUrl);
      } catch (imgErr: any) {
        res.status(400).json({ error: imgErr.message || 'Imagem inválida.' });
        return;
      }

      const [updated] = await db
        .update(companies)
        .set({
          legalName: String(b.legalName ?? '').trim() || undefined,
          tradeName: String(b.tradeName ?? '').trim() || undefined,
          cnpj: String(b.cnpj ?? ''),
          stateRegistration: String(b.stateRegistration ?? ''),
          municipalRegistration: String(b.municipalRegistration ?? ''),
          address: String(b.address ?? ''),
          cep: String(b.cep ?? ''),
          city: String(b.city ?? ''),
          state: String(b.state ?? ''),
          phone: String(b.phone ?? ''),
          whatsapp: String(b.whatsapp ?? ''),
          email: String(b.email ?? ''),
          website: String(b.website ?? '').trim(),
          socialLinksJson:
            b.socialLinks && typeof b.socialLinks === 'object'
              ? JSON.stringify({
                  instagram: String(b.socialLinks.instagram ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                  facebook: String(b.socialLinks.facebook ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                  tiktok: String(b.socialLinks.tiktok ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                  youtube: String(b.socialLinks.youtube ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                  linkedin: String(b.socialLinks.linkedin ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                  twitter: String(b.socialLinks.twitter ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                  pinterest: String(b.socialLinks.pinterest ?? '').trim().replace(/^(javascript|data|vbscript):/i, ''),
                })
              : String(b.socialLinksJson ?? '{}'),
          logoUrl: validatedLogoUrl,
          appIconUrl: validatedAppIconUrl,
          bankInfoJson:
            typeof b.bankInfo === 'object'
              ? JSON.stringify(b.bankInfo)
              : String(b.bankInfoJson ?? '{}'),
          pixKey: String(b.pixConfig?.pixKey ?? b.pixKey ?? '').trim(),
          pixConfigJson:
            b.pixConfig && typeof b.pixConfig === 'object'
              ? JSON.stringify({
                  enabled: b.pixConfig.enabled !== false,
                  pixKey: String(b.pixConfig.pixKey ?? b.pixKey ?? '').trim(),
                  pixKeyType: String(b.pixConfig.pixKeyType ?? 'email'),
                  merchantName: String(b.pixConfig.merchantName ?? b.tradeName ?? '').trim(),
                  merchantCity: String(b.pixConfig.merchantCity ?? b.city ?? '').trim(),
                  txidPrefix: String(b.pixConfig.txidPrefix ?? 'PIX').trim(),
                  defaultDescription: String(b.pixConfig.defaultDescription ?? '').trim(),
                  bankName: String(b.pixConfig.bankName ?? b.bankInfo?.banco ?? '').trim(),
                })
              : String(b.pixConfigJson ?? '{}'),
          taxRegime: String(b.taxRegime ?? 'Simples Nacional'),
          defaultTaxRate: Number(b.defaultTaxRate ?? 6),
          currency: String(b.currency ?? 'BRL'),
          primaryColor: String(b.primaryColor ?? '#1D4ED8'),
          accentColor: String(b.accentColor ?? '#111317'),
          isDemo: false,
          updatedAt: new Date(),
        })
        .where(eq(companies.id, tenantId))
        .returning();

      await logAudit(req, 'UPDATE_COMPANY', 'companies', tenantId, {
        tradeName: updated?.tradeName,
        hasLogo: Boolean(validatedLogoUrl),
        hasAppIcon: Boolean(validatedAppIconUrl),
      });
      res.json({ company: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao salvar configurações da empresa.');
    }
  },
);

erpRouter.post(
  '/company/demo-action',
  requireAuth,
  requireRole(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const { action } = req.body;
      if (action === 'clear') {
        await clearDemoRecords(tenantId);
        await logAudit(req, 'CLEAR_DEMO_DATA', 'companies', tenantId);
        res.json({ ok: true, message: 'Movimentações demonstrativas removidas.' });
        return;
      }
      if (action === 'seed') {
        await seedDemoTenant(tenantId);
        await logAudit(req, 'SEED_DEMO_DATA', 'companies', tenantId);
        res.json({ ok: true, message: 'Dados de exemplo recarregados.' });
        return;
      }
      res.status(400).json({ error: 'Ação inválida.' });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao processar ação de dados demonstrativos.');
    }
  },
);

// ============================================================
// 4. EXECUTIVE DASHBOARD (REAL DB AGGREGATIONS)
// ============================================================
erpRouter.get(
  '/dashboard',
  requireAuth,
  requireRole([...STAFF_ROLES], 'dashboard'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const period = String(req.query['period'] ?? 'month');
      const customFrom = req.query['from'] ? String(req.query['from']) : null;
      const customTo = req.query['to'] ? String(req.query['to']) : null;

      const now = new Date();
      let startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      let endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

      if (period === 'day') {
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
      } else if (period === 'week') {
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 7);
        endDate = now;
      } else if (period === 'quarter') {
        startDate = new Date(now);
        startDate.setMonth(now.getMonth() - 3);
        endDate = now;
      } else if (period === 'year') {
        startDate = new Date(now.getFullYear(), 0, 1);
        endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
      } else if (period === 'custom' && customFrom && customTo) {
        startDate = new Date(`${customFrom}T00:00:00`);
        endDate = new Date(`${customTo}T23:59:59`);
      }

      const allOrders = await db
        .select()
        .from(orders)
        .where(eq(orders.tenantId, tenantId))
        .orderBy(desc(orders.createdAt));

      const allItems = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.tenantId, tenantId));

      const allTx = await db
        .select()
        .from(financialTransactions)
        .where(eq(financialTransactions.tenantId, tenantId));

      const allProducts = await db
        .select()
        .from(products)
        .where(eq(products.tenantId, tenantId));

      const allRaw = await db
        .select()
        .from(rawMaterials)
        .where(eq(rawMaterials.tenantId, tenantId));

      const periodOrders = allOrders.filter((o) => {
        const d = o.createdAt ? new Date(o.createdAt) : now;
        return d >= startDate && d <= endDate;
      });

      const validPeriodOrders = periodOrders.filter((o) => o.status !== 'Cancelado');
      const todayStr = now.toISOString().slice(0, 10);
      const monthPrefix = now.toISOString().slice(0, 7);
      const yearPrefix = now.toISOString().slice(0, 4);

      const dailyRevenue = allOrders
        .filter((o) => o.status !== 'Cancelado' && o.createdAt && new Date(o.createdAt).toISOString().slice(0, 10) === todayStr)
        .reduce((acc, o) => acc + o.total, 0);

      const monthlyRevenue = allOrders
        .filter((o) => o.status !== 'Cancelado' && o.createdAt && new Date(o.createdAt).toISOString().slice(0, 7) === monthPrefix)
        .reduce((acc, o) => acc + o.total, 0);

      const annualRevenue = allOrders
        .filter((o) => o.status !== 'Cancelado' && o.createdAt && new Date(o.createdAt).toISOString().slice(0, 4) === yearPrefix)
        .reduce((acc, o) => acc + o.total, 0);

      const periodRevenue = validPeriodOrders.reduce((acc, o) => acc + o.total, 0);
      const periodOrderIds = new Set(validPeriodOrders.map((o) => o.id));
      const periodItems = allItems.filter((i) => periodOrderIds.has(i.orderId));
      const periodCogs = periodItems.reduce((acc, i) => acc + i.unitCost * i.quantity, 0);

      const receivablesPending = allTx
        .filter((t) => t.type === 'receivable' && t.status !== 'paid' && t.status !== 'cancelled')
        .reduce((acc, t) => acc + (t.amount - t.paidAmount), 0);

      const payablesPending = allTx
        .filter((t) => t.type === 'payable' && t.status !== 'paid' && t.status !== 'cancelled')
        .reduce((acc, t) => acc + (t.amount - t.paidAmount), 0);

      const totalIncomeReceived = allTx
        .filter((t) => t.type === 'receivable' && t.status === 'paid')
        .reduce((acc, t) => acc + t.paidAmount, 0);

      const totalExpensesPaid = allTx
        .filter((t) => t.type === 'payable' && t.status === 'paid')
        .reduce((acc, t) => acc + t.paidAmount, 0);

      const totalExpensesAll = allTx
        .filter((t) => t.type === 'payable' && t.status !== 'cancelled')
        .reduce((acc, t) => acc + t.amount, 0);

      const grossProfit = periodRevenue - periodCogs;
      const netProfit = totalIncomeReceived - totalExpensesPaid;
      const profitMargin = periodRevenue > 0 ? (grossProfit / periodRevenue) * 100 : 0;
      const cashFlowBalance = totalIncomeReceived - totalExpensesPaid;

      // Commercial stats
      const statusCounts = {
        total: periodOrders.length,
        pendentes: periodOrders.filter((o) =>
          ['Aguardando pagamento', 'Pagamento confirmado', 'Aguardando arquivos', 'Em análise'].includes(o.status),
        ).length,
        producao: periodOrders.filter((o) => ['Em produção', 'Em acabamento', 'Pronto para envio'].includes(o.status)).length,
        enviados: periodOrders.filter((o) => o.status === 'Enviado').length,
        entregues: periodOrders.filter((o) => ['Entregue', 'Concluído'].includes(o.status)).length,
        cancelados: periodOrders.filter((o) => o.status === 'Cancelado').length,
      };
      const avgOrderValue = validPeriodOrders.length > 0 ? periodRevenue / validPeriodOrders.length : 0;

      // Top products
      const prodMap = new Map<string, { name: string; qty: number; revenue: number }>();
      for (const item of allItems) {
        const cur = prodMap.get(item.productName) ?? { name: item.productName, qty: 0, revenue: 0 };
        cur.qty += item.quantity;
        cur.revenue += item.totalPrice;
        prodMap.set(item.productName, cur);
      }
      const topProducts = Array.from(prodMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5);

      // Top customers
      const custMap = new Map<string, { name: string; orders: number; total: number }>();
      for (const ord of allOrders.filter((o) => o.status !== 'Cancelado')) {
        const key = ord.customerName || 'Cliente';
        const cur = custMap.get(key) ?? { name: key, orders: 0, total: 0 };
        cur.orders += 1;
        cur.total += ord.total;
        custMap.set(key, cur);
      }
      const topCustomers = Array.from(custMap.values())
        .sort((a, b) => b.total - a.total)
        .slice(0, 5);

      // Inventory KPIs
      const physicalProducts = allProducts.filter((p) => p.productType !== 'digital' && p.productType !== 'service');
      const availableProductsCount = physicalProducts.filter((p) => p.stockQty - p.reservedQty > 0).length;
      const lowStockProducts = physicalProducts.filter((p) => p.stockQty > 0 && p.stockQty <= p.minStock);
      const outOfStockProducts = physicalProducts.filter((p) => p.stockQty <= 0);
      const lowRawMaterials = allRaw.filter((r) => r.quantity <= r.minStock);

      // Monthly cash flow chart (last 6 months)
      const chartMonths: { month: string; receitas: number; despesas: number; lucro: number }[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
        const rec = allTx
          .filter((t) => t.type === 'receivable' && t.status !== 'cancelled' && t.dueDate.startsWith(key))
          .reduce((a, t) => a + t.amount, 0);
        const desp = allTx
          .filter((t) => t.type === 'payable' && t.status !== 'cancelled' && t.dueDate.startsWith(key))
          .reduce((a, t) => a + t.amount, 0);
        chartMonths.push({ month: label, receitas: rec, despesas: desp, lucro: rec - desp });
      }

      const ordersByStatusChart = [
        { name: 'Pendentes', value: statusCounts.pendentes },
        { name: 'Produção', value: statusCounts.producao },
        { name: 'Enviados', value: statusCounts.enviados },
        { name: 'Entregues', value: statusCounts.entregues },
        { name: 'Cancelados', value: statusCounts.cancelados },
      ];

      res.json({
        financial: {
          dailyRevenue,
          monthlyRevenue,
          annualRevenue,
          periodRevenue,
          grossProfit,
          netProfit,
          profitMargin,
          receivablesPending,
          payablesPending,
          totalIncomeReceived,
          totalExpensesAll,
          cashFlowBalance,
        },
        commercial: {
          ...statusCounts,
          avgOrderValue,
          topProducts,
          topCustomers,
        },
        inventory: {
          totalProducts: allProducts.length,
          availableProductsCount,
          lowStockCount: lowStockProducts.length,
          outOfStockCount: outOfStockProducts.length,
          rawMaterialsCount: allRaw.length,
          needsPurchaseCount: lowRawMaterials.length + outOfStockProducts.length,
          lowStockItems: lowStockProducts.map((p) => ({ id: p.id, name: p.name, qty: p.stockQty, min: p.minStock })),
          lowRawMaterials: lowRawMaterials.map((r) => ({ id: r.id, name: r.description, qty: r.quantity, min: r.minStock, unit: r.unit })),
        },
        charts: {
          monthlyCashFlow: chartMonths,
          ordersByStatus: ordersByStatusChart,
        },
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao calcular indicadores do dashboard.');
    }
  },
);

// ============================================================
// 5. CUSTOMERS (CRM PROFISSIONAL B2B/B2C + ANALYTICS)
// ============================================================
erpRouter.get(
  '/customers',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [rows, hiddenUsers, tenantOrders, tenantSellers] = await Promise.all([
        db
          .select()
          .from(customers)
          .where(eq(customers.tenantId, tenantId))
          .orderBy(desc(customers.id)),
        db
          .select({ id: users.id, uid: users.uid, username: users.username })
          .from(users)
          .where(eq(users.tenantId, tenantId)),
        db
          .select({
            customerId: orders.customerId,
            total: orders.total,
            status: orders.status,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(eq(orders.tenantId, tenantId)),
        db
          .select({ id: sellers.id, name: sellers.name })
          .from(sellers)
          .where(eq(sellers.tenantId, tenantId)),
      ]);

      const sellerMap = new Map(tenantSellers.map((s) => [s.id, s.name]));
      const statsMap = new Map<
        number,
        { ordersCount: number; totalSpent: number; lastOrderDate: string | null }
      >();

      for (const o of tenantOrders) {
        if (!o.customerId || o.status === 'Cancelado') continue;
        const curr = statsMap.get(o.customerId) || {
          ordersCount: 0,
          totalSpent: 0,
          lastOrderDate: null,
        };
        curr.ordersCount += 1;
        curr.totalSpent = roundMoney(curr.totalSpent + Number(o.total || 0));
        const iso = o.createdAt ? new Date(o.createdAt).toISOString() : null;
        if (iso && (!curr.lastOrderDate || iso > curr.lastOrderDate)) {
          curr.lastOrderDate = iso;
        }
        statsMap.set(o.customerId, curr);
      }

      const hiddenUserIds = new Set(
        hiddenUsers.filter((u) => isHiddenSystemAccount(u)).map((u) => u.id),
      );
      const visibleCustomers = rows
        .filter((c) => {
          if (c.userId && hiddenUserIds.has(c.userId)) return false;
          const n = String(c.name ?? '').trim().toLowerCase();
          if (
            c.customerGroup === 'Equipe Interna' &&
            (n.includes('patrick pessoa') || n === 'administrador' || n === 'adm')
          ) {
            return false;
          }
          return true;
        })
        .map((c) => {
          const st = statsMap.get(c.id);
          const ordersCount = st?.ordersCount ?? 0;
          const totalSpent = st?.totalSpent ?? 0;
          return {
            ...c,
            ordersCount,
            totalSpent,
            avgTicket: ordersCount > 0 ? roundMoney(totalSpent / ordersCount) : 0,
            lastOrderDate: st?.lastOrderDate ?? null,
            sellerName: c.sellerId ? sellerMap.get(c.sellerId) ?? '' : '',
          };
        });

      res.json({ customers: visibleCustomers });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar clientes.');
    }
  },
);

erpRouter.post(
  '/customers',
  requireAuth,
  requireRole(['admin', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body;
      if (!b.name || !String(b.name).trim()) {
        res.status(400).json({ error: 'Nome ou Razão Social é obrigatório.' });
        return;
      }
      const code = String(b.code || `CLI-${Date.now().toString().slice(-4)}`);
      const tagsJson = Array.isArray(b.tags)
        ? JSON.stringify(b.tags.map((t: any) => String(t).trim()).filter(Boolean))
        : typeof b.tagsJson === 'string'
          ? b.tagsJson
          : '[]';

      let validSellerId: number | null = null;
      if (b.sellerId) {
        const [ownedSeller] = await db
          .select({ id: sellers.id })
          .from(sellers)
          .where(and(eq(sellers.id, Number(b.sellerId)), eq(sellers.tenantId, req.tenantId!)))
          .limit(1);
        validSellerId = ownedSeller ? ownedSeller.id : null;
      }

      const [created] = await db
        .insert(customers)
        .values({
          tenantId: req.tenantId!,
          code,
          personType: b.personType === 'PJ' ? 'PJ' : 'PF',
          name: String(b.name).trim(),
          tradeName: String(b.tradeName ?? '').trim(),
          document: String(b.document ?? '').trim(),
          stateRegistration: String(b.stateRegistration ?? '').trim(),
          municipalRegistration: String(b.municipalRegistration ?? '').trim(),
          birthOrFoundationDate: String(b.birthOrFoundationDate ?? '').trim(),
          contactPerson: String(b.contactPerson ?? '').trim(),
          phone: String(b.phone ?? '').trim(),
          whatsapp: String(b.whatsapp ?? '').trim(),
          email: String(b.email ?? '').trim(),
          billingEmail: String(b.billingEmail ?? '').trim(),
          website: String(b.website ?? '').trim(),
          address: String(b.address ?? '').trim(),
          addressNumber: String(b.addressNumber ?? '').trim(),
          complement: String(b.complement ?? '').trim(),
          neighborhood: String(b.neighborhood ?? '').trim(),
          cep: String(b.cep ?? '').trim(),
          city: String(b.city ?? '').trim(),
          state: String(b.state ?? '').trim().toUpperCase().slice(0, 2),
          customerGroup: String(b.customerGroup ?? 'Varejo').trim(),
          segment: String(b.segment ?? '').trim(),
          originChannel: String(b.originChannel ?? 'ERP / Direto').trim(),
          sellerId: validSellerId,
          priceTableId: b.priceTableId ? Number(b.priceTableId) : null,
          creditLimit: Math.max(0, Number(b.creditLimit ?? 0)),
          defaultPaymentMethod: String(b.defaultPaymentMethod ?? 'PIX').trim(),
          paymentTerms: String(b.paymentTerms ?? 'À vista / PIX').trim(),
          authorizedDiscount: Math.max(0, Math.min(100, Number(b.authorizedDiscount ?? 0))),
          status: String(b.status ?? 'active'),
          tagsJson,
          notes: String(b.notes ?? '').trim(),
        })
        .returning();

      await logAudit(req, 'CREATE_CUSTOMER', 'customers', created.id, { name: created.name });
      res.status(201).json({ customer: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar cliente.');
    }
  },
);

erpRouter.put(
  '/customers/:id',
  requireAuth,
  requireRole(['admin', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const b = req.body;
      if (!b.name || !String(b.name).trim()) {
        res.status(400).json({ error: 'Nome ou Razão Social é obrigatório.' });
        return;
      }
      let validSellerId: number | null = null;
      if (b.sellerId) {
        const [ownedSeller] = await db
          .select({ id: sellers.id })
          .from(sellers)
          .where(and(eq(sellers.id, Number(b.sellerId)), eq(sellers.tenantId, req.tenantId!)))
          .limit(1);
        validSellerId = ownedSeller ? ownedSeller.id : null;
      }
      const tagsJson = Array.isArray(b.tags)
        ? JSON.stringify(b.tags.map((t: any) => String(t).trim()).filter(Boolean))
        : typeof b.tagsJson === 'string'
          ? b.tagsJson
          : undefined;

      const updateValues: Record<string, any> = {
        personType: b.personType === 'PJ' ? 'PJ' : 'PF',
        name: String(b.name ?? '').trim(),
        tradeName: String(b.tradeName ?? '').trim(),
        document: String(b.document ?? '').trim(),
        stateRegistration: String(b.stateRegistration ?? '').trim(),
        municipalRegistration: String(b.municipalRegistration ?? '').trim(),
        birthOrFoundationDate: String(b.birthOrFoundationDate ?? '').trim(),
        contactPerson: String(b.contactPerson ?? '').trim(),
        phone: String(b.phone ?? '').trim(),
        whatsapp: String(b.whatsapp ?? '').trim(),
        email: String(b.email ?? '').trim(),
        billingEmail: String(b.billingEmail ?? '').trim(),
        website: String(b.website ?? '').trim(),
        address: String(b.address ?? '').trim(),
        addressNumber: String(b.addressNumber ?? '').trim(),
        complement: String(b.complement ?? '').trim(),
        neighborhood: String(b.neighborhood ?? '').trim(),
        cep: String(b.cep ?? '').trim(),
        city: String(b.city ?? '').trim(),
        state: String(b.state ?? '').trim().toUpperCase().slice(0, 2),
        customerGroup: String(b.customerGroup ?? 'Varejo').trim(),
        segment: String(b.segment ?? '').trim(),
        originChannel: String(b.originChannel ?? 'ERP / Direto').trim(),
        sellerId: validSellerId,
        priceTableId: b.priceTableId ? Number(b.priceTableId) : null,
        creditLimit: Math.max(0, Number(b.creditLimit ?? 0)),
        defaultPaymentMethod: String(b.defaultPaymentMethod ?? 'PIX').trim(),
        paymentTerms: String(b.paymentTerms ?? 'À vista / PIX').trim(),
        authorizedDiscount: Math.max(0, Math.min(100, Number(b.authorizedDiscount ?? 0))),
        status: String(b.status ?? 'active'),
        notes: String(b.notes ?? '').trim(),
      };
      if (tagsJson !== undefined) updateValues.tagsJson = tagsJson;

      const [updated] = await db
        .update(customers)
        .set(updateValues)
        .where(and(eq(customers.id, id), eq(customers.tenantId, req.tenantId!)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Cliente não encontrado.' });
        return;
      }
      await logAudit(req, 'UPDATE_CUSTOMER', 'customers', id, { name: updated.name });
      res.json({ customer: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar cliente.');
    }
  },
);

erpRouter.delete(
  '/customers/:id',
  requireAuth,
  requireRole(['admin', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const tenantId = req.tenantId!;
      const [existing] = await db
        .select()
        .from(customers)
        .where(and(eq(customers.id, id), eq(customers.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Cliente não encontrado.' });
        return;
      }
      await db.delete(customers).where(and(eq(customers.id, id), eq(customers.tenantId, tenantId)));
      await logAudit(req, 'DELETE_CUSTOMER', 'customers', id, { name: existing.name });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Não foi possível excluir este cliente (pode haver pedidos vinculados).');
    }
  },
);

erpRouter.get(
  '/customers/:id/history',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const tenantId = req.tenantId!;
      const custOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), eq(orders.customerId, id)))
        .orderBy(desc(orders.createdAt));

      const custQuotes = await db
        .select()
        .from(quotes)
        .where(and(eq(quotes.tenantId, tenantId), eq(quotes.customerId, id)))
        .orderBy(desc(quotes.createdAt));

      const custTx = await db
        .select()
        .from(financialTransactions)
        .where(and(eq(financialTransactions.tenantId, tenantId), eq(financialTransactions.customerId, id)))
        .orderBy(desc(financialTransactions.createdAt));

      res.json({ orders: custOrders, quotes: custQuotes, transactions: custTx });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao buscar histórico do cliente.');
    }
  },
);

// ============================================================
// 5B. VENDEDORES & EXTRATO DE COMISSÕES DE VENDAS
// ============================================================
function computeOrderCommissionValues(params: {
  subtotal: number;
  discount: number;
  total: number;
  itemsCostTotal?: number;
  commissionRate: number;
  commissionBase?: string;
}) {
  const rate = Math.max(0, Math.min(100, Number(params.commissionRate || 0)));
  let baseAmount = 0;
  if (params.commissionBase === 'order_total') {
    baseAmount = Math.max(0, Number(params.total || 0));
  } else if (params.commissionBase === 'gross_profit') {
    baseAmount = Math.max(
      0,
      Number(params.subtotal || 0) - Number(params.discount || 0) - Number(params.itemsCostTotal || 0),
    );
  } else {
    // Default: net_products (subtotal - discount, excluding freight)
    baseAmount = Math.max(0, Number(params.subtotal || 0) - Number(params.discount || 0));
  }
  const commissionBaseAmount = roundMoney(baseAmount);
  const commissionAmount = roundMoney((commissionBaseAmount * rate) / 100);
  return { commissionRate: rate, commissionBaseAmount, commissionAmount };
}

erpRouter.get(
  '/sellers',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro', 'producao', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [allSellers, tenantOrders] = await Promise.all([
        db
          .select()
          .from(sellers)
          .where(eq(sellers.tenantId, tenantId))
          .orderBy(desc(sellers.id)),
        db
          .select({
            sellerId: orders.sellerId,
            total: orders.total,
            status: orders.status,
            commissionAmount: orders.commissionAmount,
            commissionStatus: orders.commissionStatus,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(eq(orders.tenantId, tenantId)),
      ]);

      const currentYm = new Date().toISOString().slice(0, 7);
      const metricsBySeller = new Map<
        number,
        {
          ordersCount: number;
          totalSold: number;
          monthSold: number;
          totalCommission: number;
          pendingCommission: number;
          approvedCommission: number;
          paidCommission: number;
        }
      >();

      for (const o of tenantOrders) {
        if (!o.sellerId || o.status === 'Cancelado' || o.commissionStatus === 'cancelled') continue;
        const m = metricsBySeller.get(o.sellerId) || {
          ordersCount: 0,
          totalSold: 0,
          monthSold: 0,
          totalCommission: 0,
          pendingCommission: 0,
          approvedCommission: 0,
          paidCommission: 0,
        };
        m.ordersCount += 1;
        m.totalSold = roundMoney(m.totalSold + Number(o.total || 0));
        const ym = o.createdAt ? new Date(o.createdAt).toISOString().slice(0, 7) : '';
        if (ym === currentYm) {
          m.monthSold = roundMoney(m.monthSold + Number(o.total || 0));
        }
        const comm = Number(o.commissionAmount || 0);
        m.totalCommission = roundMoney(m.totalCommission + comm);
        if (o.commissionStatus === 'paid') {
          m.paidCommission = roundMoney(m.paidCommission + comm);
        } else if (o.commissionStatus === 'approved') {
          m.approvedCommission = roundMoney(m.approvedCommission + comm);
        } else {
          m.pendingCommission = roundMoney(m.pendingCommission + comm);
        }
        metricsBySeller.set(o.sellerId, m);
      }

      res.json({
        sellers: allSellers.map((s) => {
          const m = metricsBySeller.get(s.id);
          const monthSold = m?.monthSold ?? 0;
          const goal = Number(s.monthlyGoal || 0);
          return {
            ...s,
            ordersCount: m?.ordersCount ?? 0,
            totalSold: m?.totalSold ?? 0,
            monthSold,
            totalCommission: m?.totalCommission ?? 0,
            pendingCommission: m?.pendingCommission ?? 0,
            approvedCommission: m?.approvedCommission ?? 0,
            paidCommission: m?.paidCommission ?? 0,
            goalProgressPercent: goal > 0 ? Number(((monthSold / goal) * 100).toFixed(1)) : 0,
          };
        }),
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar vendedores.');
    }
  },
);

erpRouter.post(
  '/sellers',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body;
      if (!b.name || !String(b.name).trim()) {
        res.status(400).json({ error: 'Nome do vendedor é obrigatório.' });
        return;
      }
      const [created] = await db
        .insert(sellers)
        .values({
          tenantId: req.tenantId!,
          userId: b.userId ? Number(b.userId) : null,
          code: String(b.code || `VEND-${Date.now().toString().slice(-4)}`).trim(),
          name: String(b.name).trim(),
          document: String(b.document ?? '').trim(),
          email: String(b.email ?? '').trim(),
          phone: String(b.phone ?? '').trim(),
          whatsapp: String(b.whatsapp ?? '').trim(),
          roleTitle: String(b.roleTitle ?? 'Vendedor Interno').trim(),
          team: String(b.team ?? 'Comercial').trim(),
          defaultCommissionRate: Math.max(0, Math.min(100, Number(b.defaultCommissionRate ?? 5))),
          commissionBase: ['net_products', 'order_total', 'gross_profit'].includes(String(b.commissionBase))
            ? String(b.commissionBase)
            : 'net_products',
          monthlyGoal: Math.max(0, Number(b.monthlyGoal ?? 20000)),
          pixKey: String(b.pixKey ?? '').trim(),
          bankInfo: String(b.bankInfo ?? '').trim(),
          hireDate: String(b.hireDate ?? '').trim(),
          status: b.status === 'inactive' ? 'inactive' : 'active',
          notes: String(b.notes ?? '').trim(),
        })
        .returning();

      await logAudit(req, 'CREATE_SELLER', 'sellers', created.id, { name: created.name });
      res.status(201).json({ seller: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar vendedor.');
    }
  },
);

erpRouter.put(
  '/sellers/:id',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const b = req.body;
      if (!b.name || !String(b.name).trim()) {
        res.status(400).json({ error: 'Nome do vendedor é obrigatório.' });
        return;
      }
      const [updated] = await db
        .update(sellers)
        .set({
          name: String(b.name ?? '').trim(),
          document: String(b.document ?? '').trim(),
          email: String(b.email ?? '').trim(),
          phone: String(b.phone ?? '').trim(),
          whatsapp: String(b.whatsapp ?? '').trim(),
          roleTitle: String(b.roleTitle ?? 'Vendedor Interno').trim(),
          team: String(b.team ?? 'Comercial').trim(),
          defaultCommissionRate: Math.max(0, Math.min(100, Number(b.defaultCommissionRate ?? 5))),
          commissionBase: ['net_products', 'order_total', 'gross_profit'].includes(String(b.commissionBase))
            ? String(b.commissionBase)
            : 'net_products',
          monthlyGoal: Math.max(0, Number(b.monthlyGoal ?? 20000)),
          pixKey: String(b.pixKey ?? '').trim(),
          bankInfo: String(b.bankInfo ?? '').trim(),
          hireDate: String(b.hireDate ?? '').trim(),
          status: b.status === 'inactive' ? 'inactive' : 'active',
          notes: String(b.notes ?? '').trim(),
        })
        .where(and(eq(sellers.id, id), eq(sellers.tenantId, req.tenantId!)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Vendedor não encontrado.' });
        return;
      }
      await logAudit(req, 'UPDATE_SELLER', 'sellers', id, { name: updated.name });
      res.json({ seller: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar vendedor.');
    }
  },
);

erpRouter.delete(
  '/sellers/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const tenantId = req.tenantId!;
      const [existing] = await db
        .select()
        .from(sellers)
        .where(and(eq(sellers.id, id), eq(sellers.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Vendedor não encontrado.' });
        return;
      }
      await db.delete(sellers).where(and(eq(sellers.id, id), eq(sellers.tenantId, tenantId)));
      await logAudit(req, 'DELETE_SELLER', 'sellers', id, { name: existing.name });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao excluir vendedor.');
    }
  },
);

erpRouter.get(
  '/commissions/statement',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const sellerIdParam = String(req.query['sellerId'] ?? 'all');
      const fromParam = String(req.query['from'] ?? '').trim();
      const toParam = String(req.query['to'] ?? '').trim();
      const statusParam = String(req.query['status'] ?? 'all');

      const [allOrders, allSellers] = await Promise.all([
        db
          .select()
          .from(orders)
          .where(eq(orders.tenantId, tenantId))
          .orderBy(desc(orders.createdAt)),
        db.select().from(sellers).where(eq(sellers.tenantId, tenantId)),
      ]);

      const sellerMap = new Map(allSellers.map((s) => [s.id, s]));
      const selectedSeller =
        sellerIdParam !== 'all' ? sellerMap.get(Number(sellerIdParam)) ?? null : null;

      const filtered = allOrders.filter((o) => {
        if (!o.sellerId && !o.sellerName) return false;
        if (o.status === 'Cancelado') return false;
        if (sellerIdParam !== 'all' && Number(o.sellerId) !== Number(sellerIdParam)) return false;
        const orderDate = o.createdAt ? new Date(o.createdAt).toISOString().slice(0, 10) : '';
        if (fromParam && orderDate < fromParam) return false;
        if (toParam && orderDate > toParam) return false;
        if (statusParam !== 'all' && (o.commissionStatus || 'pending') !== statusParam) return false;
        return true;
      });

      const rows = filtered.map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber,
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : '',
        customerName: o.customerName,
        salesChannel: o.salesChannel || 'Loja Virtual',
        sellerId: o.sellerId,
        sellerName: o.sellerName || (o.sellerId ? sellerMap.get(o.sellerId)?.name || 'Vendedor' : '—'),
        status: o.status,
        paymentStatus: o.paymentStatus,
        subtotal: Number(o.subtotal || 0),
        discount: Number(o.discount || 0),
        freight: Number(o.freight || 0),
        total: Number(o.total || 0),
        commissionBaseAmount: Number(o.commissionBaseAmount || Math.max(0, Number(o.subtotal || 0) - Number(o.discount || 0))),
        commissionRate: Number(o.commissionRate || 0),
        commissionAmount: Number(o.commissionAmount || 0),
        commissionStatus: o.commissionStatus || 'pending',
        commissionPaidAt: o.commissionPaidAt || null,
      }));

      const totalSold = roundMoney(rows.reduce((a, r) => a + r.total, 0));
      const totalCommissionBase = roundMoney(rows.reduce((a, r) => a + r.commissionBaseAmount, 0));
      const totalCommission = roundMoney(rows.reduce((a, r) => a + r.commissionAmount, 0));
      const pendingCommission = roundMoney(
        rows.filter((r) => r.commissionStatus === 'pending').reduce((a, r) => a + r.commissionAmount, 0),
      );
      const approvedCommission = roundMoney(
        rows.filter((r) => r.commissionStatus === 'approved').reduce((a, r) => a + r.commissionAmount, 0),
      );
      const paidCommission = roundMoney(
        rows.filter((r) => r.commissionStatus === 'paid').reduce((a, r) => a + r.commissionAmount, 0),
      );
      const monthlyGoal = selectedSeller
        ? Number(selectedSeller.monthlyGoal || 0)
        : roundMoney(allSellers.filter((s) => s.status === 'active').reduce((a, s) => a + Number(s.monthlyGoal || 0), 0));

      res.json({
        seller: selectedSeller,
        summary: {
          ordersCount: rows.length,
          totalSold,
          totalCommissionBase,
          totalCommission,
          pendingCommission,
          approvedCommission,
          paidCommission,
          avgTicket: rows.length > 0 ? roundMoney(totalSold / rows.length) : 0,
          avgCommissionRate:
            totalCommissionBase > 0
              ? Number(((totalCommission / totalCommissionBase) * 100).toFixed(2))
              : 0,
          monthlyGoal,
          goalProgressPercent:
            monthlyGoal > 0 ? Number(((totalSold / monthlyGoal) * 100).toFixed(1)) : 0,
        },
        rows,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao gerar extrato de comissões.');
    }
  },
);

erpRouter.post(
  '/commissions/bulk-status',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const orderIds = Array.isArray(req.body.orderIds)
        ? req.body.orderIds.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const nextStatus = String(req.body.commissionStatus || 'approved');
      if (orderIds.length === 0) {
        res.status(400).json({ error: 'Selecione ao menos um pedido.' });
        return;
      }
      if (!['pending', 'approved', 'cancelled'].includes(nextStatus)) {
        res.status(400).json({ error: 'Status de comissão inválido.' });
        return;
      }

      const targetOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), inArray(orders.id, orderIds)));

      let updatedCount = 0;
      for (const o of targetOrders) {
        if (o.commissionStatus === 'paid') continue; // Never overwrite already-paid commissions
        await db
          .update(orders)
          .set({ commissionStatus: nextStatus, updatedAt: new Date() })
          .where(eq(orders.id, o.id));
        updatedCount += 1;
      }

      await logAudit(req, 'BULK_COMMISSION_STATUS', 'orders', orderIds.join(','), {
        nextStatus,
        updatedCount,
      });
      res.json({ updatedCount });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar status das comissões.');
    }
  },
);

erpRouter.post(
  '/sellers/:id/pay-commissions',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const sellerId = Number(req.params['id']);
      const b = req.body || {};
      const [seller] = await db
        .select()
        .from(sellers)
        .where(and(eq(sellers.id, sellerId), eq(sellers.tenantId, tenantId)))
        .limit(1);
      if (!seller) {
        res.status(404).json({ error: 'Vendedor não encontrado.' });
        return;
      }

      const requestedIds: number[] = Array.isArray(b.orderIds)
        ? b.orderIds.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];

      const sellerOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), eq(orders.sellerId, sellerId)));

      const eligible = sellerOrders.filter((o) => {
        if (o.status === 'Cancelado') return false;
        if (o.commissionStatus === 'paid' || o.commissionStatus === 'cancelled') return false;
        if (Number(o.commissionAmount || 0) <= 0) return false;
        if (requestedIds.length > 0 && !requestedIds.includes(o.id)) return false;
        return true;
      });

      if (eligible.length === 0) {
        res.status(400).json({ error: 'Nenhuma comissão em aberto encontrada para liquidação.' });
        return;
      }

      const paidDate = String(b.paidAt || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const totalToPay = roundMoney(eligible.reduce((acc, o) => acc + Number(o.commissionAmount || 0), 0));

      for (const o of eligible) {
        await db
          .update(orders)
          .set({
            commissionStatus: 'paid',
            commissionPaidAt: paidDate,
            updatedAt: new Date(),
          })
          .where(eq(orders.id, o.id));
      }

      const generateFinance = b.generateFinancial !== false;
      let financialTxId: number | null = null;
      if (generateFinance) {
        let validBankAccountId: number | null = null;
        if (b.bankAccountId) {
          const [ownedBank] = await db
            .select({ id: bankAccounts.id })
            .from(bankAccounts)
            .where(and(eq(bankAccounts.id, Number(b.bankAccountId)), eq(bankAccounts.tenantId, tenantId)))
            .limit(1);
          validBankAccountId = ownedBank ? ownedBank.id : null;
        }
        const paymentMethod = String(b.paymentMethod || (seller.pixKey ? 'PIX' : 'Transferência TED/DOC'));
        const markAsPaidInFinance = b.markFinancePaid === true;
        const [tx] = await db
          .insert(financialTransactions)
          .values({
            tenantId,
            type: 'payable',
            category: 'Comissões de Vendas',
            costCenter: 'Comercial',
            expenseNature: 'variavel',
            description: `Fechamento de Comissão — ${seller.name} (${eligible.length} pedido${eligible.length > 1 ? 's' : ''})`,
            amount: totalToPay,
            paidAmount: markAsPaidInFinance ? totalToPay : 0,
            dueDate: paidDate,
            competenceMonth: paidDate.slice(0, 7),
            paidAt: markAsPaidInFinance ? paidDate : null,
            status: markAsPaidInFinance ? 'paid' : 'pending',
            paymentMethod,
            reconciled: markAsPaidInFinance,
            documentNumber: `COM-${seller.code}-${paidDate.replace(/-/g, '')}`,
            notes: `Pedidos: ${eligible.map((e) => e.orderNumber).join(', ')}${seller.pixKey ? ` · PIX: ${seller.pixKey}` : ''}`,
            referenceType: 'commission_payout',
            referenceId: seller.id,
            bankAccountId: validBankAccountId,
          })
          .returning();
        financialTxId = tx.id;
      }

      await logAudit(req, 'PAY_SELLER_COMMISSIONS', 'sellers', seller.id, {
        sellerName: seller.name,
        ordersCount: eligible.length,
        totalToPay,
        financialTxId,
      });

      res.status(201).json({
        paidOrdersCount: eligible.length,
        totalPaid: totalToPay,
        financialTxId,
        message: `Comissão de ${seller.name} (${eligible.length} pedido(s)) fechada com sucesso${generateFinance ? ' e lançada em Contas a Pagar no Financeiro' : ''}.`,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao fechar pagamento de comissões.');
    }
  },
);

// ============================================================
// ============================================================
// 6. SUPPLIERS (CADASTRO COMERCIAL + HISTÓRICO DE ITENS COMPRADOS)
// ============================================================
erpRouter.get(
  '/suppliers',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [rows, allPos] = await Promise.all([
        db
          .select()
          .from(suppliers)
          .where(eq(suppliers.tenantId, tenantId))
          .orderBy(desc(suppliers.id)),
        db
          .select({
            supplierId: purchaseOrders.supplierId,
            total: purchaseOrders.total,
            status: purchaseOrders.status,
            createdAt: purchaseOrders.createdAt,
          })
          .from(purchaseOrders)
          .where(eq(purchaseOrders.tenantId, tenantId)),
      ]);

      const statsMap = new Map<number, { count: number; total: number; lastDate: string | null }>();
      for (const po of allPos) {
        if (!po.supplierId || po.status === 'cancelled') continue;
        const curr = statsMap.get(po.supplierId) || { count: 0, total: 0, lastDate: null };
        curr.count += 1;
        curr.total = roundMoney(curr.total + Number(po.total || 0));
        const iso = po.createdAt ? new Date(po.createdAt).toISOString() : null;
        if (iso && (!curr.lastDate || iso > curr.lastDate)) curr.lastDate = iso;
        statsMap.set(po.supplierId, curr);
      }

      const enriched = rows.map((s) => {
        const st = statsMap.get(s.id);
        return {
          ...s,
          totalOrdersCount: st?.count || 0,
          totalPurchasedAmount: st?.total || 0,
          lastPurchaseDate: st?.lastDate || null,
        };
      });

      res.json({ suppliers: enriched });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar fornecedores.');
    }
  },
);

erpRouter.get(
  '/suppliers/:id/items-history',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const supplierId = Number(req.params['id']);

      const [supplierPos, tenantRawMaterials, tenantProducts] = await Promise.all([
        db
          .select()
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.tenantId, tenantId),
              eq(purchaseOrders.supplierId, supplierId),
            ),
          )
          .orderBy(desc(purchaseOrders.createdAt)),
        db
          .select()
          .from(rawMaterials)
          .where(eq(rawMaterials.tenantId, tenantId)),
        db
          .select()
          .from(products)
          .where(eq(products.tenantId, tenantId)),
      ]);

      const rawMap = new Map(tenantRawMaterials.map((r) => [r.id, r]));
      const prodMap = new Map(tenantProducts.map((p) => [p.id, p]));

      const historyMap = new Map<
        string,
        {
          key: string;
          rawMaterialId: number | null;
          productId: number | null;
          sku: string;
          description: string;
          unit: string;
          lastUnitCost: number;
          sumCost: number;
          lastQuantity: number;
          timesPurchased: number;
          lastPurchaseDate: string | null;
          lastPoNumber: string | null;
          currentStock: number | null;
          source: 'history' | 'raw_material';
        }
      >();

      // 1. Aggregate every item ever bought from this supplier (most recent first!)
      for (const po of supplierPos) {
        if (po.status === 'cancelled') continue;
        const poItems = safeParseJson<any[]>(po.itemsJson, []);
        const poDate = po.createdAt ? new Date(po.createdAt).toISOString() : null;

        for (const it of poItems) {
          const rmId = it.rawMaterialId ? Number(it.rawMaterialId) : null;
          const prodId = it.productId ? Number(it.productId) : null;
          const descText = String(it.description || '').trim();
          if (!descText && !rmId && !prodId) continue;

          const key = rmId
            ? `rm:${rmId}`
            : prodId
              ? `prod:${prodId}`
              : `txt:${descText.toLowerCase()}`;

          const rm = rmId ? rawMap.get(rmId) : undefined;
          const prod = prodId ? prodMap.get(prodId) : undefined;
          const unitCost = roundMoney(Number(it.unitCost || 0));
          const qty = Number(it.quantity || 1);

          const existing = historyMap.get(key);
          if (!existing) {
            historyMap.set(key, {
              key,
              rawMaterialId: rmId,
              productId: prodId,
              sku: String(it.sku || rm?.code || prod?.sku || ''),
              description: descText || rm?.description || prod?.name || 'Item',
              unit: String(it.unit || rm?.unit || prod?.unit || 'un'),
              lastUnitCost: unitCost,
              sumCost: unitCost,
              lastQuantity: qty,
              timesPurchased: 1,
              lastPurchaseDate: poDate,
              lastPoNumber: po.poNumber,
              currentStock: rm ? Number(rm.quantity) : prod ? Number(prod.stockQty) : null,
              source: 'history',
            });
          } else {
            existing.timesPurchased += 1;
            existing.sumCost = roundMoney(existing.sumCost + unitCost);
          }
        }
      }

      // 2. Include raw materials directly linked to this supplier even if not purchased yet
      for (const rm of tenantRawMaterials) {
        if (rm.supplierId !== supplierId) continue;
        const key = `rm:${rm.id}`;
        if (!historyMap.has(key)) {
          historyMap.set(key, {
            key,
            rawMaterialId: rm.id,
            productId: null,
            sku: rm.code,
            description: rm.description,
            unit: rm.unit,
            lastUnitCost: roundMoney(Number(rm.acquisitionCost || rm.avgCost || 0)),
            sumCost: roundMoney(Number(rm.acquisitionCost || rm.avgCost || 0)),
            lastQuantity: Math.max(1, Math.round(Number(rm.minStock || 10))),
            timesPurchased: 0,
            lastPurchaseDate: null,
            lastPoNumber: null,
            currentStock: Number(rm.quantity),
            source: 'raw_material',
          });
        }
      }

      const items = Array.from(historyMap.values()).map((row) => ({
        key: row.key,
        rawMaterialId: row.rawMaterialId,
        productId: row.productId,
        sku: row.sku,
        description: row.description,
        unit: row.unit,
        lastUnitCost: row.lastUnitCost,
        avgUnitCost:
          row.timesPurchased > 0 ? roundMoney(row.sumCost / row.timesPurchased) : row.lastUnitCost,
        lastQuantity: row.lastQuantity,
        timesPurchased: row.timesPurchased,
        lastPurchaseDate: row.lastPurchaseDate,
        lastPoNumber: row.lastPoNumber,
        currentStock: row.currentStock,
        source: row.source,
      }));

      res.json({
        items,
        recentOrders: supplierPos.slice(0, 12),
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao carregar histórico de itens do fornecedor.');
    }
  },
);

erpRouter.post(
  '/suppliers',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body;
      if (!b.legalName || !b.tradeName) {
        res.status(400).json({ error: 'Razão social e nome fantasia são obrigatórios.' });
        return;
      }
      const [created] = await db
        .insert(suppliers)
        .values({
          tenantId: req.tenantId!,
          code: String(b.code || `FOR-${Date.now().toString().slice(-4)}`),
          legalName: String(b.legalName).trim(),
          tradeName: String(b.tradeName).trim(),
          cnpj: String(b.cnpj ?? '').trim(),
          stateRegistration: String(b.stateRegistration ?? '').trim(),
          category: String(b.category ?? 'Matéria-Prima').trim(),
          address: String(b.address ?? '').trim(),
          cep: String(b.cep ?? '').trim(),
          city: String(b.city ?? '').trim(),
          state: String(b.state ?? '').trim(),
          phone: String(b.phone ?? '').trim(),
          whatsapp: String(b.whatsapp ?? '').trim(),
          email: String(b.email ?? '').trim(),
          website: String(b.website ?? '').trim(),
          commercialContact: String(b.commercialContact ?? '').trim(),
          financialContact: String(b.financialContact ?? '').trim(),
          suppliedProductsText: String(b.suppliedProductsText ?? '').trim(),
          defaultPaymentMethod: String(b.defaultPaymentMethod ?? 'Boleto Bancário').trim(),
          paymentTerms: String(b.paymentTerms ?? '30 dias').trim(),
          freightPolicy: String(b.freightPolicy ?? 'FOB').trim(),
          minOrderValue: roundMoney(Number(b.minOrderValue ?? 0)),
          leadTimeDays: Math.max(0, Number(b.leadTimeDays ?? 5)),
          pixKey: String(b.pixKey ?? '').trim(),
          bankInfo: String(b.bankInfo ?? '').trim(),
          rating: Math.max(1, Math.min(5, Number(b.rating ?? 5))),
          status: String(b.status ?? 'active'),
          notes: String(b.notes ?? '').trim(),
        })
        .returning();
      await logAudit(req, 'CREATE_SUPPLIER', 'suppliers', created.id, { tradeName: created.tradeName });
      res.status(201).json({ supplier: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar fornecedor.');
    }
  },
);

erpRouter.put(
  '/suppliers/:id',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const b = req.body;
      const [updated] = await db
        .update(suppliers)
        .set({
          legalName: String(b.legalName ?? '').trim(),
          tradeName: String(b.tradeName ?? '').trim(),
          cnpj: String(b.cnpj ?? '').trim(),
          stateRegistration: String(b.stateRegistration ?? '').trim(),
          category: String(b.category ?? 'Matéria-Prima').trim(),
          address: String(b.address ?? '').trim(),
          cep: String(b.cep ?? '').trim(),
          city: String(b.city ?? '').trim(),
          state: String(b.state ?? '').trim(),
          phone: String(b.phone ?? '').trim(),
          whatsapp: String(b.whatsapp ?? '').trim(),
          email: String(b.email ?? '').trim(),
          website: String(b.website ?? '').trim(),
          commercialContact: String(b.commercialContact ?? '').trim(),
          financialContact: String(b.financialContact ?? '').trim(),
          suppliedProductsText: String(b.suppliedProductsText ?? '').trim(),
          defaultPaymentMethod: String(b.defaultPaymentMethod ?? 'Boleto Bancário').trim(),
          paymentTerms: String(b.paymentTerms ?? '30 dias').trim(),
          freightPolicy: String(b.freightPolicy ?? 'FOB').trim(),
          minOrderValue: roundMoney(Number(b.minOrderValue ?? 0)),
          leadTimeDays: Math.max(0, Number(b.leadTimeDays ?? 5)),
          pixKey: String(b.pixKey ?? '').trim(),
          bankInfo: String(b.bankInfo ?? '').trim(),
          rating: Math.max(1, Math.min(5, Number(b.rating ?? 5))),
          status: String(b.status ?? 'active'),
          notes: String(b.notes ?? '').trim(),
        })
        .where(and(eq(suppliers.id, id), eq(suppliers.tenantId, req.tenantId!)))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Fornecedor não encontrado.' });
        return;
      }
      await logAudit(req, 'UPDATE_SUPPLIER', 'suppliers', id, { tradeName: updated.tradeName });
      res.json({ supplier: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar fornecedor.');
    }
  },
);

erpRouter.delete(
  '/suppliers/:id',
  requireAuth,
  requireRole(['admin', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, id), eq(suppliers.tenantId, req.tenantId!)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Fornecedor não encontrado.' });
        return;
      }
      await db.delete(suppliers).where(eq(suppliers.id, id));
      await logAudit(req, 'DELETE_SUPPLIER', 'suppliers', id, { tradeName: existing.tradeName });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao excluir fornecedor.');
    }
  },
);

// ============================================================
// 7. RAW MATERIALS & INVENTORY MOVEMENTS
// ============================================================
erpRouter.get(
  '/raw-materials',
  requireAuth,
  requireRole(['admin', 'estoque', 'producao', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(rawMaterials)
        .where(eq(rawMaterials.tenantId, req.tenantId!))
        .orderBy(desc(rawMaterials.id));
      res.json({ rawMaterials: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar matérias-primas.');
    }
  },
);

erpRouter.post(
  '/raw-materials',
  requireAuth,
  requireRole(['admin', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body;
      if (!b.description) {
        res.status(400).json({ error: 'Descrição da matéria-prima é obrigatória.' });
        return;
      }
      const acqCost = Number(b.acquisitionCost ?? 0);
      const safeImageUrl = b.imageUrl ? sanitizeBrandImageUrl(b.imageUrl, true) : '';
      const [created] = await db
        .insert(rawMaterials)
        .values({
          tenantId: req.tenantId!,
          code: String(b.code || `MP-${Date.now().toString().slice(-4)}`),
          description: String(b.description).trim(),
          category: String(b.category ?? 'Papéis'),
          unit: String(b.unit ?? 'un'),
          quantity: Number(b.quantity ?? 0),
          minStock: Number(b.minStock ?? 10),
          maxStock: Number(b.maxStock ?? 200),
          acquisitionCost: acqCost,
          avgCost: Number(b.avgCost ?? acqCost),
          supplierId: b.supplierId ? Number(b.supplierId) : null,
          imageUrl: safeImageUrl,
          location: String(b.location ?? 'Estoque Principal'),
        })
        .returning();
      res.status(201).json({ rawMaterial: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar matéria-prima.');
    }
  },
);

erpRouter.put(
  '/raw-materials/:id',
  requireAuth,
  requireRole(['admin', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const b = req.body;
      const updateFields: Record<string, unknown> = {
        description: String(b.description ?? '').trim(),
        category: String(b.category ?? 'Papéis'),
        unit: String(b.unit ?? 'un'),
        minStock: Number(b.minStock ?? 10),
        maxStock: Number(b.maxStock ?? 200),
        acquisitionCost: Number(b.acquisitionCost ?? 0),
        avgCost: Number(b.avgCost ?? b.acquisitionCost ?? 0),
        supplierId: b.supplierId ? Number(b.supplierId) : null,
        location: String(b.location ?? 'Estoque Principal'),
      };
      if (b.imageUrl !== undefined) {
        updateFields.imageUrl = b.imageUrl ? sanitizeBrandImageUrl(b.imageUrl, true) : '';
      }
      const [updated] = await db
        .update(rawMaterials)
        .set(updateFields)
        .where(and(eq(rawMaterials.id, id), eq(rawMaterials.tenantId, req.tenantId!)))
        .returning();
      res.json({ rawMaterial: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar matéria-prima.');
    }
  },
);

erpRouter.get(
  '/stock/movements',
  requireAuth,
  requireRole(['admin', 'estoque', 'producao']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.tenantId, req.tenantId!))
        .orderBy(desc(stockMovements.createdAt))
        .limit(150);
      res.json({ movements: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar movimentações de estoque.');
    }
  },
);

erpRouter.post(
  '/stock/movements',
  requireAuth,
  requireRole(['admin', 'estoque', 'producao']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const { itemType, itemId, movementType, quantity, unitCost, notes } = req.body;
      const qty = Number(quantity);
      const cost = Number(unitCost ?? 0);
      if (!itemId || !Number.isFinite(qty) || qty <= 0) {
        res.status(400).json({ error: 'Informe um item e uma quantidade válida.' });
        return;
      }

      let itemName = '';
      if (itemType === 'raw_material') {
        const [rm] = await db
          .select()
          .from(rawMaterials)
          .where(and(eq(rawMaterials.id, Number(itemId)), eq(rawMaterials.tenantId, tenantId)))
          .limit(1);
        if (!rm) {
          res.status(404).json({ error: 'Matéria-prima não encontrada.' });
          return;
        }
        itemName = rm.description;
        let newQty = rm.quantity;
        let newAvg = rm.avgCost;
        if (movementType === 'in') {
          const totalPrevVal = rm.quantity * rm.avgCost;
          const totalNewVal = qty * (cost || rm.acquisitionCost);
          newQty = rm.quantity + qty;
          newAvg = newQty > 0 ? (totalPrevVal + totalNewVal) / newQty : cost;
        } else if (movementType === 'out') {
          newQty = Math.max(0, rm.quantity - qty);
        } else if (movementType === 'adjustment') {
          newQty = qty;
        }
        await db
          .update(rawMaterials)
          .set({
            quantity: newQty,
            avgCost: Number(newAvg.toFixed(2)),
            ...(movementType === 'in' && cost > 0 ? { acquisitionCost: cost } : {}),
          })
          .where(eq(rawMaterials.id, rm.id));
      } else {
        const [prod] = await db
          .select()
          .from(products)
          .where(and(eq(products.id, Number(itemId)), eq(products.tenantId, tenantId)))
          .limit(1);
        if (!prod) {
          res.status(404).json({ error: 'Produto não encontrado.' });
          return;
        }
        itemName = prod.name;
        let newQty = prod.stockQty;
        if (movementType === 'in') newQty += Math.round(qty);
        else if (movementType === 'out') newQty = Math.max(0, newQty - Math.round(qty));
        else if (movementType === 'adjustment') newQty = Math.round(qty);
        await db.update(products).set({ stockQty: newQty }).where(eq(products.id, prod.id));
      }

      const [movement] = await db
        .insert(stockMovements)
        .values({
          tenantId,
          itemType: String(itemType),
          itemId: Number(itemId),
          itemName,
          movementType: String(movementType),
          quantity: qty,
          unitCost: cost,
          referenceType: 'manual',
          notes: String(notes ?? ''),
          createdBy: req.dbUser?.email ?? 'usuario',
        })
        .returning();

      await logAudit(req, 'STOCK_MOVEMENT', 'stock_movements', movement.id, { itemName, movementType, qty });
      res.status(201).json({ movement });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao registrar movimentação de estoque.');
    }
  },
);

// ============================================================
// 8. CATEGORIES, PRODUCTS, KITS & BOM (CENTRALIZED ERP + STORE)
// ============================================================
erpRouter.post(
  '/categories',
  requireAuth,
  requireRole(['admin', 'estoque', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const { name, description } = req.body;
      if (!name) {
        res.status(400).json({ error: 'Nome da categoria é obrigatório.' });
        return;
      }
      const slug = String(name)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-');
      const [created] = await db
        .insert(categories)
        .values({ tenantId: req.tenantId!, name: String(name).trim(), slug, description: String(description ?? '') })
        .returning();
      res.status(201).json({ category: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao criar categoria.');
    }
  },
);

erpRouter.get(
  '/products',
  optionalAuth,
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const rows = await db
        .select()
        .from(products)
        .where(eq(products.tenantId, tenantId))
        .orderBy(desc(products.id));
      const kits = await db.select().from(kitItems).where(eq(kitItems.tenantId, tenantId));
      const boms = await db.select().from(productBom).where(eq(productBom.tenantId, tenantId));
      res.json({ products: rows, kitItems: kits, productBom: boms });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar produtos.');
    }
  },
);

erpRouter.post(
  '/products',
  requireAuth,
  requireRole(['admin', 'estoque', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      if (!b.name || !b.sku) {
        res.status(400).json({ error: 'Nome e SKU do produto são obrigatórios.' });
        return;
      }
      const rawMaterialCost = Number(b.rawMaterialCost ?? 0);
      const productionCost = Number(b.productionCost ?? 0);
      const laborCost = Number(b.laborCost ?? 0);
      const operationalCost = Number(b.operationalCost ?? 0);
      const additionalCost = Number(b.additionalCost ?? 0);
      const computedCost =
        rawMaterialCost + productionCost + laborCost + operationalCost + additionalCost || Number(b.cost ?? 0);
      const salePrice = Number(b.salePrice ?? 0);
      const taxPercent = Number(b.taxPercent ?? 6);
      const effectivePrice = b.promoPrice ? Number(b.promoPrice) : salePrice;
      const profitMargin =
        effectivePrice > 0
          ? Number((((effectivePrice - computedCost - effectivePrice * (taxPercent / 100)) / effectivePrice) * 100).toFixed(2))
          : 0;

      let validatedProductImage = '';
      try {
        validatedProductImage = sanitizeBrandImageUrl(b.imageUrl, true);
      } catch (imgErr: any) {
        res.status(400).json({ error: imgErr.message || 'Imagem do produto inválida.' });
        return;
      }

      const [created] = await db
        .insert(products)
        .values({
          tenantId,
          code: String(b.code || `PRD-${Date.now().toString().slice(-4)}`),
          sku: String(b.sku).trim().toUpperCase(),
          name: String(b.name).trim(),
          description: String(b.description ?? ''),
          categoryId: b.categoryId ? Number(b.categoryId) : null,
          subcategory: String(b.subcategory ?? ''),
          brand: String(b.brand ?? ''),
          productType: String(b.productType ?? 'physical'),
          imageUrl: validatedProductImage,
          galleryJson: JSON.stringify(Array.isArray(b.gallery) ? b.gallery : validatedProductImage ? [validatedProductImage] : []),
          unit: String(b.unit ?? 'un'),
          rawMaterialCost,
          productionCost,
          laborCost,
          operationalCost,
          additionalCost,
          taxPercent,
          cost: computedCost,
          salePrice,
          promoPrice: b.promoPrice ? Number(b.promoPrice) : null,
          profitMargin,
          stockQty: Number(b.stockQty ?? 0),
          minStock: Number(b.minStock ?? 5),
          weightKg: Number(b.weightKg ?? 0.2),
          dimensions: String(b.dimensions ?? '30x21x2 cm'),
          productionDays: Number(b.productionDays ?? 2),
          digitalFileUrl: String(b.digitalFileUrl ?? ''),
          variationsJson: JSON.stringify(Array.isArray(b.variations) ? b.variations : []),
          customizationOptionsJson: JSON.stringify(b.customizationOptions ?? {}),
          featured: Boolean(b.featured ?? false),
          active: b.active !== false,
        })
        .returning();

      // Save kit components if kit
      if (Array.isArray(b.kitComponents) && b.kitComponents.length > 0) {
        await db.insert(kitItems).values(
          b.kitComponents.map((k: any) => ({
            tenantId,
            kitProductId: created.id,
            componentProductId: Number(k.componentProductId),
            quantity: Number(k.quantity ?? 1),
          })),
        );
      }

      // Save BOM (Ficha Técnica) if provided
      if (Array.isArray(b.bomItems) && b.bomItems.length > 0) {
        await db.insert(productBom).values(
          b.bomItems.map((m: any) => ({
            tenantId,
            productId: created.id,
            rawMaterialId: Number(m.rawMaterialId),
            quantityRequired: Number(m.quantityRequired ?? 1),
          })),
        );
      }

      await logAudit(req, 'CREATE_PRODUCT', 'products', created.id, { sku: created.sku, name: created.name });
      res.status(201).json({ product: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar produto.');
    }
  },
);

erpRouter.put(
  '/products/:id',
  requireAuth,
  requireRole(['admin', 'estoque', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const b = req.body;
      const rawMaterialCost = Number(b.rawMaterialCost ?? 0);
      const productionCost = Number(b.productionCost ?? 0);
      const laborCost = Number(b.laborCost ?? 0);
      const operationalCost = Number(b.operationalCost ?? 0);
      const additionalCost = Number(b.additionalCost ?? 0);
      const computedCost =
        rawMaterialCost + productionCost + laborCost + operationalCost + additionalCost || Number(b.cost ?? 0);
      const salePrice = Number(b.salePrice ?? 0);
      const taxPercent = Number(b.taxPercent ?? 6);
      const effectivePrice = b.promoPrice ? Number(b.promoPrice) : salePrice;
      const profitMargin =
        effectivePrice > 0
          ? Number((((effectivePrice - computedCost - effectivePrice * (taxPercent / 100)) / effectivePrice) * 100).toFixed(2))
          : 0;

      let validatedProductImage = '';
      try {
        validatedProductImage = sanitizeBrandImageUrl(b.imageUrl, true);
      } catch (imgErr: any) {
        res.status(400).json({ error: imgErr.message || 'Imagem do produto inválida.' });
        return;
      }

      const [updated] = await db
        .update(products)
        .set({
          sku: String(b.sku ?? '').trim().toUpperCase(),
          name: String(b.name ?? '').trim(),
          description: String(b.description ?? ''),
          categoryId: b.categoryId ? Number(b.categoryId) : null,
          subcategory: String(b.subcategory ?? ''),
          brand: String(b.brand ?? ''),
          productType: String(b.productType ?? 'physical'),
          imageUrl: validatedProductImage,
          galleryJson: JSON.stringify(validatedProductImage ? [validatedProductImage] : []),
          unit: String(b.unit ?? 'un'),
          rawMaterialCost,
          productionCost,
          laborCost,
          operationalCost,
          additionalCost,
          taxPercent,
          cost: computedCost,
          salePrice,
          promoPrice: b.promoPrice ? Number(b.promoPrice) : null,
          profitMargin,
          stockQty: Number(b.stockQty ?? 0),
          minStock: Number(b.minStock ?? 5),
          weightKg: Number(b.weightKg ?? 0.2),
          dimensions: String(b.dimensions ?? ''),
          productionDays: Number(b.productionDays ?? 2),
          digitalFileUrl: String(b.digitalFileUrl ?? ''),
          featured: Boolean(b.featured ?? false),
          active: b.active !== false,
        })
        .where(and(eq(products.id, id), eq(products.tenantId, tenantId)))
        .returning();

      if (Array.isArray(b.kitComponents)) {
        await db.delete(kitItems).where(and(eq(kitItems.kitProductId, id), eq(kitItems.tenantId, tenantId)));
        if (b.kitComponents.length > 0) {
          await db.insert(kitItems).values(
            b.kitComponents.map((k: any) => ({
              tenantId,
              kitProductId: id,
              componentProductId: Number(k.componentProductId),
              quantity: Number(k.quantity ?? 1),
            })),
          );
        }
      }

      if (Array.isArray(b.bomItems)) {
        await db.delete(productBom).where(and(eq(productBom.productId, id), eq(productBom.tenantId, tenantId)));
        if (b.bomItems.length > 0) {
          await db.insert(productBom).values(
            b.bomItems.map((m: any) => ({
              tenantId,
              productId: id,
              rawMaterialId: Number(m.rawMaterialId),
              quantityRequired: Number(m.quantityRequired ?? 1),
            })),
          );
        }
      }

      await logAudit(req, 'UPDATE_PRODUCT', 'products', id, { name: updated?.name, salePrice });
      res.json({ product: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar produto.');
    }
  },
);

// ============================================================
// 9. PRICE TABLES
// ============================================================
erpRouter.get(
  '/price-tables',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(priceTables)
        .where(eq(priceTables.tenantId, req.tenantId!))
        .orderBy(priceTables.id);
      res.json({ priceTables: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar tabelas de preços.');
    }
  },
);

erpRouter.post(
  '/price-tables',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body;
      if (!b.name) {
        res.status(400).json({ error: 'Nome da tabela de preço é obrigatório.' });
        return;
      }
      const [created] = await db
        .insert(priceTables)
        .values({
          tenantId: req.tenantId!,
          name: String(b.name).trim(),
          tableType: String(b.tableType ?? 'varejo'),
          pricingMode: String(b.pricingMode ?? 'margin'),
          percentValue: Number(b.percentValue ?? 40),
          discountPercent: Number(b.discountPercent ?? 0),
          minQuantity: Number(b.minQuantity ?? 1),
          requiresApprovalAboveDiscount: Number(b.requiresApprovalAboveDiscount ?? 15),
          active: true,
          historyJson: JSON.stringify([
            { date: new Date().toISOString(), by: req.dbUser?.email, note: 'Tabela criada' },
          ]),
        })
        .returning();
      res.status(201).json({ priceTable: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao criar tabela de preços.');
    }
  },
);

// ============================================================
// 10. QUOTES (ORÇAMENTOS) + 1-CLICK CONVERSION TO SALES ORDER
// ============================================================
erpRouter.get(
  '/quotes',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(quotes)
        .where(eq(quotes.tenantId, req.tenantId!))
        .orderBy(desc(quotes.createdAt));
      res.json({ quotes: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar orçamentos.');
    }
  },
);

erpRouter.post(
  '/quotes',
  requireAuth,
  requireRole(['admin', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      const items = Array.isArray(b.items) ? b.items : [];
      if (items.length === 0) {
        res.status(400).json({ error: 'Adicione ao menos um item ao orçamento.' });
        return;
      }
      const subtotal = items.reduce((a: number, i: any) => a + Number(i.quantity) * Number(i.unitPrice), 0);
      const discount = Number(b.discount ?? 0);
      const freight = Number(b.freight ?? 0);
      const taxRate = Number(b.taxRate ?? 6);
      const taxAmount = Number((((subtotal - discount) * taxRate) / 100).toFixed(2));
      const total = Math.max(0, subtotal - discount + freight);

      let customerName = String(b.customerName ?? '');
      if (b.customerId && !customerName) {
        const [c] = await db.select().from(customers).where(eq(customers.id, Number(b.customerId))).limit(1);
        if (c) customerName = c.name;
      }

      const quoteNumber = `ORC-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
      const [created] = await db
        .insert(quotes)
        .values({
          tenantId,
          quoteNumber,
          customerId: b.customerId ? Number(b.customerId) : null,
          customerName,
          status: String(b.status ?? 'sent'),
          itemsJson: JSON.stringify(items),
          subtotal,
          discount,
          taxAmount,
          freight,
          total,
          paymentTerms: String(b.paymentTerms ?? 'PIX / Cartão em até 3x'),
          validUntil: String(b.validUntil ?? new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)),
          deliveryDays: Number(b.deliveryDays ?? 5),
          notes: String(b.notes ?? ''),
        })
        .returning();

      await logAudit(req, 'CREATE_QUOTE', 'quotes', created.id, { quoteNumber, total });
      res.status(201).json({ quote: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao criar orçamento.');
    }
  },
);

erpRouter.post(
  '/quotes/:id/convert',
  requireAuth,
  requireRole(['admin', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [q] = await db
        .select()
        .from(quotes)
        .where(and(eq(quotes.id, id), eq(quotes.tenantId, tenantId)))
        .limit(1);
      if (!q) {
        res.status(404).json({ error: 'Orçamento não encontrado.' });
        return;
      }
      if (q.convertedOrderId) {
        res.status(409).json({ error: 'Este orçamento já foi convertido em pedido de venda.' });
        return;
      }

      const items = safeParseJson<any[]>(q.itemsJson, []);
      const createdOrder = await createIntegratedOrder({
        tenantId,
        source: 'quote',
        customerId: q.customerId,
        customerName: q.customerName,
        customerEmail: '',
        items,
        discount: q.discount,
        freight: q.freight,
        paymentMethod: 'PIX',
        installments: 1,
        notes: `Convertido do Orçamento ${q.quoteNumber}. ${q.notes}`,
        actorEmail: req.dbUser?.email ?? 'sistema',
      });

      await db
        .update(quotes)
        .set({ status: 'converted', convertedOrderId: createdOrder.id })
        .where(eq(quotes.id, q.id));

      await logAudit(req, 'CONVERT_QUOTE', 'quotes', q.id, { orderId: createdOrder.id });
      res.status(201).json({ order: createdOrder });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao converter orçamento em pedido de venda.');
    }
  },
);

// ============================================================
// INTEGRATED ORDER CREATION HELPER (STORE + ERP + QUOTES + MARKETPLACES)
// ============================================================
async function createIntegratedOrder(params: {
  tenantId: number;
  source: 'store' | 'erp' | 'quote';
  salesChannel?: string;
  externalOrderId?: string;
  priority?: string;
  customerId: number | null;
  customerName: string;
  customerEmail: string;
  sellerId?: number | null;
  commissionRate?: number | null;
  items: {
    productId?: number | null;
    productName?: string;
    sku?: string;
    productType?: string;
    quantity: number;
    unitPrice?: number;
    unitCost?: number;
    customization?: any;
  }[];
  discount?: number;
  freight?: number;
  marketplaceFee?: number;
  couponCode?: string;
  paymentMethod?: string;
  paymentConditions?: string;
  installments?: number;
  shippingAddress?: any;
  shippingMethod?: string;
  carrier?: string;
  trackingCode?: string;
  shippingDeadline?: string;
  estimatedDelivery?: string;
  invoiceNumber?: string;
  artInstructions?: string;
  artFileUrl?: string;
  notes?: string;
  internalNotes?: string;
  idempotencyKey?: string;
  actorEmail: string;
}) {
  const { tenantId } = params;

  if (params.idempotencyKey) {
    const existing = await db
      .select()
      .from(orders)
      .where(eq(orders.idempotencyKey, params.idempotencyKey))
      .limit(1);
    if (existing.length > 0) {
      return existing[0];
    }
  }

  const productIds = params.items.map((i) => Number(i.productId)).filter(Boolean);
  const dbProducts =
    productIds.length > 0
      ? await db
          .select()
          .from(products)
          .where(and(eq(products.tenantId, tenantId), inArray(products.id, productIds)))
      : [];

  const prodById = new Map(dbProducts.map((p) => [p.id, p]));
  const [company] = await db.select().from(companies).where(eq(companies.id, tenantId)).limit(1);
  const taxRate = company?.defaultTaxRate ?? 6;

  let subtotal = 0;
  let itemsCostTotal = 0;
  const resolvedItems: any[] = [];

  for (const item of params.items) {
    const prod = item.productId ? prodById.get(Number(item.productId)) : undefined;
    const qty = Math.max(1, Number(item.quantity || 1));
    const unitPrice =
      item.unitPrice !== undefined
        ? Number(item.unitPrice)
        : prod
          ? Number(prod.promoPrice ?? prod.salePrice)
          : 0;
    const unitCost = prod ? Number(prod.cost) : Number(item.unitCost ?? 0);
    const totalPrice = Number((qty * unitPrice).toFixed(2));
    subtotal += totalPrice;
    itemsCostTotal += qty * unitCost;

    // Validate stock for physical products
    if (prod && prod.productType === 'physical' && prod.stockQty - prod.reservedQty < qty) {
      throw new Error(`Estoque insuficiente para "${prod.name}". Disponível: ${Math.max(0, prod.stockQty - prod.reservedQty)}.`);
    }

    resolvedItems.push({
      productId: prod?.id ?? null,
      productName: prod?.name ?? String(item.productName || 'Item personalizado').trim(),
      productType: prod?.productType ?? String(item.productType || 'physical'),
      sku: prod?.sku ?? String(item.sku || '').trim(),
      imageUrl: prod?.imageUrl ?? '',
      quantity: qty,
      unitPrice,
      unitCost,
      totalPrice,
      customizationJson: JSON.stringify(item.customization ?? {}),
      digitalFileUrl: prod?.digitalFileUrl ?? '',
      productionDays: prod?.productionDays ?? 2,
    });
  }

  const discount = Math.max(0, Number(params.discount ?? 0));
  const freight = Math.max(0, Number(params.freight ?? 0));
  const marketplaceFee = Math.max(0, Number(params.marketplaceFee ?? 0));
  const taxAmount = Number((Math.max(0, subtotal - discount) * taxRate / 100).toFixed(2));
  const total = Math.max(0, Number((subtotal - discount + freight).toFixed(2)));
  const maxProdDays = Math.max(...resolvedItems.map((i) => i.productionDays || 0), 0);
  const estDate =
    params.estimatedDelivery ||
    new Date(Date.now() + (maxProdDays + 3) * 86400000).toISOString().slice(0, 10);
  const shipDeadline =
    params.shippingDeadline ||
    new Date(Date.now() + Math.max(1, maxProdDays) * 86400000).toISOString().slice(0, 10);

  // Resolve seller & commission calculation
  let sellerId: number | null = params.sellerId ? Number(params.sellerId) : null;
  let sellerName = '';
  let sellerBase = 'net_products';
  let resolvedCommissionRate = params.commissionRate !== undefined && params.commissionRate !== null
    ? Number(params.commissionRate)
    : 0;

  if (sellerId) {
    const [foundSeller] = await db
      .select()
      .from(sellers)
      .where(and(eq(sellers.id, sellerId), eq(sellers.tenantId, tenantId)))
      .limit(1);
    if (foundSeller) {
      sellerName = foundSeller.name;
      sellerBase = foundSeller.commissionBase || 'net_products';
      if (params.commissionRate === undefined || params.commissionRate === null) {
        resolvedCommissionRate = Number(foundSeller.defaultCommissionRate || 0);
      }
    } else {
      sellerId = null;
    }
  }

  const comm = sellerId
    ? computeOrderCommissionValues({
        subtotal,
        discount,
        total,
        itemsCostTotal,
        commissionRate: resolvedCommissionRate,
        commissionBase: sellerBase,
      })
    : { commissionRate: 0, commissionBaseAmount: 0, commissionAmount: 0 };

  const salesChannel =
    String(params.salesChannel || '').trim() ||
    (params.source === 'store'
      ? 'Loja Virtual'
      : params.source === 'quote'
        ? 'Orçamento'
        : 'ERP / Direto');

  const orderNumber = `PED-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const paymentRef = `PAY-${String(Date.now()).slice(-7)}`;

  const [createdOrder] = await db
    .insert(orders)
    .values({
      tenantId,
      orderNumber,
      source: params.source,
      salesChannel,
      externalOrderId: String(params.externalOrderId ?? '').trim(),
      priority: ['normal', 'urgent', 'vip'].includes(String(params.priority)) ? String(params.priority) : 'normal',
      customerId: params.customerId,
      customerName: params.customerName,
      customerEmail: params.customerEmail,
      sellerId,
      sellerName,
      commissionRate: comm.commissionRate,
      commissionBaseAmount: comm.commissionBaseAmount,
      commissionAmount: comm.commissionAmount,
      commissionStatus: sellerId ? 'pending' : 'cancelled',
      status: 'Aguardando pagamento',
      paymentStatus: 'pending',
      paymentMethod: params.paymentMethod ?? 'PIX',
      paymentConditions: String(params.paymentConditions ?? '').trim(),
      installments: Math.max(1, Number(params.installments ?? 1)),
      paymentReference: paymentRef,
      idempotencyKey: params.idempotencyKey ?? null,
      subtotal,
      discount,
      taxAmount,
      freight,
      marketplaceFee,
      total,
      couponCode: params.couponCode ?? '',
      shippingAddressJson: JSON.stringify(params.shippingAddress ?? {}),
      shippingMethod: String(params.shippingMethod ?? 'Transportadora').trim(),
      carrier: String(params.carrier ?? '').trim(),
      trackingCode: String(params.trackingCode ?? '').trim(),
      shippingDeadline: shipDeadline,
      estimatedDelivery: estDate,
      invoiceNumber: String(params.invoiceNumber ?? '').trim(),
      artInstructions: params.artInstructions ?? '',
      artFileUrl: params.artFileUrl ?? '',
      checklistJson: JSON.stringify({
        paymentVerified: false,
        artApproved: false,
        separated: false,
        packed: false,
        invoiced: Boolean(params.invoiceNumber),
        shipped: false,
        delivered: false,
      }),
      timelineJson: JSON.stringify([
        {
          status: 'Pedido criado',
          date: new Date().toISOString().slice(0, 10),
          note: `Pedido registrado via ${salesChannel}${sellerName ? ` · Vendedor: ${sellerName}` : ''}`,
        },
      ]),
      notes: params.notes ?? '',
      internalNotes: params.internalNotes ?? '',
    })
    .returning();

  // Insert Order Items + Reserve Stock (including Kit component stock!)
  for (const item of resolvedItems) {
    await db.insert(orderItems).values({
      tenantId,
      orderId: createdOrder.id,
      productId: item.productId,
      productName: item.productName,
      productType: item.productType,
      sku: item.sku,
      imageUrl: item.imageUrl,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      unitCost: item.unitCost,
      totalPrice: item.totalPrice,
      customizationJson: item.customizationJson,
      digitalFileUrl: item.digitalFileUrl,
    });

    if (item.productId && item.productType === 'physical') {
      const prod = prodById.get(item.productId);
      if (prod) {
        await db
          .update(products)
          .set({ reservedQty: prod.reservedQty + item.quantity })
          .where(eq(products.id, prod.id));
        await db.insert(stockMovements).values({
          tenantId,
          itemType: 'product',
          itemId: prod.id,
          itemName: prod.name,
          movementType: 'reserve',
          quantity: item.quantity,
          unitCost: item.unitCost,
          referenceType: 'order',
          referenceId: createdOrder.id,
          notes: `Reserva automática para Pedido ${orderNumber}`,
          createdBy: params.actorEmail,
        });
      }
    } else if (item.productId && item.productType === 'kit') {
      const components = await db
        .select()
        .from(kitItems)
        .where(and(eq(kitItems.tenantId, tenantId), eq(kitItems.kitProductId, item.productId)));
      for (const comp of components) {
        const [compProd] = await db
          .select()
          .from(products)
          .where(eq(products.id, comp.componentProductId))
          .limit(1);
        if (compProd) {
          const compQty = comp.quantity * item.quantity;
          await db
            .update(products)
            .set({ reservedQty: compProd.reservedQty + compQty })
            .where(eq(products.id, compProd.id));
          await db.insert(stockMovements).values({
            tenantId,
            itemType: 'product',
            itemId: compProd.id,
            itemName: `${compProd.name} (Kit ${item.productName})`,
            movementType: 'reserve',
            quantity: compQty,
            unitCost: compProd.cost,
            referenceType: 'order',
            referenceId: createdOrder.id,
            notes: `Reserva de componente de kit — Pedido ${orderNumber}`,
            createdBy: params.actorEmail,
          });
        }
      }
    }
  }

  // Create linked Financial Receivable (installments supported)
  const inst = Math.max(1, Number(params.installments ?? 1));
  const instAmount = Number((total / inst).toFixed(2));
  for (let n = 1; n <= inst; n++) {
    const due = new Date(Date.now() + (n - 1) * 30 * 86400000).toISOString().slice(0, 10);
    await db.insert(financialTransactions).values({
      tenantId,
      type: 'receivable',
      category: params.source === 'store' ? 'Vendas Loja Virtual' : `Vendas ${salesChannel}`,
      costCenter: 'Comercial',
      expenseNature: 'variavel',
      description: `Pedido ${orderNumber}${inst > 1 ? ` (${n}/${inst})` : ''} — ${params.customerName}`,
      amount: instAmount,
      paidAmount: 0,
      dueDate: due,
      competenceMonth: due.slice(0, 7),
      status: 'pending',
      paymentMethod: params.paymentMethod ?? 'PIX',
      installmentNumber: n,
      totalInstallments: inst,
      referenceType: 'order',
      referenceId: createdOrder.id,
      customerId: params.customerId,
    });
  }

  return createdOrder;
}

// ============================================================
// 11. ORDERS & IDEMPOTENT PAYMENT CONFIRMATION (OMNICHANNEL COMMAND CENTER)
// ============================================================
erpRouter.get(
  '/orders',
  requireAuth,
  requireRole([...STAFF_ROLES]),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [allOrders, allItems, allCustomers] = await Promise.all([
        db
          .select()
          .from(orders)
          .where(eq(orders.tenantId, tenantId))
          .orderBy(desc(orders.createdAt)),
        db.select().from(orderItems).where(eq(orderItems.tenantId, tenantId)),
        db
          .select({
            id: customers.id,
            whatsapp: customers.whatsapp,
            phone: customers.phone,
            document: customers.document,
            city: customers.city,
            state: customers.state,
          })
          .from(customers)
          .where(eq(customers.tenantId, tenantId)),
      ]);

      const custById = new Map(allCustomers.map((c) => [c.id, c]));
      const itemsByOrder = new Map<number, typeof allItems>();
      for (const item of allItems) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push(item);
        itemsByOrder.set(item.orderId, list);
      }

      res.json({
        orders: allOrders.map((o) => {
          const oItems = itemsByOrder.get(o.id) ?? [];
          const itemsCostTotal = roundMoney(
            oItems.reduce((acc, it) => acc + Number(it.unitCost || 0) * Number(it.quantity || 1), 0),
          );
          const estimatedNetProfit = roundMoney(
            Number(o.total || 0) -
              itemsCostTotal -
              Number(o.taxAmount || 0) -
              Number(o.marketplaceFee || 0) -
              Number(o.commissionAmount || 0),
          );
          const cust = o.customerId ? custById.get(o.customerId) : undefined;
          return {
            ...o,
            items: oItems,
            customerWhatsapp: cust?.whatsapp ?? '',
            customerPhone: cust?.phone ?? '',
            customerDocument: cust?.document ?? '',
            customerCity: cust?.city ?? '',
            customerState: cust?.state ?? '',
            itemsCostTotal,
            estimatedNetProfit,
          };
        }),
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar pedidos de venda.');
    }
  },
);

erpRouter.post('/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const dbUser = req.dbUser!;
    const b = req.body;
    const isStaffOrder = b.source === 'erp' && dbUser.role !== 'cliente';

    if (!Array.isArray(b.items) || b.items.length === 0) {
      res.status(400).json({ error: 'O pedido precisa ter pelo menos 1 item.' });
      return;
    }

    let customerId: number | null = b.customerId ? Number(b.customerId) : null;
    let customerName = String(b.customerName ?? dbUser.name ?? dbUser.email);
    let customerEmail = String(b.customerEmail ?? dbUser.email);
    let inheritedSellerId: number | null = null;

    // If customer role or storefront checkout, automatically bind to logged-in user's customer profile
    if (!isStaffOrder) {
      const [linkedCustomer] = await db
        .select()
        .from(customers)
        .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
        .limit(1);
      if (linkedCustomer) {
        customerId = linkedCustomer.id;
        customerName = linkedCustomer.name || customerName;
        customerEmail = linkedCustomer.email || customerEmail;
        inheritedSellerId = linkedCustomer.sellerId ?? null;
      } else {
        const [newCust] = await db
          .insert(customers)
          .values({
            tenantId,
            userId: dbUser.id,
            code: `CLI-${String(dbUser.id).padStart(4, '0')}`,
            name: customerName,
            email: customerEmail,
            customerGroup: 'Loja Virtual',
            originChannel: 'Loja Virtual',
            status: 'active',
          })
          .returning();
        customerId = newCust.id;
      }
    } else if (customerId) {
      const [found] = await db
        .select()
        .from(customers)
        .where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantId)))
        .limit(1);
      if (found) {
        customerName = found.name;
        customerEmail = found.email;
        inheritedSellerId = found.sellerId ?? null;
      }
    }

    // Apply coupon discount safely using per-tenant websiteConfig coupons
    let discount = Number(b.discount ?? 0);
    const couponCode = String(b.couponCode ?? '').trim().toUpperCase();
    const rawSubtotal = b.items.reduce(
      (acc: number, i: any) => acc + Number(i.quantity || 1) * Number(i.unitPrice || 0),
      0,
    );
    if (couponCode) {
      const [tenantCompany] = await db
        .select()
        .from(companies)
        .where(eq(companies.id, tenantId))
        .limit(1);
      const evaluated = evaluateTenantCoupon(tenantCompany?.websiteConfigJson, couponCode, rawSubtotal);
      if (evaluated.valid) {
        discount = evaluated.discount;
      } else if (!isStaffOrder) {
        discount = 0;
      }
    } else if (!isStaffOrder) {
      discount = 0;
    }

    const effectiveSellerId = isStaffOrder
      ? b.sellerId
        ? Number(b.sellerId)
        : inheritedSellerId
      : inheritedSellerId;

    const createdOrder = await createIntegratedOrder({
      tenantId,
      source: isStaffOrder ? 'erp' : 'store',
      salesChannel: isStaffOrder ? String(b.salesChannel ?? 'ERP / Direto') : 'Loja Virtual',
      externalOrderId: isStaffOrder ? String(b.externalOrderId ?? '') : '',
      priority: isStaffOrder ? String(b.priority ?? 'normal') : 'normal',
      customerId,
      customerName,
      customerEmail,
      sellerId: effectiveSellerId,
      commissionRate:
        isStaffOrder && b.commissionRate !== undefined && b.commissionRate !== ''
          ? Number(b.commissionRate)
          : null,
      items: b.items,
      discount,
      freight: Number(b.freight ?? 0),
      marketplaceFee: isStaffOrder ? Number(b.marketplaceFee ?? 0) : 0,
      couponCode,
      paymentMethod: String(b.paymentMethod ?? 'PIX'),
      paymentConditions: isStaffOrder ? String(b.paymentConditions ?? '') : '',
      installments: Number(b.installments ?? 1),
      shippingAddress: b.shippingAddress ?? {},
      shippingMethod: isStaffOrder ? String(b.shippingMethod ?? 'Transportadora') : 'Transportadora',
      carrier: isStaffOrder ? String(b.carrier ?? '') : '',
      trackingCode: isStaffOrder ? String(b.trackingCode ?? '') : '',
      shippingDeadline: isStaffOrder && b.shippingDeadline ? String(b.shippingDeadline) : undefined,
      estimatedDelivery: isStaffOrder && b.estimatedDelivery ? String(b.estimatedDelivery) : undefined,
      invoiceNumber: isStaffOrder ? String(b.invoiceNumber ?? '') : '',
      artInstructions: String(b.artInstructions ?? ''),
      artFileUrl: String(b.artFileUrl ?? ''),
      notes: String(b.notes ?? ''),
      internalNotes: isStaffOrder ? String(b.internalNotes ?? '') : '',
      idempotencyKey: b.idempotencyKey ? String(b.idempotencyKey) : undefined,
      actorEmail: dbUser.email,
    });

    await logAudit(req, 'CREATE_ORDER', 'orders', createdOrder.id, {
      orderNumber: createdOrder.orderNumber,
      total: createdOrder.total,
      source: createdOrder.source,
      salesChannel: createdOrder.salesChannel,
      sellerId: createdOrder.sellerId,
      commissionAmount: createdOrder.commissionAmount,
    });

    res.status(201).json({ order: createdOrder });
  } catch (err: any) {
    if (err instanceof Error && err.message.includes('Estoque insuficiente')) {
      res.status(400).json({ error: err.message });
      return;
    }
    sanitizeError(res, err, 'Erro ao registrar pedido.');
  }
});

// Idempotent Payment Confirmation (updates Order, Finance, Stock, and auto-creates Production Orders!)
erpRouter.post('/orders/:id/confirm-payment', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const id = Number(req.params['id']);
    const dbUser = req.dbUser!;

    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
      .limit(1);

    if (!order) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    // Security: customers can only confirm payment for their own pending order (checkout simulation / webhook trigger)
    if (dbUser.role === 'cliente') {
      const [cust] = await db
        .select()
        .from(customers)
        .where(eq(customers.userId, dbUser.id))
        .limit(1);
      if (!cust || order.customerId !== cust.id) {
        res.status(403).json({ error: 'Sem permissão para este pedido.' });
        return;
      }
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.orderId, order.id), eq(orderItems.tenantId, tenantId)));

    // Idempotency guard — NEVER duplicate financial entries, stock deduction, or production orders!
    if (order.paymentStatus === 'confirmed') {
      res.json({ order: { ...order, items }, alreadyConfirmed: true });
      return;
    }

    const onlyDigital = items.length > 0 && items.every((i) => i.productType === 'digital');
    const needsArt = items.some((i) => i.productType === 'personalized' || i.productType === 'service');
    const nextStatus = onlyDigital
      ? 'Concluído'
      : needsArt && !order.artApproved
        ? 'Aguardando arquivos'
        : 'Pagamento confirmado';

    const timeline = safeParseJson<any[]>(order.timelineJson, []);
    timeline.push({
      status: 'Pagamento confirmado',
      date: new Date().toISOString().slice(0, 10),
      note: `${order.paymentMethod} confirmado (${order.paymentReference})`,
    });
    if (onlyDigital) {
      timeline.push({
        status: 'Concluído',
        date: new Date().toISOString().slice(0, 10),
        note: 'Arquivos digitais liberados para download em Minha Conta',
      });
    }

    const [updated] = await db
      .update(orders)
      .set({
        paymentStatus: 'confirmed',
        status: nextStatus,
        timelineJson: JSON.stringify(timeline),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();

    // Update linked Financial Receivables without duplicating
    const todayStr = new Date().toISOString().slice(0, 10);
    const linkedTx = await db
      .select()
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.tenantId, tenantId),
          eq(financialTransactions.referenceType, 'order'),
          eq(financialTransactions.referenceId, order.id),
        ),
      );

    for (const tx of linkedTx) {
      if (tx.installmentNumber === 1 || order.paymentMethod === 'PIX') {
        await db
          .update(financialTransactions)
          .set({ status: 'paid', paidAmount: tx.amount, paidAt: todayStr, reconciled: true })
          .where(eq(financialTransactions.id, tx.id));
      }
    }

    // Finalize stock deduction (release reservation + deduct real stock) & create Production Orders
    for (const item of items) {
      if (item.productId && item.productType === 'physical') {
        const [prod] = await db.select().from(products).where(eq(products.id, item.productId)).limit(1);
        if (prod) {
          await db
            .update(products)
            .set({
              stockQty: Math.max(0, prod.stockQty - item.quantity),
              reservedQty: Math.max(0, prod.reservedQty - item.quantity),
            })
            .where(eq(products.id, prod.id));
          await db.insert(stockMovements).values({
            tenantId,
            itemType: 'product',
            itemId: prod.id,
            itemName: prod.name,
            movementType: 'out',
            quantity: item.quantity,
            unitCost: item.unitCost,
            referenceType: 'order',
            referenceId: order.id,
            notes: `Baixa definitiva — Pagamento confirmado Pedido ${order.orderNumber}`,
            createdBy: dbUser.email,
          });
        }
      } else if (item.productId && item.productType === 'kit') {
        const components = await db
          .select()
          .from(kitItems)
          .where(and(eq(kitItems.tenantId, tenantId), eq(kitItems.kitProductId, item.productId)));
        for (const comp of components) {
          const [compProd] = await db
            .select()
            .from(products)
            .where(eq(products.id, comp.componentProductId))
            .limit(1);
          if (compProd) {
            const compQty = comp.quantity * item.quantity;
            await db
              .update(products)
              .set({
                stockQty: Math.max(0, compProd.stockQty - compQty),
                reservedQty: Math.max(0, compProd.reservedQty - compQty),
              })
              .where(eq(products.id, compProd.id));
          }
        }
      }

      // Automatically generate Production Order for non-digital items
      if (item.productType !== 'digital') {
        const opNumber = `OP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}${item.id}`;
        await db.insert(productionOrders).values({
          tenantId,
          opNumber,
          orderId: order.id,
          orderNumber: order.orderNumber,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          stage: item.productType === 'personalized' || item.productType === 'service' ? 'Análise dos arquivos' : 'Pedido recebido',
          assignedTo: 'Equipe Produção',
          deadline: order.estimatedDelivery,
          realCost: item.unitCost * item.quantity,
          notes: order.artInstructions ? `Instruções do cliente: ${order.artInstructions}` : '',
        });
      }
    }

    await logAudit(req, 'CONFIRM_PAYMENT', 'orders', order.id, {
      orderNumber: order.orderNumber,
      total: order.total,
    });

    res.json({ order: { ...updated, items } });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao confirmar pagamento do pedido.');
  }
});

erpRouter.patch(
  '/orders/:id',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro', 'producao', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const b = req.body;

      const [existing] = await db
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Pedido não encontrado.' });
        return;
      }

      const timeline = safeParseJson<any[]>(existing.timelineJson, []);
      if (b.status && b.status !== existing.status) {
        timeline.push({
          status: String(b.status),
          date: new Date().toISOString().slice(0, 10),
          note: String(b.statusNote || `Status atualizado por ${req.dbUser?.name || req.dbUser?.email}`),
        });
      }
      if (b.trackingCode && b.trackingCode !== existing.trackingCode) {
        timeline.push({
          status: 'Rastreio informado',
          date: new Date().toISOString().slice(0, 10),
          note: `${b.carrier || existing.carrier || 'Transportadora'} · Código ${String(b.trackingCode)}`,
        });
      }
      if (b.invoiceNumber && b.invoiceNumber !== existing.invoiceNumber) {
        timeline.push({
          status: 'NF-e registrada',
          date: new Date().toISOString().slice(0, 10),
          note: `Nota Fiscal nº ${String(b.invoiceNumber)}`,
        });
      }

      // Seller & commission recalculation if sellerId or commissionRate changed
      let sellerId = existing.sellerId;
      let sellerName = existing.sellerName;
      let commissionRate = Number(existing.commissionRate || 0);
      let commissionBaseAmount = Number(existing.commissionBaseAmount || 0);
      let commissionAmount = Number(existing.commissionAmount || 0);
      let commissionStatus = existing.commissionStatus || 'pending';

      const sellerChanged = b.sellerId !== undefined;
      const rateChanged = b.commissionRate !== undefined;

      if (sellerChanged || rateChanged) {
        sellerId = sellerChanged ? (b.sellerId ? Number(b.sellerId) : null) : existing.sellerId;
        let sellerBase = 'net_products';
        if (sellerId) {
          const [foundSeller] = await db
            .select()
            .from(sellers)
            .where(and(eq(sellers.id, sellerId), eq(sellers.tenantId, tenantId)))
            .limit(1);
          if (foundSeller) {
            sellerName = foundSeller.name;
            sellerBase = foundSeller.commissionBase || 'net_products';
            commissionRate = rateChanged
              ? Number(b.commissionRate)
              : sellerChanged && sellerId !== existing.sellerId
                ? Number(foundSeller.defaultCommissionRate || 0)
                : Number(existing.commissionRate || foundSeller.defaultCommissionRate || 0);
          } else {
            sellerId = null;
            sellerName = '';
            commissionRate = 0;
          }
        } else {
          sellerName = '';
          commissionRate = 0;
        }

        if (sellerId) {
          const oItems = await db
            .select()
            .from(orderItems)
            .where(and(eq(orderItems.orderId, existing.id), eq(orderItems.tenantId, tenantId)));
          const itemsCostTotal = oItems.reduce(
            (acc, it) => acc + Number(it.unitCost || 0) * Number(it.quantity || 1),
            0,
          );
          const comm = computeOrderCommissionValues({
            subtotal: Number(existing.subtotal || 0),
            discount: Number(existing.discount || 0),
            total: Number(existing.total || 0),
            itemsCostTotal,
            commissionRate,
            commissionBase: sellerBase,
          });
          commissionRate = comm.commissionRate;
          commissionBaseAmount = comm.commissionBaseAmount;
          commissionAmount = comm.commissionAmount;
          if (commissionStatus === 'cancelled') commissionStatus = 'pending';
        } else {
          commissionBaseAmount = 0;
          commissionAmount = 0;
          commissionStatus = 'cancelled';
        }
      }

      if (
        b.commissionStatus &&
        ['pending', 'approved', 'cancelled'].includes(String(b.commissionStatus)) &&
        existing.commissionStatus !== 'paid'
      ) {
        commissionStatus = String(b.commissionStatus);
      }

      const nextStatus = b.status ? String(b.status) : existing.status;
      if (nextStatus === 'Cancelado' && existing.commissionStatus !== 'paid') {
        commissionStatus = 'cancelled';
      }

      const checklistJson =
        b.checklist !== undefined
          ? JSON.stringify(b.checklist)
          : b.checklistJson !== undefined
            ? String(b.checklistJson)
            : existing.checklistJson;

      const dispatchedAt =
        nextStatus === 'Enviado' && !existing.dispatchedAt ? new Date() : existing.dispatchedAt;
      const deliveredAt =
        (nextStatus === 'Entregue' || nextStatus === 'Concluído') && !existing.deliveredAt
          ? new Date()
          : existing.deliveredAt;

      const [updated] = await db
        .update(orders)
        .set({
          status: nextStatus,
          salesChannel: b.salesChannel !== undefined ? String(b.salesChannel) : existing.salesChannel,
          externalOrderId:
            b.externalOrderId !== undefined ? String(b.externalOrderId).trim() : existing.externalOrderId,
          priority:
            b.priority && ['normal', 'urgent', 'vip'].includes(String(b.priority))
              ? String(b.priority)
              : existing.priority,
          sellerId,
          sellerName,
          commissionRate,
          commissionBaseAmount,
          commissionAmount,
          commissionStatus,
          marketplaceFee:
            b.marketplaceFee !== undefined
              ? Math.max(0, Number(b.marketplaceFee))
              : existing.marketplaceFee,
          paymentConditions:
            b.paymentConditions !== undefined ? String(b.paymentConditions) : existing.paymentConditions,
          shippingMethod:
            b.shippingMethod !== undefined ? String(b.shippingMethod) : existing.shippingMethod,
          trackingCode: b.trackingCode !== undefined ? String(b.trackingCode).trim() : existing.trackingCode,
          carrier: b.carrier !== undefined ? String(b.carrier).trim() : existing.carrier,
          shippingDeadline:
            b.shippingDeadline !== undefined ? String(b.shippingDeadline) : existing.shippingDeadline,
          estimatedDelivery:
            b.estimatedDelivery !== undefined ? String(b.estimatedDelivery) : existing.estimatedDelivery,
          dispatchedAt,
          deliveredAt,
          invoiceNumber:
            b.invoiceNumber !== undefined ? String(b.invoiceNumber).trim() : existing.invoiceNumber,
          invoiceKey: b.invoiceKey !== undefined ? String(b.invoiceKey).trim() : existing.invoiceKey,
          artPreviewUrl:
            b.artPreviewUrl !== undefined
              ? b.artPreviewUrl
                ? sanitizeBrandImageUrl(b.artPreviewUrl, true)
                : ''
              : existing.artPreviewUrl,
          checklistJson,
          notes: b.notes !== undefined ? String(b.notes) : existing.notes,
          internalNotes:
            b.internalNotes !== undefined ? String(b.internalNotes) : existing.internalNotes,
          cancellationReason:
            b.cancellationReason !== undefined
              ? String(b.cancellationReason)
              : existing.cancellationReason,
          timelineJson: JSON.stringify(timeline),
          updatedAt: new Date(),
        })
        .where(eq(orders.id, id))
        .returning();

      await logAudit(req, 'UPDATE_ORDER', 'orders', id, {
        status: updated.status,
        trackingCode: updated.trackingCode,
        sellerId: updated.sellerId,
        invoiceNumber: updated.invoiceNumber,
      });
      res.json({ order: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar pedido.');
    }
  },
);

erpRouter.post(
  '/orders/bulk-status',
  requireAuth,
  requireRole(['admin', 'comercial', 'producao', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const orderIds: number[] = Array.isArray(req.body.orderIds)
        ? req.body.orderIds.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];
      const nextStatus = String(req.body.status || '').trim();
      const note = String(req.body.note || '').trim();

      if (orderIds.length === 0 || !nextStatus) {
        res.status(400).json({ error: 'Selecione ao menos um pedido e um status válido.' });
        return;
      }

      const targets = await db
        .select()
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), inArray(orders.id, orderIds)));

      const today = new Date().toISOString().slice(0, 10);
      for (const o of targets) {
        const timeline = safeParseJson<any[]>(o.timelineJson, []);
        if (o.status !== nextStatus) {
          timeline.push({
            status: nextStatus,
            date: today,
            note: note || `Atualização em lote por ${req.dbUser?.name || req.dbUser?.email}`,
          });
        }
        await db
          .update(orders)
          .set({
            status: nextStatus,
            dispatchedAt: nextStatus === 'Enviado' && !o.dispatchedAt ? new Date() : o.dispatchedAt,
            deliveredAt:
              (nextStatus === 'Entregue' || nextStatus === 'Concluído') && !o.deliveredAt
                ? new Date()
                : o.deliveredAt,
            commissionStatus:
              nextStatus === 'Cancelado' && o.commissionStatus !== 'paid'
                ? 'cancelled'
                : o.commissionStatus,
            timelineJson: JSON.stringify(timeline),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, o.id));
      }

      await logAudit(req, 'BULK_UPDATE_ORDER_STATUS', 'orders', orderIds.join(','), {
        nextStatus,
        count: targets.length,
      });

      res.json({ updatedCount: targets.length });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar pedidos em lote.');
    }
  },
);

// ============================================================
// 12. CLIENT PORTAL ("MINHA CONTA" — STRICT CUSTOMER ISOLATION)
// ============================================================
erpRouter.get('/portal/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const dbUser = req.dbUser!;

    let [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
      .limit(1);

    if (!customer) {
      const [created] = await db
        .insert(customers)
        .values({
          tenantId,
          userId: dbUser.id,
          code: `CLI-${String(dbUser.id).padStart(4, '0')}`,
          name: dbUser.name || dbUser.email,
          email: dbUser.email,
          customerGroup: 'Loja Virtual',
          status: 'active',
        })
        .returning();
      customer = created;
    }

    const myOrders = await db
      .select()
      .from(orders)
      .where(and(eq(orders.tenantId, tenantId), eq(orders.customerId, customer.id)))
      .orderBy(desc(orders.createdAt));

    const orderIds = myOrders.map((o) => o.id);
    const myOrderItems =
      orderIds.length > 0
        ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
        : [];

    const myPayments = await db
      .select()
      .from(financialTransactions)
      .where(and(eq(financialTransactions.tenantId, tenantId), eq(financialTransactions.customerId, customer.id)))
      .orderBy(desc(financialTransactions.createdAt));

    const myTickets = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.tenantId, tenantId), eq(supportTickets.customerId, customer.id)))
      .orderBy(desc(supportTickets.createdAt));

    res.json({
      customer,
      orders: myOrders.map((o) => ({
        ...o,
        items: myOrderItems.filter((i) => i.orderId === o.id),
      })),
      payments: myPayments,
      tickets: myTickets,
    });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao carregar dados da sua conta.');
  }
});

erpRouter.put('/portal/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const dbUser = req.dbUser!;
    const b = req.body;

    const [updated] = await db
      .update(customers)
      .set({
        name: String(b.name ?? dbUser.name).trim(),
        document: String(b.document ?? ''),
        phone: String(b.phone ?? ''),
        whatsapp: String(b.whatsapp ?? ''),
        address: String(b.address ?? ''),
        cep: String(b.cep ?? ''),
        city: String(b.city ?? ''),
        state: String(b.state ?? ''),
        addressesJson: Array.isArray(b.addresses) ? JSON.stringify(b.addresses) : undefined,
      })
      .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
      .returning();

    res.json({ customer: updated });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao atualizar seus dados cadastrais.');
  }
});

erpRouter.post('/portal/orders/:id/art', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const dbUser = req.dbUser!;
    const id = Number(req.params['id']);
    const { artFileUrl, artInstructions, approve } = req.body;

    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
      .limit(1);

    if (!customer) {
      res.status(403).json({ error: 'Cadastro de cliente não encontrado.' });
      return;
    }

    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId), eq(orders.customerId, customer.id)))
      .limit(1);

    if (!order) {
      res.status(404).json({ error: 'Pedido não encontrado em sua conta.' });
      return;
    }

    const timeline = safeParseJson<any[]>(order.timelineJson, []);
    let nextStatus = order.status;

    const rawArtFile = artFileUrl !== undefined ? String(artFileUrl).trim() : undefined;
    const sanitizedArtFile =
      rawArtFile !== undefined
        ? rawArtFile.startsWith('data:image/') || /^https?:\/\//i.test(rawArtFile) || rawArtFile.startsWith('/assets/') || rawArtFile.startsWith('/src/assets/')
          ? sanitizeBrandImageUrl(rawArtFile, true)
          : rawArtFile.slice(0, 300)
        : undefined;
    const artSummaryLabel =
      sanitizedArtFile && sanitizedArtFile.startsWith('data:image/')
        ? 'Imagem enviada do computador'
        : sanitizedArtFile || '';

    if (approve) {
      timeline.push({
        status: 'Arte aprovada pelo cliente',
        date: new Date().toISOString().slice(0, 10),
        note: `Aprovação formal registrada por ${dbUser.email}`,
      });
      nextStatus = 'Em produção';
      // Also advance linked production order to Impressão
      await db
        .update(productionOrders)
        .set({ stage: 'Impressão', updatedAt: new Date() })
        .where(and(eq(productionOrders.orderId, order.id), eq(productionOrders.tenantId, tenantId)));
    } else {
      timeline.push({
        status: 'Arquivos enviados pelo cliente',
        date: new Date().toISOString().slice(0, 10),
        note: artSummaryLabel ? `Arquivo: ${artSummaryLabel}` : 'Instruções de arte atualizadas',
      });
      nextStatus = 'Em análise';
    }

    const [updated] = await db
      .update(orders)
      .set({
        artFileUrl: sanitizedArtFile !== undefined ? sanitizedArtFile : order.artFileUrl,
        artInstructions: artInstructions !== undefined ? String(artInstructions) : order.artInstructions,
        artApproved: approve ? true : order.artApproved,
        artApprovedAt: approve ? new Date() : order.artApprovedAt,
        status: nextStatus,
        timelineJson: JSON.stringify(timeline),
        updatedAt: new Date(),
      })
      .where(eq(orders.id, order.id))
      .returning();

    await logAudit(req, approve ? 'APPROVE_ART' : 'SUBMIT_ART', 'orders', order.id, {
      orderNumber: order.orderNumber,
      artFileUrl: artSummaryLabel,
    });
    res.json({ order: updated });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao enviar/aprovar arte do pedido.');
  }
});

erpRouter.post('/portal/tickets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const dbUser = req.dbUser!;
    const { subject, message, orderId } = req.body;
    if (!subject || !message) {
      res.status(400).json({ error: 'Assunto e mensagem são obrigatórios.' });
      return;
    }
    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
      .limit(1);

    const [ticket] = await db
      .insert(supportTickets)
      .values({
        tenantId,
        customerId: customer?.id ?? null,
        customerEmail: dbUser.email,
        orderId: orderId ? Number(orderId) : null,
        subject: String(subject).trim(),
        message: String(message).trim(),
      })
      .returning();

    res.status(201).json({ ticket });
  } catch (err) {
    sanitizeError(res, err, 'Erro ao enviar solicitação de suporte.');
  }
});

erpRouter.get('/portal/orders/:orderId/download/:itemId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const dbUser = req.dbUser!;
    const orderId = Number(req.params['orderId']);
    const itemId = Number(req.params['itemId']);

    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
      .limit(1);

    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
      .limit(1);

    if (!order || (dbUser.role === 'cliente' && (!customer || order.customerId !== customer.id))) {
      res.status(403).json({ error: 'Download não autorizado para este usuário.' });
      return;
    }

    if (order.paymentStatus !== 'confirmed') {
      res.status(402).json({ error: 'O download é liberado automaticamente após a confirmação do pagamento.' });
      return;
    }

    const [item] = await db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, order.id)))
      .limit(1);

    if (!item || item.productType !== 'digital') {
      res.status(404).json({ error: 'Arquivo digital não encontrado neste pedido.' });
      return;
    }

    const content = [
      `======================================================`,
      `LICENÇA & ENTREGA DIGITAL VERIFICADA`,
      `======================================================`,
      `Pedido: ${order.orderNumber}`,
      `Cliente: ${order.customerName} (${order.customerEmail})`,
      `Produto: ${item.productName} (SKU: ${item.sku})`,
      `Data de Liberação: ${new Date().toISOString()}`,
      `Referência de Pagamento: ${order.paymentReference}`,
      `------------------------------------------------------`,
      `Link / Pacote de Arquivos: ${item.digitalFileUrl || 'Pacote Digital Oficial'}`,
      `Este certificado comprova a aquisição legítima do produto digital.`,
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="licenca-${item.sku || item.id}.txt"`);
    res.send(content);
  } catch (err) {
    sanitizeError(res, err, 'Erro ao liberar arquivo digital.');
  }
});

// ============================================================
// 13. PURCHASE ORDERS (PEDIDOS DE COMPRA, ENTREGA & FINANCEIRO)
// ============================================================
async function generatePayablesForPurchaseOrder(
  tenantId: number,
  po: typeof purchaseOrders.$inferSelect,
  opts?: {
    installments?: number;
    firstDueDate?: string;
    paymentMethod?: string;
    bankAccountId?: number | null;
    invoiceNumber?: string;
  },
) {
  // Prevent duplicate financial generation for the same PO
  const existing = await db
    .select({ id: financialTransactions.id, status: financialTransactions.status })
    .from(financialTransactions)
    .where(
      and(
        eq(financialTransactions.tenantId, tenantId),
        eq(financialTransactions.referenceType, 'purchase'),
        eq(financialTransactions.referenceId, po.id),
      ),
    );
  const activeExisting = existing.filter((t) => t.status !== 'cancelled');
  if (activeExisting.length > 0) {
    if (!po.financialGenerated) {
      await db
        .update(purchaseOrders)
        .set({ financialGenerated: true, financialGeneratedAt: new Date() })
        .where(eq(purchaseOrders.id, po.id));
    }
    return { alreadyExists: true, count: activeExisting.length };
  }

  const count = Math.max(1, Math.min(12, Math.floor(Number(opts?.installments || po.installments || 1))));
  const baseDue =
    opts?.firstDueDate ||
    po.firstDueDate ||
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const paymentMethod = String(opts?.paymentMethod || po.paymentMethod || 'Boleto Bancário');
  const bankAccountId =
    opts?.bankAccountId !== undefined
      ? opts.bankAccountId
      : po.bankAccountId ?? null;
  const nf = String(opts?.invoiceNumber || po.invoiceNumber || '').trim();
  const total = roundMoney(Number(po.total || 0));
  const perPart = roundMoney(total / count);
  const group = count > 1 ? `PO-${po.id}-${Date.now()}` : '';

  for (let i = 0; i < count; i++) {
    const dueDate = i === 0 ? baseDue : addMonthsToIsoDate(baseDue, i);
    const amount = i === count - 1 ? roundMoney(total - perPart * (count - 1)) : perPart;
    const desc =
      count > 1
        ? `Compra ${po.poNumber} — ${po.supplierName} (${i + 1}/${count})`
        : `Compra ${po.poNumber} — ${po.supplierName}`;

    await db.insert(financialTransactions).values({
      tenantId,
      type: 'payable',
      category: 'Fornecedores & Compras',
      costCenter: po.costCenter || 'Produção Gráfica',
      expenseNature: 'variavel',
      description: desc,
      amount,
      paidAmount: 0,
      dueDate,
      competenceMonth: dueDate.slice(0, 7),
      status: 'pending',
      paymentMethod,
      installmentNumber: i + 1,
      totalInstallments: count,
      reconciled: false,
      documentNumber: nf || po.poNumber,
      recurrenceGroup: group,
      notes: `Pedido de Compra ${po.poNumber}${nf ? ` · NF-e ${nf}` : ''} · Condição: ${po.paymentTerms}`,
      referenceType: 'purchase',
      referenceId: po.id,
      supplierId: po.supplierId,
      bankAccountId,
    });
  }

  await db
    .update(purchaseOrders)
    .set({
      financialGenerated: true,
      financialGeneratedAt: new Date(),
      bankAccountId,
      installments: count,
      firstDueDate: baseDue,
      paymentMethod,
    })
    .where(eq(purchaseOrders.id, po.id));

  return { alreadyExists: false, count };
}

erpRouter.get(
  '/purchases',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro', 'comercial']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [rows, tenantSuppliers, linkedTxs] = await Promise.all([
        db
          .select()
          .from(purchaseOrders)
          .where(eq(purchaseOrders.tenantId, tenantId))
          .orderBy(desc(purchaseOrders.createdAt)),
        db.select().from(suppliers).where(eq(suppliers.tenantId, tenantId)),
        db
          .select({
            referenceId: financialTransactions.referenceId,
            status: financialTransactions.status,
          })
          .from(financialTransactions)
          .where(
            and(
              eq(financialTransactions.tenantId, tenantId),
              eq(financialTransactions.referenceType, 'purchase'),
            ),
          ),
      ]);

      const suppMap = new Map(tenantSuppliers.map((s) => [s.id, s]));
      const txStats = new Map<number, { total: number; paid: number }>();
      for (const t of linkedTxs) {
        if (!t.referenceId || t.status === 'cancelled') continue;
        const curr = txStats.get(t.referenceId) || { total: 0, paid: 0 };
        curr.total += 1;
        if (t.status === 'paid') curr.paid += 1;
        txStats.set(t.referenceId, curr);
      }

      const enriched = rows.map((po) => {
        const s = po.supplierId ? suppMap.get(po.supplierId) : undefined;
        const fin = txStats.get(po.id) || { total: 0, paid: 0 };
        return {
          ...po,
          financialGenerated: po.financialGenerated || fin.total > 0,
          deliveredConfirmed: po.deliveredConfirmed || po.status === 'received',
          supplierWhatsapp: s?.whatsapp || s?.phone || '',
          supplierEmail: s?.email || '',
          supplierCnpj: s?.cnpj || '',
          linkedFinancialCount: fin.total,
          linkedFinancialPaidCount: fin.paid,
        };
      });

      res.json({ purchaseOrders: enriched });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar pedidos de compra.');
    }
  },
);

erpRouter.post(
  '/purchases',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      const rawItems = Array.isArray(b.items) ? b.items : [];
      if (rawItems.length === 0) {
        res.status(400).json({ error: 'Adicione ao menos um item ao pedido de compra.' });
        return;
      }

      const normalizedItems = rawItems.map((i: any) => {
        const qty = Math.max(0.01, Number(i.quantity || 1));
        const unitCost = Math.max(0, roundMoney(Number(i.unitCost || 0)));
        const itemDiscount = Math.max(0, roundMoney(Number(i.discount || 0)));
        const total = Math.max(0, roundMoney(qty * unitCost - itemDiscount));
        return {
          rawMaterialId: i.rawMaterialId ? Number(i.rawMaterialId) : null,
          productId: i.productId ? Number(i.productId) : null,
          sku: String(i.sku || '').trim(),
          description: String(i.description || 'Item de compra').trim(),
          unit: String(i.unit || 'un').trim(),
          quantity: qty,
          unitCost,
          discount: itemDiscount,
          total,
        };
      });

      const subtotal = roundMoney(normalizedItems.reduce((a: number, i: any) => a + i.total, 0));
      const discount = Math.max(0, roundMoney(Number(b.discount ?? 0)));
      const taxAmount = Math.max(0, roundMoney(Number(b.taxAmount ?? 0)));
      const freight = Math.max(0, roundMoney(Number(b.freight ?? 0)));
      const total = Math.max(0, roundMoney(subtotal - discount + freight + taxAmount));

      let supplierName = String(b.supplierName ?? '').trim();
      let supplierRecord: typeof suppliers.$inferSelect | undefined;
      if (b.supplierId) {
        const [s] = await db
          .select()
          .from(suppliers)
          .where(and(eq(suppliers.id, Number(b.supplierId)), eq(suppliers.tenantId, tenantId)))
          .limit(1);
        if (s) {
          supplierRecord = s;
          if (!supplierName) supplierName = s.tradeName;
        }
      }

      const poNumber = `PC-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
      const installments = Math.max(1, Math.min(12, Number(b.installments ?? 1)));
      const firstDueDate = String(
        b.firstDueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      );
      const expectedDate = String(
        b.expectedDate ||
          new Date(Date.now() + (supplierRecord?.leadTimeDays || 5) * 86400000).toISOString().slice(0, 10),
      );
      const paymentMethod = String(
        b.paymentMethod || supplierRecord?.defaultPaymentMethod || 'Boleto Bancário',
      );
      const paymentTerms = String(b.paymentTerms || supplierRecord?.paymentTerms || '30 dias');

      const [created] = await db
        .insert(purchaseOrders)
        .values({
          tenantId,
          poNumber,
          supplierId: b.supplierId ? Number(b.supplierId) : null,
          supplierName,
          status: String(b.status ?? 'ordered'),
          itemsJson: JSON.stringify(normalizedItems),
          supplierQuotesJson: JSON.stringify(Array.isArray(b.supplierQuotes) ? b.supplierQuotes : []),
          subtotal,
          discount,
          taxAmount,
          freight,
          freightType: String(b.freightType ?? supplierRecord?.freightPolicy ?? 'FOB'),
          carrier: String(b.carrier ?? '').trim(),
          total,
          paymentMethod,
          paymentTerms,
          installments,
          firstDueDate,
          buyerName: String(b.buyerName ?? req.dbUser?.name ?? '').trim(),
          costCenter: String(b.costCenter ?? 'Produção Gráfica').trim(),
          deliveryAddress: String(b.deliveryAddress ?? '').trim(),
          expectedDate,
          invoiceNumber: String(b.invoiceNumber ?? '').trim(),
          deliveredConfirmed: false,
          financialGenerated: false,
          bankAccountId: b.bankAccountId ? Number(b.bankAccountId) : null,
          notes: String(b.notes ?? '').trim(),
        })
        .returning();

      let finResult = { alreadyExists: false, count: 0 };
      if (b.generateFinancialNow) {
        finResult = await generatePayablesForPurchaseOrder(tenantId, created, {
          installments,
          firstDueDate,
          paymentMethod,
          bankAccountId: b.bankAccountId ? Number(b.bankAccountId) : null,
          invoiceNumber: created.invoiceNumber,
        });
      }

      await logAudit(req, 'CREATE_PURCHASE_ORDER', 'purchase_orders', created.id, {
        poNumber,
        total,
        itemsCount: normalizedItems.length,
        financialGenerated: finResult.count > 0,
      });

      res.status(201).json({
        purchaseOrder: {
          ...created,
          financialGenerated: finResult.count > 0,
        },
        financialEntriesCreated: finResult.count,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao emitir pedido de compra.');
    }
  },
);

erpRouter.put(
  '/purchases/:id',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Pedido de compra não encontrado.' });
        return;
      }

      const b = req.body;
      let itemsJson = existing.itemsJson;
      let subtotal = existing.subtotal;

      if (Array.isArray(b.items) && b.items.length > 0) {
        const normalized = b.items.map((i: any) => {
          const qty = Math.max(0.01, Number(i.quantity || 1));
          const unitCost = Math.max(0, roundMoney(Number(i.unitCost || 0)));
          const itemDiscount = Math.max(0, roundMoney(Number(i.discount || 0)));
          return {
            rawMaterialId: i.rawMaterialId ? Number(i.rawMaterialId) : null,
            productId: i.productId ? Number(i.productId) : null,
            sku: String(i.sku || '').trim(),
            description: String(i.description || 'Item').trim(),
            unit: String(i.unit || 'un').trim(),
            quantity: qty,
            unitCost,
            discount: itemDiscount,
            total: Math.max(0, roundMoney(qty * unitCost - itemDiscount)),
          };
        });
        itemsJson = JSON.stringify(normalized);
        subtotal = roundMoney(normalized.reduce((s: number, it: any) => s + it.total, 0));
      }

      const discount = b.discount !== undefined ? Math.max(0, roundMoney(Number(b.discount))) : Number(existing.discount || 0);
      const taxAmount = b.taxAmount !== undefined ? Math.max(0, roundMoney(Number(b.taxAmount))) : Number(existing.taxAmount || 0);
      const freight = b.freight !== undefined ? Math.max(0, roundMoney(Number(b.freight))) : Number(existing.freight || 0);
      const total = Math.max(0, roundMoney(subtotal - discount + freight + taxAmount));

      let supplierName = b.supplierName !== undefined ? String(b.supplierName) : existing.supplierName;
      const supplierId = b.supplierId !== undefined ? (b.supplierId ? Number(b.supplierId) : null) : existing.supplierId;
      if (supplierId && !supplierName) {
        const [s] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
        if (s) supplierName = s.tradeName;
      }

      const [updated] = await db
        .update(purchaseOrders)
        .set({
          supplierId,
          supplierName,
          status: b.status !== undefined ? String(b.status) : existing.status,
          itemsJson,
          subtotal,
          discount,
          taxAmount,
          freight,
          freightType: b.freightType !== undefined ? String(b.freightType) : existing.freightType,
          carrier: b.carrier !== undefined ? String(b.carrier).trim() : existing.carrier,
          total,
          paymentMethod: b.paymentMethod !== undefined ? String(b.paymentMethod) : existing.paymentMethod,
          paymentTerms: b.paymentTerms !== undefined ? String(b.paymentTerms) : existing.paymentTerms,
          installments: b.installments !== undefined ? Math.max(1, Math.min(12, Number(b.installments))) : existing.installments,
          firstDueDate: b.firstDueDate !== undefined ? String(b.firstDueDate) : existing.firstDueDate,
          buyerName: b.buyerName !== undefined ? String(b.buyerName).trim() : existing.buyerName,
          costCenter: b.costCenter !== undefined ? String(b.costCenter).trim() : existing.costCenter,
          deliveryAddress: b.deliveryAddress !== undefined ? String(b.deliveryAddress).trim() : existing.deliveryAddress,
          expectedDate: b.expectedDate !== undefined ? String(b.expectedDate) : existing.expectedDate,
          invoiceNumber: b.invoiceNumber !== undefined ? String(b.invoiceNumber).trim() : existing.invoiceNumber,
          bankAccountId: b.bankAccountId !== undefined ? (b.bankAccountId ? Number(b.bankAccountId) : null) : existing.bankAccountId,
          notes: b.notes !== undefined ? String(b.notes).trim() : existing.notes,
        })
        .where(eq(purchaseOrders.id, id))
        .returning();

      await logAudit(req, 'UPDATE_PURCHASE_ORDER', 'purchase_orders', id, { status: updated.status, total: updated.total });
      res.json({ purchaseOrder: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar pedido de compra.');
    }
  },
);

erpRouter.post(
  '/purchases/:id/generate-finance',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [po] = await db
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
        .limit(1);

      if (!po) {
        res.status(404).json({ error: 'Pedido de compra não encontrado.' });
        return;
      }

      const b = req.body || {};
      const result = await generatePayablesForPurchaseOrder(tenantId, po, {
        installments: b.installments ? Number(b.installments) : undefined,
        firstDueDate: b.firstDueDate ? String(b.firstDueDate) : undefined,
        paymentMethod: b.paymentMethod ? String(b.paymentMethod) : undefined,
        bankAccountId: b.bankAccountId ? Number(b.bankAccountId) : undefined,
        invoiceNumber: b.invoiceNumber ? String(b.invoiceNumber) : undefined,
      });

      if (result.alreadyExists) {
        res.status(409).json({
          error: `O financeiro deste pedido já foi gerado (${result.count} parcela(s) lançada(s) em Contas a Pagar).`,
        });
        return;
      }

      await logAudit(req, 'GENERATE_PO_FINANCE', 'purchase_orders', po.id, {
        poNumber: po.poNumber,
        installments: result.count,
      });

      res.status(201).json({
        count: result.count,
        message: `${result.count} lançamento(s) gerado(s) em Contas a Pagar no Módulo Financeiro.`,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao gerar financeiro do pedido de compra.');
    }
  },
);

erpRouter.post(
  '/purchases/:id/receive',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [po] = await db
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
        .limit(1);

      if (!po) {
        res.status(404).json({ error: 'Pedido de compra não encontrado.' });
        return;
      }
      if (po.status === 'received' && po.deliveredConfirmed) {
        res.status(409).json({ error: 'A entrega deste pedido de compra já foi confirmada.' });
        return;
      }

      const b = req.body || {};
      const updateStock = b.updateStock !== false;
      const generateFinancial = b.generateFinancial !== false;
      const invoiceNumber = String(b.invoiceNumber ?? po.invoiceNumber ?? '').trim();
      const deliveredBy = String(b.deliveredBy ?? req.dbUser?.name ?? req.dbUser?.email ?? 'Equipe Estoque').trim();
      const deliveryNotes = String(b.deliveryNotes ?? '').trim();
      const deliveredDate = b.deliveredAt ? new Date(`${String(b.deliveredAt).slice(0, 10)}T12:00:00`) : new Date();

      const items = safeParseJson<any[]>(po.itemsJson, []);
      if (updateStock) {
        for (const item of items) {
          const qty = Number(item.quantity || 0);
          const unitCost = Number(item.unitCost || 0);
          if (qty <= 0) continue;

          if (item.rawMaterialId) {
            const [rm] = await db
              .select()
              .from(rawMaterials)
              .where(and(eq(rawMaterials.id, Number(item.rawMaterialId)), eq(rawMaterials.tenantId, tenantId)))
              .limit(1);
            if (rm) {
              const newQty = rm.quantity + qty;
              const newAvg = newQty > 0 ? (rm.quantity * rm.avgCost + qty * unitCost) / newQty : unitCost;
              await db
                .update(rawMaterials)
                .set({
                  quantity: newQty,
                  acquisitionCost: unitCost,
                  avgCost: Number(newAvg.toFixed(2)),
                })
                .where(eq(rawMaterials.id, rm.id));
              await db.insert(stockMovements).values({
                tenantId,
                itemType: 'raw_material',
                itemId: rm.id,
                itemName: rm.description,
                movementType: 'in',
                quantity: qty,
                unitCost,
                referenceType: 'purchase',
                referenceId: po.id,
                notes: `Entrega confirmada ${po.poNumber}${invoiceNumber ? ` · NF-e ${invoiceNumber}` : ''}`,
                createdBy: req.dbUser?.email ?? 'sistema',
              });
            }
          } else if (item.productId) {
            const [prod] = await db
              .select()
              .from(products)
              .where(and(eq(products.id, Number(item.productId)), eq(products.tenantId, tenantId)))
              .limit(1);
            if (prod) {
              await db
                .update(products)
                .set({ stockQty: prod.stockQty + Math.round(qty) })
                .where(eq(products.id, prod.id));
              await db.insert(stockMovements).values({
                tenantId,
                itemType: 'product',
                itemId: prod.id,
                itemName: prod.name,
                movementType: 'in',
                quantity: qty,
                unitCost,
                referenceType: 'purchase',
                referenceId: po.id,
                notes: `Entrega confirmada ${po.poNumber}${invoiceNumber ? ` · NF-e ${invoiceNumber}` : ''}`,
                createdBy: req.dbUser?.email ?? 'sistema',
              });
            }
          }
        }
      }

      let finResult = { alreadyExists: po.financialGenerated, count: 0 };
      if (generateFinancial) {
        finResult = await generatePayablesForPurchaseOrder(tenantId, po, {
          installments: b.installments ? Number(b.installments) : undefined,
          firstDueDate: b.firstDueDate ? String(b.firstDueDate) : undefined,
          paymentMethod: b.paymentMethod ? String(b.paymentMethod) : undefined,
          bankAccountId: b.bankAccountId ? Number(b.bankAccountId) : undefined,
          invoiceNumber,
        });
      }

      const [updated] = await db
        .update(purchaseOrders)
        .set({
          status: 'received',
          deliveredConfirmed: true,
          deliveredBy,
          deliveryNotes,
          invoiceNumber,
          receivedAt: deliveredDate,
        })
        .where(eq(purchaseOrders.id, po.id))
        .returning();

      await logAudit(req, 'RECEIVE_PURCHASE_ORDER', 'purchase_orders', po.id, {
        poNumber: po.poNumber,
        invoiceNumber,
        updateStock,
        financialEntriesCreated: finResult.count,
      });

      res.json({
        purchaseOrder: updated,
        financialEntriesCreated: finResult.count,
        message: `Entrega confirmada!${updateStock ? ' Estoque e custo médio atualizados.' : ''}${
          finResult.count > 0 ? ` ${finResult.count} lançamento(s) gerado(s) no Financeiro.` : ''
        }`,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao confirmar entrega do pedido de compra.');
    }
  },
);

erpRouter.delete(
  '/purchases/:id',
  requireAuth,
  requireRole(['admin', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Pedido de compra não encontrado.' });
        return;
      }
      await db.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
      await logAudit(req, 'DELETE_PURCHASE_ORDER', 'purchase_orders', id, { poNumber: existing.poNumber });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao excluir pedido de compra.');
    }
  },
);

// ============================================================
// 14. PRODUCTION CONTROL (ORDENS DE PRODUÇÃO GRÁFICA)
// ============================================================
erpRouter.get(
  '/production',
  requireAuth,
  requireRole(['admin', 'producao', 'comercial', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(productionOrders)
        .where(eq(productionOrders.tenantId, req.tenantId!))
        .orderBy(desc(productionOrders.createdAt));
      res.json({ productionOrders: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar ordens de produção.');
    }
  },
);

erpRouter.patch(
  '/production/:id',
  requireAuth,
  requireRole(['admin', 'producao']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const { stage, assignedTo, realCost, notes, consumeMaterials } = req.body;

      const [existing] = await db
        .select()
        .from(productionOrders)
        .where(and(eq(productionOrders.id, id), eq(productionOrders.tenantId, tenantId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Ordem de produção não encontrada.' });
        return;
      }

      const nextStage = stage ? String(stage) : existing.stage;
      let consumedList = safeParseJson<any[]>(existing.materialsConsumedJson, []);

      // Deduct BOM raw materials when requested or entering Impressão
      if (consumeMaterials && existing.productId) {
        const bomRows = await db
          .select()
          .from(productBom)
          .where(and(eq(productBom.tenantId, tenantId), eq(productBom.productId, existing.productId)));

        let materialCostSum = 0;
        const newlyConsumed: any[] = [];
        for (const bRow of bomRows) {
          const [rm] = await db
            .select()
            .from(rawMaterials)
            .where(eq(rawMaterials.id, bRow.rawMaterialId))
            .limit(1);
          if (rm) {
            const qtyUsed = Number((bRow.quantityRequired * existing.quantity).toFixed(2));
            materialCostSum += qtyUsed * rm.avgCost;
            await db
              .update(rawMaterials)
              .set({ quantity: Math.max(0, Number((rm.quantity - qtyUsed).toFixed(2))) })
              .where(eq(rawMaterials.id, rm.id));
            await db.insert(stockMovements).values({
              tenantId,
              itemType: 'raw_material',
              itemId: rm.id,
              itemName: rm.description,
              movementType: 'out',
              quantity: qtyUsed,
              unitCost: rm.avgCost,
              referenceType: 'production',
              referenceId: existing.id,
              notes: `Consumo ficha técnica — ${existing.opNumber}`,
              createdBy: req.dbUser?.email ?? 'producao',
            });
            newlyConsumed.push({ material: rm.description, qty: qtyUsed, unit: rm.unit, cost: qtyUsed * rm.avgCost });
          }
        }
        if (newlyConsumed.length > 0) {
          consumedList = [...consumedList, ...newlyConsumed];
        }
        if (realCost === undefined && materialCostSum > 0) {
          req.body.realCost = Number((existing.realCost + materialCostSum).toFixed(2));
        }
      }

      const [updated] = await db
        .update(productionOrders)
        .set({
          stage: nextStage,
          assignedTo: assignedTo !== undefined ? String(assignedTo) : existing.assignedTo,
          realCost: req.body.realCost !== undefined ? Number(req.body.realCost) : existing.realCost,
          notes: notes !== undefined ? String(notes) : existing.notes,
          materialsConsumedJson: JSON.stringify(consumedList),
          updatedAt: new Date(),
        })
        .where(eq(productionOrders.id, id))
        .returning();

      // Synchronize linked Sales Order status so the Customer Portal updates live!
      if (existing.orderId && stage && stage !== existing.stage) {
        const [linkedOrder] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, existing.orderId))
          .limit(1);
        if (linkedOrder) {
          const mappedStatus = mapProductionStageToOrderStatus(nextStage);
          const timeline = safeParseJson<any[]>(linkedOrder.timelineJson, []);
          timeline.push({
            status: mappedStatus,
            date: new Date().toISOString().slice(0, 10),
            note: `Produção (${existing.opNumber}): ${nextStage}`,
          });
          await db
            .update(orders)
            .set({ status: mappedStatus, timelineJson: JSON.stringify(timeline), updatedAt: new Date() })
            .where(eq(orders.id, linkedOrder.id));
        }
      }

      await logAudit(req, 'UPDATE_PRODUCTION_STAGE', 'production_orders', id, { opNumber: existing.opNumber, stage: nextStage });
      res.json({ productionOrder: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar etapa de produção.');
    }
  },
);

// ============================================================
// 15. FINANCIAL CONTROL PRO (AP/AR, TESOURARIA, PRÓ-LABORE, FOLHA & DRE)
// ============================================================
async function ensureDefaultBankAccount(tenantId: number) {
  const existing = await db
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.tenantId, tenantId))
    .orderBy(bankAccounts.id);

  if (existing.length > 0) return existing;

  const [comp] = await db.select().from(companies).where(eq(companies.id, tenantId)).limit(1);
  let bankInfo: Record<string, any> = {};
  try {
    bankInfo = JSON.parse(comp?.bankInfoJson || '{}');
  } catch {
    bankInfo = {};
  }

  const [created] = await db
    .insert(bankAccounts)
    .values({
      tenantId,
      name: bankInfo.banco ? `Conta Principal — ${bankInfo.banco}` : 'Conta Principal / Caixa',
      bankName: String(bankInfo.banco || 'Caixa da Empresa'),
      accountType: bankInfo.banco ? 'corrente' : 'caixa',
      agency: String(bankInfo.agencia || ''),
      accountNumber: String(bankInfo.conta || ''),
      pixKey: String(comp?.pixKey || ''),
      initialBalance: 0,
      isDefault: true,
      active: true,
      notes: 'Conta principal inicial criada automaticamente a partir do cadastro da empresa.',
    })
    .returning();

  return [created];
}

erpRouter.get(
  '/finance',
  requireAuth,
  requireRole(['admin', 'financeiro'], 'finance'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const drePeriod = String(req.query['drePeriod'] || 'all').trim();
      const dreRegime = req.query['dreRegime'] === 'caixa' ? 'caixa' : 'competencia';

      const [accountsRaw, peopleRaw, rows] = await Promise.all([
        ensureDefaultBankAccount(tenantId),
        db
          .select()
          .from(financialPeople)
          .where(eq(financialPeople.tenantId, tenantId))
          .orderBy(financialPeople.personType, financialPeople.name),
        db
          .select()
          .from(financialTransactions)
          .where(eq(financialTransactions.tenantId, tenantId))
          .orderBy(desc(financialTransactions.dueDate), desc(financialTransactions.id)),
      ]);

      const todayStr = new Date().toISOString().slice(0, 10);
      const in30d = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      const in60d = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
      const in90d = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

      const enriched = rows.map((t) => ({
        ...t,
        computedStatus:
          t.status === 'pending' && t.dueDate < todayStr ? 'overdue' : t.status,
      }));

      const nonCancelled = enriched.filter((t) => t.status !== 'cancelled');
      const nonTransfer = nonCancelled.filter(
        (t) => t.referenceType !== 'transfer' && t.expenseNature !== 'transferencia',
      );

      const totalReceived = roundMoney(
        nonTransfer
          .filter((t) => t.type === 'receivable' && t.status === 'paid')
          .reduce((a, t) => a + Number(t.paidAmount || t.amount || 0), 0),
      );
      const totalPaid = roundMoney(
        nonTransfer
          .filter((t) => t.type === 'payable' && t.status === 'paid')
          .reduce((a, t) => a + Number(t.paidAmount || t.amount || 0), 0),
      );
      const pendingReceivable = roundMoney(
        nonTransfer
          .filter((t) => t.type === 'receivable' && t.status === 'pending')
          .reduce((a, t) => a + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0),
      );
      const pendingPayable = roundMoney(
        nonTransfer
          .filter((t) => t.type === 'payable' && t.status === 'pending')
          .reduce((a, t) => a + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0),
      );
      const overdueReceivable = roundMoney(
        nonTransfer
          .filter((t) => t.type === 'receivable' && t.computedStatus === 'overdue')
          .reduce((a, t) => a + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0),
      );
      const overduePayable = roundMoney(
        nonTransfer
          .filter((t) => t.type === 'payable' && t.computedStatus === 'overdue')
          .reduce((a, t) => a + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0),
      );

      const totalReceivableVolume = roundMoney(totalReceived + pendingReceivable);
      const delinquencyRate =
        totalReceivableVolume > 0 ? roundMoney((overdueReceivable / totalReceivableVolume) * 100) : 0;

      // Bank account balances (including transfers; unlinked legacy transactions roll into default account)
      const defaultAccount = accountsRaw.find((a) => a.isDefault) || accountsRaw[0];
      const accountsWithBalances = accountsRaw.map((acc) => {
        const linked = nonCancelled.filter((t) =>
          t.bankAccountId ? t.bankAccountId === acc.id : defaultAccount && acc.id === defaultAccount.id,
        );
        const totalIn = roundMoney(
          linked
            .filter((t) => t.type === 'receivable' && t.status === 'paid')
            .reduce((s, t) => s + Number(t.paidAmount || t.amount || 0), 0),
        );
        const totalOut = roundMoney(
          linked
            .filter((t) => t.type === 'payable' && t.status === 'paid')
            .reduce((s, t) => s + Number(t.paidAmount || t.amount || 0), 0),
        );
        const pendingIn = roundMoney(
          linked
            .filter((t) => t.type === 'receivable' && t.status === 'pending')
            .reduce((s, t) => s + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0),
        );
        const pendingOut = roundMoney(
          linked
            .filter((t) => t.type === 'payable' && t.status === 'pending')
            .reduce((s, t) => s + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0),
        );
        const currentBalance = roundMoney(Number(acc.initialBalance || 0) + totalIn - totalOut);
        return {
          ...acc,
          totalIn,
          totalOut,
          pendingIn,
          pendingOut,
          currentBalance,
        };
      });

      const totalInitialBalances = roundMoney(
        accountsRaw.filter((a) => a.active).reduce((s, a) => s + Number(a.initialBalance || 0), 0),
      );
      const bankAccountsBalance = roundMoney(
        accountsWithBalances.filter((a) => a.active).reduce((s, a) => s + Number(a.currentBalance || 0), 0),
      );

      const calcProjectedUntil = (limitDate: string) => {
        const futureIn = nonTransfer
          .filter((t) => t.type === 'receivable' && t.status === 'pending' && t.dueDate <= limitDate)
          .reduce((s, t) => s + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0);
        const futureOut = nonTransfer
          .filter((t) => t.type === 'payable' && t.status === 'pending' && t.dueDate <= limitDate)
          .reduce((s, t) => s + Math.max(0, Number(t.amount || 0) - Number(t.paidAmount || 0)), 0);
        return roundMoney(bankAccountsBalance + futureIn - futureOut);
      };

      const activePeople = peopleRaw.filter((p) => p.active);
      let monthlyPayrollCommitment = 0;
      let monthlyProLaboreCommitment = 0;
      let monthlyEmployerCharges = 0;
      for (const p of activePeople) {
        const calc = computePersonPayroll(p);
        if (p.personType === 'socio') {
          monthlyProLaboreCommitment = roundMoney(monthlyProLaboreCommitment + calc.baseAmount);
        } else {
          monthlyPayrollCommitment = roundMoney(monthlyPayrollCommitment + calc.netAmount);
        }
        monthlyEmployerCharges = roundMoney(monthlyEmployerCharges + calc.employerCharges);
      }

      const unreconciledCount = nonCancelled.filter((t) => t.status === 'paid' && !t.reconciled).length;

      const dre = computeDreReport(enriched, { regime: dreRegime, period: drePeriod });
      const cashFlowSeries = computeCashFlowSeries(enriched, totalInitialBalances);
      const breakdown = computeCategoryBreakdown(enriched);

      res.json({
        transactions: enriched,
        bankAccounts: accountsWithBalances,
        people: peopleRaw,
        dre,
        cashFlowSeries,
        breakdown,
        summary: {
          totalReceived,
          totalPaid,
          balance: roundMoney(totalReceived - totalPaid),
          bankAccountsBalance,
          pendingReceivable,
          pendingPayable,
          projectedBalance: roundMoney(bankAccountsBalance + pendingReceivable - pendingPayable),
          overdueReceivable,
          overduePayable,
          delinquencyRate,
          projected30d: calcProjectedUntil(in30d),
          projected60d: calcProjectedUntil(in60d),
          projected90d: calcProjectedUntil(in90d),
          monthlyPayrollCommitment,
          monthlyProLaboreCommitment,
          monthlyEmployerCharges,
          unreconciledCount,
        },
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao carregar módulo financeiro.');
    }
  },
);

erpRouter.post(
  '/finance',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      if (!b.description || !b.amount || !b.dueDate) {
        res.status(400).json({ error: 'Descrição, valor e vencimento são obrigatórios.' });
        return;
      }

      const baseAmount = roundMoney(Number(b.amount));
      if (baseAmount <= 0) {
        res.status(400).json({ error: 'Informe um valor maior que zero.' });
        return;
      }

      const mode = b.scheduleMode === 'installments' ? 'installments' : b.scheduleMode === 'recurrence' ? 'recurrence' : 'single';
      const count =
        mode === 'single'
          ? 1
          : Math.max(1, Math.min(24, Math.floor(Number(b.installmentsCount || b.recurrenceMonths || 1))));

      const recurrenceGroup = count > 1 ? `GRP-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}` : '';
      const bankAccountId = b.bankAccountId ? Number(b.bankAccountId) : null;
      const personId = b.personId ? Number(b.personId) : null;

      const createdRows = [];
      for (let i = 0; i < count; i++) {
        const dueDate = i === 0 ? String(b.dueDate) : addMonthsToIsoDate(String(b.dueDate), i);
        const competenceMonth =
          i === 0 && b.competenceMonth
            ? String(b.competenceMonth).slice(0, 7)
            : dueDate.slice(0, 7);

        let entryAmount = baseAmount;
        if (mode === 'installments' && count > 1) {
          const perPart = roundMoney(baseAmount / count);
          entryAmount = i === count - 1 ? roundMoney(baseAmount - perPart * (count - 1)) : perPart;
        }

        const isPaid = i === 0 && b.status === 'paid';
        const descText =
          count > 1 && mode === 'installments'
            ? `${String(b.description).trim()} (${i + 1}/${count})`
            : count > 1 && mode === 'recurrence'
              ? `${String(b.description).trim()} — ${competenceMonth.slice(5, 7)}/${competenceMonth.slice(0, 4)}`
              : String(b.description).trim();

        const [created] = await db
          .insert(financialTransactions)
          .values({
            tenantId,
            type: b.type === 'receivable' ? 'receivable' : 'payable',
            category: String(b.category ?? 'Despesas Administrativas'),
            costCenter: String(b.costCenter ?? 'Administrativo'),
            expenseNature: String(b.expenseNature ?? 'fixa'),
            description: descText,
            amount: entryAmount,
            paidAmount: isPaid ? entryAmount : 0,
            interestAmount: 0,
            discountAmount: 0,
            dueDate,
            competenceMonth,
            paidAt: isPaid ? String(b.paidAt || new Date().toISOString().slice(0, 10)) : null,
            status: isPaid ? 'paid' : 'pending',
            paymentMethod: String(b.paymentMethod ?? 'PIX'),
            installmentNumber: i + 1,
            totalInstallments: count,
            reconciled: Boolean(b.reconciled ?? isPaid),
            documentNumber: String(b.documentNumber ?? '').trim(),
            recurrenceGroup,
            notes: String(b.notes ?? '').trim(),
            referenceType: String(b.referenceType ?? 'manual'),
            bankAccountId,
            personId,
          })
          .returning();

        createdRows.push(created);
      }

      await logAudit(req, 'CREATE_FINANCIAL_TX', 'financial_transactions', createdRows[0]?.id ?? '', {
        count: createdRows.length,
        mode,
        totalAmount: baseAmount,
      });

      res.status(201).json({ transaction: createdRows[0], transactions: createdRows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao registrar lançamento financeiro.');
    }
  },
);

erpRouter.patch(
  '/finance/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(financialTransactions)
        .where(and(eq(financialTransactions.id, id), eq(financialTransactions.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Lançamento não encontrado.' });
        return;
      }

      const b = req.body;
      const nextAmount = b.amount !== undefined ? roundMoney(Number(b.amount)) : existing.amount;
      const nextInterest = b.interestAmount !== undefined ? roundMoney(Number(b.interestAmount)) : Number(existing.interestAmount || 0);
      const nextDiscount = b.discountAmount !== undefined ? roundMoney(Number(b.discountAmount)) : Number(existing.discountAmount || 0);
      const effectiveDueTotal = Math.max(0, roundMoney(nextAmount + nextInterest - nextDiscount));

      let nextStatus = b.status ? String(b.status) : existing.status;
      let nextPaidAmount = existing.paidAmount;
      let nextPaidAt = existing.paidAt;
      let nextReconciled = b.reconciled !== undefined ? Boolean(b.reconciled) : existing.reconciled;

      if (b.partialPaymentAmount !== undefined && Number(b.partialPaymentAmount) > 0) {
        nextPaidAmount = roundMoney(Number(existing.paidAmount || 0) + Number(b.partialPaymentAmount));
        if (nextPaidAmount >= effectiveDueTotal) {
          nextPaidAmount = effectiveDueTotal;
          nextStatus = 'paid';
          nextPaidAt = String(b.paidAt || new Date().toISOString().slice(0, 10));
          if (b.reconciled === undefined) nextReconciled = true;
        } else {
          nextStatus = 'pending';
        }
      } else if (nextStatus === 'paid' && existing.status !== 'paid') {
        nextPaidAmount =
          b.paidAmount !== undefined ? roundMoney(Number(b.paidAmount)) : effectiveDueTotal;
        nextPaidAt = String(b.paidAt || new Date().toISOString().slice(0, 10));
        if (b.reconciled === undefined) nextReconciled = true;
      } else if (nextStatus === 'pending' && existing.status === 'paid') {
        nextPaidAmount = 0;
        nextPaidAt = null;
        nextReconciled = false;
      } else if (b.paidAmount !== undefined) {
        nextPaidAmount = roundMoney(Number(b.paidAmount));
      }

      const [updated] = await db
        .update(financialTransactions)
        .set({
          type: b.type === 'receivable' || b.type === 'payable' ? b.type : existing.type,
          category: b.category !== undefined ? String(b.category) : existing.category,
          costCenter: b.costCenter !== undefined ? String(b.costCenter) : existing.costCenter,
          expenseNature: b.expenseNature !== undefined ? String(b.expenseNature) : existing.expenseNature,
          description: b.description !== undefined ? String(b.description).trim() : existing.description,
          amount: nextAmount,
          paidAmount: nextPaidAmount,
          interestAmount: nextInterest,
          discountAmount: nextDiscount,
          dueDate: b.dueDate !== undefined ? String(b.dueDate) : existing.dueDate,
          competenceMonth:
            b.competenceMonth !== undefined ? String(b.competenceMonth).slice(0, 7) : existing.competenceMonth,
          paidAt: b.paidAt !== undefined && nextStatus === 'paid' ? String(b.paidAt) : nextPaidAt,
          status: nextStatus,
          paymentMethod: b.paymentMethod !== undefined ? String(b.paymentMethod) : existing.paymentMethod,
          reconciled: nextReconciled,
          documentNumber: b.documentNumber !== undefined ? String(b.documentNumber).trim() : existing.documentNumber,
          notes: b.notes !== undefined ? String(b.notes).trim() : existing.notes,
          bankAccountId:
            b.bankAccountId !== undefined
              ? b.bankAccountId
                ? Number(b.bankAccountId)
                : null
              : existing.bankAccountId,
        })
        .where(eq(financialTransactions.id, id))
        .returning();

      await logAudit(req, 'UPDATE_FINANCIAL_TX', 'financial_transactions', id, {
        status: updated.status,
        paidAmount: updated.paidAmount,
      });
      res.json({ transaction: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar lançamento financeiro.');
    }
  },
);

erpRouter.delete(
  '/finance/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(financialTransactions)
        .where(and(eq(financialTransactions.id, id), eq(financialTransactions.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Lançamento não encontrado.' });
        return;
      }
      await db.delete(financialTransactions).where(eq(financialTransactions.id, id));
      await logAudit(req, 'DELETE_FINANCIAL_TX', 'financial_transactions', id, {
        description: existing.description,
        amount: existing.amount,
      });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao excluir lançamento financeiro.');
    }
  },
);

// --- 15A. CONTAS BANCÁRIAS & TRANSFERÊNCIAS (TESOURARIA) ---
erpRouter.post(
  '/finance/accounts',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      if (!b.name) {
        res.status(400).json({ error: 'Informe o nome da conta bancária ou caixa.' });
        return;
      }
      if (b.isDefault) {
        await db.update(bankAccounts).set({ isDefault: false }).where(eq(bankAccounts.tenantId, tenantId));
      }
      const [created] = await db
        .insert(bankAccounts)
        .values({
          tenantId,
          name: String(b.name).trim(),
          bankName: String(b.bankName ?? '').trim(),
          accountType: String(b.accountType ?? 'corrente'),
          agency: String(b.agency ?? '').trim(),
          accountNumber: String(b.accountNumber ?? '').trim(),
          pixKey: String(b.pixKey ?? '').trim(),
          initialBalance: roundMoney(Number(b.initialBalance || 0)),
          isDefault: Boolean(b.isDefault),
          active: b.active !== false,
          notes: String(b.notes ?? '').trim(),
        })
        .returning();

      await logAudit(req, 'CREATE_BANK_ACCOUNT', 'bank_accounts', created.id, { name: created.name });
      res.status(201).json({ account: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao criar conta bancária.');
    }
  },
);

erpRouter.patch(
  '/finance/accounts/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(bankAccounts)
        .where(and(eq(bankAccounts.id, id), eq(bankAccounts.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Conta bancária não encontrada.' });
        return;
      }
      const b = req.body;
      if (b.isDefault) {
        await db.update(bankAccounts).set({ isDefault: false }).where(eq(bankAccounts.tenantId, tenantId));
      }
      const [updated] = await db
        .update(bankAccounts)
        .set({
          name: b.name !== undefined ? String(b.name).trim() : existing.name,
          bankName: b.bankName !== undefined ? String(b.bankName).trim() : existing.bankName,
          accountType: b.accountType !== undefined ? String(b.accountType) : existing.accountType,
          agency: b.agency !== undefined ? String(b.agency).trim() : existing.agency,
          accountNumber: b.accountNumber !== undefined ? String(b.accountNumber).trim() : existing.accountNumber,
          pixKey: b.pixKey !== undefined ? String(b.pixKey).trim() : existing.pixKey,
          initialBalance: b.initialBalance !== undefined ? roundMoney(Number(b.initialBalance)) : existing.initialBalance,
          isDefault: b.isDefault !== undefined ? Boolean(b.isDefault) : existing.isDefault,
          active: b.active !== undefined ? Boolean(b.active) : existing.active,
          notes: b.notes !== undefined ? String(b.notes).trim() : existing.notes,
        })
        .where(eq(bankAccounts.id, id))
        .returning();

      await logAudit(req, 'UPDATE_BANK_ACCOUNT', 'bank_accounts', id, { name: updated.name });
      res.json({ account: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar conta bancária.');
    }
  },
);

erpRouter.delete(
  '/finance/accounts/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(bankAccounts)
        .where(and(eq(bankAccounts.id, id), eq(bankAccounts.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Conta bancária não encontrada.' });
        return;
      }
      await db.delete(bankAccounts).where(eq(bankAccounts.id, id));
      await logAudit(req, 'DELETE_BANK_ACCOUNT', 'bank_accounts', id, { name: existing.name });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao remover conta bancária.');
    }
  },
);

erpRouter.post(
  '/finance/transfers',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const { fromAccountId, toAccountId, amount, transferDate, description } = req.body;
      const val = roundMoney(Number(amount || 0));
      if (!fromAccountId || !toAccountId || Number(fromAccountId) === Number(toAccountId) || val <= 0) {
        res.status(400).json({ error: 'Selecione contas de origem e destino diferentes e informe um valor positivo.' });
        return;
      }

      const [fromAcc] = await db
        .select()
        .from(bankAccounts)
        .where(and(eq(bankAccounts.id, Number(fromAccountId)), eq(bankAccounts.tenantId, tenantId)))
        .limit(1);
      const [toAcc] = await db
        .select()
        .from(bankAccounts)
        .where(and(eq(bankAccounts.id, Number(toAccountId)), eq(bankAccounts.tenantId, tenantId)))
        .limit(1);

      if (!fromAcc || !toAcc) {
        res.status(404).json({ error: 'Conta de origem ou destino não encontrada.' });
        return;
      }

      const dateStr = String(transferDate || new Date().toISOString().slice(0, 10));
      const compMonth = dateStr.slice(0, 7);
      const groupId = `TRF-${Date.now()}`;
      const note = String(description || `Transferência entre contas: ${fromAcc.name} → ${toAcc.name}`).trim();

      await db.insert(financialTransactions).values([
        {
          tenantId,
          type: 'payable',
          category: 'Transferência entre Contas',
          costCenter: 'Tesouraria',
          expenseNature: 'transferencia',
          description: `Saída p/ ${toAcc.name} — ${note}`,
          amount: val,
          paidAmount: val,
          dueDate: dateStr,
          competenceMonth: compMonth,
          paidAt: dateStr,
          status: 'paid',
          paymentMethod: 'Transferência / PIX',
          reconciled: true,
          recurrenceGroup: groupId,
          referenceType: 'transfer',
          bankAccountId: fromAcc.id,
        },
        {
          tenantId,
          type: 'receivable',
          category: 'Transferência entre Contas',
          costCenter: 'Tesouraria',
          expenseNature: 'transferencia',
          description: `Entrada de ${fromAcc.name} — ${note}`,
          amount: val,
          paidAmount: val,
          dueDate: dateStr,
          competenceMonth: compMonth,
          paidAt: dateStr,
          status: 'paid',
          paymentMethod: 'Transferência / PIX',
          reconciled: true,
          recurrenceGroup: groupId,
          referenceType: 'transfer',
          bankAccountId: toAcc.id,
        },
      ]);

      await logAudit(req, 'BANK_TRANSFER', 'bank_accounts', groupId, {
        from: fromAcc.name,
        to: toAcc.name,
        amount: val,
      });

      res.status(201).json({ message: 'Transferência entre contas registrada com sucesso.' });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao registrar transferência entre contas.');
    }
  },
);

// --- 15B. SÓCIOS (PRÓ-LABORE) & FUNCIONÁRIOS (FOLHA DE PAGAMENTO) ---
erpRouter.post(
  '/finance/people',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      if (!b.name) {
        res.status(400).json({ error: 'Informe o nome completo do sócio ou colaborador.' });
        return;
      }

      const personType =
        b.personType === 'socio' ? 'socio' : b.personType === 'prestador' ? 'prestador' : 'funcionario';

      const [created] = await db
        .insert(financialPeople)
        .values({
          tenantId,
          personType,
          name: String(b.name).trim(),
          document: String(b.document ?? '').trim(),
          roleTitle: String(b.roleTitle ?? (personType === 'socio' ? 'Sócio-Administrador' : 'Colaborador')).trim(),
          department: String(b.department ?? (personType === 'socio' ? 'Diretoria' : 'Operacional')).trim(),
          contractType: String(b.contractType ?? (personType === 'socio' ? 'PRO_LABORE' : 'CLT')),
          email: String(b.email ?? '').trim(),
          phone: String(b.phone ?? '').trim(),
          pixKey: String(b.pixKey ?? '').trim(),
          bankInfo: String(b.bankInfo ?? '').trim(),
          baseAmount: roundMoney(Number(b.baseAmount || 0)),
          benefitsAmount: roundMoney(Number(b.benefitsAmount || 0)),
          inssPercent: roundMoney(Number(b.inssPercent ?? (personType === 'socio' ? 11 : 0))),
          irrfAmount: roundMoney(Number(b.irrfAmount || 0)),
          otherDeductions: roundMoney(Number(b.otherDeductions || 0)),
          employerChargesPercent: roundMoney(Number(b.employerChargesPercent || 0)),
          equityPercent: roundMoney(Number(b.equityPercent || 0)),
          paymentDay: Math.max(1, Math.min(31, Number(b.paymentDay || 5))),
          admissionDate: String(b.admissionDate ?? new Date().toISOString().slice(0, 10)),
          active: b.active !== false,
          notes: String(b.notes ?? '').trim(),
        })
        .returning();

      await logAudit(req, 'CREATE_FINANCIAL_PERSON', 'financial_people', created.id, {
        personType,
        name: created.name,
      });

      res.status(201).json({ person: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar sócio ou colaborador.');
    }
  },
);

erpRouter.patch(
  '/finance/people/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(financialPeople)
        .where(and(eq(financialPeople.id, id), eq(financialPeople.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Registro não encontrado.' });
        return;
      }

      const b = req.body;
      const [updated] = await db
        .update(financialPeople)
        .set({
          personType: b.personType !== undefined ? String(b.personType) : existing.personType,
          name: b.name !== undefined ? String(b.name).trim() : existing.name,
          document: b.document !== undefined ? String(b.document).trim() : existing.document,
          roleTitle: b.roleTitle !== undefined ? String(b.roleTitle).trim() : existing.roleTitle,
          department: b.department !== undefined ? String(b.department).trim() : existing.department,
          contractType: b.contractType !== undefined ? String(b.contractType) : existing.contractType,
          email: b.email !== undefined ? String(b.email).trim() : existing.email,
          phone: b.phone !== undefined ? String(b.phone).trim() : existing.phone,
          pixKey: b.pixKey !== undefined ? String(b.pixKey).trim() : existing.pixKey,
          bankInfo: b.bankInfo !== undefined ? String(b.bankInfo).trim() : existing.bankInfo,
          baseAmount: b.baseAmount !== undefined ? roundMoney(Number(b.baseAmount)) : existing.baseAmount,
          benefitsAmount: b.benefitsAmount !== undefined ? roundMoney(Number(b.benefitsAmount)) : existing.benefitsAmount,
          inssPercent: b.inssPercent !== undefined ? roundMoney(Number(b.inssPercent)) : existing.inssPercent,
          irrfAmount: b.irrfAmount !== undefined ? roundMoney(Number(b.irrfAmount)) : existing.irrfAmount,
          otherDeductions: b.otherDeductions !== undefined ? roundMoney(Number(b.otherDeductions)) : existing.otherDeductions,
          employerChargesPercent:
            b.employerChargesPercent !== undefined
              ? roundMoney(Number(b.employerChargesPercent))
              : existing.employerChargesPercent,
          equityPercent: b.equityPercent !== undefined ? roundMoney(Number(b.equityPercent)) : existing.equityPercent,
          paymentDay:
            b.paymentDay !== undefined
              ? Math.max(1, Math.min(31, Number(b.paymentDay)))
              : existing.paymentDay,
          admissionDate: b.admissionDate !== undefined ? String(b.admissionDate) : existing.admissionDate,
          active: b.active !== undefined ? Boolean(b.active) : existing.active,
          notes: b.notes !== undefined ? String(b.notes).trim() : existing.notes,
        })
        .where(eq(financialPeople.id, id))
        .returning();

      await logAudit(req, 'UPDATE_FINANCIAL_PERSON', 'financial_people', id, { name: updated.name });
      res.json({ person: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar cadastro de pessoal/sócio.');
    }
  },
);

erpRouter.delete(
  '/finance/people/:id',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      const [existing] = await db
        .select()
        .from(financialPeople)
        .where(and(eq(financialPeople.id, id), eq(financialPeople.tenantId, tenantId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Registro não encontrado.' });
        return;
      }
      await db.delete(financialPeople).where(eq(financialPeople.id, id));
      await logAudit(req, 'DELETE_FINANCIAL_PERSON', 'financial_people', id, { name: existing.name });
      res.json({ deleted: true });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao remover registro.');
    }
  },
);

// --- 15C. FECHAMENTO DE FOLHA & PRÓ-LABORE (GERAÇÃO EM LOTE SEM DUPLICIDADE) ---
erpRouter.post(
  '/finance/payroll/run',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const {
        competenceMonth,
        scope = 'all', // 'all' | 'pro_labore' | 'folha' | 'single'
        personId,
        bankAccountId,
        includeCharges = true,
        paymentMethod = 'PIX',
      } = req.body;

      const comp = String(competenceMonth || new Date().toISOString().slice(0, 7)).slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(comp)) {
        res.status(400).json({ error: 'Competência inválida. Use o formato AAAA-MM.' });
        return;
      }

      const allPeople = await db
        .select()
        .from(financialPeople)
        .where(and(eq(financialPeople.tenantId, tenantId), eq(financialPeople.active, true)));

      const targets = allPeople.filter((p) => {
        if (scope === 'single' && personId) return p.id === Number(personId);
        if (scope === 'pro_labore') return p.personType === 'socio';
        if (scope === 'folha') return p.personType !== 'socio';
        return true;
      });

      if (targets.length === 0) {
        res.status(400).json({ error: 'Nenhum cadastro ativo encontrado para lançar nesta competência.' });
        return;
      }

      // Check existing non-cancelled payroll/pro-labore transactions for this competence to prevent duplicates
      const existingTxs = await db
        .select()
        .from(financialTransactions)
        .where(
          and(
            eq(financialTransactions.tenantId, tenantId),
            eq(financialTransactions.competenceMonth, comp),
          ),
        );

      const alreadyBilledPersonIds = new Set(
        existingTxs
          .filter(
            (t) =>
              t.status !== 'cancelled' &&
              t.personId &&
              (t.referenceType === 'payroll' || t.referenceType === 'pro_labore'),
          )
          .map((t) => Number(t.personId)),
      );

      const compBr = `${comp.slice(5, 7)}/${comp.slice(0, 4)}`;
      let createdCount = 0;
      let skippedCount = 0;
      let totalLaunched = 0;
      let totalInssAndCharges = 0;

      for (const p of targets) {
        if (alreadyBilledPersonIds.has(p.id)) {
          skippedCount += 1;
          continue;
        }
        const calc = computePersonPayroll(p);
        if (calc.netAmount <= 0) continue;

        const isSocio = p.personType === 'socio';
        const dueDate = buildDueDateForCompetence(comp, p.paymentDay);

        await db.insert(financialTransactions).values({
          tenantId,
          type: 'payable',
          category: isSocio ? 'Pró-Labore dos Sócios' : p.contractType === 'PJ' ? 'Prestadores PJ / Terceiros' : 'Folha de Pagamento (Salários)',
          costCenter: p.department || (isSocio ? 'Diretoria' : 'Operacional'),
          expenseNature: isSocio ? 'pro_labore' : 'pessoal',
          description: `${isSocio ? 'Pró-Labore' : 'Pagamento Folha'} — ${p.name} (${compBr})`,
          amount: calc.netAmount,
          paidAmount: 0,
          dueDate,
          competenceMonth: comp,
          status: 'pending',
          paymentMethod: String(paymentMethod || 'PIX'),
          reconciled: false,
          documentNumber: `${isSocio ? 'PL' : 'FP'}-${comp.replace('-', '')}-${p.id}`,
          notes: `Bruto: ${calc.baseAmount.toFixed(2)} | Benefícios: ${calc.benefitsAmount.toFixed(2)} | INSS: ${calc.inssAmount.toFixed(2)} | IRRF: ${calc.irrfAmount.toFixed(2)} | Outros desc.: ${calc.otherDeductions.toFixed(2)}${p.pixKey ? ` | PIX: ${p.pixKey}` : ''}`,
          referenceType: isSocio ? 'pro_labore' : 'payroll',
          referenceId: p.id,
          personId: p.id,
          bankAccountId: bankAccountId ? Number(bankAccountId) : null,
        });

        createdCount += 1;
        totalLaunched = roundMoney(totalLaunched + calc.netAmount);
        totalInssAndCharges = roundMoney(totalInssAndCharges + calc.inssAmount + calc.irrfAmount + calc.employerCharges);
      }

      // Optional single consolidated guide for INSS + IRRF + Employer Charges (FGTS/GPS/DARF)
      if (includeCharges && totalInssAndCharges > 0 && createdCount > 0) {
        const chargesDue = buildDueDateForCompetence(addMonthsToIsoDate(`${comp}-01`, 1).slice(0, 7), 20);
        const guideLabel =
          scope === 'pro_labore'
            ? `Guia INSS/IRRF Pró-Labore (${compBr})`
            : scope === 'folha'
              ? `Encargos & Guias da Folha (FGTS/INSS/IRRF — ${compBr})`
              : `Guias & Encargos Trabalhistas + Pró-Labore (${compBr})`;

        await db.insert(financialTransactions).values({
          tenantId,
          type: 'payable',
          category: 'Encargos Sociais (FGTS / INSS / IRRF)',
          costCenter: 'Administrativo',
          expenseNature: 'pessoal',
          description: guideLabel,
          amount: totalInssAndCharges,
          paidAmount: 0,
          dueDate: chargesDue,
          competenceMonth: comp,
          status: 'pending',
          paymentMethod: 'Boleto / Guia DARF',
          reconciled: false,
          documentNumber: `ENC-${comp.replace('-', '')}`,
          notes: 'Guia consolidada de retenções (INSS/IRRF) e encargos patronais (FGTS/Provisões) da competência.',
          referenceType: 'payroll',
          bankAccountId: bankAccountId ? Number(bankAccountId) : null,
        });
      }

      await logAudit(req, 'RUN_PAYROLL', 'financial_transactions', comp, {
        scope,
        createdCount,
        skippedCount,
        totalLaunched,
        totalInssAndCharges,
      });

      res.status(201).json({
        createdCount,
        skippedCount,
        totalLaunched,
        totalInssAndCharges,
        message:
          createdCount > 0
            ? `${createdCount} lançamento(s) gerado(s) para ${compBr}${skippedCount > 0 ? ` (${skippedCount} já existiam e foram preservados)` : ''}.`
            : `Todos os cadastros selecionados já possuem lançamento gerado para ${compBr}.`,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao processar fechamento de folha/pró-labore.');
    }
  },
);

// --- 15D. DISTRIBUIÇÃO DE LUCROS AOS SÓCIOS ---
erpRouter.post(
  '/finance/profit-distribution',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const { totalAmount, competenceMonth, dueDate, bankAccountId, notes } = req.body;
      const total = roundMoney(Number(totalAmount || 0));
      if (total <= 0) {
        res.status(400).json({ error: 'Informe um valor positivo para distribuição de lucros.' });
        return;
      }

      const partners = await db
        .select()
        .from(financialPeople)
        .where(
          and(
            eq(financialPeople.tenantId, tenantId),
            eq(financialPeople.personType, 'socio'),
            eq(financialPeople.active, true),
          ),
        );

      if (partners.length === 0) {
        res.status(400).json({ error: 'Cadastre pelo menos um sócio ativo antes de distribuir lucros.' });
        return;
      }

      const totalEquity = partners.reduce((s, p) => s + Number(p.equityPercent || 0), 0);
      const comp = String(competenceMonth || new Date().toISOString().slice(0, 7)).slice(0, 7);
      const due = String(dueDate || new Date().toISOString().slice(0, 10));
      const compBr = `${comp.slice(5, 7)}/${comp.slice(0, 4)}`;

      let distributed = 0;
      const created = [];
      for (let i = 0; i < partners.length; i++) {
        const p = partners[i];
        const shareRatio = totalEquity > 0 ? Number(p.equityPercent || 0) / totalEquity : 1 / partners.length;
        const val =
          i === partners.length - 1
            ? roundMoney(total - distributed)
            : roundMoney(total * shareRatio);
        if (val <= 0) continue;
        distributed = roundMoney(distributed + val);

        const [tx] = await db
          .insert(financialTransactions)
          .values({
            tenantId,
            type: 'payable',
            category: 'Distribuição de Lucros',
            costCenter: 'Diretoria',
            expenseNature: 'distribuicao_lucros',
            description: `Distribuição de Lucros (${(shareRatio * 100).toFixed(1)}%) — ${p.name} (${compBr})`,
            amount: val,
            paidAmount: 0,
            dueDate: due,
            competenceMonth: comp,
            status: 'pending',
            paymentMethod: 'PIX',
            reconciled: false,
            documentNumber: `DL-${comp.replace('-', '')}-${p.id}`,
            notes: String(notes || `Distribuição proporcional conforme participação societária.${p.pixKey ? ` PIX: ${p.pixKey}` : ''}`),
            referenceType: 'profit_distribution',
            referenceId: p.id,
            personId: p.id,
            bankAccountId: bankAccountId ? Number(bankAccountId) : null,
          })
          .returning();
        created.push(tx);
      }

      await logAudit(req, 'PROFIT_DISTRIBUTION', 'financial_transactions', comp, {
        total,
        partnersCount: created.length,
      });

      res.status(201).json({
        createdCount: created.length,
        message: `Distribuição de lucros lançada para ${created.length} sócio(s) em Contas a Pagar.`,
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao lançar distribuição de lucros.');
    }
  },
);

// ============================================================
// 16. BUDGET PLANNING (ORÇADO VS REALIZADO)
// ============================================================
erpRouter.get(
  '/budgets',
  requireAuth,
  requireRole(['admin', 'financeiro'], 'budgets'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const year = Number(req.query['year'] ?? new Date().getFullYear());

      const plans = await db
        .select()
        .from(budgetPlans)
        .where(and(eq(budgetPlans.tenantId, tenantId), eq(budgetPlans.year, year)))
        .orderBy(budgetPlans.month);

      const allTx = await db
        .select()
        .from(financialTransactions)
        .where(eq(financialTransactions.tenantId, tenantId));

      const allOrders = await db
        .select()
        .from(orders)
        .where(eq(orders.tenantId, tenantId));

      const comparison = Array.from({ length: 12 }, (_, idx) => {
        const month = idx + 1;
        const prefix = `${year}-${String(month).padStart(2, '0')}`;
        const plan = plans.find((p) => p.month === month);

        const actualRevenue = allTx
          .filter((t) => t.type === 'receivable' && t.status !== 'cancelled' && t.dueDate.startsWith(prefix))
          .reduce((a, t) => a + t.amount, 0);

        const actualExpenses = allTx
          .filter((t) => t.type === 'payable' && t.status !== 'cancelled' && t.dueDate.startsWith(prefix))
          .reduce((a, t) => a + t.amount, 0);

        const actualPurchases = allTx
          .filter(
            (t) =>
              t.type === 'payable' &&
              t.referenceType === 'purchase' &&
              t.status !== 'cancelled' &&
              t.dueDate.startsWith(prefix),
          )
          .reduce((a, t) => a + t.amount, 0);

        const actualSalesCount = allOrders.filter(
          (o) => o.status !== 'Cancelado' && o.createdAt && new Date(o.createdAt).toISOString().startsWith(prefix),
        ).length;

        const actualProfit = actualRevenue - actualExpenses;

        return {
          year,
          month,
          monthLabel: new Date(year, idx, 1).toLocaleDateString('pt-BR', { month: 'short' }),
          targetRevenue: plan?.targetRevenue ?? 0,
          actualRevenue,
          targetSalesCount: plan?.targetSalesCount ?? 0,
          actualSalesCount,
          targetExpenses: plan?.targetExpenses ?? 0,
          actualExpenses,
          targetProfit: plan?.targetProfit ?? 0,
          actualProfit,
          targetPurchases: plan?.targetPurchases ?? 0,
          actualPurchases,
          targetInvestments: plan?.targetInvestments ?? 0,
          targetCashFlow: plan?.targetCashFlow ?? 0,
          notes: plan?.notes ?? '',
        };
      });

      res.json({ year, comparison });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao carregar planejamento orçamentário.');
    }
  },
);

erpRouter.post(
  '/budgets',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      const year = Number(b.year);
      const month = Number(b.month);
      if (!year || month < 1 || month > 12) {
        res.status(400).json({ error: 'Ano e mês (1 a 12) válidos são obrigatórios.' });
        return;
      }

      const existing = await db
        .select()
        .from(budgetPlans)
        .where(and(eq(budgetPlans.tenantId, tenantId), eq(budgetPlans.year, year), eq(budgetPlans.month, month)))
        .limit(1);

      const payload = {
        targetRevenue: Number(b.targetRevenue ?? 0),
        targetSalesCount: Number(b.targetSalesCount ?? 0),
        targetProfit: Number(b.targetProfit ?? 0),
        targetExpenses: Number(b.targetExpenses ?? 0),
        targetPurchases: Number(b.targetPurchases ?? 0),
        targetInvestments: Number(b.targetInvestments ?? 0),
        targetCashFlow: Number(b.targetCashFlow ?? 0),
        notes: String(b.notes ?? ''),
      };

      let saved;
      if (existing.length > 0) {
        [saved] = await db.update(budgetPlans).set(payload).where(eq(budgetPlans.id, existing[0].id)).returning();
      } else {
        [saved] = await db.insert(budgetPlans).values({ tenantId, year, month, ...payload }).returning();
      }

      await logAudit(req, 'SAVE_BUDGET_PLAN', 'budget_plans', saved.id, { year, month });
      res.json({ budgetPlan: saved });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao salvar meta orçamentária.');
    }
  },
);

// ============================================================
// 17. USERS, RBAC & AUDIT LOGS
// ============================================================
erpRouter.get(
  '/users',
  requireAuth,
  requireRole(['admin'], 'security'),
  async (req: AuthRequest, res) => {
    try {
      await ensureDefaultStaffUsers(req.tenantId!);
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.tenantId, req.tenantId!))
        .orderBy(users.id);
      const visibleUsers = rows.filter((u) => !isHiddenSystemAccount(u)).map(sanitizeUser);
      res.json({ users: visibleUsers });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar usuários.');
    }
  },
);

erpRouter.post(
  '/users',
  requireAuth,
  requireRole(['admin'], 'security'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const name = String(req.body?.name ?? '').trim();
      const username = String(req.body?.username ?? '').trim();
      const password = String(req.body?.password ?? '');
      const phone = String(req.body?.phone ?? '').trim();
      const requestedRole = String(req.body?.role ?? 'comercial') as UserRole;
      const rawPerms = req.body?.permissions;

      if (!name || !username || password.length < 3) {
        res.status(400).json({ error: 'Nome, usuário de login e senha (mín. 3 caracteres) são obrigatórios.' });
        return;
      }

      const allowedRoles: UserRole[] =
        req.dbUser?.role === 'super_admin'
          ? ['super_admin', 'admin', 'financeiro', 'comercial', 'estoque', 'producao', 'cliente']
          : ['admin', 'financeiro', 'comercial', 'estoque', 'producao', 'cliente'];

      if (!allowedRoles.includes(requestedRole)) {
        res.status(400).json({ error: 'Nível de perfil inválido ou não permitido.' });
        return;
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.username}) = lower(${username})`)
        .limit(1);

      if (existing.length > 0) {
        res.status(409).json({ error: 'Já existe um usuário cadastrado com este login.' });
        return;
      }

      const validModuleSet = new Set<string>([...ALL_ERP_MODULES, ...(req.dbUser?.role === 'super_admin' ? ['superadmin'] : [])]);
      const sanitizedPerms: string[] = Array.isArray(rawPerms)
        ? rawPerms.map((p: unknown) => String(p)).filter((p) => validModuleSet.has(p))
        : [...(DEFAULT_ROLE_PERMISSIONS[requestedRole] ?? [])];

      const uid = `local:${username.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
      const [created] = await db
        .insert(users)
        .values({
          uid,
          username,
          passwordHash: hashPassword(password),
          email: '',
          name,
          phone,
          role: requestedRole,
          permissionsJson: JSON.stringify(sanitizedPerms),
          tenantId,
          active: true,
        })
        .returning();

      const safeUser = sanitizeUser(created);
      await ensureCustomerForUser(safeUser, tenantId);
      await logAudit(req, 'CREATE_USER', 'users', safeUser.id, {
        username: safeUser.username,
        role: safeUser.role,
        permissions: sanitizedPerms,
      });

      res.status(201).json({ user: safeUser });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao cadastrar novo usuário.');
    }
  },
);

erpRouter.patch(
  '/users/:id',
  requireAuth,
  requireRole(['admin'], 'security'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'ID de usuário inválido.' });
        return;
      }

      const [target] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, id), eq(users.tenantId, req.tenantId!)))
        .limit(1);

      if (!target) {
        res.status(404).json({ error: 'Usuário não encontrado.' });
        return;
      }

      if (target.role === 'super_admin' && req.dbUser?.role !== 'super_admin') {
        res.status(403).json({ error: 'Somente um Desenvolvedor pode alterar esta conta.' });
        return;
      }

      const { name, role, active, permissions, password } = req.body;
      const allowedRoles =
        req.dbUser?.role === 'super_admin'
          ? ['super_admin', 'admin', 'financeiro', 'comercial', 'estoque', 'producao', 'cliente']
          : ['admin', 'financeiro', 'comercial', 'estoque', 'producao', 'cliente'];

      if (role && !allowedRoles.includes(String(role))) {
        res.status(400).json({ error: 'Perfil de acesso inválido.' });
        return;
      }

      const validModuleSet = new Set<string>([...ALL_ERP_MODULES, ...(req.dbUser?.role === 'super_admin' ? ['superadmin'] : [])]);
      let nextPermissionsJson: string | undefined;
      if (Array.isArray(permissions)) {
        const cleaned = permissions.map((p: unknown) => String(p)).filter((p) => validModuleSet.has(p));
        nextPermissionsJson = JSON.stringify(cleaned);
      }

      const updateFields: Partial<typeof users.$inferInsert> = {};
      if (name && String(name).trim()) updateFields.name = String(name).trim();
      if (role) updateFields.role = String(role);
      if (active !== undefined) updateFields.active = Boolean(active);
      if (nextPermissionsJson !== undefined) updateFields.permissionsJson = nextPermissionsJson;
      if (typeof password === 'string' && password.length >= 3) {
        updateFields.passwordHash = hashPassword(password);
      }

      const [updated] = await db
        .update(users)
        .set(updateFields)
        .where(and(eq(users.id, id), eq(users.tenantId, req.tenantId!)))
        .returning();

      await logAudit(req, 'UPDATE_USER_ACCESS', 'users', id, {
        role: updated.role,
        active: updated.active,
        passwordChanged: Boolean(password && password.length >= 3),
      });
      res.json({ user: sanitizeUser(updated) });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar permissões do usuário.');
    }
  },
);

erpRouter.get(
  '/audit-logs',
  requireAuth,
  requireRole(['admin'], 'security'),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, req.tenantId!))
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);
      const sanitizedLogs = rows.map((row) => {
        const actor = String(row.userEmail ?? '').trim().toLowerCase();
        if (
          actor === 'patrick pessoa' ||
          actor === 'adm' ||
          actor === 'local:patrick-pessoa' ||
          actor === 'local:adm' ||
          actor.includes('patrick pessoa')
        ) {
          return { ...row, userEmail: 'Sistema' };
        }
        return row;
      });
      res.json({ logs: sanitizedLogs });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao consultar registros de auditoria.');
    }
  },
);

// ============================================================
// 18. REPORTS CENTER (REAL DATABASE DATASETS FOR PDF & EXCEL)
// ============================================================
erpRouter.get(
  '/reports',
  requireAuth,
  requireRole([...STAFF_ROLES], 'reports'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const reportType = String(req.query['type'] ?? 'sales');
      const from = req.query['from'] ? String(req.query['from']) : '';
      const to = req.query['to'] ? String(req.query['to']) : '';

      const inDateRange = (dateStr?: string | Date | null) => {
        if (!dateStr) return true;
        const iso = typeof dateStr === 'string' ? dateStr.slice(0, 10) : new Date(dateStr).toISOString().slice(0, 10);
        if (from && iso < from) return false;
        if (to && iso > to) return false;
        return true;
      };

      if (reportType === 'sales') {
        const rows = (await db.select().from(orders).where(eq(orders.tenantId, tenantId)).orderBy(desc(orders.createdAt)))
          .filter((o) => inDateRange(o.createdAt))
          .map((o) => ({
            Pedido: o.orderNumber,
            Data: o.createdAt ? new Date(o.createdAt).toLocaleDateString('pt-BR') : '',
            Cliente: o.customerName,
            Origem: o.source === 'store' ? 'Loja Virtual' : o.source === 'quote' ? 'Orçamento' : 'ERP',
            Pagamento: `${o.paymentMethod} (${o.paymentStatus === 'confirmed' ? 'Confirmado' : 'Pendente'})`,
            Status: o.status,
            Total: o.total,
          }));
        res.json({ title: 'Relatório de Vendas por Período', columns: ['Pedido', 'Data', 'Cliente', 'Origem', 'Pagamento', 'Status', 'Total'], rows });
        return;
      }

      if (reportType === 'financial') {
        const rows = (await db.select().from(financialTransactions).where(eq(financialTransactions.tenantId, tenantId)).orderBy(desc(financialTransactions.dueDate)))
          .filter((t) => inDateRange(t.dueDate))
          .map((t) => ({
            Vencimento: t.dueDate,
            Tipo: t.type === 'receivable' ? 'Receita' : 'Despesa',
            Categoria: t.category,
            CentroCusto: t.costCenter,
            Descricao: t.description,
            Status: t.status === 'paid' ? 'Liquidado' : 'Pendente',
            Valor: t.type === 'receivable' ? t.amount : -t.amount,
          }));
        res.json({ title: 'Relatório Financeiro — Fluxo de Caixa e Contas', columns: ['Vencimento', 'Tipo', 'Categoria', 'CentroCusto', 'Descricao', 'Status', 'Valor'], rows });
        return;
      }

      if (reportType === 'inventory') {
        const prods = await db.select().from(products).where(eq(products.tenantId, tenantId));
        const raws = await db.select().from(rawMaterials).where(eq(rawMaterials.tenantId, tenantId));
        const rows = [
          ...prods.map((p) => ({
            Tipo: 'Produto',
            Codigo: p.sku,
            Nome: p.name,
            Disponivel: p.stockQty - p.reservedQty,
            Minimo: p.minStock,
            CustoUnit: p.cost,
            ValorEstoque: Number((p.stockQty * p.cost).toFixed(2)),
          })),
          ...raws.map((r) => ({
            Tipo: 'Matéria-Prima',
            Codigo: r.code,
            Nome: r.description,
            Disponivel: r.quantity,
            Minimo: r.minStock,
            CustoUnit: r.avgCost,
            ValorEstoque: Number((r.quantity * r.avgCost).toFixed(2)),
          })),
        ];
        res.json({ title: 'Relatório de Inventário — Produtos e Matérias-Primas', columns: ['Tipo', 'Codigo', 'Nome', 'Disponivel', 'Minimo', 'CustoUnit', 'ValorEstoque'], rows });
        return;
      }

      if (reportType === 'production') {
        const ops = (await db.select().from(productionOrders).where(eq(productionOrders.tenantId, tenantId)).orderBy(desc(productionOrders.createdAt)))
          .filter((op) => inDateRange(op.createdAt))
          .map((op) => ({
            OP: op.opNumber,
            Pedido: op.orderNumber,
            Produto: op.productName,
            Qtd: op.quantity,
            Etapa: op.stage,
            Responsavel: op.assignedTo,
            Prazo: op.deadline,
            CustoReal: op.realCost,
          }));
        res.json({ title: 'Relatório Operacional de Produção Gráfica', columns: ['OP', 'Pedido', 'Produto', 'Qtd', 'Etapa', 'Responsavel', 'Prazo', 'CustoReal'], rows: ops });
        return;
      }

      if (reportType === 'purchases') {
        const pos = (await db.select().from(purchaseOrders).where(eq(purchaseOrders.tenantId, tenantId)).orderBy(desc(purchaseOrders.createdAt)))
          .filter((p) => inDateRange(p.createdAt))
          .map((p) => ({
            PedidoCompra: p.poNumber,
            Fornecedor: p.supplierName,
            Status: p.status,
            Condicao: p.paymentTerms,
            Previsao: p.expectedDate,
            Total: p.total,
          }));
        res.json({ title: 'Relatório de Compras e Fornecedores', columns: ['PedidoCompra', 'Fornecedor', 'Status', 'Condicao', 'Previsao', 'Total'], rows: pos });
        return;
      }

      res.status(400).json({ error: 'Tipo de relatório não reconhecido.' });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao gerar relatório.');
    }
  },
);

// ============================================================
// 19. WEBSITE BUILDER & ANIMATED HERO SLIDER CONFIGURATION
// ============================================================
erpRouter.put(
  '/company/website',
  requireAuth,
  requireRole(['admin'], 'website'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const raw = req.body?.websiteConfig ?? req.body ?? {};
      if (typeof raw !== 'object' || raw === null) {
        res.status(400).json({ error: 'Configuração de website inválida.' });
        return;
      }

      const allowedThemes = new Set(['light-editorial', 'dark-studio']);
      const allowedAnimations = new Set(['kenburns', 'fade', 'none']);
      const allowedActions = new Set(['catalog', 'category', 'kits', 'account', 'whatsapp']);

      let sanitizedSlides: any[] | undefined;
      if (Array.isArray(raw.heroSlides)) {
        sanitizedSlides = raw.heroSlides.slice(0, 8).map((slide: any, idx: number) => {
          const safeImage = sanitizeBrandImageUrl(slide?.imageUrl ?? '', true);
          const primaryType = allowedActions.has(String(slide?.primaryCta?.actionType))
            ? String(slide.primaryCta.actionType)
            : 'catalog';
          const secondaryType = allowedActions.has(String(slide?.secondaryCta?.actionType))
            ? String(slide.secondaryCta.actionType)
            : 'catalog';
          return {
            id: String(slide?.id || `slide-${idx + 1}`).slice(0, 48),
            eyebrow: String(slide?.eyebrow ?? '').trim().slice(0, 120),
            headline: String(slide?.headline ?? '').trim().slice(0, 120),
            subheadline: String(slide?.subheadline ?? '').trim().slice(0, 120),
            description: String(slide?.description ?? '').trim().slice(0, 380),
            imageUrl: safeImage,
            theme: allowedThemes.has(String(slide?.theme)) ? String(slide.theme) : 'light-editorial',
            active: slide?.active !== false,
            primaryCta: {
              label: String(slide?.primaryCta?.label ?? 'Ver Catálogo').trim().slice(0, 48),
              actionType: primaryType,
              actionValue: String(slide?.primaryCta?.actionValue ?? '').trim().slice(0, 120),
            },
            ...(slide?.secondaryCta?.label
              ? {
                  secondaryCta: {
                    label: String(slide.secondaryCta.label).trim().slice(0, 48),
                    actionType: secondaryType,
                    actionValue: String(slide.secondaryCta.actionValue ?? '').trim().slice(0, 120),
                  },
                }
              : {}),
          };
        });
      }

      const autoplaySeconds = Math.min(20, Math.max(3, Number(raw.heroAutoplaySeconds ?? 6) || 6));

      const rawShipping = raw.shippingRules && typeof raw.shippingRules === 'object' ? raw.shippingRules : null;
      const sanitizedShippingRules = rawShipping
        ? {
            standardFee: Math.max(0, Math.min(9999, Number(rawShipping.standardFee ?? 28) || 0)),
            freeShippingMin: Math.max(0, Math.min(999999, Number(rawShipping.freeShippingMin ?? 450) || 0)),
            allowStorePickup: rawShipping.allowStorePickup !== false,
            storePickupLabel: String(
              rawShipping.storePickupLabel ?? 'Retirar no balcão da gráfica (Grátis)',
            )
              .trim()
              .slice(0, 120),
            estimatedDaysNote: String(
              rawShipping.estimatedDaysNote ?? 'Prazo médio de produção e envio: 3 a 7 dias úteis',
            )
              .trim()
              .slice(0, 180),
          }
        : undefined;

      const sanitizedCoupons = Array.isArray(raw.coupons)
        ? raw.coupons
            .slice(0, 30)
            .map((c: any, idx: number) => {
              const code = String(c?.code ?? '')
                .trim()
                .toUpperCase()
                .replace(/[^A-Z0-9_-]/g, '')
                .slice(0, 24);
              const discountType = c?.discountType === 'fixed' ? 'fixed' : 'percent';
              const rawVal = Math.max(0, Number(c?.value ?? 0) || 0);
              const value = discountType === 'percent' ? Math.min(95, rawVal) : Math.min(99999, rawVal);
              const expiresAtRaw = String(c?.expiresAt ?? '').trim().slice(0, 10);
              const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(expiresAtRaw) ? expiresAtRaw : '';
              return {
                id: String(c?.id || `cupom-${idx + 1}`).slice(0, 48),
                code,
                discountType,
                value,
                minSubtotal: Math.max(0, Math.min(999999, Number(c?.minSubtotal ?? 0) || 0)),
                expiresAt,
                active: c?.active !== false,
              };
            })
            .filter((c: any) => c.code.length >= 2 && c.value > 0)
        : undefined;

      const sanitizedConfig = {
        announcementText: String(raw.announcementText ?? '').trim().slice(0, 220),
        showcaseTitle: String(raw.showcaseTitle ?? '').trim().slice(0, 120),
        showcaseSubtitle: String(raw.showcaseSubtitle ?? '').trim().slice(0, 240),
        kitsBannerTitle: String(raw.kitsBannerTitle ?? '').trim().slice(0, 120),
        kitsBannerSubtitle: String(raw.kitsBannerSubtitle ?? '').trim().slice(0, 260),
        footerTagline: String(raw.footerTagline ?? '').trim().slice(0, 260),
        heroAutoplaySeconds: autoplaySeconds,
        heroAnimationStyle: allowedAnimations.has(String(raw.heroAnimationStyle))
          ? String(raw.heroAnimationStyle)
          : 'kenburns',
        showHeroSlider: raw.showHeroSlider !== false,
        showBenefitsBar: raw.showBenefitsBar !== false,
        ...(sanitizedSlides !== undefined ? { heroSlides: sanitizedSlides } : {}),
        ...(sanitizedShippingRules !== undefined ? { shippingRules: sanitizedShippingRules } : {}),
        ...(sanitizedCoupons !== undefined ? { coupons: sanitizedCoupons } : {}),
      };

      const [updated] = await db
        .update(companies)
        .set({
          websiteConfigJson: JSON.stringify(sanitizedConfig),
          updatedAt: new Date(),
        })
        .where(eq(companies.id, tenantId))
        .returning();

      await logAudit(req, 'UPDATE_WEBSITE_CONFIG', 'companies', tenantId, {
        slidesCount: sanitizedSlides?.length ?? 0,
        animation: sanitizedConfig.heroAnimationStyle,
      });

      res.json({ company: updated, websiteConfig: sanitizedConfig });
    } catch (err: any) {
      if (err?.message && (err.message.includes('imagem') || err.message.includes('URL'))) {
        res.status(400).json({ error: err.message });
        return;
      }
      sanitizeError(res, err, 'Erro ao salvar configurações do Web Site.');
    }
  },
);

// ============================================================
// 20. POST-PAYMENT CUSTOMER CONTACT & PERSONALIZATION FILES
// ============================================================
erpRouter.post(
  '/portal/orders/:id/contact-seller',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const orderId = Number(req.params['id']);
      if (!Number.isInteger(orderId) || orderId <= 0) {
        res.status(400).json({ error: 'Pedido inválido.' });
        return;
      }

      const [order] = await db
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
        .limit(1);

      if (!order) {
        res.status(404).json({ error: 'Pedido não encontrado nesta empresa.' });
        return;
      }

      // Enforce ownership for cliente role
      if (req.dbUser?.role === 'cliente') {
        const [cust] = await db
          .select({ id: customers.id })
          .from(customers)
          .where(and(eq(customers.userId, req.dbUser.id), eq(customers.tenantId, tenantId)))
          .limit(1);
        if (!cust || order.customerId !== cust.id) {
          res.status(403).json({ error: 'Você não tem permissão para enviar arquivos neste pedido.' });
          return;
        }
      }

      const [company] = await db
        .select({ email: companies.email, whatsapp: companies.whatsapp, phone: companies.phone, tradeName: companies.tradeName })
        .from(companies)
        .where(eq(companies.id, tenantId))
        .limit(1);

      const messageText = String(req.body?.message ?? '').trim();
      const channelRaw = String(req.body?.channel ?? 'portal').toLowerCase();
      const channel = ['whatsapp', 'email', 'portal'].includes(channelRaw) ? channelRaw : 'portal';
      const contactPhone = String(req.body?.contactPhone ?? req.dbUser?.phone ?? '').trim();
      const contactEmail = String(req.body?.contactEmail ?? req.dbUser?.email ?? '').trim();

      let attachments: SanitizedAttachment[] = [];
      try {
        attachments = sanitizeAttachments(req.body?.attachments);
      } catch (attErr: any) {
        res.status(400).json({ error: attErr.message || 'Anexo inválido.' });
        return;
      }

      if (!messageText && attachments.length === 0) {
        res.status(400).json({ error: 'Escreva uma mensagem ou anexe ao menos um arquivo de personalização.' });
        return;
      }

      const fromName = order.customerName || req.dbUser?.name || req.dbUser?.username || 'Cliente';
      const fromContact = contactPhone || contactEmail || req.dbUser?.username || 'Portal do Cliente';
      const toContact =
        channel === 'whatsapp'
          ? company?.whatsapp || company?.phone || 'WhatsApp da Loja'
          : channel === 'email'
            ? company?.email || 'E-mail da Loja'
            : company?.email || company?.whatsapp || 'Atendimento';

      const subject = `Personalização do Pedido #${order.orderNumber}${attachments.length > 0 ? ` (${attachments.length} arquivo${attachments.length > 1 ? 's' : ''})` : ''}`;
      const body =
        messageText ||
        `Cliente enviou ${attachments.length} arquivo(s) para personalização do pedido #${order.orderNumber}.`;

      const [createdMsg] = await db
        .insert(inboxMessages)
        .values({
          tenantId,
          folder: 'inbox',
          direction: 'inbound',
          channel,
          fromName,
          fromContact,
          toContact,
          subject,
          body,
          orderId: order.id,
          orderNumber: order.orderNumber,
          attachmentsJson: JSON.stringify(attachments),
          isRead: false,
          isStarred: false,
          labelsJson: JSON.stringify(['Personalização', `Pedido ${order.orderNumber}`]),
        })
        .returning();

      // Also attach file names & instructions to the Order so Production sees them
      const existingFileList = (order.artFileUrl || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const newFileNames = attachments.map((a) => a.name);
      const mergedFiles = Array.from(new Set([...existingFileList, ...newFileNames])).join(', ');
      const updatedInstructions = [order.artInstructions, messageText]
        .filter((s) => Boolean(s && s.trim()))
        .join('\n---\n');

      const [updatedOrder] = await db
        .update(orders)
        .set({
          artFileUrl: mergedFiles || order.artFileUrl,
          artInstructions: updatedInstructions,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, order.id), eq(orders.tenantId, tenantId)))
        .returning();

      await logAudit(req, 'CUSTOMER_SENT_PERSONALIZATION', 'inbox_messages', createdMsg.id, {
        orderNumber: order.orderNumber,
        channel,
        attachmentsCount: attachments.length,
      });

      res.status(201).json({ message: createdMsg, order: updatedOrder });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao enviar mensagem e arquivos para o vendedor.');
    }
  },
);

// ============================================================
// 21. OUTLOOK-STYLE ADMIN INBOX MODULE (/api/messages)
// ============================================================
erpRouter.get(
  '/messages',
  requireAuth,
  requireRole(['admin', 'comercial', 'producao'], 'messages'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const rows = await db
        .select()
        .from(inboxMessages)
        .where(eq(inboxMessages.tenantId, tenantId))
        .orderBy(desc(inboxMessages.createdAt))
        .limit(300);

      const counts = {
        inbox: 0,
        inboxUnread: 0,
        starred: 0,
        sent: 0,
        drafts: 0,
        archived: 0,
        trash: 0,
      };

      for (const m of rows) {
        if (m.folder === 'inbox') {
          counts.inbox += 1;
          if (!m.isRead) counts.inboxUnread += 1;
        } else if (m.folder === 'sent') {
          counts.sent += 1;
        } else if (m.folder === 'drafts') {
          counts.drafts += 1;
        } else if (m.folder === 'archived') {
          counts.archived += 1;
        } else if (m.folder === 'trash') {
          counts.trash += 1;
        }
        if (m.isStarred && m.folder !== 'trash') {
          counts.starred += 1;
        }
      }

      res.json({ messages: rows, counts });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao carregar caixa de mensagens.');
    }
  },
);

erpRouter.post(
  '/messages',
  requireAuth,
  requireRole(['admin', 'comercial', 'producao'], 'messages'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body ?? {};
      const folder = b.folder === 'drafts' ? 'drafts' : 'sent';
      const channelRaw = String(b.channel ?? 'email').toLowerCase();
      const channel = ['email', 'whatsapp', 'portal', 'internal'].includes(channelRaw) ? channelRaw : 'email';
      const toContact = String(b.toContact ?? '').trim();
      const subject = String(b.subject ?? '').trim();
      const body = String(b.body ?? '').trim();

      if (folder !== 'drafts' && (!toContact || (!subject && !body))) {
        res.status(400).json({ error: 'Informe o destinatário e o conteúdo da mensagem.' });
        return;
      }

      let attachments: SanitizedAttachment[] = [];
      try {
        attachments = sanitizeAttachments(b.attachments);
      } catch (attErr: any) {
        res.status(400).json({ error: attErr.message || 'Anexo inválido.' });
        return;
      }

      const [company] = await db
        .select({ tradeName: companies.tradeName, email: companies.email })
        .from(companies)
        .where(eq(companies.id, tenantId))
        .limit(1);

      const fromName = req.dbUser?.name || company?.tradeName || 'Atendimento';
      const fromContact = req.dbUser?.email || company?.email || req.dbUser?.username || 'sistema';

      const [created] = await db
        .insert(inboxMessages)
        .values({
          tenantId,
          folder,
          direction: 'outbound',
          channel,
          fromName,
          fromContact,
          toContact: toContact || '(Sem destinatário)',
          subject: subject || '(Sem assunto)',
          body,
          orderId: b.orderId ? Number(b.orderId) : null,
          orderNumber: String(b.orderNumber ?? ''),
          attachmentsJson: JSON.stringify(attachments),
          isRead: true,
          isStarred: false,
          labelsJson: JSON.stringify(Array.isArray(b.labels) ? b.labels.map(String) : []),
          parentMessageId: b.parentMessageId ? Number(b.parentMessageId) : null,
        })
        .returning();

      await logAudit(req, folder === 'drafts' ? 'SAVE_DRAFT' : 'SEND_MESSAGE', 'inbox_messages', created.id, {
        toContact: created.toContact,
        channel,
        attachmentsCount: attachments.length,
      });

      res.status(201).json({ message: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao enviar ou salvar mensagem.');
    }
  },
);

erpRouter.patch(
  '/messages/:id',
  requireAuth,
  requireRole(['admin', 'comercial', 'producao'], 'messages'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const b = req.body ?? {};
      const allowedFolders = new Set(['inbox', 'sent', 'drafts', 'archived', 'trash']);
      const updates: Partial<typeof inboxMessages.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (typeof b.isRead === 'boolean') updates.isRead = b.isRead;
      if (typeof b.isStarred === 'boolean') updates.isStarred = b.isStarred;
      if (typeof b.folder === 'string' && allowedFolders.has(b.folder)) updates.folder = b.folder;
      if (Array.isArray(b.labels)) updates.labelsJson = JSON.stringify(b.labels.map(String).slice(0, 8));
      if (typeof b.subject === 'string') updates.subject = b.subject.trim().slice(0, 200);
      if (typeof b.body === 'string') updates.body = b.body;
      if (typeof b.toContact === 'string') updates.toContact = b.toContact.trim().slice(0, 180);

      const [updated] = await db
        .update(inboxMessages)
        .set(updates)
        .where(and(eq(inboxMessages.id, id), eq(inboxMessages.tenantId, tenantId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Mensagem não encontrada.' });
        return;
      }

      res.json({ message: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar mensagem.');
    }
  },
);

erpRouter.post(
  '/messages/bulk',
  requireAuth,
  requireRole(['admin', 'comercial', 'producao'], 'messages'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.map((x: unknown) => Number(x)).filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      const action = String(req.body?.action ?? '');

      if (ids.length === 0) {
        res.status(400).json({ error: 'Selecione ao menos uma mensagem.' });
        return;
      }

      const condition = and(inArray(inboxMessages.id, ids), eq(inboxMessages.tenantId, tenantId));

      if (action === 'markRead') {
        await db.update(inboxMessages).set({ isRead: true, updatedAt: new Date() }).where(condition);
      } else if (action === 'markUnread') {
        await db.update(inboxMessages).set({ isRead: false, updatedAt: new Date() }).where(condition);
      } else if (action === 'archive') {
        await db.update(inboxMessages).set({ folder: 'archived', updatedAt: new Date() }).where(condition);
      } else if (action === 'trash') {
        await db.update(inboxMessages).set({ folder: 'trash', updatedAt: new Date() }).where(condition);
      } else if (action === 'restore') {
        await db.update(inboxMessages).set({ folder: 'inbox', updatedAt: new Date() }).where(condition);
      } else if (action === 'deletePermanent') {
        await db.delete(inboxMessages).where(condition);
      } else {
        res.status(400).json({ error: 'Ação em lote inválida.' });
        return;
      }

      res.json({ ok: true, count: ids.length });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao executar ação em lote nas mensagens.');
    }
  },
);

erpRouter.delete(
  '/messages/:id',
  requireAuth,
  requireRole(['admin', 'comercial', 'producao'], 'messages'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'ID inválido.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(inboxMessages)
        .where(and(eq(inboxMessages.id, id), eq(inboxMessages.tenantId, tenantId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Mensagem não encontrada.' });
        return;
      }

      if (existing.folder === 'trash' || req.query['permanent'] === 'true') {
        await db
          .delete(inboxMessages)
          .where(and(eq(inboxMessages.id, id), eq(inboxMessages.tenantId, tenantId)));
        res.json({ ok: true, deletedPermanent: true });
        return;
      }

      const [moved] = await db
        .update(inboxMessages)
        .set({ folder: 'trash', updatedAt: new Date() })
        .where(and(eq(inboxMessages.id, id), eq(inboxMessages.tenantId, tenantId)))
        .returning();

      res.json({ ok: true, message: moved });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao remover mensagem.');
    }
  },
);

// ============================================================
// 19. STORE COUPONS, CEP LOOKUP, ERP NOTIFICATIONS & GLOBAL SEARCH
// ============================================================
interface EvaluatedCouponResult {
  valid: boolean;
  code: string;
  discount: number;
  discountType?: 'percent' | 'fixed';
  value?: number;
  message: string;
}

function evaluateTenantCoupon(
  websiteConfigJson: string | null | undefined,
  rawCode: string,
  subtotal: number,
): EvaluatedCouponResult {
  const code = String(rawCode ?? '').trim().toUpperCase();
  if (!code) {
    return { valid: false, code: '', discount: 0, message: 'Informe um código de cupom.' };
  }

  let configuredCoupons: Array<{
    code?: string;
    discountType?: 'percent' | 'fixed';
    value?: number;
    minSubtotal?: number;
    expiresAt?: string;
    active?: boolean;
  }> | null = null;

  try {
    if (websiteConfigJson) {
      const parsed = JSON.parse(websiteConfigJson);
      if (Array.isArray(parsed?.coupons)) {
        configuredCoupons = parsed.coupons;
      }
    }
  } catch {
    configuredCoupons = null;
  }

  const effectiveCoupons =
    configuredCoupons !== null
      ? configuredCoupons
      : [{ code: 'ARTE10', discountType: 'percent' as const, value: 10, minSubtotal: 0, expiresAt: '', active: true }];

  const matched = effectiveCoupons.find(
    (c) => String(c.code ?? '').trim().toUpperCase() === code,
  );
  if (!matched) {
    return { valid: false, code, discount: 0, message: 'Cupom não encontrado para esta loja.' };
  }
  if (matched.active === false) {
    return { valid: false, code, discount: 0, message: 'Este cupom está pausado no momento.' };
  }
  if (matched.expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(matched.expiresAt)) {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (todayIso > matched.expiresAt) {
      return { valid: false, code, discount: 0, message: 'Este cupom expirou.' };
    }
  }
  const minSub = Math.max(0, Number(matched.minSubtotal ?? 0) || 0);
  if (subtotal < minSub) {
    return {
      valid: false,
      code,
      discount: 0,
      message: `Cupom válido para pedidos a partir de R$ ${minSub.toFixed(2).replace('.', ',')}.`,
    };
  }

  const discountType = matched.discountType === 'fixed' ? 'fixed' : 'percent';
  const val = Math.max(0, Number(matched.value ?? 0) || 0);
  const rawDiscount = discountType === 'fixed' ? val : subtotal * (Math.min(95, val) / 100);
  const discount = Number(Math.min(subtotal, Math.max(0, rawDiscount)).toFixed(2));

  return {
    valid: true,
    code,
    discount,
    discountType,
    value: val,
    message:
      discountType === 'percent'
        ? `Cupom ${code} aplicado (${val}% de desconto)!`
        : `Cupom ${code} aplicado (R$ ${val.toFixed(2).replace('.', ',')} de desconto)!`,
  };
}

erpRouter.get('/cep/:cep', async (req, res) => {
  try {
    const digits = String(req.params['cep'] ?? '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(digits)) {
      res.status(400).json({ error: 'CEP inválido. Informe 8 dígitos numéricos.' });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        res.status(502).json({ error: 'Serviço de consulta de CEP indisponível no momento.' });
        return;
      }
      const data = (await response.json()) as Record<string, unknown>;
      if (data.erro) {
        res.status(404).json({ error: 'CEP não encontrado.' });
        return;
      }
      res.json({
        cep: `${digits.slice(0, 5)}-${digits.slice(5)}`,
        street: String(data.logradouro ?? '').slice(0, 160),
        neighborhood: String(data.bairro ?? '').slice(0, 120),
        city: String(data.localidade ?? '').slice(0, 120),
        state: String(data.uf ?? '').slice(0, 4),
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    sanitizeError(res, err, 'Não foi possível consultar o CEP no momento.');
  }
});

erpRouter.post('/store/validate-coupon', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const code = String(req.body?.code ?? '').trim();
    const subtotal = Math.max(0, Number(req.body?.subtotal ?? 0) || 0);
    const [company] = await db
      .select({ websiteConfigJson: companies.websiteConfigJson })
      .from(companies)
      .where(eq(companies.id, tenantId))
      .limit(1);

    const result = evaluateTenantCoupon(company?.websiteConfigJson, code, subtotal);
    res.json(result);
  } catch (err) {
    sanitizeError(res, err, 'Erro ao validar cupom.');
  }
});

erpRouter.post('/store/track-order', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const tenantId = req.tenantId!;
    const rawOrderNum = String(req.body?.orderNumber ?? '').trim().toUpperCase();
    const rawContact = String(req.body?.contact ?? '').trim();

    if (!rawOrderNum || !rawContact) {
      res.status(400).json({ error: 'Informe o número do pedido e o e-mail ou WhatsApp usado na compra.' });
      return;
    }

    const tenantOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.tenantId, tenantId));

    const foundOrder = tenantOrders.find(
      (o) => String(o.orderNumber || '').trim().toUpperCase() === rawOrderNum,
    );

    if (!foundOrder) {
      res.status(404).json({
        error: 'Pedido não encontrado. Verifique o número do pedido e o e-mail ou WhatsApp informado.',
      });
      return;
    }

    let contactVerified = false;
    if (rawContact.includes('@')) {
      contactVerified =
        rawContact.toLowerCase() === String(foundOrder.customerEmail || '').trim().toLowerCase();
    } else {
      const inputDigits = rawContact.replace(/\D/g, '');
      if (inputDigits.length >= 8) {
        const inputTail = inputDigits.slice(-8);
        if (foundOrder.customerId) {
          const [cust] = await db
            .select({ phone: customers.phone, whatsapp: customers.whatsapp })
            .from(customers)
            .where(and(eq(customers.id, foundOrder.customerId), eq(customers.tenantId, tenantId)))
            .limit(1);
          const phoneDigits = String(cust?.phone || '').replace(/\D/g, '');
          const waDigits = String(cust?.whatsapp || '').replace(/\D/g, '');
          if (
            (phoneDigits.length >= 8 && phoneDigits.slice(-8) === inputTail) ||
            (waDigits.length >= 8 && waDigits.slice(-8) === inputTail)
          ) {
            contactVerified = true;
          }
        }
      }
    }

    if (!contactVerified) {
      res.status(404).json({
        error: 'Pedido não encontrado. Verifique o número do pedido e o e-mail ou WhatsApp informado.',
      });
      return;
    }

    const [ordItems, prodOps] = await Promise.all([
      db
        .select({
          productName: orderItems.productName,
          quantity: orderItems.quantity,
          customizationJson: orderItems.customizationJson,
        })
        .from(orderItems)
        .where(and(eq(orderItems.orderId, foundOrder.id), eq(orderItems.tenantId, tenantId))),
      db
        .select({
          opNumber: productionOrders.opNumber,
          productName: productionOrders.productName,
          stage: productionOrders.stage,
          deadline: productionOrders.deadline,
        })
        .from(productionOrders)
        .where(and(eq(productionOrders.orderId, foundOrder.id), eq(productionOrders.tenantId, tenantId))),
    ]);

    const safeItems = ordItems.map((i) => {
      let selectedVariation = '';
      try {
        const parsed = JSON.parse(i.customizationJson || '{}');
        selectedVariation = String(parsed?.selectedVariation || parsed?.variation || '');
      } catch {
        selectedVariation = '';
      }
      return {
        productName: i.productName,
        quantity: i.quantity,
        selectedVariation,
      };
    });

    res.json({
      order: {
        orderNumber: foundOrder.orderNumber,
        status: foundOrder.status,
        paymentStatus: foundOrder.paymentStatus,
        paymentMethod: foundOrder.paymentMethod,
        createdAt: foundOrder.createdAt,
        carrier: foundOrder.carrier || '',
        trackingCode: foundOrder.trackingCode || '',
        total: Number(foundOrder.total || 0),
        artApproved: Boolean(foundOrder.artApproved),
        items: safeItems,
        productionStages: prodOps,
      },
    });
  } catch (err) {
    sanitizeError(res, err, 'Não foi possível consultar o pedido no momento.');
  }
});

erpRouter.get(
  '/notifications/summary',
  requireAuth,
  requireRole([...STAFF_ROLES]),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [mats, txs, ords, msgs] = await Promise.all([
        db.select().from(rawMaterials).where(eq(rawMaterials.tenantId, tenantId)),
        db.select().from(financialTransactions).where(eq(financialTransactions.tenantId, tenantId)),
        db.select().from(orders).where(eq(orders.tenantId, tenantId)),
        db.select().from(inboxMessages).where(eq(inboxMessages.tenantId, tenantId)),
      ]);

      const todayIso = new Date().toISOString().slice(0, 10);
      const soonDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

      const lowStock = mats.filter((m) => Number(m.quantity) <= Number(m.minStock));
      const overdueTxs = txs.filter(
        (t) => t.status === 'pending' && t.dueDate && String(t.dueDate).slice(0, 10) < todayIso,
      );
      const dueSoonTxs = txs.filter((t) => {
        const d = String(t.dueDate ?? '').slice(0, 10);
        return t.status === 'pending' && d >= todayIso && d <= soonDate;
      });
      const pendingArtOrders = ords.filter(
        (o) =>
          o.status !== 'Cancelado' &&
          o.status !== 'Entregue' &&
          (o.status === 'Em análise' || (Boolean(o.artFileUrl) && !o.artApproved)),
      );
      const unreadMsgs = msgs.filter((m) => m.folder === 'inbox' && !m.isRead);

      const items: Array<{
        id: string;
        type: 'stock' | 'finance_overdue' | 'finance_soon' | 'art' | 'inbox';
        severity: 'critical' | 'warning' | 'info';
        title: string;
        subtitle: string;
        targetTab: string;
        count: number;
      }> = [];

      if (overdueTxs.length > 0) {
        items.push({
          id: 'finance-overdue',
          type: 'finance_overdue',
          severity: 'critical',
          title: `${overdueTxs.length} lançamento(s) financeiro(s) em atraso`,
          subtitle: 'Contas vencidas aguardando baixa no financeiro.',
          targetTab: 'finance',
          count: overdueTxs.length,
        });
      }

      if (lowStock.length > 0) {
        items.push({
          id: 'stock-low',
          type: 'stock',
          severity: 'critical',
          title: `${lowStock.length} insumo(s) abaixo do estoque mínimo`,
          subtitle: lowStock
            .slice(0, 2)
            .map((m) => m.description)
            .join(', '),
          targetTab: 'raw-materials',
          count: lowStock.length,
        });
      }

      if (pendingArtOrders.length > 0) {
        items.push({
          id: 'orders-art',
          type: 'art',
          severity: 'warning',
          title: `${pendingArtOrders.length} pedido(s) aguardando análise/aprovação de arte`,
          subtitle: pendingArtOrders
            .slice(0, 2)
            .map((o) => o.orderNumber)
            .join(', '),
          targetTab: 'orders',
          count: pendingArtOrders.length,
        });
      }

      if (dueSoonTxs.length > 0) {
        items.push({
          id: 'finance-soon',
          type: 'finance_soon',
          severity: 'warning',
          title: `${dueSoonTxs.length} conta(s) vencendo nos próximos 3 dias`,
          subtitle: 'Verifique pagamentos e recebimentos programados.',
          targetTab: 'finance',
          count: dueSoonTxs.length,
        });
      }

      if (unreadMsgs.length > 0) {
        items.push({
          id: 'inbox-unread',
          type: 'inbox',
          severity: 'info',
          title: `${unreadMsgs.length} mensagem(ns) não lida(s) na Caixa de Entrada`,
          subtitle: unreadMsgs[0]?.subject || 'Novos contatos de clientes e pedidos.',
          targetTab: 'inbox',
          count: unreadMsgs.length,
        });
      }

      const totalCount = items.reduce((acc, i) => acc + i.count, 0);
      res.json({ totalCount, items });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao carregar notificações.');
    }
  },
);

erpRouter.get(
  '/erp/search',
  requireAuth,
  requireRole([...STAFF_ROLES]),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const q = String(req.query['q'] ?? '').trim().toLowerCase();
      if (q.length < 2) {
        res.json({ orders: [], customers: [], products: [], rawMaterials: [] });
        return;
      }

      const [ords, custs, prods, mats] = await Promise.all([
        db
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            customerName: orders.customerName,
            status: orders.status,
            total: orders.total,
          })
          .from(orders)
          .where(eq(orders.tenantId, tenantId))
          .orderBy(desc(orders.id))
          .limit(200),
        db
          .select({
            id: customers.id,
            code: customers.code,
            name: customers.name,
            email: customers.email,
            phone: customers.phone,
            document: customers.document,
          })
          .from(customers)
          .where(eq(customers.tenantId, tenantId))
          .orderBy(desc(customers.id))
          .limit(200),
        db
          .select({
            id: products.id,
            sku: products.sku,
            name: products.name,
            salePrice: products.salePrice,
          })
          .from(products)
          .where(eq(products.tenantId, tenantId))
          .orderBy(desc(products.id))
          .limit(200),
        db
          .select({
            id: rawMaterials.id,
            code: rawMaterials.code,
            description: rawMaterials.description,
            quantity: rawMaterials.quantity,
            unit: rawMaterials.unit,
          })
          .from(rawMaterials)
          .where(eq(rawMaterials.tenantId, tenantId))
          .orderBy(desc(rawMaterials.id))
          .limit(200),
      ]);

      res.json({
        orders: ords
          .filter(
            (o) =>
              o.orderNumber.toLowerCase().includes(q) ||
              o.customerName.toLowerCase().includes(q) ||
              o.status.toLowerCase().includes(q),
          )
          .slice(0, 6),
        customers: custs
          .filter(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.code.toLowerCase().includes(q) ||
              c.email.toLowerCase().includes(q) ||
              c.document.toLowerCase().includes(q),
          )
          .slice(0, 6),
        products: prods
          .filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
          .slice(0, 6),
        rawMaterials: mats
          .filter(
            (m) => m.description.toLowerCase().includes(q) || m.code.toLowerCase().includes(q),
          )
          .slice(0, 6),
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro na busca rápida do ERP.');
    }
  },
);

// ============================================================
// 20. BACKUP & RECOVERY (PHYSICAL & CLOUD)
// ============================================================
async function buildFullTenantBackup(tenantId: number) {
  const [
    comp,
    usr,
    cats,
    prods,
    custs,
    ords,
    txs,
    raws,
    supps,
    purch,
    prodOrds,
    qts,
    msgs,
    prices,
    bAccounts,
    fPeople,
    sells,
  ] = await Promise.all([
    db.select().from(companies).where(eq(companies.id, tenantId)),
    db.select().from(users).where(eq(users.tenantId, tenantId)),
    db.select().from(categories).where(eq(categories.tenantId, tenantId)),
    db.select().from(products).where(eq(products.tenantId, tenantId)),
    db.select().from(customers).where(eq(customers.tenantId, tenantId)),
    db.select().from(orders).where(eq(orders.tenantId, tenantId)),
    db.select().from(financialTransactions).where(eq(financialTransactions.tenantId, tenantId)),
    db.select().from(rawMaterials).where(eq(rawMaterials.tenantId, tenantId)),
    db.select().from(suppliers).where(eq(suppliers.tenantId, tenantId)),
    db.select().from(purchaseOrders).where(eq(purchaseOrders.tenantId, tenantId)),
    db.select().from(productionOrders).where(eq(productionOrders.tenantId, tenantId)),
    db.select().from(quotes).where(eq(quotes.tenantId, tenantId)),
    db.select().from(inboxMessages).where(eq(inboxMessages.tenantId, tenantId)),
    db.select().from(priceTables).where(eq(priceTables.tenantId, tenantId)),
    db.select().from(bankAccounts).where(eq(bankAccounts.tenantId, tenantId)),
    db.select().from(financialPeople).where(eq(financialPeople.tenantId, tenantId)),
    db.select().from(sellers).where(eq(sellers.tenantId, tenantId)),
  ]);

  const tenantOrderIds = ords.map((o) => o.id);
  const tenantOrderItems =
    tenantOrderIds.length > 0
      ? await db.select().from(orderItems).where(inArray(orderItems.orderId, tenantOrderIds))
      : [];

  return {
    version: '2.2',
    exportedAt: new Date().toISOString(),
    tenantId,
    company: comp[0] || null,
    users: usr.map(sanitizeUser),
    categories: cats,
    suppliers: supps,
    sellers: sells,
    rawMaterials: raws,
    priceTables: prices,
    products: prods,
    customers: custs,
    quotes: qts,
    orders: ords,
    orderItems: tenantOrderItems,
    productionOrders: prodOrds,
    purchaseOrders: purch,
    bankAccounts: bAccounts,
    financialPeople: fPeople,
    financialTransactions: txs,
    inboxMessages: msgs,
  };
}

async function restoreTenantBackupData(tenantId: number, data: Record<string, any>) {
  const counts = {
    companyUpdated: false,
    categories: 0,
    suppliers: 0,
    rawMaterials: 0,
    priceTables: 0,
    products: 0,
    customers: 0,
    quotes: 0,
    orders: 0,
    productionOrders: 0,
    financialTransactions: 0,
  };

  if (data.company && typeof data.company === 'object') {
    await db
      .update(companies)
      .set({
        legalName: String(data.company.legalName ?? ''),
        tradeName: String(data.company.tradeName ?? ''),
        cnpj: String(data.company.cnpj ?? ''),
        address: String(data.company.address ?? ''),
        phone: String(data.company.phone ?? ''),
        whatsapp: String(data.company.whatsapp ?? ''),
        email: String(data.company.email ?? ''),
        website: String(data.company.website ?? ''),
        logoUrl: data.company.logoUrl ? sanitizeBrandImageUrl(data.company.logoUrl, true) : '',
        appIconUrl: data.company.appIconUrl ? sanitizeBrandImageUrl(data.company.appIconUrl, true) : '',
        socialLinksJson: String(data.company.socialLinksJson ?? '{}'),
        websiteConfigJson: String(data.company.websiteConfigJson ?? '{}'),
        pixKey: String(data.company.pixKey ?? ''),
        pixConfigJson: String(data.company.pixConfigJson ?? '{}'),
        primaryColor: String(data.company.primaryColor ?? '#111827'),
        updatedAt: new Date(),
      })
      .where(eq(companies.id, tenantId));
    counts.companyUpdated = true;
  }

  const categoryIdMap = new Map<number, number>();
  if (Array.isArray(data.categories)) {
    for (const cat of data.categories) {
      if (!cat?.slug || !cat?.name) continue;
      const existing = await db
        .select()
        .from(categories)
        .where(and(eq(categories.tenantId, tenantId), eq(categories.slug, String(cat.slug))))
        .limit(1);
      if (existing.length === 0) {
        const [inserted] = await db
          .insert(categories)
          .values({
            tenantId,
            name: String(cat.name),
            slug: String(cat.slug),
            description: String(cat.description ?? ''),
          })
          .returning();
        if (cat.id && inserted?.id) categoryIdMap.set(Number(cat.id), inserted.id);
        counts.categories += 1;
      } else if (cat.id) {
        categoryIdMap.set(Number(cat.id), existing[0].id);
      }
    }
  }

  const supplierIdMap = new Map<number, number>();
  if (Array.isArray(data.suppliers)) {
    for (const sup of data.suppliers) {
      if (!sup?.tradeName) continue;
      const code = String(sup.code || `FOR-${Date.now().toString().slice(-4)}`);
      const existing = await db
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.tenantId, tenantId), eq(suppliers.code, code)))
        .limit(1);
      if (existing.length === 0) {
        const [inserted] = await db
          .insert(suppliers)
          .values({
            tenantId,
            code,
            legalName: String(sup.legalName ?? sup.tradeName),
            tradeName: String(sup.tradeName),
            cnpj: String(sup.cnpj ?? ''),
            address: String(sup.address ?? ''),
            phone: String(sup.phone ?? ''),
            whatsapp: String(sup.whatsapp ?? ''),
            email: String(sup.email ?? ''),
            commercialContact: String(sup.commercialContact ?? ''),
            suppliedProductsText: String(sup.suppliedProductsText ?? ''),
            paymentTerms: String(sup.paymentTerms ?? '30 dias'),
            leadTimeDays: Number(sup.leadTimeDays ?? 5),
            notes: String(sup.notes ?? ''),
          })
          .returning();
        if (sup.id && inserted?.id) supplierIdMap.set(Number(sup.id), inserted.id);
        counts.suppliers += 1;
      } else if (sup.id) {
        supplierIdMap.set(Number(sup.id), existing[0].id);
      }
    }
  }

  if (Array.isArray(data.rawMaterials)) {
    for (const mat of data.rawMaterials) {
      if (!mat?.code || !mat?.description) continue;
      const existing = await db
        .select()
        .from(rawMaterials)
        .where(and(eq(rawMaterials.tenantId, tenantId), eq(rawMaterials.code, String(mat.code))))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(rawMaterials).values({
          tenantId,
          code: String(mat.code),
          description: String(mat.description),
          category: String(mat.category ?? 'Papéis'),
          unit: String(mat.unit ?? 'un'),
          quantity: Number(mat.quantity ?? 0),
          minStock: Number(mat.minStock ?? 10),
          maxStock: Number(mat.maxStock ?? 200),
          acquisitionCost: Number(mat.acquisitionCost ?? 0),
          avgCost: Number(mat.avgCost ?? mat.acquisitionCost ?? 0),
          supplierId: mat.supplierId ? (supplierIdMap.get(Number(mat.supplierId)) ?? null) : null,
          imageUrl: mat.imageUrl ? sanitizeBrandImageUrl(mat.imageUrl, true) : '',
          location: String(mat.location ?? 'Estoque Principal'),
        });
        counts.rawMaterials += 1;
      }
    }
  }

  if (Array.isArray(data.priceTables)) {
    for (const pt of data.priceTables) {
      if (!pt?.name) continue;
      const existing = await db
        .select()
        .from(priceTables)
        .where(and(eq(priceTables.tenantId, tenantId), eq(priceTables.name, String(pt.name))))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(priceTables).values({
          tenantId,
          name: String(pt.name),
          tableType: String(pt.tableType ?? 'varejo'),
          pricingMode: String(pt.pricingMode ?? 'margin'),
          percentValue: Number(pt.percentValue ?? 40),
          discountPercent: Number(pt.discountPercent ?? 0),
          minQuantity: Number(pt.minQuantity ?? 1),
          requiresApprovalAboveDiscount: Number(pt.requiresApprovalAboveDiscount ?? 15),
          active: pt.active !== false,
        });
        counts.priceTables += 1;
      }
    }
  }

  const productIdMap = new Map<number, number>();
  if (Array.isArray(data.products)) {
    for (const prod of data.products) {
      if (!prod?.sku || !prod?.name) continue;
      const existing = await db
        .select()
        .from(products)
        .where(and(eq(products.tenantId, tenantId), eq(products.sku, String(prod.sku))))
        .limit(1);
      if (existing.length === 0) {
        const mappedCatId = prod.categoryId
          ? (categoryIdMap.get(Number(prod.categoryId)) ?? null)
          : null;
        const [inserted] = await db
          .insert(products)
          .values({
            tenantId,
            code: String(prod.code || prod.sku),
            sku: String(prod.sku),
            name: String(prod.name),
            description: String(prod.description ?? ''),
            categoryId: mappedCatId,
            subcategory: String(prod.subcategory ?? ''),
            brand: String(prod.brand ?? ''),
            productType: String(prod.productType ?? 'physical'),
            imageUrl: prod.imageUrl ? sanitizeBrandImageUrl(prod.imageUrl, true) : '',
            galleryJson: String(prod.galleryJson ?? '[]'),
            unit: String(prod.unit ?? 'un'),
            rawMaterialCost: Number(prod.rawMaterialCost ?? 0),
            productionCost: Number(prod.productionCost ?? 0),
            laborCost: Number(prod.laborCost ?? 0),
            operationalCost: Number(prod.operationalCost ?? 0),
            additionalCost: Number(prod.additionalCost ?? 0),
            taxPercent: Number(prod.taxPercent ?? 6),
            cost: Number(prod.cost ?? 0),
            salePrice: Number(prod.salePrice ?? 0),
            promoPrice: prod.promoPrice != null ? Number(prod.promoPrice) : null,
            profitMargin: Number(prod.profitMargin ?? 0),
            stockQty: Number(prod.stockQty ?? 0),
            reservedQty: Number(prod.reservedQty ?? 0),
            minStock: Number(prod.minStock ?? 5),
            weightKg: Number(prod.weightKg ?? 0.2),
            dimensions: String(prod.dimensions ?? '30x21x2 cm'),
            productionDays: Number(prod.productionDays ?? 2),
            digitalFileUrl: String(prod.digitalFileUrl ?? ''),
            variationsJson: String(prod.variationsJson ?? '[]'),
            customizationOptionsJson: String(prod.customizationOptionsJson ?? '{}'),
            featured: Boolean(prod.featured),
            active: prod.active !== false,
          })
          .returning();
        if (prod.id && inserted?.id) productIdMap.set(Number(prod.id), inserted.id);
        counts.products += 1;
      } else if (prod.id) {
        productIdMap.set(Number(prod.id), existing[0].id);
      }
    }
  }

  const customerIdMap = new Map<number, number>();
  if (Array.isArray(data.customers)) {
    for (const cust of data.customers) {
      if (!cust?.code || !cust?.name) continue;
      const existing = await db
        .select()
        .from(customers)
        .where(and(eq(customers.tenantId, tenantId), eq(customers.code, String(cust.code))))
        .limit(1);
      if (existing.length === 0) {
        const [inserted] = await db
          .insert(customers)
          .values({
            tenantId,
            code: String(cust.code),
            name: String(cust.name),
            document: String(cust.document ?? ''),
            phone: String(cust.phone ?? ''),
            whatsapp: String(cust.whatsapp ?? ''),
            email: String(cust.email ?? ''),
            address: String(cust.address ?? ''),
            cep: String(cust.cep ?? ''),
            city: String(cust.city ?? ''),
            state: String(cust.state ?? ''),
            customerGroup: String(cust.customerGroup ?? 'Varejo'),
            creditLimit: Number(cust.creditLimit ?? 0),
            paymentTerms: String(cust.paymentTerms ?? 'À vista / PIX'),
            authorizedDiscount: Number(cust.authorizedDiscount ?? 0),
            status: String(cust.status ?? 'active'),
            notes: String(cust.notes ?? ''),
          })
          .returning();
        if (cust.id && inserted?.id) customerIdMap.set(Number(cust.id), inserted.id);
        counts.customers += 1;
      } else if (cust.id) {
        customerIdMap.set(Number(cust.id), existing[0].id);
      }
    }
  }

  if (Array.isArray(data.quotes)) {
    for (const qt of data.quotes) {
      if (!qt?.quoteNumber) continue;
      const existing = await db
        .select()
        .from(quotes)
        .where(and(eq(quotes.tenantId, tenantId), eq(quotes.quoteNumber, String(qt.quoteNumber))))
        .limit(1);
      if (existing.length === 0) {
        await db.insert(quotes).values({
          tenantId,
          quoteNumber: String(qt.quoteNumber),
          customerId: qt.customerId ? (customerIdMap.get(Number(qt.customerId)) ?? null) : null,
          customerName: String(qt.customerName ?? 'Cliente'),
          itemsJson: String(qt.itemsJson ?? '[]'),
          subtotal: Number(qt.subtotal ?? 0),
          discount: Number(qt.discount ?? 0),
          taxAmount: Number(qt.taxAmount ?? 0),
          freight: Number(qt.freight ?? 0),
          total: Number(qt.total ?? 0),
          validUntil: String(qt.validUntil ?? ''),
          deliveryDays: Number(qt.deliveryDays ?? 5),
          paymentTerms: String(qt.paymentTerms ?? 'PIX'),
          status: String(qt.status ?? 'draft'),
          notes: String(qt.notes ?? ''),
        });
        counts.quotes += 1;
      }
    }
  }

  const orderIdMap = new Map<number, number>();
  if (Array.isArray(data.orders)) {
    for (const ord of data.orders) {
      if (!ord?.orderNumber) continue;
      const existing = await db
        .select()
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), eq(orders.orderNumber, String(ord.orderNumber))))
        .limit(1);
      if (existing.length === 0) {
        const [inserted] = await db
          .insert(orders)
          .values({
            tenantId,
            orderNumber: String(ord.orderNumber),
            source: String(ord.source ?? 'store'),
            customerId: ord.customerId ? (customerIdMap.get(Number(ord.customerId)) ?? null) : null,
            customerName: String(ord.customerName ?? 'Cliente'),
            customerEmail: String(ord.customerEmail ?? ''),
            status: String(ord.status ?? 'Aguardando pagamento'),
            paymentStatus: String(ord.paymentStatus ?? 'pending'),
            paymentMethod: String(ord.paymentMethod ?? 'PIX'),
            installments: Number(ord.installments ?? 1),
            subtotal: Number(ord.subtotal ?? 0),
            discount: Number(ord.discount ?? 0),
            taxAmount: Number(ord.taxAmount ?? 0),
            freight: Number(ord.freight ?? 0),
            total: Number(ord.total ?? 0),
            couponCode: String(ord.couponCode ?? ''),
            shippingAddressJson: String(ord.shippingAddressJson ?? '{}'),
            artInstructions: String(ord.artInstructions ?? ''),
            artFileUrl: String(ord.artFileUrl ?? ''),
            artPreviewUrl: String(ord.artPreviewUrl ?? ''),
            artApproved: Boolean(ord.artApproved),
            trackingCode: String(ord.trackingCode ?? ''),
            carrier: String(ord.carrier ?? ''),
            notes: String(ord.notes ?? ''),
          })
          .returning();
        if (ord.id && inserted?.id) {
          orderIdMap.set(Number(ord.id), inserted.id);
          if (Array.isArray(data.orderItems)) {
            const matchingItems = data.orderItems.filter(
              (it: any) => Number(it?.orderId) === Number(ord.id),
            );
            for (const it of matchingItems) {
              await db.insert(orderItems).values({
                tenantId,
                orderId: inserted.id,
                productId: it.productId ? (productIdMap.get(Number(it.productId)) ?? null) : null,
                sku: String(it.sku ?? ''),
                productName: String(it.productName ?? 'Item'),
                productType: String(it.productType ?? 'physical'),
                imageUrl: it.imageUrl ? sanitizeBrandImageUrl(it.imageUrl, true) : '',
                quantity: Number(it.quantity ?? 1),
                unitPrice: Number(it.unitPrice ?? 0),
                unitCost: Number(it.unitCost ?? 0),
                totalPrice: Number(it.totalPrice ?? 0),
                customizationJson: String(it.customizationJson ?? '{}'),
                digitalFileUrl: String(it.digitalFileUrl ?? ''),
              });
            }
          }
        }
        counts.orders += 1;
      } else if (ord.id) {
        orderIdMap.set(Number(ord.id), existing[0].id);
      }
    }
  }

  if (Array.isArray(data.productionOrders)) {
    for (const op of data.productionOrders) {
      const opCode = String(op?.opNumber || op?.osNumber || '').trim();
      if (!opCode) continue;
      const existing = await db
        .select()
        .from(productionOrders)
        .where(
          and(
            eq(productionOrders.tenantId, tenantId),
            eq(productionOrders.opNumber, opCode),
          ),
        )
        .limit(1);
      if (existing.length === 0) {
        await db.insert(productionOrders).values({
          tenantId,
          opNumber: opCode,
          orderId: op.orderId ? (orderIdMap.get(Number(op.orderId)) ?? null) : null,
          orderNumber: String(op.orderNumber ?? ''),
          productId: op.productId ? (productIdMap.get(Number(op.productId)) ?? null) : null,
          productName: String(op.productName ?? 'Produção'),
          quantity: Number(op.quantity ?? 1),
          stage: String(op.stage ?? 'Pedido recebido'),
          assignedTo: String(op.assignedTo ?? 'Equipe Produção'),
          deadline: String(op.deadline ?? op.dueDate ?? ''),
          realCost: Number(op.realCost ?? 0),
          materialsConsumedJson: String(op.materialsConsumedJson ?? '[]'),
          notes: String(op.notes ?? ''),
        });
        counts.productionOrders += 1;
      }
    }
  }

  if (Array.isArray(data.bankAccounts)) {
    const existingAccounts = await db
      .select({ name: bankAccounts.name })
      .from(bankAccounts)
      .where(eq(bankAccounts.tenantId, tenantId));
    const accNameSet = new Set(existingAccounts.map((a) => a.name.toLowerCase()));
    for (const acc of data.bankAccounts) {
      if (!acc?.name || accNameSet.has(String(acc.name).toLowerCase())) continue;
      await db.insert(bankAccounts).values({
        tenantId,
        name: String(acc.name),
        bankName: String(acc.bankName ?? ''),
        accountType: String(acc.accountType ?? 'corrente'),
        agency: String(acc.agency ?? ''),
        accountNumber: String(acc.accountNumber ?? ''),
        pixKey: String(acc.pixKey ?? ''),
        initialBalance: Number(acc.initialBalance ?? 0),
        isDefault: Boolean(acc.isDefault),
        active: acc.active !== false,
        notes: String(acc.notes ?? ''),
      });
      accNameSet.add(String(acc.name).toLowerCase());
    }
  }

  if (Array.isArray(data.financialPeople)) {
    const existingPeople = await db
      .select({ name: financialPeople.name, personType: financialPeople.personType })
      .from(financialPeople)
      .where(eq(financialPeople.tenantId, tenantId));
    const peopleSigSet = new Set(existingPeople.map((p) => `${p.personType}|${p.name.toLowerCase()}`));
    for (const p of data.financialPeople) {
      const sig = `${String(p?.personType ?? 'funcionario')}|${String(p?.name ?? '').toLowerCase()}`;
      if (!p?.name || peopleSigSet.has(sig)) continue;
      await db.insert(financialPeople).values({
        tenantId,
        personType: String(p.personType ?? 'funcionario'),
        name: String(p.name),
        document: String(p.document ?? ''),
        roleTitle: String(p.roleTitle ?? ''),
        department: String(p.department ?? 'Operacional'),
        contractType: String(p.contractType ?? 'CLT'),
        email: String(p.email ?? ''),
        phone: String(p.phone ?? ''),
        pixKey: String(p.pixKey ?? ''),
        bankInfo: String(p.bankInfo ?? ''),
        baseAmount: Number(p.baseAmount ?? 0),
        benefitsAmount: Number(p.benefitsAmount ?? 0),
        inssPercent: Number(p.inssPercent ?? 0),
        irrfAmount: Number(p.irrfAmount ?? 0),
        otherDeductions: Number(p.otherDeductions ?? 0),
        employerChargesPercent: Number(p.employerChargesPercent ?? 0),
        equityPercent: Number(p.equityPercent ?? 0),
        paymentDay: Number(p.paymentDay ?? 5),
        admissionDate: String(p.admissionDate ?? ''),
        active: p.active !== false,
        notes: String(p.notes ?? ''),
      });
      peopleSigSet.add(sig);
    }
  }

  if (Array.isArray(data.financialTransactions)) {
    const existingTxs = await db
      .select({
        description: financialTransactions.description,
        dueDate: financialTransactions.dueDate,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(eq(financialTransactions.tenantId, tenantId));
    const txSignatureSet = new Set(
      existingTxs.map((t) => `${t.description}|${t.dueDate}|${Number(t.amount).toFixed(2)}`),
    );

    for (const tx of data.financialTransactions) {
      if (!tx?.description) continue;
      const sig = `${String(tx.description)}|${String(tx.dueDate ?? '')}|${Number(tx.amount ?? 0).toFixed(2)}`;
      if (!txSignatureSet.has(sig)) {
        const txType = tx.type === 'payable' || tx.type === 'expense' ? 'payable' : 'receivable';
        await db.insert(financialTransactions).values({
          tenantId,
          type: txType,
          category: String(tx.category ?? 'Vendas'),
          costCenter: String(tx.costCenter ?? 'Operacional'),
          expenseNature: String(tx.expenseNature ?? 'variavel'),
          description: String(tx.description),
          amount: Number(tx.amount ?? 0),
          paidAmount: Number(tx.paidAmount ?? 0),
          dueDate: String(tx.dueDate ?? new Date().toISOString().slice(0, 10)),
          competenceMonth: String(tx.competenceMonth ?? String(tx.dueDate ?? '').slice(0, 7)),
          paidAt: tx.paidAt ? String(tx.paidAt) : null,
          status: String(tx.status ?? 'pending'),
          paymentMethod: String(tx.paymentMethod ?? 'PIX'),
          reconciled: Boolean(tx.reconciled),
          documentNumber: String(tx.documentNumber ?? ''),
          notes: String(tx.notes ?? ''),
          referenceType: String(tx.referenceType ?? 'manual'),
          referenceId: tx.referenceId ? Number(tx.referenceId) : null,
          customerId: tx.customerId ? (customerIdMap.get(Number(tx.customerId)) ?? null) : null,
          supplierId: tx.supplierId ? (supplierIdMap.get(Number(tx.supplierId)) ?? null) : null,
        });
        txSignatureSet.add(sig);
        counts.financialTransactions += 1;
      }
    }
  }

  return counts;
}

erpRouter.get(
  '/backup/export',
  requireAuth,
  requireRole(['admin'], 'backup'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const backupPayload = await buildFullTenantBackup(tenantId);

      await logAudit(req, 'EXPORT_PHYSICAL_BACKUP', 'backup', tenantId, {
        productsCount: backupPayload.products.length,
        ordersCount: backupPayload.orders.length,
        customersCount: backupPayload.customers.length,
      });

      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="grafikaos-backup-tenant-${tenantId}-${new Date().toISOString().slice(0, 10)}.json"`,
      );
      res.send(JSON.stringify(backupPayload, null, 2));
    } catch (err) {
      sanitizeError(res, err, 'Erro ao exportar backup.');
    }
  },
);

erpRouter.post(
  '/backup/import',
  requireAuth,
  requireRole(['admin'], 'backup'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const data = req.body;
      if (!data || typeof data !== 'object' || (!data.company && !Array.isArray(data.products))) {
        res.status(400).json({ error: 'Arquivo de backup inválido ou formato incompatível.' });
        return;
      }

      const restored = await restoreTenantBackupData(tenantId, data);

      await logAudit(req, 'RESTORE_PHYSICAL_BACKUP', 'backup', tenantId, restored);

      res.json({
        success: true,
        restored,
        message: 'Backup completo restaurado com sucesso!',
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao restaurar backup.');
    }
  },
);

erpRouter.get(
  '/backup/snapshots',
  requireAuth,
  requireRole(['admin'], 'backup'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const [prods, ords, custs, txs] = await Promise.all([
        db.select({ id: products.id }).from(products).where(eq(products.tenantId, tenantId)),
        db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, tenantId)),
        db.select({ id: customers.id }).from(customers).where(eq(customers.tenantId, tenantId)),
        db
          .select({ id: financialTransactions.id })
          .from(financialTransactions)
          .where(eq(financialTransactions.tenantId, tenantId)),
      ]);

      const stats = {
        productsCount: prods.length,
        ordersCount: ords.length,
        customersCount: custs.length,
        transactionsCount: txs.length,
      };

      const logs = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.tenantId, tenantId), eq(auditLogs.action, 'CREATE_CLOUD_SNAPSHOT')))
        .orderBy(desc(auditLogs.createdAt))
        .limit(20);

      const snapshots = logs.map((l, idx) => {
        let meta: Record<string, any> = {};
        let hasFullPayload = false;
        try {
          const parsed = JSON.parse(l.detailsJson || '{}');
          meta = parsed.meta || parsed;
          hasFullPayload = Boolean(parsed.snapshot);
        } catch {
          meta = {};
        }
        return {
          id: String(l.id),
          name:
            String(meta.name || '') ||
            `Snapshot Nuvem #${logs.length - idx} (${
              l.createdAt ? new Date(l.createdAt).toLocaleDateString('pt-BR') : 'Hoje'
            })`,
          createdAt: l.createdAt ? l.createdAt.toISOString() : new Date().toISOString(),
          sizeKb: Number(meta.sizeKb) || Math.max(1, Math.round(Buffer.byteLength(l.detailsJson || '{}') / 1024)),
          recordCount: Number(meta.recordCount) || prods.length + ords.length + custs.length + txs.length,
          type: (meta.type === 'automatic' ? 'automatic' : 'cloud') as 'manual' | 'automatic' | 'cloud',
          hasFullPayload,
        };
      });

      res.json({ snapshots, stats });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar snapshots.');
    }
  },
);

erpRouter.post(
  '/backup/snapshots',
  requireAuth,
  requireRole(['admin'], 'backup'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const payload = await buildFullTenantBackup(tenantId);
      const serialized = JSON.stringify(payload);
      const sizeKb = Math.max(1, Math.round(Buffer.byteLength(serialized) / 1024));
      const recordCount =
        payload.categories.length +
        payload.suppliers.length +
        payload.rawMaterials.length +
        payload.products.length +
        payload.customers.length +
        payload.quotes.length +
        payload.orders.length +
        payload.productionOrders.length +
        payload.financialTransactions.length;

      const customLabel = String(req.body?.name ?? '').trim().slice(0, 80);
      const snapshotName =
        customLabel || `Snapshot Nuvem (${new Date().toLocaleString('pt-BR')})`;

      await logAudit(req, 'CREATE_CLOUD_SNAPSHOT', 'backup', tenantId, {
        meta: {
          name: snapshotName,
          sizeKb,
          recordCount,
          type: 'cloud',
          timestamp: payload.exportedAt,
        },
        snapshot: payload,
      });

      res.status(201).json({
        success: true,
        sizeKb,
        recordCount,
        message: 'Snapshot completo salvo na nuvem com sucesso!',
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao criar snapshot.');
    }
  },
);

erpRouter.get(
  '/backup/snapshots/:id/download',
  requireAuth,
  requireRole(['admin'], 'backup'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const snapshotId = Number(req.params['id']);
      if (!Number.isFinite(snapshotId)) {
        res.status(400).json({ error: 'ID de snapshot inválido.' });
        return;
      }

      const [log] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.id, snapshotId),
            eq(auditLogs.tenantId, tenantId),
            eq(auditLogs.action, 'CREATE_CLOUD_SNAPSHOT'),
          ),
        )
        .limit(1);

      if (!log) {
        res.status(404).json({ error: 'Snapshot não encontrado para esta empresa.' });
        return;
      }

      let snapshotPayload: Record<string, any> | null = null;
      try {
        const parsed = JSON.parse(log.detailsJson || '{}');
        if (parsed?.snapshot) snapshotPayload = parsed.snapshot;
      } catch {
        snapshotPayload = null;
      }

      if (!snapshotPayload) {
        snapshotPayload = await buildFullTenantBackup(tenantId);
      }

      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="snapshot-${snapshotId}-tenant-${tenantId}.json"`,
      );
      res.send(JSON.stringify(snapshotPayload, null, 2));
    } catch (err) {
      sanitizeError(res, err, 'Erro ao baixar snapshot.');
    }
  },
);

erpRouter.post(
  '/backup/snapshots/:id/restore',
  requireAuth,
  requireRole(['admin'], 'backup'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const snapshotId = Number(req.params['id']);
      if (!Number.isFinite(snapshotId)) {
        res.status(400).json({ error: 'ID de snapshot inválido.' });
        return;
      }

      const [log] = await db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.id, snapshotId),
            eq(auditLogs.tenantId, tenantId),
            eq(auditLogs.action, 'CREATE_CLOUD_SNAPSHOT'),
          ),
        )
        .limit(1);

      if (!log) {
        res.status(404).json({ error: 'Snapshot não encontrado para esta empresa.' });
        return;
      }

      let snapshotPayload: Record<string, any> | null = null;
      try {
        const parsed = JSON.parse(log.detailsJson || '{}');
        if (parsed?.snapshot) snapshotPayload = parsed.snapshot;
      } catch {
        snapshotPayload = null;
      }

      if (!snapshotPayload) {
        res.status(400).json({
          error: 'Este snapshot legado não possui payload completo. Crie um novo snapshot na nuvem.',
        });
        return;
      }

      const restored = await restoreTenantBackupData(tenantId, snapshotPayload);
      await logAudit(req, 'RESTORE_CLOUD_SNAPSHOT', 'backup', tenantId, {
        snapshotId,
        restored,
      });
      res.json({
        success: true,
        restored,
        message: 'Snapshot na nuvem restaurado integralmente com sucesso!',
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao restaurar snapshot.');
    }
  },
);


