import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  budgetPlans,
  categories,
  companies,
  customers,
  financialTransactions,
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
} from './schema.ts';

// Root-relative paths to generated editorial studio images
export const STUDIO_IMAGES = {
  hero: '/src/assets/images/hero_corporate_photo_studio_1797518853723.jpg',
  magnets: '/src/assets/images/prod_photo_magnets_badges_1797518851342.jpg',
  restoration: '/src/assets/images/prod_photo_restoration_1797518853293.jpg',
  poster: '/src/assets/images/prod_fineart_poster_1797516745915.jpg',
  cards: '/src/assets/images/prod_business_cards_1797516746386.jpg',
  stickers: '/src/assets/images/prod_vinyl_stickers_1797516747604.jpg',
  kit: '/src/assets/images/prod_branding_kit_1797516752249.jpg',
  digital: '/src/assets/images/prod_digital_pack_1797516748872.jpg',
};

let ensuredPhotoProducts = false;

export async function ensurePhotoStudioProducts(tenantId: number): Promise<void> {
  if (ensuredPhotoProducts) return;

  const existingCats = await db
    .select()
    .from(categories)
    .where(eq(categories.tenantId, tenantId));

  let photoCat = existingCats.find((c) => c.slug === 'materiais-fotograficos');
  if (!photoCat) {
    const [insertedCat] = await db
      .insert(categories)
      .values({
        tenantId,
        name: 'Materiais Fotográficos',
        slug: 'materiais-fotograficos',
        description: 'Restauração de fotos antigas, revelação profissional, ímãs para geladeira e broches personalizados',
      })
      .returning();
    photoCat = insertedCat;
  }

  const existingProds = await db
    .select({ sku: products.sku })
    .from(products)
    .where(eq(products.tenantId, tenantId));
  const skus = new Set(existingProds.map((p) => p.sku));

  const newPhotoProducts = [];
  if (!skus.has('SRV-RESTAURA-FOTO')) {
    newPhotoProducts.push({
      tenantId,
      code: 'FOT-001',
      sku: 'SRV-RESTAURA-FOTO',
      name: 'Recuperação e Restauração Profissional de Fotos Antigas',
      description:
        'Restauração digital artesanal de fotografias danificadas, rasgadas ou desbotadas com correção cromática, ampliação em alta definição e opção de revelação em papel fotográfico archival.',
      categoryId: photoCat.id,
      subcategory: 'Restauração Fotográfica',
      brand: 'Estúdio Croma',
      productType: 'service',
      imageUrl: STUDIO_IMAGES.restoration,
      galleryJson: JSON.stringify([STUDIO_IMAGES.restoration, STUDIO_IMAGES.hero]),
      unit: 'srv',
      rawMaterialCost: 8,
      productionCost: 15,
      laborCost: 42,
      operationalCost: 10,
      additionalCost: 4,
      taxPercent: 6,
      cost: 79,
      salePrice: 169,
      promoPrice: 139,
      profitMargin: 43.17,
      stockQty: 99,
      reservedQty: 0,
      minStock: 0,
      weightKg: 0.15,
      dimensions: 'Arquivo Digital HD + Impressão 15x21cm',
      productionDays: 2,
      variationsJson: JSON.stringify(['Somente Arquivo Digital HD', 'Digital HD + Foto Impressa 15x21cm', 'Digital HD + Foto 20x30cm']),
      customizationOptionsJson: JSON.stringify({
        allowText: true,
        allowFileUpload: true,
        requiresProofApproval: true,
        acceptedFormats: ['JPG', 'PNG', 'TIFF', 'PDF'],
      }),
      featured: true,
      active: true,
      isDemo: true,
    });
  }

  if (!skus.has('FOT-IMA-BROCHE')) {
    newPhotoProducts.push({
      tenantId,
      code: 'FOT-002',
      sku: 'FOT-IMA-BROCHE',
      name: 'Ímãs para Geladeira & Broches Personalizados com Foto (Kit 12 un.)',
      description:
        'Kit corporativo e comemorativo com ímãs fotográficos de manta magnética total e broches metálicos personalizados com laminação brilhante de alta durabilidade.',
      categoryId: photoCat.id,
      subcategory: 'Foto Produtos',
      brand: 'Estúdio Croma',
      productType: 'personalized',
      imageUrl: STUDIO_IMAGES.magnets,
      galleryJson: JSON.stringify([STUDIO_IMAGES.magnets, STUDIO_IMAGES.hero]),
      unit: 'kit',
      rawMaterialCost: 22,
      productionCost: 10,
      laborCost: 12,
      operationalCost: 6,
      additionalCost: 4,
      taxPercent: 6,
      cost: 54,
      salePrice: 129,
      promoPrice: 109,
      profitMargin: 50.46,
      stockQty: 48,
      reservedQty: 0,
      minStock: 10,
      weightKg: 0.3,
      dimensions: '18x14x4 cm',
      productionDays: 2,
      variationsJson: JSON.stringify(['6 Ímãs + 6 Broches (45mm)', '12 Ímãs Fotográficos Polaroid', '12 Broches Corporativos']),
      customizationOptionsJson: JSON.stringify({
        allowText: true,
        allowFileUpload: true,
        requiresProofApproval: true,
        acceptedFormats: ['JPG', 'PNG', 'PDF', 'SVG'],
      }),
      featured: true,
      active: true,
      isDemo: true,
    });
  }

  if (newPhotoProducts.length > 0) {
    await db.insert(products).values(newPhotoProducts);
  }
  ensuredPhotoProducts = true;
}

