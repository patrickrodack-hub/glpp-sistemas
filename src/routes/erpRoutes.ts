import { Router } from 'express';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { isDatabaseConfigured } from '../db/resolveDbUrl.ts';
import {
  auditLogs,
  budgetPlans,
  categories,
  companies,
  customers,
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
  stockMovements,
  suppliers,
  supportTickets,
  users,
} from '../db/schema.ts';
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
// 5. CUSTOMERS
// ============================================================
erpRouter.get(
  '/customers',
  requireAuth,
  requireRole(['admin', 'comercial', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const [rows, hiddenUsers] = await Promise.all([
        db
          .select()
          .from(customers)
          .where(eq(customers.tenantId, req.tenantId!))
          .orderBy(desc(customers.id)),
        db
          .select({ id: users.id, uid: users.uid, username: users.username })
          .from(users)
          .where(eq(users.tenantId, req.tenantId!)),
      ]);
      const hiddenUserIds = new Set(
        hiddenUsers.filter((u) => isHiddenSystemAccount(u)).map((u) => u.id),
      );
      const visibleCustomers = rows.filter((c) => {
        if (c.userId && hiddenUserIds.has(c.userId)) return false;
        const n = String(c.name ?? '').trim().toLowerCase();
        if (
          c.customerGroup === 'Equipe Interna' &&
          (n.includes('patrick pessoa') || n === 'administrador' || n === 'adm')
        ) {
          return false;
        }
        return true;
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
      if (!b.name) {
        res.status(400).json({ error: 'Nome ou Razão Social é obrigatório.' });
        return;
      }
      const code = String(b.code || `CLI-${Date.now().toString().slice(-4)}`);
      const [created] = await db
        .insert(customers)
        .values({
          tenantId: req.tenantId!,
          code,
          name: String(b.name).trim(),
          document: String(b.document ?? ''),
          phone: String(b.phone ?? ''),
          whatsapp: String(b.whatsapp ?? ''),
          email: String(b.email ?? ''),
          address: String(b.address ?? ''),
          cep: String(b.cep ?? ''),
          city: String(b.city ?? ''),
          state: String(b.state ?? ''),
          customerGroup: String(b.customerGroup ?? 'Varejo'),
          priceTableId: b.priceTableId ? Number(b.priceTableId) : null,
          creditLimit: Number(b.creditLimit ?? 0),
          paymentTerms: String(b.paymentTerms ?? 'À vista / PIX'),
          authorizedDiscount: Number(b.authorizedDiscount ?? 0),
          status: String(b.status ?? 'active'),
          notes: String(b.notes ?? ''),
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
      const [updated] = await db
        .update(customers)
        .set({
          name: String(b.name ?? '').trim(),
          document: String(b.document ?? ''),
          phone: String(b.phone ?? ''),
          whatsapp: String(b.whatsapp ?? ''),
          email: String(b.email ?? ''),
          address: String(b.address ?? ''),
          cep: String(b.cep ?? ''),
          city: String(b.city ?? ''),
          state: String(b.state ?? ''),
          customerGroup: String(b.customerGroup ?? 'Varejo'),
          priceTableId: b.priceTableId ? Number(b.priceTableId) : null,
          creditLimit: Number(b.creditLimit ?? 0),
          paymentTerms: String(b.paymentTerms ?? 'À vista / PIX'),
          authorizedDiscount: Number(b.authorizedDiscount ?? 0),
          status: String(b.status ?? 'active'),
          notes: String(b.notes ?? ''),
        })
        .where(and(eq(customers.id, id), eq(customers.tenantId, req.tenantId!)))
        .returning();
      res.json({ customer: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar cliente.');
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
// 6. SUPPLIERS
// ============================================================
erpRouter.get(
  '/suppliers',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(suppliers)
        .where(eq(suppliers.tenantId, req.tenantId!))
        .orderBy(desc(suppliers.id));
      res.json({ suppliers: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar fornecedores.');
    }
  },
);

erpRouter.post(
  '/suppliers',
  requireAuth,
  requireRole(['admin', 'estoque']),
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
          cnpj: String(b.cnpj ?? ''),
          address: String(b.address ?? ''),
          phone: String(b.phone ?? ''),
          whatsapp: String(b.whatsapp ?? ''),
          email: String(b.email ?? ''),
          commercialContact: String(b.commercialContact ?? ''),
          suppliedProductsText: String(b.suppliedProductsText ?? ''),
          paymentTerms: String(b.paymentTerms ?? '30 dias'),
          leadTimeDays: Number(b.leadTimeDays ?? 5),
          notes: String(b.notes ?? ''),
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
  requireRole(['admin', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const b = req.body;
      const [updated] = await db
        .update(suppliers)
        .set({
          legalName: String(b.legalName ?? '').trim(),
          tradeName: String(b.tradeName ?? '').trim(),
          cnpj: String(b.cnpj ?? ''),
          address: String(b.address ?? ''),
          phone: String(b.phone ?? ''),
          whatsapp: String(b.whatsapp ?? ''),
          email: String(b.email ?? ''),
          commercialContact: String(b.commercialContact ?? ''),
          suppliedProductsText: String(b.suppliedProductsText ?? ''),
          paymentTerms: String(b.paymentTerms ?? '30 dias'),
          leadTimeDays: Number(b.leadTimeDays ?? 5),
          notes: String(b.notes ?? ''),
        })
        .where(and(eq(suppliers.id, id), eq(suppliers.tenantId, req.tenantId!)))
        .returning();
      res.json({ supplier: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar fornecedor.');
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
// INTEGRATED ORDER CREATION HELPER (STORE + ERP + QUOTES)
// ============================================================
async function createIntegratedOrder(params: {
  tenantId: number;
  source: 'store' | 'erp' | 'quote';
  customerId: number | null;
  customerName: string;
  customerEmail: string;
  items: { productId: number; quantity: number; unitPrice?: number; customization?: any }[];
  discount?: number;
  freight?: number;
  couponCode?: string;
  paymentMethod?: string;
  installments?: number;
  shippingAddress?: any;
  artInstructions?: string;
  artFileUrl?: string;
  notes?: string;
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
  const resolvedItems: any[] = [];

  for (const item of params.items) {
    const prod = prodById.get(Number(item.productId));
    const qty = Math.max(1, Number(item.quantity || 1));
    const unitPrice =
      item.unitPrice !== undefined
        ? Number(item.unitPrice)
        : prod
          ? Number(prod.promoPrice ?? prod.salePrice)
          : 0;
    const unitCost = prod ? Number(prod.cost) : 0;
    const totalPrice = Number((qty * unitPrice).toFixed(2));
    subtotal += totalPrice;

    // Validate stock for physical products
    if (prod && prod.productType === 'physical' && prod.stockQty - prod.reservedQty < qty) {
      throw new Error(`Estoque insuficiente para "${prod.name}". Disponível: ${Math.max(0, prod.stockQty - prod.reservedQty)}.`);
    }

    resolvedItems.push({
      productId: prod?.id ?? null,
      productName: prod?.name ?? 'Item personalizado',
      productType: prod?.productType ?? 'physical',
      sku: prod?.sku ?? '',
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

  const discount = Number(params.discount ?? 0);
  const freight = Number(params.freight ?? 0);
  const taxAmount = Number((((subtotal - discount) * taxRate) / 100).toFixed(2));
  const total = Math.max(0, Number((subtotal - discount + freight).toFixed(2)));
  const maxProdDays = Math.max(...resolvedItems.map((i) => i.productionDays || 0), 0);
  const estDate = new Date(Date.now() + (maxProdDays + 3) * 86400000).toISOString().slice(0, 10);

  const orderNumber = `PED-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const paymentRef = `PAY-${String(Date.now()).slice(-7)}`;

  const [createdOrder] = await db
    .insert(orders)
    .values({
      tenantId,
      orderNumber,
      source: params.source,
      customerId: params.customerId,
      customerName: params.customerName,
      customerEmail: params.customerEmail,
      status: 'Aguardando pagamento',
      paymentStatus: 'pending',
      paymentMethod: params.paymentMethod ?? 'PIX',
      installments: Math.max(1, Number(params.installments ?? 1)),
      paymentReference: paymentRef,
      idempotencyKey: params.idempotencyKey ?? null,
      subtotal,
      discount,
      taxAmount,
      freight,
      total,
      couponCode: params.couponCode ?? '',
      shippingAddressJson: JSON.stringify(params.shippingAddress ?? {}),
      estimatedDelivery: estDate,
      artInstructions: params.artInstructions ?? '',
      artFileUrl: params.artFileUrl ?? '',
      timelineJson: JSON.stringify([
        {
          status: 'Compra realizada',
          date: new Date().toISOString().slice(0, 10),
          note: `Pedido registrado via ${params.source === 'store' ? 'Loja Virtual' : params.source === 'quote' ? 'Conversão de Orçamento' : 'ERP Administrativo'}`,
        },
      ]),
      notes: params.notes ?? '',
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
      category: params.source === 'store' ? 'Vendas Loja Virtual' : 'Vendas ERP',
      costCenter: 'Comercial',
      expenseNature: 'variavel',
      description: `Pedido ${orderNumber}${inst > 1 ? ` (${n}/${inst})` : ''} — ${params.customerName}`,
      amount: instAmount,
      paidAmount: 0,
      dueDate: due,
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
// 11. ORDERS & IDEMPOTENT PAYMENT CONFIRMATION
// ============================================================
erpRouter.get(
  '/orders',
  requireAuth,
  requireRole([...STAFF_ROLES]),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const allOrders = await db
        .select()
        .from(orders)
        .where(eq(orders.tenantId, tenantId))
        .orderBy(desc(orders.createdAt));

      const allItems = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.tenantId, tenantId));

      const itemsByOrder = new Map<number, typeof allItems>();
      for (const item of allItems) {
        const list = itemsByOrder.get(item.orderId) ?? [];
        list.push(item);
        itemsByOrder.set(item.orderId, list);
      }

      res.json({
        orders: allOrders.map((o) => ({
          ...o,
          items: itemsByOrder.get(o.id) ?? [],
        })),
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

    if (!Array.isArray(b.items) || b.items.length === 0) {
      res.status(400).json({ error: 'O pedido precisa ter pelo menos 1 item.' });
      return;
    }

    let customerId: number | null = b.customerId ? Number(b.customerId) : null;
    let customerName = String(b.customerName ?? dbUser.name ?? dbUser.email);
    let customerEmail = String(b.customerEmail ?? dbUser.email);

    // If customer role or storefront checkout, automatically bind to logged-in user's customer profile
    if (b.source === 'store' || dbUser.role === 'cliente') {
      const [linkedCustomer] = await db
        .select()
        .from(customers)
        .where(and(eq(customers.userId, dbUser.id), eq(customers.tenantId, tenantId)))
        .limit(1);
      if (linkedCustomer) {
        customerId = linkedCustomer.id;
        customerName = linkedCustomer.name || customerName;
        customerEmail = linkedCustomer.email || customerEmail;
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
      } else if (b.source === 'store' || dbUser.role === 'cliente') {
        discount = 0;
      }
    } else if (b.source === 'store' || dbUser.role === 'cliente') {
      discount = 0;
    }

    const createdOrder = await createIntegratedOrder({
      tenantId,
      source: b.source === 'erp' && dbUser.role !== 'cliente' ? 'erp' : 'store',
      customerId,
      customerName,
      customerEmail,
      items: b.items,
      discount,
      freight: Number(b.freight ?? 0),
      couponCode,
      paymentMethod: String(b.paymentMethod ?? 'PIX'),
      installments: Number(b.installments ?? 1),
      shippingAddress: b.shippingAddress ?? {},
      artInstructions: String(b.artInstructions ?? ''),
      artFileUrl: String(b.artFileUrl ?? ''),
      notes: String(b.notes ?? ''),
      idempotencyKey: b.idempotencyKey ? String(b.idempotencyKey) : undefined,
      actorEmail: dbUser.email,
    });

    await logAudit(req, 'CREATE_ORDER', 'orders', createdOrder.id, {
      orderNumber: createdOrder.orderNumber,
      total: createdOrder.total,
      source: createdOrder.source,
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
  requireRole(['admin', 'comercial', 'producao', 'estoque']),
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
          note: String(b.statusNote || `Status atualizado por ${req.dbUser?.email}`),
        });
      }

      const [updated] = await db
        .update(orders)
        .set({
          status: b.status ? String(b.status) : existing.status,
          trackingCode: b.trackingCode !== undefined ? String(b.trackingCode) : existing.trackingCode,
          carrier: b.carrier !== undefined ? String(b.carrier) : existing.carrier,
          estimatedDelivery:
            b.estimatedDelivery !== undefined ? String(b.estimatedDelivery) : existing.estimatedDelivery,
          artPreviewUrl:
            b.artPreviewUrl !== undefined
              ? b.artPreviewUrl
                ? sanitizeBrandImageUrl(b.artPreviewUrl, true)
                : ''
              : existing.artPreviewUrl,
          notes: b.notes !== undefined ? String(b.notes) : existing.notes,
          timelineJson: JSON.stringify(timeline),
          updatedAt: new Date(),
        })
        .where(eq(orders.id, id))
        .returning();

      await logAudit(req, 'UPDATE_ORDER', 'orders', id, { status: updated.status, trackingCode: updated.trackingCode });
      res.json({ order: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar pedido.');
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
// 13. PURCHASE ORDERS (PEDIDOS DE COMPRA + RECEBIMENTO INTEGRADO)
// ============================================================
erpRouter.get(
  '/purchases',
  requireAuth,
  requireRole(['admin', 'estoque', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.tenantId, req.tenantId!))
        .orderBy(desc(purchaseOrders.createdAt));
      res.json({ purchaseOrders: rows });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao listar pedidos de compra.');
    }
  },
);

erpRouter.post(
  '/purchases',
  requireAuth,
  requireRole(['admin', 'estoque']),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const b = req.body;
      const items = Array.isArray(b.items) ? b.items : [];
      if (items.length === 0) {
        res.status(400).json({ error: 'Adicione ao menos um item ao pedido de compra.' });
        return;
      }
      const subtotal = items.reduce((a: number, i: any) => a + Number(i.quantity) * Number(i.unitCost), 0);
      const freight = Number(b.freight ?? 0);
      const total = subtotal + freight;

      let supplierName = String(b.supplierName ?? '');
      if (b.supplierId && !supplierName) {
        const [s] = await db.select().from(suppliers).where(eq(suppliers.id, Number(b.supplierId))).limit(1);
        if (s) supplierName = s.tradeName;
      }

      const poNumber = `PC-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
      const [created] = await db
        .insert(purchaseOrders)
        .values({
          tenantId,
          poNumber,
          supplierId: b.supplierId ? Number(b.supplierId) : null,
          supplierName,
          status: String(b.status ?? 'ordered'),
          itemsJson: JSON.stringify(items),
          supplierQuotesJson: JSON.stringify(Array.isArray(b.supplierQuotes) ? b.supplierQuotes : []),
          subtotal,
          freight,
          total,
          paymentTerms: String(b.paymentTerms ?? '30 dias'),
          expectedDate: String(b.expectedDate ?? new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)),
          notes: String(b.notes ?? ''),
        })
        .returning();

      await logAudit(req, 'CREATE_PURCHASE_ORDER', 'purchase_orders', created.id, { poNumber, total });
      res.status(201).json({ purchaseOrder: created });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao emitir pedido de compra.');
    }
  },
);

erpRouter.post(
  '/purchases/:id/receive',
  requireAuth,
  requireRole(['admin', 'estoque']),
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
      if (po.status === 'received') {
        res.status(409).json({ error: 'Este pedido de compra já foi recebido.' });
        return;
      }

      const items = safeParseJson<any[]>(po.itemsJson, []);
      for (const item of items) {
        const qty = Number(item.quantity || 0);
        const unitCost = Number(item.unitCost || 0);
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
              notes: `Recebimento Pedido de Compra ${po.poNumber}`,
              createdBy: req.dbUser?.email ?? 'sistema',
            });
          }
        }
      }

      // Generate linked Accounts Payable automatically
      const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      await db.insert(financialTransactions).values({
        tenantId,
        type: 'payable',
        category: 'Compra de Matéria-Prima',
        costCenter: 'Produção',
        expenseNature: 'variavel',
        description: `Compra ${po.poNumber} — ${po.supplierName}`,
        amount: po.total,
        paidAmount: 0,
        dueDate,
        status: 'pending',
        paymentMethod: 'Boleto',
        referenceType: 'purchase',
        referenceId: po.id,
        supplierId: po.supplierId,
      });

      const [updated] = await db
        .update(purchaseOrders)
        .set({ status: 'received', receivedAt: new Date() })
        .where(eq(purchaseOrders.id, po.id))
        .returning();

      await logAudit(req, 'RECEIVE_PURCHASE_ORDER', 'purchase_orders', po.id, { poNumber: po.poNumber, total: po.total });
      res.json({ purchaseOrder: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao receber mercadorias do pedido de compra.');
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
// 15. FINANCIAL CONTROL (AP, AR, CASH FLOW, DRE)
// ============================================================
erpRouter.get(
  '/finance',
  requireAuth,
  requireRole(['admin', 'financeiro'], 'finance'),
  async (req: AuthRequest, res) => {
    try {
      const tenantId = req.tenantId!;
      const rows = await db
        .select()
        .from(financialTransactions)
        .where(eq(financialTransactions.tenantId, tenantId))
        .orderBy(desc(financialTransactions.dueDate), desc(financialTransactions.id));

      const todayStr = new Date().toISOString().slice(0, 10);
      const enriched = rows.map((t) => ({
        ...t,
        computedStatus:
          t.status === 'pending' && t.dueDate < todayStr ? 'overdue' : t.status,
      }));

      const totalReceived = enriched
        .filter((t) => t.type === 'receivable' && t.status === 'paid')
        .reduce((a, t) => a + t.paidAmount, 0);
      const totalPaid = enriched
        .filter((t) => t.type === 'payable' && t.status === 'paid')
        .reduce((a, t) => a + t.paidAmount, 0);
      const pendingReceivable = enriched
        .filter((t) => t.type === 'receivable' && t.status === 'pending')
        .reduce((a, t) => a + t.amount, 0);
      const pendingPayable = enriched
        .filter((t) => t.type === 'payable' && t.status === 'pending')
        .reduce((a, t) => a + t.amount, 0);
      const overdueReceivable = enriched
        .filter((t) => t.type === 'receivable' && t.computedStatus === 'overdue')
        .reduce((a, t) => a + t.amount, 0);

      res.json({
        transactions: enriched,
        summary: {
          totalReceived,
          totalPaid,
          balance: totalReceived - totalPaid,
          pendingReceivable,
          pendingPayable,
          projectedBalance: totalReceived - totalPaid + pendingReceivable - pendingPayable,
          overdueReceivable,
        },
      });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao carregar lançamentos financeiros.');
    }
  },
);

erpRouter.post(
  '/finance',
  requireAuth,
  requireRole(['admin', 'financeiro']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body;
      if (!b.description || !b.amount || !b.dueDate) {
        res.status(400).json({ error: 'Descrição, valor e vencimento são obrigatórios.' });
        return;
      }
      const isPaid = b.status === 'paid';
      const [created] = await db
        .insert(financialTransactions)
        .values({
          tenantId: req.tenantId!,
          type: b.type === 'receivable' ? 'receivable' : 'payable',
          category: String(b.category ?? 'Despesas Administrativas'),
          costCenter: String(b.costCenter ?? 'Administrativo'),
          expenseNature: String(b.expenseNature ?? 'fixa'),
          description: String(b.description).trim(),
          amount: Number(b.amount),
          paidAmount: isPaid ? Number(b.amount) : 0,
          dueDate: String(b.dueDate),
          paidAt: isPaid ? String(b.paidAt || new Date().toISOString().slice(0, 10)) : null,
          status: isPaid ? 'paid' : 'pending',
          paymentMethod: String(b.paymentMethod ?? 'PIX'),
          reconciled: Boolean(b.reconciled ?? isPaid),
          referenceType: 'manual',
        })
        .returning();

      await logAudit(req, 'CREATE_FINANCIAL_TX', 'financial_transactions', created.id, {
        type: created.type,
        amount: created.amount,
      });
      res.status(201).json({ transaction: created });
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
      const markPaid = b.status === 'paid';
      const [updated] = await db
        .update(financialTransactions)
        .set({
          status: b.status ? String(b.status) : existing.status,
          paidAmount: markPaid ? existing.amount : b.paidAmount !== undefined ? Number(b.paidAmount) : existing.paidAmount,
          paidAt: markPaid ? new Date().toISOString().slice(0, 10) : existing.paidAt,
          reconciled: b.reconciled !== undefined ? Boolean(b.reconciled) : markPaid ? true : existing.reconciled,
        })
        .where(eq(financialTransactions.id, id))
        .returning();

      await logAudit(req, 'UPDATE_FINANCIAL_TX', 'financial_transactions', id, { status: updated.status });
      res.json({ transaction: updated });
    } catch (err) {
      sanitizeError(res, err, 'Erro ao atualizar lançamento financeiro.');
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
  ]);

  const tenantOrderIds = ords.map((o) => o.id);
  const tenantOrderItems =
    tenantOrderIds.length > 0
      ? await db.select().from(orderItems).where(inArray(orderItems.orderId, tenantOrderIds))
      : [];

  return {
    version: '2.0',
    exportedAt: new Date().toISOString(),
    tenantId,
    company: comp[0] || null,
    users: usr.map(sanitizeUser),
    categories: cats,
    suppliers: supps,
    rawMaterials: raws,
    priceTables: prices,
    products: prods,
    customers: custs,
    quotes: qts,
    orders: ords,
    orderItems: tenantOrderItems,
    productionOrders: prodOrds,
    purchaseOrders: purch,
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
          paidAt: tx.paidAt ? String(tx.paidAt) : null,
          status: String(tx.status ?? 'pending'),
          paymentMethod: String(tx.paymentMethod ?? 'PIX'),
          reconciled: Boolean(tx.reconciled),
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


