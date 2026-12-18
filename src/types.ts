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

export interface Customer {
  id: number;
  code: string;
  name: string;
  document: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  cep: string;
  city: string;
  state: string;
  customerGroup: string;
  priceTableId: number | null;
  creditLimit: number;
  paymentTerms: string;
  authorizedDiscount: number;
  financialBalance: number;
  status: string;
  addressesJson: string;
  notes: string;
  isDemo: boolean;
  createdAt?: string;
}

export interface Supplier {
  id: number;
  code: string;
  legalName: string;
  tradeName: string;
  cnpj: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  commercialContact: string;
  suppliedProductsText: string;
  paymentTerms: string;
  leadTimeDays: number;
  notes: string;
  isDemo: boolean;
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

export interface Order {
  id: number;
  orderNumber: string;
  source: string;
  customerId: number | null;
  customerName: string;
  customerEmail: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  installments: number;
  paymentReference: string;
  subtotal: number;
  discount: number;
  taxAmount: number;
  freight: number;
  total: number;
  couponCode: string;
  shippingAddressJson: string;
  trackingCode: string;
  carrier: string;
  estimatedDelivery: string;
  artInstructions: string;
  artFileUrl: string;
  artPreviewUrl: string;
  artApproved: boolean;
  artApprovedAt: string | null;
  timelineJson: string;
  notes: string;
  isDemo: boolean;
  createdAt: string;
  items?: OrderItem[];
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
  freight: number;
  total: number;
  paymentTerms: string;
  expectedDate: string;
  receivedAt: string | null;
  notes: string;
  isDemo: boolean;
  createdAt: string;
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

export interface FinancialTransaction {
  id: number;
  type: 'receivable' | 'payable';
  category: string;
  costCenter: string;
  expenseNature: string;
  description: string;
  amount: number;
  paidAmount: number;
  dueDate: string;
  paidAt: string | null;
  status: string;
  computedStatus?: string;
  paymentMethod: string;
  installmentNumber: number;
  totalInstallments: number;
  reconciled: boolean;
  referenceType: string;
  referenceId: number | null;
  isDemo: boolean;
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
