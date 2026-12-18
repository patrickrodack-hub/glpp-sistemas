import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// 1. Empresas (Multi-tenant SaaS)
export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  legalName: text('legal_name').notNull(),
  tradeName: text('trade_name').notNull(),
  cnpj: text('cnpj').notNull().default(''),
  stateRegistration: text('state_registration').notNull().default(''),
  municipalRegistration: text('municipal_registration').notNull().default(''),
  address: text('address').notNull().default(''),
  cep: text('cep').notNull().default(''),
  city: text('city').notNull().default(''),
  state: text('state').notNull().default(''),
  phone: text('phone').notNull().default(''),
  whatsapp: text('whatsapp').notNull().default(''),
  email: text('email').notNull().default(''),
  website: text('website').notNull().default(''),
  socialLinksJson: text('social_links_json').notNull().default('{}'),
  logoUrl: text('logo_url').notNull().default(''),
  appIconUrl: text('app_icon_url').notNull().default(''),
  websiteConfigJson: text('website_config_json').notNull().default('{}'),
  bankInfoJson: text('bank_info_json').notNull().default('{}'),
  pixKey: text('pix_key').notNull().default(''),
  pixConfigJson: text('pix_config_json').notNull().default('{}'),
  taxRegime: text('tax_regime').notNull().default('Simples Nacional'),
  defaultTaxRate: doublePrecision('default_tax_rate').notNull().default(6),
  currency: text('currency').notNull().default('BRL'),
  primaryColor: text('primary_color').notNull().default('#1D4ED8'),
  accentColor: text('accent_color').notNull().default('#111317'),
  plan: text('plan').notNull().default('Enterprise'),
  subscriptionStatus: text('subscription_status').notNull().default('active'), // active | suspended | trial
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 2. Usuários e Permissões (RBAC)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  username: text('username'),
  passwordHash: text('password_hash').notNull().default(''),
  email: text('email').notNull().default(''),
  name: text('name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  role: text('role').notNull().default('cliente'), // super_admin | admin | financeiro | comercial | estoque | producao | cliente
  permissionsJson: text('permissions_json').notNull().default('[]'),
  tenantId: integer('tenant_id').references(() => companies.id),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
});

