export type PixKeyType = 'cnpj' | 'cpf' | 'email' | 'phone' | 'evp';

export interface PixConfig {
  enabled: boolean;
  pixKey: string;
  pixKeyType: PixKeyType;
  merchantName: string;
  merchantCity: string;
  txidPrefix: string;
  defaultDescription: string;
  bankName: string;
}

export interface Company {
  id: number;
  slug: string;
  legalName: string;
  tradeName: string;
  cnpj: string;
  stateRegistration: string;
  municipalRegistration: string;
  address: string;
  cep: string;
  city: string;
  state: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  socialLinksJson: string;
  logoUrl: string;
  appIconUrl?: string;
  websiteConfigJson?: string;
  bankInfoJson: string;
  pixKey: string;
  pixConfigJson?: string;
  taxRegime: string;
  defaultTaxRate: number;
  currency: string;
  primaryColor: string;
  accentColor: string;
  plan: string;
  subscriptionStatus: string;
  isDemo: boolean;
}

export interface DbUser {
  id: number;
  uid: string;
  username: string;
  email: string;
  name: string;
  phone: string;
  role: 'super_admin' | 'admin' | 'financeiro' | 'comercial' | 'estoque' | 'producao' | 'cliente';
  permissionsJson?: string;
  tenantId: number | null;
  active: boolean;
}

export interface Category {
  id: number;
  tenantId: number;
  name: string;
  slug: string;
  description: string;
}

export interface Product {
  id: number;
  tenantId: number;
  code: string;
  sku: string;
  name: string;
  description: string;
  categoryId: number | null;
  subcategory: string;
  brand: string;
  productType: 'physical' | 'digital' | 'service' | 'personalized' | 'kit';
  imageUrl: string;
  galleryJson: string;
  unit: string;
  rawMaterialCost: number;
  productionCost: number;
  laborCost: number;
  operationalCost: number;
  additionalCost: number;
  taxPercent: number;
  cost: number;
  salePrice: number;
  promoPrice: number | null;
  profitMargin: number;
  stockQty: number;
  reservedQty: number;
  minStock: number;
  weightKg: number;
  dimensions: string;
  productionDays: number;
  digitalFileUrl: string;
  variationsJson: string;
  customizationOptionsJson: string;
  featured: boolean;
  active: boolean;
  isDemo: boolean;
}

export interface KitItem {
  id: number;
  kitProductId: number;
  componentProductId: number;
  quantity: number;
}

export interface ProductBom {
  id: number;
  productId: number;
  rawMaterialId: number;
  quantityRequired: number;
}

export interface PriceTable {
  id: number;
  name: string;
  tableType: string;
  pricingMode: 'margin' | 'markup';
  percentValue: number;
  discountPercent: number;
  minQuantity: number;
  requiresApprovalAboveDiscount: number;
  active: boolean;
}

export interface Seller {
  id: number;
  tenantId: number;
  userId?: number | null;
  code: string;
  name: string;
  document: string;
  email: string;
  phone: string;
  whatsapp: string;
  roleTitle: string;
  team: string;
  defaultCommissionRate: number;
  commissionBase: 'net_products' | 'order_total' | 'gross_profit' | string;
  monthlyGoal: number;
  pixKey: string;
  bankInfo: string;
  hireDate: string;
  status: 'active' | 'inactive' | string;
  notes: string;
  isDemo: boolean;
  createdAt?: string;
  // Live computed analytics returned by GET /api/sellers
  ordersCount?: number;
  totalSold?: number;
  monthSold?: number;
  totalCommission?: number;
  pendingCommission?: number;
  approvedCommission?: number;
  paidCommission?: number;
  goalProgressPercent?: number;
}

export interface CommissionStatementRow {
  orderId: number;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  salesChannel: string;
  sellerId: number | null;
  sellerName: string;
  status: string;
  paymentStatus: string;
  subtotal: number;
  discount: number;
  freight: number;
  total: number;
  commissionBaseAmount: number;
  commissionRate: number;
  commissionAmount: number;
  commissionStatus: 'pending' | 'approved' | 'paid' | 'cancelled' | string;
  commissionPaidAt: string | null;
}

export interface CommissionStatementSummary {
  ordersCount: number;
  totalSold: number;
  totalCommissionBase: number;
  totalCommission: number;
  pendingCommission: number;
  approvedCommission: number;
  paidCommission: number;
  avgTicket: number;
  avgCommissionRate: number;
  monthlyGoal: number;
  goalProgressPercent: number;
}