export async function ensureInitialSeed(): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(companies);

  if (count > 0) {
    const first = await db.select({ id: companies.id }).from(companies).limit(1);
    await ensurePhotoStudioProducts(first[0].id);
    return first[0].id;
  }

  const tid = await seedDemoTenant();
  await ensurePhotoStudioProducts(tid);
  return tid;
}

export async function seedDemoTenant(existingTenantId?: number): Promise<number> {
  let tenantId = existingTenantId;

  if (!tenantId) {
    const [company] = await db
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
        socialLinksJson: JSON.stringify({
          instagram: '@estudiocroma',
          behance: 'behance.net/estudiocroma',
        }),
        logoUrl: '/icon.svg',
        bankInfoJson: JSON.stringify({
          banco: 'Banco Itaú (341)',
          agencia: '0412',
          conta: '88291-4',
          titular: 'Estúdio Croma Artes Digitais e Impressão Ltda',
        }),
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
      .returning();
    tenantId = company.id;
  }

  // Categories
  const existingCats = await db
    .select()
    .from(categories)
    .where(eq(categories.tenantId, tenantId));

  let catFineArtId: number;
  let catPapelariaId: number;
  let catAdesivosId: number;
  let catDigitalId: number;
  let catKitsId: number;
  let catServicosId: number;

  if (existingCats.length === 0) {
    const insertedCats = await db
      .insert(categories)
      .values([
        {
          tenantId,
          name: 'Fine Art & Pôsteres',
          slug: 'fine-art',
          description: 'Impressões giclée em papel algodão museológico',
        },
        {
          tenantId,
          name: 'Papelaria Premium',
          slug: 'papelaria',
          description: 'Cartões de visita, convites e impressos de alta gramatura',
        },
        {
          tenantId,
          name: 'Adesivos & Vinil',
          slug: 'adesivos',
          description: 'Adesivos com corte eletrônico especial e vinil à prova d’água',
        },
        {
          tenantId,
          name: 'Artes Digitais',
          slug: 'artes-digitais',
          description: 'Pacotes vetoriais, templates editáveis e arquivos para download imediato',
        },
        {
          tenantId,
          name: 'Kits Gráficos',
          slug: 'kits',
          description: 'Combos completos para marcas, eventos e lançamentos',
        },
        {
          tenantId,
          name: 'Serviços de Criação',
          slug: 'servicos',
          description: 'Criação de identidade visual, fechamento de arquivo e arte sob medida',
        },
      ])
      .returning();

    catFineArtId = insertedCats[0].id;
    catPapelariaId = insertedCats[1].id;
    catAdesivosId = insertedCats[2].id;
    catDigitalId = insertedCats[3].id;
    catKitsId = insertedCats[4].id;
    catServicosId = insertedCats[5].id;
  } else {
    catFineArtId = existingCats[0]?.id ?? 1;
    catPapelariaId = existingCats[1]?.id ?? catFineArtId;
    catAdesivosId = existingCats[2]?.id ?? catFineArtId;
    catDigitalId = existingCats[3]?.id ?? catFineArtId;
    catKitsId = existingCats[4]?.id ?? catFineArtId;
    catServicosId = existingCats[5]?.id ?? catFineArtId;
  }

  // Price Tables
  const existingTables = await db
    .select()
    .from(priceTables)
    .where(eq(priceTables.tenantId, tenantId));

  let varejoTableId: number;
  let atacadoTableId: number;

  if (existingTables.length === 0) {
    const insertedTables = await db
      .insert(priceTables)
      .values([
        {
          tenantId,
          name: 'Tabela Varejo Padrão',
          tableType: 'varejo',
          pricingMode: 'margin',
          percentValue: 55,
          discountPercent: 0,
          minQuantity: 1,
          requiresApprovalAboveDiscount: 10,
          active: true,
        },
        {
          tenantId,
          name: 'Tabela Atacado / Agências',
          tableType: 'atacado',
          pricingMode: 'margin',
          percentValue: 38,
          discountPercent: 12,
          minQuantity: 10,
          requiresApprovalAboveDiscount: 20,
          active: true,
        },
        {
          tenantId,
          name: 'Tabela Revendedores',
          tableType: 'revendedor',
          pricingMode: 'markup',
          percentValue: 65,
          discountPercent: 18,
          minQuantity: 5,
          requiresApprovalAboveDiscount: 25,
          active: true,
        },
        {
          tenantId,
          name: 'Tabela Promocional Kits',
          tableType: 'kit',
          pricingMode: 'margin',
          percentValue: 48,
          discountPercent: 15,
          minQuantity: 1,
          requiresApprovalAboveDiscount: 15,
          active: true,
        },
      ])
      .returning();
    varejoTableId = insertedTables[0].id;
    atacadoTableId = insertedTables[1].id;
  } else {
    varejoTableId = existingTables[0].id;
    atacadoTableId = existingTables[1]?.id ?? varejoTableId;
  }

  // Suppliers (Demo)
  const [sup1, sup2] = await db
    .insert(suppliers)
    .values([
      {
        tenantId,
        code: 'FOR-001',
        legalName: 'Papéis Especiais Atlântica S.A. (Exemplo)',
        tradeName: 'Atlântica Papéis Fine Art',
        cnpj: '19.382.110/0001-92',
        address: 'Av. Presidente Wilson, 4120 — São Paulo, SP',
        phone: '(11) 2901-4400',
        whatsapp: '(11) 98210-4400',
        email: 'vendas@atlanticapapeis.exemplo.br',
        commercialContact: 'Ricardo Mendes',
        suppliedProductsText: 'Papel Algodão 310g, Cartão 600g, Papel Fotográfico Matte',
        paymentTerms: '30/60 dias',
        leadTimeDays: 3,
        isDemo: true,
      },
      {
        tenantId,
        code: 'FOR-002',
        legalName: 'CromaTech Insumos e Tintas Pigmentadas Ltda (Exemplo)',
        tradeName: 'CromaTech Suprimentos',
        cnpj: '27.491.008/0001-14',
        address: 'Rua Barão de Campinas, 610 — São Paulo, SP',
        phone: '(11) 3224-9100',
        whatsapp: '(11) 97102-9100',
        email: 'comercial@cromatech.exemplo.br',
        commercialContact: 'Camila Ferreira',
        suppliedProductsText: 'Tintas Pigmentadas Archival, Vinil Adesivo Fosco, Embalagens Rígidas',
        paymentTerms: '28 dias',
        leadTimeDays: 2,
        isDemo: true,
      },
    ])
    .returning();

  // Raw Materials (Demo)
  const [rmCotton, rmCard600, rmInk, rmVinyl, rmBox] = await db
    .insert(rawMaterials)
    .values([
      {
        tenantId,
        code: 'MP-001',
        description: 'Papel Algodão Fine Art 310g A3 (Exemplo)',
        category: 'Papéis Especiais',
        unit: 'fl',
        quantity: 140,
        minStock: 40,
        maxStock: 300,
        acquisitionCost: 14.5,
        avgCost: 14.2,
        supplierId: sup1.id,
        location: 'Estante A1 — Climatizada',
        isDemo: true,
      },
      {
        tenantId,
        code: 'MP-002',
        description: 'Cartão Algodão 600g Preto/Branco (Exemplo)',
        category: 'Papéis Especiais',
        unit: 'fl',
        quantity: 28,
        minStock: 35,
        maxStock: 200,
        acquisitionCost: 19.0,
        avgCost: 18.6,
        supplierId: sup1.id,
        location: 'Estante A2',
        isDemo: true,
      },
      {
        tenantId,
        code: 'MP-003',
        description: 'Tinta Pigmentada Ultrachrome 700ml (Exemplo)',
        category: 'Tintas',
        unit: 'un',
        quantity: 6,
        minStock: 8,
        maxStock: 24,
        acquisitionCost: 420.0,
        avgCost: 412.5,
        supplierId: sup2.id,
        location: 'Armário B1',
        isDemo: true,
      },
      {
        tenantId,
        code: 'MP-004',
        description: 'Vinil Adesivo Polimérico Fosco (m²)',
        category: 'Vinis e Lonas',
        unit: 'm2',
        quantity: 52,
        minStock: 20,
        maxStock: 120,
        acquisitionCost: 26.0,
        avgCost: 25.4,
        supplierId: sup2.id,
        location: 'Rack Bobinas C1',
        isDemo: true,
      },
      {
        tenantId,
        code: 'MP-005',
        description: 'Caixa Rígida Apresentação Grafite A4',
        category: 'Embalagens',
        unit: 'un',
        quantity: 45,
        minStock: 15,
        maxStock: 100,
        acquisitionCost: 28.0,
        avgCost: 27.5,
        supplierId: sup2.id,
        location: 'Mezanino D3',
        isDemo: true,
      },
    ])
    .returning();

  // Products (Unified ERP + Storefront)
  const [pPoster, pCards, pStickers, pDigital, pService, pKit] = await db
    .insert(products)
    .values([
      {
        tenantId,
        code: 'PRD-001',
        sku: 'FA-BAUHAUS-A3',
        name: 'Pôster Fine Art Bauhaus Geométrico (A3)',
        description:
          'Impressão giclée de alta definição com pigmentos minerais em papel 100% algodão 310g/m² com durabilidade museológica superior a 100 anos.',
        categoryId: catFineArtId,
        subcategory: 'Giclée A3',
        brand: 'Estúdio Croma',
        productType: 'physical',
        imageUrl: STUDIO_IMAGES.poster,
        galleryJson: JSON.stringify([STUDIO_IMAGES.poster, STUDIO_IMAGES.hero]),
        unit: 'un',
        rawMaterialCost: 24,
        productionCost: 12,
        laborCost: 14,
        operationalCost: 8,
        additionalCost: 4,
        taxPercent: 6,
        cost: 62,
        salePrice: 189,
        promoPrice: 159,
        profitMargin: 61.0,
        stockQty: 34,
        reservedQty: 2,
        minStock: 8,
        weightKg: 0.35,
        dimensions: '42x30x3 cm',
        productionDays: 2,
        variationsJson: JSON.stringify(['A3 (29,7x42cm)', 'A2 (42x59,4cm)', 'Com Paspatur']),
        featured: true,
        active: true,
        isDemo: true,
      },
      {
        tenantId,
        code: 'PRD-002',
        sku: 'PAP-CARD-600G',
        name: 'Cartões de Visita Algodão 600g (100 un.)',
        description:
          'Cartões de visita artesanais em papel algodão 600g com baixo relevo seco e pintura lateral metálica opcional. Envie sua arte ou solicite conferência.',
        categoryId: catPapelariaId,
        subcategory: 'Cartões de Visita',
        brand: 'Estúdio Croma',
        productType: 'personalized',
        imageUrl: STUDIO_IMAGES.cards,
        galleryJson: JSON.stringify([STUDIO_IMAGES.cards]),
        unit: 'cx',
        rawMaterialCost: 58,
        productionCost: 34,
        laborCost: 28,
        operationalCost: 14,
        additionalCost: 6,
        taxPercent: 6,
        cost: 140,
        salePrice: 320,
        promoPrice: null,
        profitMargin: 56.25,
        stockQty: 22,
        reservedQty: 1,
        minStock: 5,
        weightKg: 0.45,
        dimensions: '10x7x5 cm',
        productionDays: 4,
        variationsJson: JSON.stringify(['Obsidiana 600g', 'Algodão Off-White 600g', 'Pintura Lateral Ouro']),
        customizationOptionsJson: JSON.stringify({
          allowText: true,
          allowFileUpload: true,
          requiresProofApproval: true,
          acceptedFormats: ['PDF', 'AI', 'PNG 300dpi', 'SVG'],
        }),
        featured: true,
        active: true,
        isDemo: true,
      },
      {
        tenantId,
        code: 'PRD-003',
        sku: 'ADE-VINIL-50',
        name: 'Adesivos Vinil Corte Especial (50 un.)',
        description:
          'Adesivos em vinil polimérico resistente à água e raios UV com recorte eletrônico de precisão no contorno da sua arte.',
        categoryId: catAdesivosId,
        subcategory: 'Corte Especial',
        brand: 'Estúdio Croma',
        productType: 'personalized',
        imageUrl: STUDIO_IMAGES.stickers,
        galleryJson: JSON.stringify([STUDIO_IMAGES.stickers]),
        unit: 'pct',
        rawMaterialCost: 18,
        productionCost: 11,
        laborCost: 9,
        operationalCost: 5,
        additionalCost: 2,
        taxPercent: 6,
        cost: 45,
        salePrice: 118,
        promoPrice: 98,
        profitMargin: 54.08,
        stockQty: 60,
        reservedQty: 0,
        minStock: 10,
        weightKg: 0.2,
        dimensions: '20x15x2 cm',
        productionDays: 2,
        variationsJson: JSON.stringify(['Fosco Acetinado', 'Brilho UV', 'Transparente']),
        customizationOptionsJson: JSON.stringify({
          allowText: true,
          allowFileUpload: true,
          requiresProofApproval: true,
          acceptedFormats: ['PDF', 'SVG', 'PNG'],
        }),
        featured: true,
        active: true,
        isDemo: true,
      },
      {
        tenantId,
        code: 'PRD-004',
        sku: 'DIG-PACK-EDIT',
        name: 'Pack Editorial Vetorial — 48 Artes Digitais',
        description:
          'Coleção completa com 48 ilustrações vetoriais modulares, pôsteres tipográficos e templates editáveis em SVG, PDF vetorial e Figma. Liberação imediata após pagamento.',
        categoryId: catDigitalId,
        subcategory: 'Packs Vetoriais',
        brand: 'Estúdio Croma',
        productType: 'digital',
        imageUrl: STUDIO_IMAGES.digital,
        galleryJson: JSON.stringify([STUDIO_IMAGES.digital]),
        unit: 'lic',
        rawMaterialCost: 0,
        productionCost: 8,
        laborCost: 12,
        operationalCost: 4,
        additionalCost: 0,
        taxPercent: 6,
        cost: 24,
        salePrice: 149,
        promoPrice: 119,
        profitMargin: 79.83,
        stockQty: 999,
        reservedQty: 0,
        minStock: 0,
        weightKg: 0,
        dimensions: 'Download Digital (ZIP 420MB)',
        productionDays: 0,
        digitalFileUrl: '/api/digital-asset/pack-editorial-vetorial-v1.txt',
        variationsJson: JSON.stringify(['Licença Comercial Individual', 'Licença Estúdio (até 5 usuários)']),
        featured: true,
        active: true,
        isDemo: true,
      },
      {
        tenantId,
        code: 'PRD-005',
        sku: 'SRV-ARTE-BRAND',
        name: 'Serviço de Criação de Arte e Fechamento Gráfico',
        description:
          'Desenvolvimento completo de arte final para impressão profissional, calibração CMYK, sangria, faca especial e envio de prova digital para aprovação.',
        categoryId: catServicosId,
        subcategory: 'Design Gráfico',
        brand: 'Estúdio Croma',
        productType: 'service',
        imageUrl: STUDIO_IMAGES.hero,
        galleryJson: JSON.stringify([STUDIO_IMAGES.hero]),
        unit: 'srv',
        rawMaterialCost: 0,
        productionCost: 20,
        laborCost: 110,
        operationalCost: 20,
        additionalCost: 0,
        taxPercent: 6,
        cost: 150,
        salePrice: 390,
        promoPrice: null,
        profitMargin: 61.54,
        stockQty: 99,
        reservedQty: 0,
        minStock: 0,
        weightKg: 0,
        dimensions: 'Entrega Digital + Prova',
        productionDays: 3,
        variationsJson: JSON.stringify(['Peça Única', 'Pacote 3 Peças Coordenadas']),
        customizationOptionsJson: JSON.stringify({
          allowText: true,
          allowFileUpload: true,
          requiresProofApproval: true,
        }),
        featured: false,
        active: true,
        isDemo: true,
      },
      {
        tenantId,
        code: 'KIT-001',
        sku: 'KIT-IDENTIDADE-PRO',
        name: 'Kit Material Gráfico Completo (Cartões + Adesivos + Pôster)',
        description:
          'Kit promocional para marcas e estúdios: 100 cartões de visita em algodão 600g, 50 adesivos em vinil com corte especial e 1 pôster Fine Art A3 embalados em caixa rígida.',
        categoryId: catKitsId,
        subcategory: 'Kits Corporativos',
        brand: 'Estúdio Croma',
        productType: 'kit',
        imageUrl: STUDIO_IMAGES.kit,
        galleryJson: JSON.stringify([STUDIO_IMAGES.kit, STUDIO_IMAGES.cards]),
        unit: 'kit',
        rawMaterialCost: 128,
        productionCost: 57,
        laborCost: 51,
        operationalCost: 27,
        additionalCost: 12,
        taxPercent: 6,
        cost: 247,
        salePrice: 549,
        promoPrice: 489,
        profitMargin: 49.49,
        stockQty: 15,
        reservedQty: 0,
        minStock: 3,
        weightKg: 1.2,
        dimensions: '35x25x8 cm',
        productionDays: 5,
        variationsJson: JSON.stringify(['Caixa Grafite', 'Caixa Kraft Natural']),
        customizationOptionsJson: JSON.stringify({
          allowText: true,
          allowFileUpload: true,
          requiresProofApproval: true,
        }),
        featured: true,
        active: true,
        isDemo: true,
      },
    ])
    .returning();

  // Kit composition (Kit = 1x Cartões + 1x Adesivos + 1x Pôster)
  await db.insert(kitItems).values([
    { tenantId, kitProductId: pKit.id, componentProductId: pCards.id, quantity: 1 },
    { tenantId, kitProductId: pKit.id, componentProductId: pStickers.id, quantity: 1 },
    { tenantId, kitProductId: pKit.id, componentProductId: pPoster.id, quantity: 1 },
  ]);

  // Bill of Materials (Ficha Técnica)
  await db.insert(productBom).values([
    { tenantId, productId: pPoster.id, rawMaterialId: rmCotton.id, quantityRequired: 1 },
    { tenantId, productId: pPoster.id, rawMaterialId: rmInk.id, quantityRequired: 0.05 },
    { tenantId, productId: pCards.id, rawMaterialId: rmCard600.id, quantityRequired: 2 },
    { tenantId, productId: pStickers.id, rawMaterialId: rmVinyl.id, quantityRequired: 0.5 },
    { tenantId, productId: pKit.id, rawMaterialId: rmBox.id, quantityRequired: 1 },
  ]);

  // Sample Customers (Demo)
  const [cust1, cust2] = await db
    .insert(customers)
    .values([
      {
        tenantId,
        code: 'CLI-0001',
        name: 'Veridian Arquitetura & Interiores (Exemplo)',
        document: '38.112.904/0001-22',
        phone: '(11) 3088-2190',
        whatsapp: '(11) 99123-2190',
        email: 'compras@veridianarq.exemplo.br',
        address: 'Alameda Gabriel Monteiro da Silva, 1280',
        cep: '01442-001',
        city: 'São Paulo',
        state: 'SP',
        customerGroup: 'Corporativo',
        priceTableId: atacadoTableId,
        creditLimit: 15000,
        paymentTerms: '30 dias',
        authorizedDiscount: 10,
        status: 'active',
        notes: 'Cliente recorrente de kits de identidade e impressões Fine Art.',
        isDemo: true,
      },
      {
        tenantId,
        code: 'CLI-0002',
        name: 'Marina Duarte — Ilustradora (Exemplo)',
        document: '389.412.778-09',
        phone: '(21) 99812-4410',
        whatsapp: '(21) 99812-4410',
        email: 'marina@duartearte.exemplo.br',
        address: 'Rua Dias Ferreira, 240 — Leblon',
        cep: '22431-050',
        city: 'Rio de Janeiro',
        state: 'RJ',
        customerGroup: 'Varejo',
        priceTableId: varejoTableId,
        creditLimit: 3000,
        paymentTerms: 'PIX / Cartão',
        authorizedDiscount: 5,
        status: 'active',
        notes: 'Encomenda tiragens limitadas em papel algodão 310g.',
        isDemo: true,
      },
    ])
    .returning();

  const today = new Date();
  const isoDate = (offsetDays: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  };

  // Sample Orders (Demo)
  const [ord1, ord2] = await db
    .insert(orders)
    .values([
      {
        tenantId,
        orderNumber: 'PED-2026-0001',
        source: 'store',
        customerId: cust1.id,
        customerName: cust1.name,
        customerEmail: cust1.email,
        status: 'Em produção',
        paymentStatus: 'confirmed',
        paymentMethod: 'PIX',
        installments: 1,
        paymentReference: 'PIX-DEMO-9012',
        subtotal: 978,
        discount: 0,
        taxAmount: 58.68,
        freight: 32,
        total: 1010,
        trackingCode: 'BR884120934SP',
        carrier: 'Jadlog Expresso',
        estimatedDelivery: isoDate(4),
        artInstructions: 'Aplicar logotipo Veridian centralizado com baixo relevo seco.',
        artFileUrl: 'veridian-identidade-final.pdf',
        artPreviewUrl: STUDIO_IMAGES.kit,
        artApproved: true,
        artApprovedAt: today,
        timelineJson: JSON.stringify([
          { status: 'Compra realizada', date: isoDate(-2), note: 'Pedido criado pela Loja Virtual (Exemplo)' },
          { status: 'Pagamento confirmado', date: isoDate(-2), note: 'PIX confirmado automaticamente' },
          { status: 'Em produção', date: isoDate(-1), note: 'Arte aprovada pelo cliente e enviada para impressão' },
        ]),
        isDemo: true,
      },
      {
        tenantId,
        orderNumber: 'PED-2026-0002',
        source: 'erp',
        customerId: cust2.id,
        customerName: cust2.name,
        customerEmail: cust2.email,
        status: 'Entregue',
        paymentStatus: 'confirmed',
        paymentMethod: 'Cartão de Crédito',
        installments: 3,
        paymentReference: 'CRD-DEMO-4421',
        subtotal: 437,
        discount: 0,
        taxAmount: 26.22,
        freight: 24,
        total: 461,
        trackingCode: 'BR771029481RJ',
        carrier: 'Correios SEDEX',
        estimatedDelivery: isoDate(-3),
        timelineJson: JSON.stringify([
          { status: 'Compra realizada', date: isoDate(-8), note: 'Pedido lançado no ERP (Exemplo)' },
          { status: 'Pagamento confirmado', date: isoDate(-8), note: 'Cartão aprovado em 3x' },
          { status: 'Enviado', date: isoDate(-5), note: 'Despachado via SEDEX' },
          { status: 'Entregue', date: isoDate(-3), note: 'Recebido pelo destinatário' },
        ]),
        isDemo: true,
      },
    ])
    .returning();

  await db.insert(orderItems).values([
    {
      tenantId,
      orderId: ord1.id,
      productId: pKit.id,
      productName: pKit.name,
      productType: 'kit',
      sku: pKit.sku,
      imageUrl: pKit.imageUrl,
      quantity: 2,
      unitPrice: 489,
      unitCost: 247,
      totalPrice: 978,
    },
    {
      tenantId,
      orderId: ord2.id,
      productId: pPoster.id,
      productName: pPoster.name,
      productType: 'physical',
      sku: pPoster.sku,
      imageUrl: pPoster.imageUrl,
      quantity: 2,
      unitPrice: 159,
      unitCost: 62,
      totalPrice: 318,
    },
    {
      tenantId,
      orderId: ord2.id,
      productId: pDigital.id,
      productName: pDigital.name,
      productType: 'digital',
      sku: pDigital.sku,
      imageUrl: pDigital.imageUrl,
      quantity: 1,
      unitPrice: 119,
      unitCost: 24,
      totalPrice: 119,
      digitalFileUrl: pDigital.digitalFileUrl,
    },
  ]);

  // Production Orders (Demo)
  await db.insert(productionOrders).values([
    {
      tenantId,
      opNumber: 'OP-2026-001',
      orderId: ord1.id,
      orderNumber: ord1.orderNumber,
      productId: pKit.id,
      productName: pKit.name,
      quantity: 2,
      stage: 'Impressão',
      assignedTo: 'Lucas Oliveira — Operador Fine Art',
      deadline: isoDate(2),
      realCost: 494,
      materialsConsumedJson: JSON.stringify([
        { material: 'Cartão Algodão 600g', qty: 4, unit: 'fl' },
        { material: 'Caixa Rígida Grafite A4', qty: 2, unit: 'un' },
      ]),
      notes: 'Tiragem em calibração de perfil ICC algodão matte.',
      isDemo: true,
    },
  ]);

  // Sample Quote (Demo)
  await db.insert(quotes).values([
    {
      tenantId,
      quoteNumber: 'ORC-2026-001',
      customerId: cust1.id,
      customerName: cust1.name,
      status: 'sent',
      itemsJson: JSON.stringify([
        {
          productId: pCards.id,
          productName: pCards.name,
          quantity: 5,
          unitPrice: 290,
          totalPrice: 1450,
        },
        {
          productId: pService.id,
          productName: pService.name,
          quantity: 1,
          unitPrice: 390,
          totalPrice: 390,
        },
      ]),
      subtotal: 1840,
      discount: 90,
      taxAmount: 105,
      freight: 0,
      total: 1750,
      paymentTerms: '50% na aprovação + 50% na entrega',
      validUntil: isoDate(15),
      deliveryDays: 5,
      notes: 'Inclui prova física de cor antes da tiragem final.',
      isDemo: true,
    },
  ]);

  // Sample Purchase Order (Demo)
  await db.insert(purchaseOrders).values([
    {
      tenantId,
      poNumber: 'PC-2026-001',
      supplierId: sup1.id,
      supplierName: sup1.tradeName,
      status: 'ordered',
      itemsJson: JSON.stringify([
        {
          rawMaterialId: rmCard600.id,
          description: rmCard600.description,
          quantity: 100,
          unitCost: 18.5,
          total: 1850,
        },
      ]),
      supplierQuotesJson: JSON.stringify([
        { supplier: 'Atlântica Papéis Fine Art', total: 1850, leadDays: 3, selected: true },
        { supplier: 'Distribuidora Paulista', total: 1990, leadDays: 5, selected: false },
      ]),
      subtotal: 1850,
      freight: 65,
      total: 1915,
      paymentTerms: '30 dias',
      expectedDate: isoDate(3),
      notes: 'Reposição urgente de papel algodão 600g abaixo do estoque mínimo.',
      isDemo: true,
    },
  ]);

  // Sample Financial Transactions (Linked to Orders + Operational Expenses)
  await db.insert(financialTransactions).values([
    {
      tenantId,
      type: 'receivable',
      category: 'Vendas Loja Virtual',
      costCenter: 'Comercial',
      expenseNature: 'variavel',
      description: `Recebimento Pedido ${ord1.orderNumber} — ${cust1.name}`,
      amount: 1010,
      paidAmount: 1010,
      dueDate: isoDate(-2),
      paidAt: isoDate(-2),
      status: 'paid',
      paymentMethod: 'PIX',
      reconciled: true,
      referenceType: 'order',
      referenceId: ord1.id,
      customerId: cust1.id,
      isDemo: true,
    },
    {
      tenantId,
      type: 'receivable',
      category: 'Vendas ERP',
      costCenter: 'Comercial',
      expenseNature: 'variavel',
      description: `Recebimento Pedido ${ord2.orderNumber} — ${cust2.name}`,
      amount: 461,
      paidAmount: 461,
      dueDate: isoDate(-8),
      paidAt: isoDate(-8),
      status: 'paid',
      paymentMethod: 'Cartão de Crédito',
      installmentNumber: 1,
      totalInstallments: 3,
      reconciled: true,
      referenceType: 'order',
      referenceId: ord2.id,
      customerId: cust2.id,
      isDemo: true,
    },
    {
      tenantId,
      type: 'payable',
      category: 'Compra de Matéria-Prima',
      costCenter: 'Produção',
      expenseNature: 'variavel',
      description: 'Compra de Papel Algodão 310g — Atlântica Papéis (Exemplo)',
      amount: 640,
      paidAmount: 640,
      dueDate: isoDate(-5),
      paidAt: isoDate(-5),
      status: 'paid',
      paymentMethod: 'PIX',
      reconciled: true,
      referenceType: 'purchase',
      supplierId: sup1.id,
      isDemo: true,
    },
    {
      tenantId,
      type: 'payable',
      category: 'Despesas Fixas — Estúdio',
      costCenter: 'Administrativo',
      expenseNature: 'fixa',
      description: 'Aluguel e Energia Climatizada do Estúdio (Exemplo)',
      amount: 420,
      paidAmount: 0,
      dueDate: isoDate(7),
      status: 'pending',
      paymentMethod: 'Boleto',
      reconciled: false,
      referenceType: 'manual',
      isDemo: true,
    },
  ]);

  // Budget Plans for current year
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const existingBudgets = await db
    .select()
    .from(budgetPlans)
    .where(eq(budgetPlans.tenantId, tenantId));

  if (existingBudgets.length === 0) {
    const plansToInsert = [];
    for (let m = Math.max(1, currentMonth - 2); m <= Math.min(12, currentMonth + 3); m++) {
      plansToInsert.push({
        tenantId,
        year: currentYear,
        month: m,
        targetRevenue: 18000 + (m - 1) * 1200,
        targetSalesCount: 32 + m * 2,
        targetProfit: 8200 + (m - 1) * 550,
        targetExpenses: 6400 + (m - 1) * 200,
        targetPurchases: 4200,
        targetInvestments: 1500,
        targetCashFlow: 7400 + (m - 1) * 400,
        notes: 'Meta orçamentária demonstrativa',
      });
    }
    await db.insert(budgetPlans).values(plansToInsert);
  }

  // Initial Stock Movements
  await db.insert(stockMovements).values([
    {
      tenantId,
      itemType: 'raw_material',
      itemId: rmCotton.id,
      itemName: rmCotton.description,
      movementType: 'in',
      quantity: 140,
      unitCost: 14.5,
      referenceType: 'inventory',
      notes: 'Carga inicial de inventário (Exemplo)',
      createdBy: 'sistema',
    },
    {
      tenantId,
      itemType: 'product',
      itemId: pKit.id,
      itemName: pKit.name,
      movementType: 'out',
      quantity: 2,
      unitCost: 247,
      referenceType: 'order',
      referenceId: ord1.id,
      notes: `Baixa automática para Pedido ${ord1.orderNumber}`,
      createdBy: 'sistema',
    },
  ]);

  await db.insert(auditLogs).values({
    tenantId,
    userEmail: 'sistema',
    action: 'SEED_DEMO',
    entity: 'companies',
    entityId: String(tenantId),
    detailsJson: JSON.stringify({ message: 'Ambiente demonstrativo inicializado com sucesso' }),
  });

  return tenantId;
}

export async function clearDemoRecords(tenantId: number): Promise<void> {
  await db.delete(productionOrders).where(eq(productionOrders.tenantId, tenantId));
  await db.delete(financialTransactions).where(eq(financialTransactions.tenantId, tenantId));
  await db.delete(quotes).where(eq(quotes.tenantId, tenantId));
  await db.delete(purchaseOrders).where(eq(purchaseOrders.tenantId, tenantId));
  await db.delete(orders).where(eq(orders.tenantId, tenantId));
  await db.delete(stockMovements).where(eq(stockMovements.tenantId, tenantId));
}