// 3. Tabelas de Preços Comerciais
export const priceTables = pgTable('price_tables', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  name: text('name').notNull(),
  tableType: text('table_type').notNull().default('varejo'), // varejo | atacado | revendedor | promocional | especial | kit
  pricingMode: text('pricing_mode').notNull().default('margin'), // margin | markup
  percentValue: doublePrecision('percent_value').notNull().default(40),
  discountPercent: doublePrecision('discount_percent').notNull().default(0),
  minQuantity: integer('min_quantity').notNull().default(1),
  requiresApprovalAboveDiscount: doublePrecision('requires_approval_above_discount').notNull().default(15),
  active: boolean('active').notNull().default(true),
  historyJson: text('history_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 3B. Vendedores e Representantes Comerciais (Metas & Comissões)
export const sellers = pgTable('sellers', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  code: text('code').notNull(),
  name: text('name').notNull(),
  document: text('document').notNull().default(''), // CPF ou CNPJ
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  whatsapp: text('whatsapp').notNull().default(''),
  roleTitle: text('role_title').notNull().default('Vendedor Interno'),
  team: text('team').notNull().default('Comercial'),
  defaultCommissionRate: doublePrecision('default_commission_rate').notNull().default(5),
  commissionBase: text('commission_base').notNull().default('net_products'), // net_products | order_total | gross_profit
  monthlyGoal: doublePrecision('monthly_goal').notNull().default(20000),
  pixKey: text('pix_key').notNull().default(''),
  bankInfo: text('bank_info').notNull().default(''),
  hireDate: text('hire_date').notNull().default(''),
  status: text('status').notNull().default('active'), // active | inactive
  notes: text('notes').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 4. Clientes (CRM Profissional B2B/B2C Integrado ERP + Loja Virtual)
export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  code: text('code').notNull(),
  personType: text('person_type').notNull().default('PF'), // PF | PJ
  name: text('name').notNull(), // Nome Completo ou Razão Social
  tradeName: text('trade_name').notNull().default(''), // Nome Fantasia (PJ)
  document: text('document').notNull().default(''), // CPF ou CNPJ
  stateRegistration: text('state_registration').notNull().default(''), // RG ou Inscrição Estadual
  municipalRegistration: text('municipal_registration').notNull().default(''),
  birthOrFoundationDate: text('birth_or_foundation_date').notNull().default(''),
  contactPerson: text('contact_person').notNull().default(''),
  phone: text('phone').notNull().default(''),
  whatsapp: text('whatsapp').notNull().default(''),
  email: text('email').notNull().default(''),
  billingEmail: text('billing_email').notNull().default(''),
  website: text('website').notNull().default(''),
  address: text('address').notNull().default(''),
  addressNumber: text('address_number').notNull().default(''),
  complement: text('complement').notNull().default(''),
  neighborhood: text('neighborhood').notNull().default(''),
  cep: text('cep').notNull().default(''),
  city: text('city').notNull().default(''),
  state: text('state').notNull().default(''),
  customerGroup: text('customer_group').notNull().default('Varejo'),
  segment: text('segment').notNull().default(''),
  originChannel: text('origin_channel').notNull().default('Loja Virtual'),
  sellerId: integer('seller_id').references(() => sellers.id, { onDelete: 'set null' }),
  priceTableId: integer('price_table_id').references(() => priceTables.id),
  creditLimit: doublePrecision('credit_limit').notNull().default(0),
  defaultPaymentMethod: text('default_payment_method').notNull().default('PIX'),
  paymentTerms: text('payment_terms').notNull().default('À vista / PIX'),
  authorizedDiscount: doublePrecision('authorized_discount').notNull().default(0),
  financialBalance: doublePrecision('financial_balance').notNull().default(0),
  status: text('status').notNull().default('active'), // active | inactive | blocked
  tagsJson: text('tags_json').notNull().default('[]'),
  favoritesJson: text('favorites_json').notNull().default('[]'),
  addressesJson: text('addresses_json').notNull().default('[]'),
  notes: text('notes').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 5. Fornecedores (Cadastro Comercial, Fiscal e Bancário Completo)
export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  code: text('code').notNull(),
  legalName: text('legal_name').notNull(),
  tradeName: text('trade_name').notNull(),
  cnpj: text('cnpj').notNull().default(''),
  stateRegistration: text('state_registration').notNull().default(''),
  category: text('category').notNull().default('Matéria-Prima'),
  address: text('address').notNull().default(''),
  cep: text('cep').notNull().default(''),
  city: text('city').notNull().default(''),
  state: text('state').notNull().default(''),
  phone: text('phone').notNull().default(''),
  whatsapp: text('whatsapp').notNull().default(''),
  email: text('email').notNull().default(''),
  website: text('website').notNull().default(''),
  commercialContact: text('commercial_contact').notNull().default(''),
  financialContact: text('financial_contact').notNull().default(''),
  suppliedProductsText: text('supplied_products_text').notNull().default(''),
  defaultPaymentMethod: text('default_payment_method').notNull().default('Boleto Bancário'),
  paymentTerms: text('payment_terms').notNull().default('30 dias'),
  freightPolicy: text('freight_policy').notNull().default('FOB'), // CIF | FOB | RETIRA
  minOrderValue: doublePrecision('min_order_value').notNull().default(0),
  leadTimeDays: integer('lead_time_days').notNull().default(5),
  pixKey: text('pix_key').notNull().default(''),
  bankInfo: text('bank_info').notNull().default(''),
  rating: integer('rating').notNull().default(5),
  status: text('status').notNull().default('active'), // active | inactive | homologation
  priceHistoryJson: text('price_history_json').notNull().default('[]'),
  notes: text('notes').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 6. Categorias de Produtos
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

// 7. Matérias-Primas
export const rawMaterials = pgTable('raw_materials', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  code: text('code').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull().default('Papéis'),
  unit: text('unit').notNull().default('un'),
  quantity: doublePrecision('quantity').notNull().default(0),
  minStock: doublePrecision('min_stock').notNull().default(10),
  maxStock: doublePrecision('max_stock').notNull().default(200),
  acquisitionCost: doublePrecision('acquisition_cost').notNull().default(0),
  avgCost: doublePrecision('avg_cost').notNull().default(0),
  supplierId: integer('supplier_id').references(() => suppliers.id),
  imageUrl: text('image_url').notNull().default(''),
  location: text('location').notNull().default('Estoque Principal'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 8. Produtos e Serviços (Centralizado ERP + Loja Virtual)
export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  code: text('code').notNull(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  categoryId: integer('category_id').references(() => categories.id),
  subcategory: text('subcategory').notNull().default(''),
  brand: text('brand').notNull().default(''),
  productType: text('product_type').notNull().default('physical'), // physical | digital | service | personalized | kit
  imageUrl: text('image_url').notNull().default(''),
  galleryJson: text('gallery_json').notNull().default('[]'),
  unit: text('unit').notNull().default('un'),
  rawMaterialCost: doublePrecision('raw_material_cost').notNull().default(0),
  productionCost: doublePrecision('production_cost').notNull().default(0),
  laborCost: doublePrecision('labor_cost').notNull().default(0),
  operationalCost: doublePrecision('operational_cost').notNull().default(0),
  additionalCost: doublePrecision('additional_cost').notNull().default(0),
  taxPercent: doublePrecision('tax_percent').notNull().default(6),
  cost: doublePrecision('cost').notNull().default(0),
  salePrice: doublePrecision('sale_price').notNull().default(0),
  promoPrice: doublePrecision('promo_price'),
  profitMargin: doublePrecision('profit_margin').notNull().default(0),
  stockQty: integer('stock_qty').notNull().default(0),
  reservedQty: integer('reserved_qty').notNull().default(0),
  minStock: integer('min_stock').notNull().default(5),
  weightKg: doublePrecision('weight_kg').notNull().default(0.2),
  dimensions: text('dimensions').notNull().default('30x21x2 cm'),
  productionDays: integer('production_days').notNull().default(2),
  digitalFileUrl: text('digital_file_url').notNull().default(''),
  variationsJson: text('variations_json').notNull().default('[]'),
  customizationOptionsJson: text('customization_options_json').notNull().default('{}'),
  featured: boolean('featured').notNull().default(false),
  active: boolean('active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 9. Ficha Técnica (Produtos -> Matérias-Primas)
export const productBom = pgTable('product_bom', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  rawMaterialId: integer('raw_material_id')
    .references(() => rawMaterials.id, { onDelete: 'cascade' })
    .notNull(),
  quantityRequired: doublePrecision('quantity_required').notNull().default(1),
});

// 10. Composição de Kits de Produtos
export const kitItems = pgTable('kit_items', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  kitProductId: integer('kit_product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  componentProductId: integer('component_product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  quantity: integer('quantity').notNull().default(1),
});

// 11. Movimentações de Estoque
export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  itemType: text('item_type').notNull(), // product | raw_material
  itemId: integer('item_id').notNull(),
  itemName: text('item_name').notNull().default(''),
  movementType: text('movement_type').notNull(), // in | out | reserve | release | adjustment | transfer
  quantity: doublePrecision('quantity').notNull(),
  unitCost: doublePrecision('unit_cost').notNull().default(0),
  referenceType: text('reference_type').notNull().default('manual'), // order | purchase | production | manual | inventory
  referenceId: integer('reference_id'),
  notes: text('notes').notNull().default(''),
  createdBy: text('created_by').notNull().default('sistema'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 12. Orçamentos Comerciais
export const quotes = pgTable('quotes', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  quoteNumber: text('quote_number').notNull(),
  customerId: integer('customer_id').references(() => customers.id),
  customerName: text('customer_name').notNull().default(''),
  status: text('status').notNull().default('draft'), // draft | sent | approved | rejected | converted
  itemsJson: text('items_json').notNull().default('[]'),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  discount: doublePrecision('discount').notNull().default(0),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  freight: doublePrecision('freight').notNull().default(0),
  total: doublePrecision('total').notNull().default(0),
  paymentTerms: text('payment_terms').notNull().default('PIX / Cartão em até 3x'),
  validUntil: text('valid_until').notNull().default(''),
  deliveryDays: integer('delivery_days').notNull().default(5),
  notes: text('notes').notNull().default(''),
  convertedOrderId: integer('converted_order_id'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 13. Pedidos de Venda (Central Omnichannel ERP + Loja Virtual + Marketplaces + Comissões)
export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  orderNumber: text('order_number').notNull(),
  source: text('source').notNull().default('store'), // store | erp | quote
  salesChannel: text('sales_channel').notNull().default('Loja Virtual'), // Loja Virtual | ERP / Direto | WhatsApp | Balcão / PDV | Mercado Livre | Shopee | Amazon | Instagram | Representante
  externalOrderId: text('external_order_id').notNull().default(''),
  priority: text('priority').notNull().default('normal'), // normal | urgent | vip
  customerId: integer('customer_id').references(() => customers.id),
  customerName: text('customer_name').notNull().default(''),
  customerEmail: text('customer_email').notNull().default(''),
  sellerId: integer('seller_id').references(() => sellers.id, { onDelete: 'set null' }),
  sellerName: text('seller_name').notNull().default(''),
  commissionRate: doublePrecision('commission_rate').notNull().default(0),
  commissionBaseAmount: doublePrecision('commission_base_amount').notNull().default(0),
  commissionAmount: doublePrecision('commission_amount').notNull().default(0),
  commissionStatus: text('commission_status').notNull().default('pending'), // pending | approved | paid | cancelled
  commissionPaidAt: text('commission_paid_at'),
  status: text('status').notNull().default('Aguardando pagamento'),
  paymentStatus: text('payment_status').notNull().default('pending'), // pending | confirmed | failed | refunded
  paymentMethod: text('payment_method').notNull().default('PIX'), // PIX | Cartão de Crédito | Cartão de Débito | Boleto
  paymentConditions: text('payment_conditions').notNull().default(''),
  installments: integer('installments').notNull().default(1),
  paymentReference: text('payment_reference').notNull().default(''),
  idempotencyKey: text('idempotency_key').unique(),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  discount: doublePrecision('discount').notNull().default(0),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  freight: doublePrecision('freight').notNull().default(0),
  marketplaceFee: doublePrecision('marketplace_fee').notNull().default(0),
  total: doublePrecision('total').notNull().default(0),
  couponCode: text('coupon_code').notNull().default(''),
  shippingAddressJson: text('shipping_address_json').notNull().default('{}'),
  shippingMethod: text('shipping_method').notNull().default('Transportadora'),
  trackingCode: text('tracking_code').notNull().default(''),
  carrier: text('carrier').notNull().default(''),
  shippingDeadline: text('shipping_deadline').notNull().default(''),
  estimatedDelivery: text('estimated_delivery').notNull().default(''),
  dispatchedAt: timestamp('dispatched_at'),
  deliveredAt: timestamp('delivered_at'),
  invoiceNumber: text('invoice_number').notNull().default(''),
  invoiceKey: text('invoice_key').notNull().default(''),
  artInstructions: text('art_instructions').notNull().default(''),
  artFileUrl: text('art_file_url').notNull().default(''),
  artPreviewUrl: text('art_preview_url').notNull().default(''),
  artApproved: boolean('art_approved').notNull().default(false),
  artApprovedAt: timestamp('art_approved_at'),
  checklistJson: text('checklist_json').notNull().default('{}'),
  timelineJson: text('timeline_json').notNull().default('[]'),
  notes: text('notes').notNull().default(''),
  internalNotes: text('internal_notes').notNull().default(''),
  cancellationReason: text('cancellation_reason').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 14. Itens dos Pedidos
export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id').references(() => products.id),
  productName: text('product_name').notNull(),
  productType: text('product_type').notNull().default('physical'),
  sku: text('sku').notNull().default(''),
  imageUrl: text('image_url').notNull().default(''),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  unitCost: doublePrecision('unit_cost').notNull().default(0),
  totalPrice: doublePrecision('total_price').notNull().default(0),
  customizationJson: text('customization_json').notNull().default('{}'),
  digitalFileUrl: text('digital_file_url').notNull().default(''),
});

// 15. Pedidos de Compra (Gestão Comercial, Logística, Entrega e Integração Financeira)
export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  poNumber: text('po_number').notNull(),
  supplierId: integer('supplier_id').references(() => suppliers.id),
  supplierName: text('supplier_name').notNull().default(''),
  status: text('status').notNull().default('ordered'), // requisition | quoting | approved | ordered | in_transit | received | cancelled
  itemsJson: text('items_json').notNull().default('[]'),
  supplierQuotesJson: text('supplier_quotes_json').notNull().default('[]'),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  discount: doublePrecision('discount').notNull().default(0),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  freight: doublePrecision('freight').notNull().default(0),
  freightType: text('freight_type').notNull().default('FOB'), // CIF | FOB | RETIRA
  carrier: text('carrier').notNull().default(''),
  total: doublePrecision('total').notNull().default(0),
  paymentMethod: text('payment_method').notNull().default('Boleto Bancário'),
  paymentTerms: text('payment_terms').notNull().default('30 dias'),
  installments: integer('installments').notNull().default(1),
  firstDueDate: text('first_due_date').notNull().default(''),
  buyerName: text('buyer_name').notNull().default(''),
  costCenter: text('cost_center').notNull().default('Produção Gráfica'),
  deliveryAddress: text('delivery_address').notNull().default(''),
  expectedDate: text('expected_date').notNull().default(''),
  invoiceNumber: text('invoice_number').notNull().default(''),
  deliveredConfirmed: boolean('delivered_confirmed').notNull().default(false),
  deliveredBy: text('delivered_by').notNull().default(''),
  deliveryNotes: text('delivery_notes').notNull().default(''),
  receivedAt: timestamp('received_at'),
  financialGenerated: boolean('financial_generated').notNull().default(false),
  financialGeneratedAt: timestamp('financial_generated_at'),
  bankAccountId: integer('bank_account_id'),
  notes: text('notes').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 16. Ordens de Produção Gráfica
export const productionOrders = pgTable('production_orders', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  opNumber: text('op_number').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  orderNumber: text('order_number').notNull().default(''),
  productId: integer('product_id').references(() => products.id),
  productName: text('product_name').notNull(),
  quantity: integer('quantity').notNull().default(1),
  stage: text('stage').notNull().default('Pedido recebido'),
  // Stages: Pedido recebido | Análise dos arquivos | Preparação da arte | Aprovação do cliente | Impressão | Acabamento | Conferência de qualidade | Embalagem | Expedição
  assignedTo: text('assigned_to').notNull().default('Equipe Produção'),
  deadline: text('deadline').notNull().default(''),
  realCost: doublePrecision('real_cost').notNull().default(0),
  materialsConsumedJson: text('materials_consumed_json').notNull().default('[]'),
  notes: text('notes').notNull().default(''),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// 17A. Contas Bancárias e Caixas (Tesouraria)
export const bankAccounts = pgTable('bank_accounts', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  name: text('name').notNull(),
  bankName: text('bank_name').notNull().default(''),
  accountType: text('account_type').notNull().default('corrente'), // corrente | poupanca | caixa | investimento | cartao
  agency: text('agency').notNull().default(''),
  accountNumber: text('account_number').notNull().default(''),
  pixKey: text('pix_key').notNull().default(''),
  initialBalance: doublePrecision('initial_balance').notNull().default(0),
  isDefault: boolean('is_default').notNull().default(false),
  active: boolean('active').notNull().default(true),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

// 17B. Sócios (Pró-Labore / Distribuição de Lucros) e Funcionários / Prestadores (Folha de Pagamento)
export const financialPeople = pgTable('financial_people', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  personType: text('person_type').notNull().default('funcionario'), // socio | funcionario | prestador
  name: text('name').notNull(),
  document: text('document').notNull().default(''), // CPF ou CNPJ
  roleTitle: text('role_title').notNull().default(''),
  department: text('department').notNull().default('Operacional'),
  contractType: text('contract_type').notNull().default('CLT'), // PRO_LABORE | CLT | PJ | ESTAGIO | FREELANCER
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  pixKey: text('pix_key').notNull().default(''),
  bankInfo: text('bank_info').notNull().default(''),
  baseAmount: doublePrecision('base_amount').notNull().default(0), // Salário bruto ou Pró-Labore bruto
  benefitsAmount: doublePrecision('benefits_amount').notNull().default(0), // VT, VR, saúde, auxílios
  inssPercent: doublePrecision('inss_percent').notNull().default(0), // % retenção INSS
  irrfAmount: doublePrecision('irrf_amount').notNull().default(0), // Retenção IRRF mensal (R$)
  otherDeductions: doublePrecision('other_deductions').notNull().default(0), // Adiantamentos / descontos
  employerChargesPercent: doublePrecision('employer_charges_percent').notNull().default(0), // FGTS/Encargos patronais %
  equityPercent: doublePrecision('equity_percent').notNull().default(0), // Participação societária (%) para sócios
  paymentDay: integer('payment_day').notNull().default(5),
  admissionDate: text('admission_date').notNull().default(''),
  active: boolean('active').notNull().default(true),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

// 17. Financeiro (Contas a Receber, Contas a Pagar, Tesouraria e Fluxo de Caixa)
export const financialTransactions = pgTable('financial_transactions', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  type: text('type').notNull(), // receivable | payable
  category: text('category').notNull().default('Vendas'),
  costCenter: text('cost_center').notNull().default('Comercial'),
  expenseNature: text('expense_nature').notNull().default('variavel'), // fixa | variavel | administrativa | operacional | pessoal | pro_labore | imposto | investimento | transferencia | distribuicao_lucros
  description: text('description').notNull(),
  amount: doublePrecision('amount').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  interestAmount: doublePrecision('interest_amount').notNull().default(0),
  discountAmount: doublePrecision('discount_amount').notNull().default(0),
  dueDate: text('due_date').notNull(),
  competenceMonth: text('competence_month').notNull().default(''), // YYYY-MM
  paidAt: text('paid_at'),
  status: text('status').notNull().default('pending'), // pending | paid | overdue | cancelled
  paymentMethod: text('payment_method').notNull().default('PIX'),
  installmentNumber: integer('installment_number').notNull().default(1),
  totalInstallments: integer('total_installments').notNull().default(1),
  reconciled: boolean('reconciled').notNull().default(false),
  documentNumber: text('document_number').notNull().default(''),
  recurrenceGroup: text('recurrence_group').notNull().default(''),
  notes: text('notes').notNull().default(''),
  referenceType: text('reference_type').notNull().default('manual'), // order | purchase | manual | payroll | pro_labore | profit_distribution | transfer
  referenceId: integer('reference_id'),
  bankAccountId: integer('bank_account_id').references(() => bankAccounts.id, { onDelete: 'set null' }),
  personId: integer('person_id').references(() => financialPeople.id, { onDelete: 'set null' }),
  customerId: integer('customer_id').references(() => customers.id),
  supplierId: integer('supplier_id').references(() => suppliers.id),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow(),
});

// 18. Planejamento Orçamentário Mensal / Anual
export const budgetPlans = pgTable('budget_plans', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  year: integer('year').notNull(),
  month: integer('month').notNull(), // 1..12
  targetRevenue: doublePrecision('target_revenue').notNull().default(0),
  targetSalesCount: integer('target_sales_count').notNull().default(0),
  targetProfit: doublePrecision('target_profit').notNull().default(0),
  targetExpenses: doublePrecision('target_expenses').notNull().default(0),
  targetPurchases: doublePrecision('target_purchases').notNull().default(0),
  targetInvestments: doublePrecision('target_investments').notNull().default(0),
  targetCashFlow: doublePrecision('target_cash_flow').notNull().default(0),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

// 19. Logs de Auditoria e Suporte
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').references(() => companies.id),
  userId: integer('user_id').references(() => users.id),
  userEmail: text('user_email').notNull().default('sistema'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entityId: text('entity_id').notNull().default(''),
  detailsJson: text('details_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow(),
});

// 20. Chamados de Suporte do Cliente
export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  customerId: integer('customer_id').references(() => customers.id),
  customerEmail: text('customer_email').notNull().default(''),
  orderId: integer('order_id').references(() => orders.id),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('open'), // open | in_progress | resolved
  reply: text('reply').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow(),
});

// Relations
export const companiesRelations = relations(companies, ({ many }) => ({
  users: many(users),
  customers: many(customers),
  suppliers: many(suppliers),
  products: many(products),
  orders: many(orders),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  items: many(orderItems),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

// 21. Caixa de Mensagens (Estilo Outlook — Pós-venda, Personalização, WhatsApp & E-mail)
export const inboxMessages = pgTable('inbox_messages', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id')
    .references(() => companies.id)
    .notNull(),
  folder: text('folder').notNull().default('inbox'), // inbox | sent | drafts | archived | trash
  direction: text('direction').notNull().default('inbound'), // inbound | outbound
  channel: text('channel').notNull().default('portal'), // portal | whatsapp | email
  fromName: text('from_name').notNull().default(''),
  fromContact: text('from_contact').notNull().default(''),
  toContact: text('to_contact').notNull().default(''),
  subject: text('subject').notNull().default(''),
  body: text('body').notNull().default(''),
  orderId: integer('order_id').references(() => orders.id),
  orderNumber: text('order_number').notNull().default(''),
  attachmentsJson: text('attachments_json').notNull().default('[]'),
  isRead: boolean('is_read').notNull().default(false),
  isStarred: boolean('is_starred').notNull().default(false),
  labelsJson: text('labels_json').notNull().default('[]'),
  parentMessageId: integer('parent_message_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});