export interface Customer {
  id: number;
  code: string;
  personType?: 'PF' | 'PJ' | string;
  name: string;
  tradeName?: string;
  document: string;
  stateRegistration?: string;
  municipalRegistration?: string;
  birthOrFoundationDate?: string;
  contactPerson?: string;
  phone: string;
  whatsapp: string;
  email: string;
  billingEmail?: string;
  website?: string;
  address: string;
  addressNumber?: string;
  complement?: string;
  neighborhood?: string;
  cep: string;
  city: string;
  state: string;
  customerGroup: string;
  segment?: string;
  originChannel?: string;
  sellerId?: number | null;
  priceTableId: number | null;
  creditLimit: number;
  defaultPaymentMethod?: string;
  paymentTerms: string;
  authorizedDiscount: number;
  financialBalance: number;
  status: string;
  tagsJson?: string;
  addressesJson: string;
  notes: string;
  isDemo: boolean;
  createdAt?: string;
  // Computed analytics returned by GET /api/customers
  ordersCount?: number;
  totalSpent?: number;
  avgTicket?: number;
  lastOrderDate?: string | null;
  sellerName?: string;
}

export interface Supplier {
  id: number;
  code: string;
  legalName: string;
  tradeName: string;
  cnpj: string;
  stateRegistration?: string;
  category?: string;
  address: string;
  cep?: string;
  city?: string;
  state?: string;
  phone: string;
  whatsapp: string;
  email: string;
  website?: string;
  commercialContact: string;
  financialContact?: string;
  suppliedProductsText: string;
  defaultPaymentMethod?: string;
  paymentTerms: string;
  freightPolicy?: 'CIF' | 'FOB' | 'RETIRA' | string;
  minOrderValue?: number;
  leadTimeDays: number;
  pixKey?: string;
  bankInfo?: string;
  rating?: number;
  status?: 'active' | 'inactive' | 'homologation' | string;
  notes: string;
  isDemo: boolean;
  // Computed analytics returned by GET /api/suppliers
  totalOrdersCount?: number;
  totalPurchasedAmount?: number;
  lastPurchaseDate?: string | null;
}

export interface SupplierItemHistory {
  key: string;
  rawMaterialId: number | null;
  productId: number | null;
  sku: string;
  description: string;
  unit: string;
  lastUnitCost: number;
  avgUnitCost: number;
  lastQuantity: number;
  timesPurchased: number;
  lastPurchaseDate: string | null;
  lastPoNumber: string | null;
  currentStock: number | null;
  source: 'history' | 'raw_material';
}

export interface RawMaterial {
  id: number;
  code: string;
  description: string;
  category: string;
  unit: string;
  quantity: number;
  minStock: number;
  maxStock: number;
  acquisitionCost: number;
  avgCost: number;
  supplierId: number | null;
  imageUrl: string;
  location: string;
  isDemo: boolean;
}

export interface StockMovement {
  id: number;
  itemType: string;
  itemId: number;
  itemName: string;
  movementType: string;
  quantity: number;
  unitCost: number;
  referenceType: string;
  referenceId: number | null;
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface Quote {
  id: number;
  quoteNumber: string;
  customerId: number | null;
  customerName: string;
  status: string;
  itemsJson: string;
  subtotal: number;
  discount: number;
  taxAmount: number;
  freight: number;
  total: number;
  paymentTerms: string;
  validUntil: string;
  deliveryDays: number;
  notes: string;
  convertedOrderId: number | null;
  isDemo: boolean;
  createdAt: string;
}

export interface OrderItem {
  id: number;
  orderId: number;
  productId: number | null;
  productName: string;
  productType: string;
  sku: string;
  imageUrl: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  totalPrice: number;
  customizationJson: string;
  digitalFileUrl: string;
}

export interface OrderChecklist {
  paymentVerified?: boolean;
  artApproved?: boolean;
  separated?: boolean;
  packed?: boolean;
  invoiced?: boolean;
  shipped?: boolean;
  delivered?: boolean;
}

export interface Order {
  id: number;
  orderNumber: string;
  source: string;
  salesChannel?: string;
  externalOrderId?: string;
  priority?: 'normal' | 'urgent' | 'vip' | string;
  customerId: number | null;
  customerName: string;
  customerEmail: string;
  sellerId?: number | null;
  sellerName?: string;
  commissionRate?: number;
  commissionBaseAmount?: number;
  commissionAmount?: number;
  commissionStatus?: 'pending' | 'approved' | 'paid' | 'cancelled' | string;
  commissionPaidAt?: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  paymentConditions?: string;
  installments: number;
  paymentReference: string;
  subtotal: number;
  discount: number;
  taxAmount: number;
  freight: number;
  marketplaceFee?: number;
  total: number;
  couponCode: string;
  shippingAddressJson: string;
  shippingMethod?: string;
  trackingCode: string;
  carrier: string;
  shippingDeadline?: string;
  estimatedDelivery: string;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
  invoiceNumber?: string;
  invoiceKey?: string;
  artInstructions: string;
  artFileUrl: string;
  artPreviewUrl: string;
  artApproved: boolean;
  artApprovedAt: string | null;
  checklistJson?: string;
  timelineJson: string;
  notes: string;
  internalNotes?: string;
  cancellationReason?: string;
  isDemo: boolean;
  createdAt: string;
  items?: OrderItem[];
  // Enriched analytics returned by GET /api/orders
  customerWhatsapp?: string;
  customerPhone?: string;
  customerDocument?: string;
  customerCity?: string;
  customerState?: string;
  itemsCostTotal?: number;
  estimatedNetProfit?: number;
}

export interface PurchaseOrderItem {
  rawMaterialId?: number | null;
  productId?: number | null;
  sku?: string;
  description: string;
  unit?: string;
  quantity: number;
  unitCost: number;
  discount?: number;
  total: number;
}

export interface PurchaseOrder {
  id: number;
  poNumber: string;
  supplierId: number | null;
  supplierName: string;
  status: string;
  itemsJson: string;
  supplierQuotesJson: string;
  subtotal: number;
  discount?: number;
  taxAmount?: number;
  freight: number;
  freightType?: 'CIF' | 'FOB' | 'RETIRA' | string;
  carrier?: string;
  total: number;
  paymentMethod?: string;
  paymentTerms: string;
  installments?: number;
  firstDueDate?: string;
  buyerName?: string;
  costCenter?: string;
  deliveryAddress?: string;
  expectedDate: string;
  invoiceNumber?: string;
  deliveredConfirmed?: boolean;
  deliveredBy?: string;
  deliveryNotes?: string;
  receivedAt: string | null;
  financialGenerated?: boolean;
  financialGeneratedAt?: string | null;
  bankAccountId?: number | null;
  notes: string;
  isDemo: boolean;
  createdAt: string;
  // Optional enriched fields from GET /api/purchases
  supplierWhatsapp?: string;
  supplierEmail?: string;
  supplierCnpj?: string;
  linkedFinancialCount?: number;
  linkedFinancialPaidCount?: number;
}

export interface ProductionOrder {
  id: number;
  opNumber: string;
  orderId: number | null;
  orderNumber: string;
  productId: number | null;
  productName: string;
  quantity: number;
  stage: string;
  assignedTo: string;
  deadline: string;
  realCost: number;
  materialsConsumedJson: string;
  notes: string;
  isDemo: boolean;
  createdAt: string;
}

export interface BankAccount {
  id: number;
  tenantId: number;
  name: string;
  bankName: string;
  accountType: 'corrente' | 'poupanca' | 'caixa' | 'investimento' | 'cartao';
  agency: string;
  accountNumber: string;
  pixKey: string;
  initialBalance: number;
  isDefault: boolean;
  active: boolean;
  notes: string;
  currentBalance?: number;
  totalIn?: number;
  totalOut?: number;
  pendingIn?: number;
  pendingOut?: number;
}

export interface FinancialPerson {
  id: number;
  tenantId: number;
  personType: 'socio' | 'funcionario' | 'prestador';
  name: string;
  document: string;
  roleTitle: string;
  department: string;
  contractType: 'PRO_LABORE' | 'CLT' | 'PJ' | 'ESTAGIO' | 'FREELANCER';
  email: string;
  phone: string;
  pixKey: string;
  bankInfo: string;
  baseAmount: number;
  benefitsAmount: number;
  inssPercent: number;
  irrfAmount: number;
  otherDeductions: number;
  employerChargesPercent: number;
  equityPercent: number;
  paymentDay: number;
  admissionDate: string;
  active: boolean;
  notes: string;
}

export interface FinancialTransaction {
  id: number;
  type: 'receivable' | 'payable';
  category: string;
  costCenter: string;
  expenseNature: string;
  description: string;
  amount: number;
  paidAmount: number;
  interestAmount?: number;
  discountAmount?: number;
  dueDate: string;
  competenceMonth?: string;
  paidAt: string | null;
  status: string;
  computedStatus?: string;
  paymentMethod: string;
  installmentNumber: number;
  totalInstallments: number;
  reconciled: boolean;
  documentNumber?: string;
  recurrenceGroup?: string;
  notes?: string;
  referenceType: string;
  referenceId: number | null;
  bankAccountId?: number | null;
  personId?: number | null;
  isDemo: boolean;
}

export interface DreLine {
  code: string;
  label: string;
  amount: number;
  verticalPercent: number;
  kind: 'revenue' | 'deduction' | 'subtotal' | 'expense' | 'result';
}

export interface DreReport {
  regime: 'competencia' | 'caixa';
  periodLabel: string;
  grossRevenue: number;
  taxesAndDeductions: number;
  netRevenue: number;
  directCosts: number;
  grossProfit: number;
  grossMarginPercent: number;
  payrollExpenses: number;
  proLaboreExpenses: number;
  operationalExpenses: number;
  ebitda: number;
  ebitdaMarginPercent: number;
  financialResult: number;
  netProfit: number;
  netMarginPercent: number;
  profitDistribution: number;
  retainedProfit: number;
  fixedCostsTotal: number;
  variableCostsTotal: number;
  contributionMarginPercent: number;
  breakEvenRevenue: number;
  lines: DreLine[];
}

export interface CashFlowSeriesPoint {
  month: string;
  label: string;
  inflow: number;
  outflow: number;
  net: number;
  accumulated: number;
}

export interface FinanceSummary {
  totalReceived: number;
  totalPaid: number;
  balance: number;
  bankAccountsBalance: number;
  pendingReceivable: number;
  pendingPayable: number;
  projectedBalance: number;
  overdueReceivable: number;
  overduePayable: number;
  delinquencyRate: number;
  projected30d: number;
  projected60d: number;
  projected90d: number;
  monthlyPayrollCommitment: number;
  monthlyProLaboreCommitment: number;
  monthlyEmployerCharges: number;
  unreconciledCount: number;
}

export interface BudgetComparisonRow {
  year: number;
  month: number;
  monthLabel: string;
  targetRevenue: number;
  actualRevenue: number;
  targetSalesCount: number;
  actualSalesCount: number;
  targetExpenses: number;
  actualExpenses: number;
  targetProfit: number;
  actualProfit: number;
  targetPurchases: number;
  actualPurchases: number;
  targetInvestments: number;
  targetCashFlow: number;
  notes: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedVariation?: string;
  customText?: string;
  customFileName?: string;
}

export interface HeroSlideCtaConfig {
  label: string;
  actionType: 'catalog' | 'category' | 'kits' | 'account' | 'whatsapp';
  actionValue?: string;
}

export interface HeroSlideConfig {
  id: string;
  imageUrl: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  description: string;
  primaryCta?: HeroSlideCtaConfig;
  secondaryCta?: HeroSlideCtaConfig;
  theme: 'light-editorial' | 'dark-studio';
  active?: boolean;
}

export interface StoreCoupon {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  value: number;
  minSubtotal?: number;
  expiresAt?: string;
  active: boolean;
}

export interface ShippingRulesConfig {
  standardFee: number;
  freeShippingMin: number;
  allowStorePickup: boolean;
  storePickupLabel?: string;
  estimatedDaysNote?: string;
}

export interface WebsiteConfig {
  announcementText?: string;
  showcaseTitle?: string;
  showcaseSubtitle?: string;
  kitsBannerTitle?: string;
  kitsBannerSubtitle?: string;
  footerTagline?: string;
  heroAutoplaySeconds?: number;
  heroAnimationStyle?: 'kenburns' | 'fade' | 'none';
  showHeroSlider?: boolean;
  showBenefitsBar?: boolean;
  heroSlides?: HeroSlideConfig[];
  shippingRules?: ShippingRulesConfig;
  coupons?: StoreCoupon[];
}

export interface InboxAttachment {
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

export interface InboxMessage {
  id: number;
  tenantId: number;
  folder: 'inbox' | 'sent' | 'drafts' | 'archived' | 'trash';
  direction: 'inbound' | 'outbound';
  channel: 'portal' | 'whatsapp' | 'email' | 'internal';
  fromName: string;
  fromContact: string;
  toContact: string;
  subject: string;
  body: string;
  orderId?: number | null;
  orderNumber: string;
  attachmentsJson: string;
  isRead: boolean;
  isStarred: boolean;
  labelsJson: string;
  parentMessageId?: number | null;
  createdAt: string;
  updatedAt: string;
}
