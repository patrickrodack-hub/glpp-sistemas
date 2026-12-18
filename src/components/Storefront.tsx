import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Facebook,
  FileDown,
  FileUp,
  Globe,
  Headphones,
  Heart,
  Home,
  Instagram,
  LayoutDashboard,
  Linkedin,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  Moon,
  Package,
  Palette,
  Phone,
  Plus,
  QrCode,
  ReceiptText,
  Search,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Sun,
  Tag,
  Trash2,
  Truck,
  Twitter,
  User,
  X,
  Youtube,
} from 'lucide-react';
import {
  buildEmailDirectUrl,
  buildWhatsAppDirectUrl,
  formatInstagramDisplay,
  normalizeSocialUrl,
  parseSocialLinks,
} from '../lib/socialLinks.ts';
import { apiFetch, buildTenantUrl } from '../lib/api.ts';
import { useTheme } from '../lib/theme.tsx';
import { authFetch } from '../lib/firebase.ts';
import {
  formatCurrency,
  formatDate,
  parseJsonSafe,
  PRODUCT_TYPE_LABELS,
} from '../lib/format.ts';
import type {
  CartItem,
  Category,
  Company,
  Customer,
  DbUser,
  Order,
  Product,
} from '../types.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { PWAInstallButton } from './PWAInstall.tsx';
import { PixPaymentCard } from './PixPaymentCard.tsx';
import { getCompanyPixConfig, normalizePixKey, PIX_KEY_TYPE_LABELS } from '../lib/pix.ts';
import { generateOrderPdf, generateSalesReceiptPdf } from '../lib/pdfExport.ts';
import {
  parseWebsiteConfig,
  StorefrontHeroSlider,
  type HeroSlideAction,
} from './StorefrontHeroSlider.tsx';
import { ProductQuickViewModal, StorefrontProductCard } from './StorefrontProductCard.tsx';
import { PostPaymentSellerContact } from './PostPaymentSellerContact.tsx';
import { BrandImagePicker } from './erp/BrandImagePicker.tsx';

interface StorefrontProps {
  company: Company | null;
  tenantId: number;
  user: DbUser | null;
  categories: Category[];
  products: Product[];
  onOpenCustomerLogin: () => void;
  onOpenAdminAccess: () => void;
  onSignOut: () => Promise<void>;
  canAccessErp: boolean;
}

type StoreView = 'home' | 'catalog' | 'product' | 'checkout' | 'orders' | 'account';
type HomeShowcaseTab = 'all' | 'featured' | 'new' | 'offers' | 'bestsellers' | 'kits' | 'wishlist';
type CatalogSort = 'featured' | 'price_asc' | 'price_desc' | 'offers';

const ORDER_TRACK_STEPS = [
  'Compra realizada',
  'Pagamento confirmado',
  'Em produção',
  'Pronto para envio',
  'Enviado',
  'Entregue',
];

function getStepIndex(status: string): number {
  if (status === 'Aguardando pagamento') return 0;
  if (['Pagamento confirmado', 'Aguardando arquivos', 'Em análise'].includes(status)) return 1;
  if (['Em produção', 'Em acabamento'].includes(status)) return 2;
  if (status === 'Pronto para envio') return 3;
  if (status === 'Enviado') return 4;
  if (['Entregue', 'Concluído'].includes(status)) return 5;
  return 0;
}

function splitBrandName(name: string): [string, string] {
  const trimmed = name.trim();
  if (!trimmed) return ['Loja', ' Virtual'];
  const parts = trimmed.split(/\s+/);
  if (parts.length > 1) {
    return [parts[0], ` ${parts.slice(1).join(' ')}`];
  }
  const mid = Math.max(3, Math.ceil(trimmed.length / 2));
  return [trimmed.slice(0, mid), trimmed.slice(mid)];
}

export const Storefront: React.FC<StorefrontProps> = ({
  company,
  tenantId,
  user,
  categories,
  products,
  onOpenCustomerLogin,
  onOpenAdminAccess,
  onSignOut,
  canAccessErp,
}) => {
  const [view, setView] = useState<StoreView>('home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all' | 'kits'>('all');
  const [homeTab, setHomeTab] = useState<HomeShowcaseTab>('all');
  const [catalogSort, setCatalogSort] = useState<CatalogSort>('featured');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBarOpen, setSearchBarOpen] = useState(false);
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartBump, setCartBump] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showcaseRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Persisted Wishlist (Favoritos) — strictly isolated per SaaS tenant ID
  const wishlistStorageKey = `grafikaos_wishlist_t_${tenantId}`;
  const [wishlistIds, setWishlistIds] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem(`grafikaos_wishlist_t_${tenantId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'number') : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    setCart([]);
    setActiveProduct(null);
    setQuickViewProduct(null);
    setCreatedOrder(null);
    try {
      const raw = window.localStorage.getItem(wishlistStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setWishlistIds(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'number') : []);
    } catch {
      setWishlistIds([]);
    }
  }, [tenantId, wishlistStorageKey]);

  // Product detail selections
  const [pdpQty, setPdpQty] = useState(1);
  const [pdpVariation, setPdpVariation] = useState('');
  const [pdpCustomText, setPdpCustomText] = useState('');
  const [pdpFileName, setPdpFileName] = useState('');

  // Checkout state
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discount: number;
    message: string;
  } | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'PIX' | 'Cartão de Crédito' | 'Cartão de Débito' | 'Boleto'>('PIX');
  const [installments, setInstallments] = useState(1);
  const [deliveryMode, setDeliveryMode] = useState<'delivery' | 'pickup'>('delivery');
  const [shippingCep, setShippingCep] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [cepLoading, setCepLoading] = useState(false);
  const [cepError, setCepError] = useState('');
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [confirmingPay, setConfirmingPay] = useState(false);
  const deepLinkedProductRef = useRef<string | null>(null);

  // Client Portal ("Minha Conta") state
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalCustomer, setPortalCustomer] = useState<Customer | null>(null);
  const [portalOrders, setPortalOrders] = useState<Order[]>([]);
  const [portalTickets, setPortalTickets] = useState<any[]>([]);
  const [profileForm, setProfileForm] = useState({
    name: '',
    document: '',
    phone: '',
    whatsapp: '',
    address: '',
    cep: '',
    city: '',
    state: '',
  });
  const [portalMsg, setPortalMsg] = useState('');
  const [artDrafts, setArtDrafts] = useState<Record<number, { fileUrl: string; instructions: string }>>({});
  const [ticketForm, setTicketForm] = useState({ subject: '', message: '', orderId: '' });

  const { prefs, isDark, toggleMode, setCustomizerOpen } = useTheme();
  const currency = company?.currency || 'BRL';
  const brandPrimary = prefs.accent || company?.primaryColor || '#E74C3C';
  const [brandFirst, brandRest] = splitBrandName(company?.tradeName || company?.legalName || '');
  const websiteConfig = useMemo(
    () => parseWebsiteConfig(company?.websiteConfigJson),
    [company?.websiteConfigJson],
  );

  const toggleWishlist = (productId: number) => {
    setWishlistIds((prev) => {
      const next = prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId];
      try {
        window.localStorage.setItem(wishlistStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    if (searchBarOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [searchBarOpen]);

  const loadPortal = async () => {
    if (!user) return;
    setPortalLoading(true);
    try {
      const res = await authFetch('/api/portal/me', {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const json = await res.json();
        setPortalCustomer(json.customer);
        setPortalOrders(json.orders || []);
        setPortalTickets(json.tickets || []);
        if (json.customer) {
          setProfileForm({
            name: json.customer.name || '',
            document: json.customer.document || '',
            phone: json.customer.phone || '',
            whatsapp: json.customer.whatsapp || '',
            address: json.customer.address || '',
            cep: json.customer.cep || '',
            city: json.customer.city || '',
            state: json.customer.state || '',
          });
          if (!shippingAddress && json.customer.address) {
            setShippingAddress(`${json.customer.address} — ${json.customer.city}/${json.customer.state}`);
          }
        }
      }
    } finally {
      setPortalLoading(false);
    }
  };

  useEffect(() => {
    if (user && (view === 'orders' || view === 'account' || view === 'checkout')) {
      loadPortal();
    }
  }, [user, view, tenantId]);

  // Tabbed products for the Flatastic "TODOS OS PRODUTOS" showcase
  const homeShowcaseProducts = useMemo(() => {
    let list = [...products];
    if (homeTab === 'featured') {
      list = list.filter((p) => p.featured);
    } else if (homeTab === 'new') {
      list = list.sort((a, b) => b.id - a.id);
    } else if (homeTab === 'offers') {
      list = list.filter((p) => p.promoPrice != null && Number(p.promoPrice) < Number(p.salePrice));
    } else if (homeTab === 'bestsellers') {
      list = list.sort((a, b) => Number(b.featured) - Number(a.featured) || Number(a.salePrice) - Number(b.salePrice));
    } else if (homeTab === 'kits') {
      list = list.filter((p) => p.productType === 'kit');
    } else if (homeTab === 'wishlist') {
      list = list.filter((p) => wishlistIds.includes(p.id));
    }
    return list;
  }, [products, homeTab, wishlistIds]);

  const filteredProducts = useMemo(() => {
    const base = products.filter((p) => {
      if (selectedCategoryId === 'kits' && p.productType !== 'kit') return false;
      if (typeof selectedCategoryId === 'number' && p.categoryId !== selectedCategoryId) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)
        );
      }
      return true;
    });

    if (catalogSort === 'price_asc') {
      return [...base].sort(
        (a, b) => Number(a.promoPrice ?? a.salePrice) - Number(b.promoPrice ?? b.salePrice),
      );
    }
    if (catalogSort === 'price_desc') {
      return [...base].sort(
        (a, b) => Number(b.promoPrice ?? b.salePrice) - Number(a.promoPrice ?? a.salePrice),
      );
    }
    if (catalogSort === 'offers') {
      return [...base].sort((a, b) => {
        const aOff = a.promoPrice != null && Number(a.promoPrice) < Number(a.salePrice) ? 1 : 0;
        const bOff = b.promoPrice != null && Number(b.promoPrice) < Number(b.salePrice) ? 1 : 0;
        return bOff - aOff;
      });
    }
    return [...base].sort((a, b) => Number(b.featured) - Number(a.featured));
  }, [products, selectedCategoryId, searchQuery, catalogSort]);

  const kitsProducts = useMemo(() => products.filter((p) => p.productType === 'kit'), [products]);

  const shippingRules = useMemo(
    () => ({
      standardFee: Number(websiteConfig.shippingRules?.standardFee ?? 28),
      freeShippingMin: Number(websiteConfig.shippingRules?.freeShippingMin ?? 450),
      allowStorePickup: websiteConfig.shippingRules?.allowStorePickup !== false,
      storePickupLabel:
        websiteConfig.shippingRules?.storePickupLabel || 'Retirar no balcão da gráfica (Grátis)',
      estimatedDaysNote:
        websiteConfig.shippingRules?.estimatedDaysNote ||
        'Prazo médio de produção e envio: 3 a 7 dias úteis',
    }),
    [websiteConfig.shippingRules],
  );

  const companyDisplayName = company?.tradeName || company?.legalName || '';
  const companyWhatsAppRaw = company?.whatsapp || company?.phone || '';
  const floatingWhatsAppUrl = useMemo(
    () => buildWhatsAppDirectUrl(companyWhatsAppRaw, companyDisplayName),
    [companyWhatsAppRaw, companyDisplayName],
  );

  const cartCount = cart.reduce((acc, c) => acc + c.quantity, 0);
  const cartSubtotal = cart.reduce(
    (acc, c) => acc + Number(c.product.promoPrice ?? c.product.salePrice) * c.quantity,
    0,
  );
  const hasPhysical = cart.some((c) => c.product.productType !== 'digital' && c.product.productType !== 'service');
  const isStorePickup = hasPhysical && shippingRules.allowStorePickup && deliveryMode === 'pickup';
  const qualifiesFreeShipping =
    shippingRules.freeShippingMin > 0 && cartSubtotal >= shippingRules.freeShippingMin;
  const freightCost =
    !hasPhysical || cartSubtotal === 0 || isStorePickup || qualifiesFreeShipping
      ? 0
      : Math.max(0, shippingRules.standardFee);
  const couponDiscount = appliedCoupon ? Math.min(cartSubtotal, appliedCoupon.discount) : 0;
  const cartTotal = Math.max(0, cartSubtotal - couponDiscount + freightCost);

  const openProduct = (p: Product) => {
    setActiveProduct(p);
    const vars = parseJsonSafe<string[]>(p.variationsJson, []);
    setPdpVariation(vars[0] || '');
    setPdpQty(1);
    setPdpCustomText('');
    setPdpFileName('');
    setView('product');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Auto-open product when visitor opens a deep link (?tenant=ID&produto=PRODUCT_ID)
  useEffect(() => {
    if (products.length === 0) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const prodParam = params.get('produto') || params.get('product');
      if (!prodParam || deepLinkedProductRef.current === `${tenantId}:${prodParam}`) return;
      const numericId = Number(prodParam);
      const found = products.find(
        (p) =>
          (Number.isFinite(numericId) && p.id === numericId) ||
          p.code.toLowerCase() === prodParam.toLowerCase() ||
          p.sku.toLowerCase() === prodParam.toLowerCase(),
      );
      if (found) {
        deepLinkedProductRef.current = `${tenantId}:${prodParam}`;
        openProduct(found);
      }
    } catch {
      // Ignore malformed query string
    }
  }, [products, tenantId]);

  // Re-validate applied coupon if subtotal changes
  useEffect(() => {
    if (!appliedCoupon?.code) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<{
          valid: boolean;
          code?: string;
          discount?: number;
          message?: string;
        }>(
          '/api/store/validate-coupon',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: appliedCoupon.code, subtotal: cartSubtotal }),
          },
          tenantId,
        );
        if (cancelled) return;
        if (data.valid && data.code) {
          setAppliedCoupon({
            code: data.code,
            discount: Number(data.discount || 0),
            message: data.message || '',
          });
          setCouponFeedback({ ok: true, text: data.message || 'Cupom aplicado!' });
        } else {
          setAppliedCoupon(null);
          setCouponFeedback({ ok: false, text: data.message || 'Cupom não aplicável.' });
        }
      } catch {
        // Keep current state on network hiccup
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cartSubtotal, tenantId]);

  const handleApplyCoupon = async (overrideCode?: string) => {
    const codeToCheck = (overrideCode ?? couponCode).trim().toUpperCase();
    if (!codeToCheck) {
      setAppliedCoupon(null);
      setCouponFeedback(null);
      return;
    }
    setValidatingCoupon(true);
    setCouponFeedback(null);
    try {
      const data = await apiFetch<{
        valid: boolean;
        code?: string;
        discount?: number;
        message?: string;
        error?: string;
      }>(
        '/api/store/validate-coupon',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: codeToCheck, subtotal: cartSubtotal }),
        },
        tenantId,
      );
      if (data.valid && data.code) {
        setCouponCode(data.code);
        setAppliedCoupon({
          code: data.code,
          discount: Number(data.discount || 0),
          message: data.message || '',
        });
        setCouponFeedback({ ok: true, text: data.message || 'Cupom aplicado!' });
      } else {
        setAppliedCoupon(null);
        setCouponFeedback({ ok: false, text: data.message || data.error || 'Cupom inválido.' });
      }
    } catch (err: any) {
      setAppliedCoupon(null);
      setCouponFeedback({
        ok: false,
        text: err?.message || 'Não foi possível validar o cupom agora.',
      });
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleCepLookup = async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) {
      setCepError('Informe um CEP com 8 dígitos.');
      return;
    }
    setCepLoading(true);
    setCepError('');
    try {
      const data = await apiFetch<{
        cep?: string;
        street?: string;
        neighborhood?: string;
        city?: string;
        state?: string;
      }>(`/api/cep/${digits}`, {}, tenantId);
      setShippingCep(data.cep || `${digits.slice(0, 5)}-${digits.slice(5)}`);
      const parts = [
        data.street,
        data.neighborhood,
        data.city && data.state ? `${data.city}/${data.state}` : data.city,
      ].filter(Boolean);
      if (parts.length > 0) {
        setShippingAddress(parts.join(', ') + ' — Nº ');
      }
      showToast('Endereço localizado pelo CEP! Complete o número.');
    } catch (err: any) {
      setCepError(err?.message || 'CEP não encontrado.');
    } finally {
      setCepLoading(false);
    }
  };

  const buildProductShareUrl = (product: Product): string => {
    const base = buildTenantUrl(tenantId);
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}produto=${product.id}`;
  };

  const handleShareProduct = async (product: Product) => {
    const url = buildProductShareUrl(product);
    const title = `${product.name}${companyDisplayName ? ` · ${companyDisplayName}` : ''}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, text: `Confira ${product.name}`, url });
        return;
      }
    } catch {
      // Fall back to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link direto do produto copiado com o ID da loja!');
    } catch {
      showToast(url);
    }
  };

  const addToCart = (
    product: Product,
    quantity = 1,
    variation?: string,
    customText?: string,
    customFileName?: string,
    openDrawer = false,
  ) => {
    setCart((prev) => {
      const idx = prev.findIndex(
        (i) => i.product.id === product.id && i.selectedVariation === variation,
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [...prev, { product, quantity, selectedVariation: variation, customText, customFileName }];
    });
    setCartBump(true);
    window.setTimeout(() => setCartBump(false), 320);
    if (openDrawer) {
      setCartOpen(true);
    } else {
      showToast(`"${product.name}" adicionado ao carrinho`);
    }
  };

  const updateCartQty = (idx: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((item, i) => (i === idx ? { ...item, quantity: item.quantity + delta } : item))
        .filter((i) => i.quantity > 0),
    );
  };

  const handleHeroAction = (action: HeroSlideAction) => {
    if (action.type === 'promo') {
      setView('home');
      setHomeTab('offers');
      window.setTimeout(() => {
        showcaseRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    if (action.type === 'kits') {
      setSelectedCategoryId('kits');
      setSearchQuery('');
      setView('catalog');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (action.type === 'search' && action.query) {
      setSelectedCategoryId('all');
      setSearchQuery(action.query);
      setView('catalog');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (action.type === 'account') {
      setView('account');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (action.type === 'whatsapp') {
      const digits = (company?.whatsapp || company?.phone || '').replace(/\D/g, '');
      if (digits) {
        const waNum = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
        const a = document.createElement('a');
        a.href = `https://wa.me/${waNum}?text=${encodeURIComponent(`Olá! Vim pelo site da ${company?.tradeName || 'loja'} e gostaria de atendimento.`)}`;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      setView('account');
      return;
    }
    setSelectedCategoryId('all');
    setSearchQuery('');
    setView('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenCustomerLogin();
      return;
    }
    if (cart.length === 0) return;

    setCheckoutSubmitting(true);
    setCheckoutError('');
    try {
      const customNotes = cart
        .filter((c) => c.customText)
        .map((c) => `${c.product.name}: ${c.customText}`)
        .join(' | ');
      const customFile = cart.find((c) => c.customFileName)?.customFileName || '';

      const res = await authFetch('/api/orders', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          source: 'store',
          items: cart.map((c) => ({
            productId: c.product.id,
            quantity: c.quantity,
            unitPrice: Number(c.product.promoPrice ?? c.product.salePrice),
            customization: {
              variation: c.selectedVariation,
              text: c.customText,
              fileName: c.customFileName,
            },
          })),
          discount: couponDiscount,
          freight: freightCost,
          couponCode: appliedCoupon?.code || couponCode.trim().toUpperCase(),
          paymentMethod,
          installments: paymentMethod === 'Cartão de Crédito' ? installments : 1,
          shippingAddress: isStorePickup
            ? { mode: 'pickup', cep: '', address: shippingRules.storePickupLabel }
            : { mode: 'delivery', cep: shippingCep, address: shippingAddress },
          artInstructions: customNotes,
          artFileUrl: customFile,
          idempotencyKey: `store-${user.id}-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Não foi possível concluir o pedido.');
      setCreatedOrder(json.order);
      setCart([]);
    } catch (err: any) {
      setCheckoutError(err.message);
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const confirmCheckoutPayment = async (orderId: number) => {
    setConfirmingPay(true);
    try {
      const res = await authFetch(`/api/orders/${orderId}/confirm-payment`, {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const json = await res.json();
        setCreatedOrder(json.order);
        if (json.order) {
          generateSalesReceiptPdf(company, json.order);
        }
        await loadPortal();
      }
    } finally {
      setConfirmingPay(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/portal/profile', {
      method: 'PUT',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(profileForm),
    });
    if (res.ok) {
      setPortalMsg('Dados pessoais e endereço atualizados com sucesso.');
      await loadPortal();
    }
  };

  const handleSubmitArt = async (orderId: number, approve: boolean) => {
    const draft = artDrafts[orderId] || { fileUrl: '', instructions: '' };
    const res = await authFetch(`/api/portal/orders/${orderId}/art`, {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({
        artFileUrl: draft.fileUrl || undefined,
        artInstructions: draft.instructions || undefined,
        approve,
      }),
    });
    if (res.ok) {
      setPortalMsg(
        approve
          ? 'Arte aprovada formalmente! Seu pedido entrou imediatamente na fila de impressão.'
          : 'Arquivos e instruções enviados para análise da equipe gráfica.',
      );
      await loadPortal();
    }
  };

  const handleDownloadDigital = async (orderId: number, itemId: number, sku: string) => {
    const res = await authFetch(`/api/portal/orders/${orderId}/download/${itemId}`, {
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setPortalMsg(json.error || 'Não foi possível baixar o arquivo digital.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arquivo-digital-${sku || itemId}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/portal/tickets', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(ticketForm),
    });
    if (res.ok) {
      setTicketForm({ subject: '', message: '', orderId: '' });
      setPortalMsg('Chamado de suporte enviado. Nossa equipe responderá em breve.');
      await loadPortal();
    }
  };

  const activeNavKey = (() => {
    if (view === 'home') return 'home';
    if (view === 'orders') return 'orders';
    if (view === 'account') return 'account';
    if (view === 'catalog' && selectedCategoryId === 'kits') return 'kits';
    if (view === 'catalog' && searchQuery.toLowerCase().includes('restaur')) return 'restauracao';
    if (view === 'catalog' && (searchQuery.toLowerCase().includes('ímã') || searchQuery.toLowerCase().includes('broche'))) {
      return 'imas';
    }
    if (view === 'catalog' || view === 'product') return 'catalog';
    return 'home';
  })();

  const showcaseTabs: Array<{ id: HomeShowcaseTab; label: string; count?: number }> = [
    { id: 'all', label: 'TODOS' },
    { id: 'featured', label: 'DESTAQUES' },
    { id: 'new', label: 'NOVIDADES' },
    { id: 'offers', label: 'OFERTAS' },
    { id: 'bestsellers', label: 'MAIS VENDIDOS' },
    { id: 'kits', label: 'KITS' },
    { id: 'wishlist', label: `FAVORITOS (${wishlistIds.length})` },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#1F242D] pb-20 md:pb-0">
      {websiteConfig.announcementText && (
        <div
          className="w-full py-1.5 px-4 text-center text-xs font-semibold text-white"
          style={{ backgroundColor: brandPrimary }}
        >
          {websiteConfig.announcementText}
        </div>
      )}
      {/* ============================================================ */}
      {/* 1. FLATASTIC-INSPIRED TOP UTILITY BAR (DESKTOP)              */}
      {/* ============================================================ */}
      <div className="hidden md:block bg-white border-b border-zinc-200/80 text-xs text-zinc-500">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 h-9 flex items-center justify-between gap-6">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {user ? (
              <>
                <span>Olá, <strong className="text-zinc-800">{user.name || user.username}</strong></span>
                <span className="text-zinc-300 mx-1">|</span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="text-[#E74C3C] hover:underline font-medium cursor-pointer"
                >
                  Sair
                </button>
              </>
            ) : (
              <>
                <span>Bem-vindo! Você pode</span>
                <button
                  type="button"
                  onClick={onOpenCustomerLogin}
                  className="text-[#E74C3C] hover:underline font-medium cursor-pointer"
                >
                  Entrar
                </button>
                <span>ou</span>
                <button
                  type="button"
                  onClick={onOpenCustomerLogin}
                  className="text-[#E74C3C] hover:underline font-medium cursor-pointer"
                >
                  Criar Conta
                </button>
              </>
            )}
          </div>

          {(company?.whatsapp || company?.phone) && (
            <div className="hidden lg:flex items-center gap-1.5 text-zinc-600 whitespace-nowrap">
              <Phone className="w-3.5 h-3.5 text-[#E74C3C]" />
              <span>Atendimento:</span>
              <strong className="font-mono-num text-zinc-900">
                {company.whatsapp || company.phone}
              </strong>
            </div>
          )}

          <div className="flex items-center gap-3 whitespace-nowrap">
            <button
              type="button"
              onClick={() => setView('account')}
              className="hover:text-[#E74C3C] transition-colors cursor-pointer"
            >
              Minha Conta
            </button>
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={() => setView('orders')}
              className="hover:text-[#E74C3C] transition-colors cursor-pointer"
            >
              Meus Pedidos
            </button>
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={() => {
                setView('home');
                setHomeTab('wishlist');
                window.setTimeout(() => {
                  showcaseRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }}
              className="hover:text-[#E74C3C] transition-colors cursor-pointer"
            >
              Favoritos ({wishlistIds.length})
            </button>
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={() => {
                setCreatedOrder(null);
                setView('checkout');
              }}
              className="hover:text-[#E74C3C] transition-colors cursor-pointer"
            >
              Checkout
            </button>
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={toggleMode}
              title={isDark ? 'Modo Claro' : 'Modo Escuro'}
              className="inline-flex items-center gap-1 hover:opacity-80 transition-opacity cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDark ? 'Claro' : 'Escuro'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCustomizerOpen(true)}
              title="Personalizar cores e aparência"
              className="inline-flex items-center gap-1 font-semibold hover:opacity-80 transition-opacity cursor-pointer"
              style={{ color: brandPrimary }}
            >
              <Palette className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cores</span>
            </button>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 2. BRAND & CONVERSION ACTION HEADER (LOGO + ERP + CART)      */}
      {/* ============================================================ */}
      <header className="sticky top-0 z-30 bg-white shadow-[0_1px_4px_rgba(15,23,42,0.06)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 md:h-[74px] flex items-center justify-between gap-4">
          {/* Tenant Brand Logo & Wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('home');
              setSelectedCategoryId('all');
              setSearchQuery('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-2xl sm:text-[1.75rem] font-extrabold tracking-tight leading-none whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2.5"
          >
            {company?.logoUrl && (
              <img
                src={company.logoUrl}
                alt={company.tradeName || 'Logo'}
                className="h-9 sm:h-11 max-w-[140px] object-contain shrink-0"
              />
            )}
            <span className="flex items-baseline">
              <span style={{ color: brandPrimary }}>{brandFirst}</span>
              <span className="text-zinc-400 font-bold">{brandRest}</span>
            </span>
          </button>

          {/* Right Action Cluster: Wishlist, Visible Admin ERP Button, Coral-Red Cart with Subtotal */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Wishlist Square Button with Coral Badge */}
            <button
              type="button"
              onClick={() => {
                setView('home');
                setHomeTab('wishlist');
                window.setTimeout(() => {
                  showcaseRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }}
              aria-label="Ver produtos favoritos"
              title="Meus Favoritos"
              className="hidden sm:inline-flex relative w-10 h-10 rounded-[4px] bg-[#EEF0F2] hover:bg-zinc-200 text-zinc-700 items-center justify-center transition-colors cursor-pointer"
            >
              <Heart className={`w-4 h-4 ${wishlistIds.length > 0 ? 'text-[#E74C3C] fill-[#E74C3C]' : ''}`} />
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E74C3C] text-[10px] font-bold font-mono-num text-white flex items-center justify-center">
                {wishlistIds.length}
              </span>
            </button>

            {/* OS-Aware App Installer (Windows, macOS, Android & iOS) */}
            <PWAInstallButton company={company} compact />

            {/* Visible Admin ERP Access Button */}
            <button
              type="button"
              onClick={onOpenAdminAccess}
              className="inline-flex items-center gap-1.5 h-10 rounded-[4px] border border-[#2B323C] bg-white hover:bg-[#2B323C] text-[#2B323C] hover:text-white px-3 sm:px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {canAccessErp ? 'Painel Administrativo (ERP)' : 'Módulo Administrativo (ERP)'}
              </span>
              <span className="sm:hidden">ERP</span>
            </button>

            {/* Coral-Red Shopping Cart CTA with Item Count & Live Subtotal */}
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className={`inline-flex items-center gap-2.5 h-10 rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-3.5 sm:px-4 text-xs font-bold text-white shadow-xs transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                cartBump ? 'animate-cart-bump' : ''
              }`}
            >
              <span className="relative inline-flex items-center">
                <ShoppingCart className="w-4 h-4" />
                <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#2B323C] text-[10px] font-mono-num text-white">
                  {cartCount}
                </span>
              </span>
              <span className="font-mono-num text-xs sm:text-sm font-bold border-l border-white/25 pl-2.5">
                {formatCurrency(cartSubtotal, currency)}
              </span>
            </button>
          </div>
        </div>

        {/* ============================================================ */}
        {/* 3. FULL-WIDTH DARK CHARCOAL NAVIGATION BAR (#2B323C)         */}
        {/* ============================================================ */}
        <div className="hidden md:block bg-[#2B323C] text-white">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between">
            <nav aria-label="Navegação principal da loja" className="flex items-center">
              {[
                {
                  key: 'home',
                  label: 'INÍCIO',
                  onClick: () => {
                    setView('home');
                    setSelectedCategoryId('all');
                    setSearchQuery('');
                  },
                },
                {
                  key: 'catalog',
                  label: 'CATÁLOGO',
                  onClick: () => {
                    setSelectedCategoryId('all');
                    setSearchQuery('');
                    setView('catalog');
                  },
                },
                {
                  key: 'restauracao',
                  label: 'RESTAURAÇÃO & FOTOS',
                  onClick: () => {
                    setSelectedCategoryId('all');
                    setSearchQuery('Restauração');
                    setView('catalog');
                  },
                },
                {
                  key: 'imas',
                  label: 'ÍMÃS & BROCHES',
                  onClick: () => {
                    setSelectedCategoryId('all');
                    setSearchQuery('Ímã');
                    setView('catalog');
                  },
                },
                {
                  key: 'kits',
                  label: 'KITS GRÁFICOS',
                  onClick: () => {
                    setSelectedCategoryId('kits');
                    setSearchQuery('');
                    setView('catalog');
                  },
                },
                {
                  key: 'orders',
                  label: 'MEUS PEDIDOS',
                  onClick: () => setView('orders'),
                },
                {
                  key: 'account',
                  label: 'MINHA CONTA',
                  onClick: () => setView('account'),
                },
              ].map((item) => {
                const isActive = activeNavKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    className={`h-12 px-4 lg:px-5 text-[12px] font-bold tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-[#E74C3C] text-white'
                        : 'text-zinc-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Right Magnifying Glass Toggle */}
            <button
              type="button"
              onClick={() => setSearchBarOpen((open) => !open)}
              aria-label="Pesquisar na loja"
              className={`h-12 px-4 inline-flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer ${
                searchBarOpen ? 'bg-[#E74C3C] text-white' : 'text-zinc-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              {searchBarOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              <span className="hidden lg:inline">{searchBarOpen ? 'Fechar' : 'Buscar'}</span>
            </button>
          </div>

          {/* Animated Expandable Search Bar */}
          {searchBarOpen && (
            <div className="bg-[#212730] border-t border-white/10 animate-store-fade-up">
              <div className="max-w-7xl mx-auto px-6 lg:px-8 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-zinc-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setSelectedCategoryId('all');
                      setView('catalog');
                      setSearchBarOpen(false);
                    }
                  }}
                  placeholder="Digite o que procura: restauração de fotos, ímãs de geladeira, broches personalizados, kits..."
                  className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-400 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setView('catalog');
                    setSearchBarOpen(false);
                  }}
                  className="rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-white cursor-pointer"
                >
                  Pesquisar
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* ============================================================ */}
      {/* VIEW 1: STOREFRONT HOME (WEBSITE DE VENDAS DINÂMICO)         */}
      {/* ============================================================ */}
      {view === 'home' && (
        <main className="flex-1">
          {/* A. Full-Width Dynamic Hero Campaign Slider */}
          {websiteConfig.showHeroSlider !== false && (
            <StorefrontHeroSlider
              onSlideAction={handleHeroAction}
              websiteConfig={websiteConfig}
              brandPrimary={brandPrimary}
            />
          )}

          {/* B. "TODOS OS PRODUTOS" — Flatastic Tabbed Product Showcase */}
          <section
            ref={showcaseRef}
            className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-6"
          >
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl sm:text-[1.65rem] font-light tracking-wide text-[#2B323C] uppercase">
                    {websiteConfig.showcaseTitle || 'TODOS OS PRODUTOS'}
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                    {websiteConfig.showcaseSubtitle ||
                      'Escolha a categoria, espie os acabamentos e monte seu pedido em segundos.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setSearchQuery('');
                    setView('catalog');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#E74C3C] hover:text-[#2B323C] transition-colors cursor-pointer self-start sm:self-auto"
                >
                  <span>Ver catálogo completo ({products.length})</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Signature Flatastic Filter Tabs with Active Downward Triangle Pointer */}
              <div className="flex flex-wrap items-center gap-2 pb-2">
                {showcaseTabs.map((tab) => {
                  const isActive = homeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHomeTab(tab.id)}
                      className={`px-4 py-2 text-xs font-bold tracking-wider rounded-[3px] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-[#2B323C] text-white store-tab-active'
                          : 'bg-[#E8EBEE] text-zinc-600 hover:bg-[#DCE0E5] hover:text-[#1F242D]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {homeShowcaseProducts.length === 0 ? (
              <div className="rounded-[6px] border border-zinc-200 bg-white p-12 text-center space-y-3">
                <p className="text-sm font-medium text-zinc-600">
                  {homeTab === 'wishlist'
                    ? 'Você ainda não marcou nenhum produto como favorito. Clique no coração em qualquer item para salvar aqui.'
                    : 'Nenhum produto disponível nesta aba no momento.'}
                </p>
                <button
                  type="button"
                  onClick={() => setHomeTab('all')}
                  className="rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
                >
                  Ver Todos os Produtos
                </button>
              </div>
            ) : (
              <div
                key={homeTab}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 animate-store-fade-up"
              >
                {homeShowcaseProducts.map((p) => (
                  <StorefrontProductCard
                    key={p.id}
                    product={p}
                    currency={currency}
                    isWishlisted={wishlistIds.includes(p.id)}
                    onToggleWishlist={toggleWishlist}
                    onOpenProduct={openProduct}
                    onQuickView={setQuickViewProduct}
                    onAddToCart={(prod, qty, variation) =>
                      addToCart(prod, qty ?? 1, variation, undefined, undefined, false)
                    }
                  />
                ))}
              </div>
            )}
          </section>

          {/* D. Secondary Editorial Spotlight: Kits Corporativos & Cupom */}
          {kitsProducts.length > 0 && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
              <div className="rounded-[6px] border border-zinc-200/90 bg-white overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-xs">
                <div className="lg:col-span-5 p-6 sm:p-9 flex flex-col justify-between bg-[#2B323C] text-white space-y-5">
                  <div className="space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#F5B041]">
                      {websiteConfig.kitsBannerTitle || 'Destaque Corporativo · Cupom ARTE10'}
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight [text-wrap:balance]">
                      {kitsProducts[0].name}
                    </h2>
                    <p className="text-sm text-zinc-300 leading-relaxed">
                      {websiteConfig.kitsBannerSubtitle || kitsProducts[0].description}
                    </p>
                  </div>

                  <div className="space-y-4 pt-2">
                    <div className="flex items-baseline gap-3">
                      <span className="text-3xl font-extrabold font-mono-num text-white">
                        {formatCurrency(kitsProducts[0].promoPrice ?? kitsProducts[0].salePrice, currency)}
                      </span>
                      {kitsProducts[0].promoPrice && (
                        <span className="text-sm text-zinc-400 line-through font-mono-num">
                          {formatCurrency(kitsProducts[0].salePrice, currency)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openProduct(kitsProducts[0])}
                        className="inline-flex items-center gap-2 rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-5 py-3 text-xs font-bold uppercase tracking-wider text-white transition-colors cursor-pointer"
                      >
                        <span>Personalizar Kit</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategoryId('kits');
                          setSearchQuery('');
                          setView('catalog');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="text-xs font-semibold text-zinc-200 hover:text-white underline underline-offset-4 cursor-pointer"
                      >
                        Ver todos os kits
                      </button>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 relative min-h-[260px] bg-zinc-100 overflow-hidden group">
                  <ImageWithFallback
                    src={kitsProducts[0].imageUrl}
                    alt={kitsProducts[0].name}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>
              </div>
            </section>
          )}
        </main>
      )}

      {/* ============================================================ */}
      {/* VIEW 2: FULL CATALOG, CATEGORIES & SORTING                   */}
      {/* ============================================================ */}
      {view === 'catalog' && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-store-fade-up">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-zinc-200 pb-5">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1F242D]">
                Catálogo de Produtos & Serviços
              </h1>
              <p className="text-sm text-zinc-500 tabular-nums mt-0.5">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'item encontrado' : 'itens encontrados'}
                {searchQuery.trim() ? ` para "${searchQuery.trim()}"` : ''}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar produtos, SKUs..."
                  className="w-full rounded-[4px] border border-zinc-300 bg-white pl-9 pr-8 py-2 text-sm focus:outline-none focus:border-[#2B323C]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={catalogSort}
                onChange={(e) => setCatalogSort(e.target.value as CatalogSort)}
                className="rounded-[4px] border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700"
              >
                <option value="featured">Ordenar: Destaques</option>
                <option value="offers">Ordenar: Maiores Ofertas</option>
                <option value="price_asc">Ordenar: Menor Preço</option>
                <option value="price_desc">Ordenar: Maior Preço</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`px-3.5 py-2 text-xs font-bold tracking-wide uppercase rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedCategoryId === 'all'
                  ? 'bg-[#2B323C] text-white store-tab-active'
                  : 'bg-[#E8EBEE] text-zinc-600 hover:bg-[#DCE0E5]'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategoryId('kits')}
              className={`px-3.5 py-2 text-xs font-bold tracking-wide uppercase rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedCategoryId === 'kits'
                  ? 'bg-[#2B323C] text-white store-tab-active'
                  : 'bg-[#E8EBEE] text-zinc-600 hover:bg-[#DCE0E5]'
              }`}
            >
              Kits Gráficos
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`px-3.5 py-2 text-xs font-bold tracking-wide uppercase rounded-[3px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedCategoryId === cat.id
                    ? 'bg-[#2B323C] text-white store-tab-active'
                    : 'bg-[#E8EBEE] text-zinc-600 hover:bg-[#DCE0E5]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-[6px] border border-zinc-200 bg-white p-12 text-center space-y-3">
              <p className="text-sm text-zinc-500">
                Nenhum produto encontrado para os filtros aplicados.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategoryId('all');
                }}
                className="rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase text-white transition-colors cursor-pointer"
              >
                Limpar Filtros
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {filteredProducts.map((p) => (
                <StorefrontProductCard
                  key={p.id}
                  product={p}
                  currency={currency}
                  isWishlisted={wishlistIds.includes(p.id)}
                  onToggleWishlist={toggleWishlist}
                  onOpenProduct={openProduct}
                  onQuickView={setQuickViewProduct}
                  onAddToCart={(prod, qty, variation) =>
                    addToCart(prod, qty ?? 1, variation, undefined, undefined, false)
                  }
                />
              ))}
            </div>
          )}
        </main>
      )}

      {/* ============================================================ */}
      {/* VIEW 3: PRODUCT DETAIL PAGE (PDP)                            */}
      {/* ============================================================ */}
      {view === 'product' && activeProduct && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-store-fade-up">
          <button
            type="button"
            onClick={() => setView('catalog')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-[#E74C3C] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar ao Catálogo
          </button>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 rounded-[6px] overflow-hidden border border-zinc-200 bg-white">
              <ImageWithFallback
                src={activeProduct.imageUrl}
                alt={activeProduct.name}
                className="w-full aspect-[4/3] object-cover"
              />
            </div>

            <div className="lg:col-span-5 rounded-[6px] border border-zinc-200 bg-white p-6 space-y-5 sticky top-32">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-zinc-500">
                    {PRODUCT_TYPE_LABELS[activeProduct.productType]} · SKU {activeProduct.sku}
                  </p>
                  <h1 className="font-display text-2xl font-bold text-[#1F242D] mt-1">
                    {activeProduct.name}
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => toggleWishlist(activeProduct.id)}
                  aria-label="Salvar nos favoritos"
                  className={`p-2 rounded-[4px] border transition-colors cursor-pointer shrink-0 ${
                    wishlistIds.includes(activeProduct.id)
                      ? 'border-[#E74C3C] bg-[#E74C3C] text-white'
                      : 'border-zinc-200 text-zinc-500 hover:border-[#E74C3C] hover:text-[#E74C3C]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${wishlistIds.includes(activeProduct.id) ? 'fill-current' : ''}`} />
                </button>
              </div>

              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-extrabold font-mono-num text-[#E74C3C]">
                  {formatCurrency(activeProduct.promoPrice ?? activeProduct.salePrice, currency)}
                </span>
                {activeProduct.promoPrice && (
                  <span className="text-sm text-zinc-400 line-through font-mono-num">
                    {formatCurrency(activeProduct.salePrice, currency)}
                  </span>
                )}
              </div>

              <p className="text-sm text-zinc-600 leading-relaxed">{activeProduct.description}</p>

              {/* Variations */}
              {parseJsonSafe<string[]>(activeProduct.variationsJson, []).length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-700">Acabamento / Variação</label>
                  <div className="flex flex-wrap gap-2">
                    {parseJsonSafe<string[]>(activeProduct.variationsJson, []).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setPdpVariation(v)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] border transition-colors cursor-pointer ${
                          pdpVariation === v
                            ? 'border-[#2B323C] bg-[#2B323C] text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Personalization for personalized/service/kit products */}
              {['personalized', 'service', 'kit'].includes(activeProduct.productType) && (
                <div className="space-y-3 border-t border-zinc-100 pt-4">
                  <p className="text-xs font-semibold text-zinc-800">Personalização de Arte / Foto</p>
                  <textarea
                    rows={2}
                    placeholder="Informe textos personalizados, cores ou instruções para nossa equipe..."
                    value={pdpCustomText}
                    onChange={(e) => setPdpCustomText(e.target.value)}
                    className="w-full rounded-[4px] border border-zinc-300 px-3 py-2 text-xs"
                  />
                  <BrandImagePicker
                    label="Imagem / Arte de Referência (opcional agora)"
                    helperText="Envie a foto ou arte do computador/celular ou informe o link (URL) da web."
                    value={pdpFileName}
                    onChange={setPdpFileName}
                    variant="artwork"
                    companyName={company?.tradeName || 'Loja'}
                    compact
                  />
                  <p className="text-[11px] text-zinc-500">
                    Você também poderá enviar ou aprovar a prova digital depois em Meus Pedidos.
                  </p>
                </div>
              )}

              {/* Lead Time & Quantity */}
              <div className="flex items-center justify-between text-xs text-zinc-600 border-t border-zinc-100 pt-4">
                <span>
                  {activeProduct.productType === 'digital'
                    ? 'Liberação imediata após confirmação'
                    : `Prazo de produção: ${activeProduct.productionDays} dias úteis`}
                </span>
                <div className="inline-flex items-center border border-zinc-300 rounded-[4px]">
                  <button
                    type="button"
                    onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                    className="px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-3 text-xs font-mono-num font-bold">{pdpQty}</span>
                  <button
                    type="button"
                    onClick={() => setPdpQty((q) => q + 1)}
                    className="px-2.5 py-1.5 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    addToCart(activeProduct, pdpQty, pdpVariation, pdpCustomText, pdpFileName, true)
                  }
                  className="rounded-[4px] border border-[#2B323C] py-3 text-xs font-bold uppercase tracking-wide text-[#2B323C] hover:bg-[#2B323C] hover:text-white transition-colors cursor-pointer"
                >
                  Adicionar ao Carrinho
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addToCart(activeProduct, pdpQty, pdpVariation, pdpCustomText, pdpFileName, false);
                    setCreatedOrder(null);
                    setView('checkout');
                  }}
                  className="rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] py-3 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
                >
                  Comprar Agora
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleShareProduct(activeProduct)}
                  className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 rounded-[4px] border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 py-2.5 px-3 text-xs font-semibold text-zinc-700 transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#E74C3C]" />
                  Compartilhar Produto
                </button>
                {companyWhatsAppRaw && (
                  <a
                    href={buildWhatsAppDirectUrl(
                      companyWhatsAppRaw,
                      companyDisplayName,
                      `Olá! Tenho interesse no produto *${activeProduct.name}* (${formatCurrency(
                        Number(activeProduct.promoPrice ?? activeProduct.salePrice),
                        currency,
                      )})${pdpVariation ? ` — Opção: ${pdpVariation}` : ''}.\nLink: ${buildProductShareUrl(activeProduct)}`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 rounded-[4px] bg-emerald-600 hover:bg-emerald-700 py-2.5 px-3 text-xs font-semibold text-white transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Tirar Dúvida no WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>
        </main>
      )}

      {/* ============================================================ */}
      {/* VIEW 4: CHECKOUT & INTEGRATED PIX PAYMENT CONFIRMATION       */}
      {/* ============================================================ */}
      {view === 'checkout' && (
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-store-fade-up">
          {createdOrder ? (
            <div className="rounded-[6px] border border-zinc-200 bg-white p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 shrink-0" />
                <div>
                  <h1 className="font-display text-xl font-bold text-zinc-900">
                    Pedido {createdOrder.orderNumber} Registrado
                  </h1>
                  <p className="text-xs text-zinc-500">
                    Status: <strong>{createdOrder.status}</strong> · Valor:{' '}
                    <strong className="font-mono-num">{formatCurrency(createdOrder.total, currency)}</strong>
                  </p>
                </div>
              </div>

              {createdOrder.paymentStatus !== 'confirmed' ? (
                <div className="space-y-4">
                  {createdOrder.paymentMethod === 'PIX' ? (
                    <PixPaymentCard
                      company={company}
                      amount={createdOrder.total}
                      referenceCode={createdOrder.orderNumber}
                      description={`Pedido ${createdOrder.orderNumber}`}
                      title={`Pague com PIX — Pedido ${createdOrder.orderNumber}`}
                    />
                  ) : (
                    <div className="rounded-lg bg-zinc-50 border border-zinc-200 p-4">
                      <p className="text-xs font-semibold text-zinc-800">
                        Pagamento via {createdOrder.paymentMethod} ({createdOrder.paymentReference})
                      </p>
                    </div>
                  )}

                  <div className="rounded-lg bg-zinc-50 border border-zinc-200 p-4 space-y-2.5">
                    <p className="text-xs text-zinc-600">
                      Após efetuar o pagamento, confirme o recebimento para liberar imediatamente a produção, estoque, financeiro e downloads digitais:
                    </p>
                    <button
                      type="button"
                      disabled={confirmingPay}
                      onClick={() => confirmCheckoutPayment(createdOrder.id)}
                      className="w-full rounded-[4px] bg-emerald-700 py-2.5 text-xs font-bold uppercase tracking-wide text-white hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
                    >
                      {confirmingPay ? 'Processando confirmação...' : 'Confirmar Pagamento Agora'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                    <p className="text-xs font-medium text-emerald-900">
                      Pagamento confirmado com sucesso! Seu pedido já foi integrado ao financeiro, estoque e produção, e sua Nota de Venda (Sem Valor Fiscal) foi liberada.
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => generateSalesReceiptPdf(company, createdOrder)}
                        className="inline-flex items-center gap-1.5 rounded-[4px] bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                      >
                        <ReceiptText className="w-3.5 h-3.5" />
                        Baixar Nota de Venda (Sem Valor Fiscal)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void generateOrderPdf(company, createdOrder);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-[4px] border border-emerald-700 bg-white hover:bg-emerald-100 px-3.5 py-2 text-xs font-semibold text-emerald-900 cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        Baixar Pedido Oficial (PDF)
                      </button>
                    </div>
                  </div>

                  {/* Post-payment direct contact with Seller & Personalization File Upload */}
                  <PostPaymentSellerContact
                    company={company}
                    order={createdOrder}
                    customer={portalCustomer}
                    user={user}
                    onSent={() => {
                      void loadPortal();
                    }}
                  />
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatedOrder(null);
                    setView('home');
                  }}
                  className="text-xs font-semibold text-zinc-600 hover:text-[#E74C3C] underline cursor-pointer"
                >
                  Continuar Comprando
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedOrder(null);
                    setView('orders');
                  }}
                  className="rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase text-white transition-colors cursor-pointer"
                >
                  Acompanhar em Meus Pedidos
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={submitCheckout} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 space-y-6">
                <h1 className="font-display text-2xl font-bold text-[#1F242D]">Finalizar Compra</h1>

                {!user && (
                  <div className="rounded-[6px] border border-zinc-200 bg-white p-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-zinc-900">Identifique-se para finalizar</p>
                      <p className="text-xs text-zinc-500">
                        Entre com usuário e senha ou crie sua conta rapidamente — sem precisar vincular e-mail.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenCustomerLogin}
                      className="inline-flex items-center gap-2 rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Entrar / Criar Conta
                    </button>
                  </div>
                )}

                {hasPhysical && (
                  <div className="rounded-[6px] border border-zinc-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                        <Truck className="w-4 h-4 text-[#E74C3C]" />
                        Entrega & Frete
                      </h2>
                      <span className="text-[11px] text-zinc-500">
                        {shippingRules.estimatedDaysNote}
                      </span>
                    </div>

                    {shippingRules.allowStorePickup && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDeliveryMode('delivery')}
                          className={`flex items-center justify-between gap-2 rounded-[4px] border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            deliveryMode === 'delivery'
                              ? 'border-[#2B323C] bg-[#2B323C] text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5" />
                            Entrega no Endereço
                          </span>
                          <span className="font-mono-num">
                            {qualifiesFreeShipping || shippingRules.standardFee === 0
                              ? 'Grátis'
                              : formatCurrency(shippingRules.standardFee, currency)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeliveryMode('pickup')}
                          className={`flex items-center justify-between gap-2 rounded-[4px] border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                            deliveryMode === 'pickup'
                              ? 'border-[#2B323C] bg-[#2B323C] text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Store className="w-3.5 h-3.5" />
                            Retirar na Loja
                          </span>
                          <span className="font-mono-num text-emerald-400">Grátis</span>
                        </button>
                      </div>
                    )}

                    {isStorePickup ? (
                      <div className="rounded-[4px] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-start gap-2">
                        <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">{shippingRules.storePickupLabel}</p>
                          {company?.address && (
                            <p className="text-[11px] text-emerald-800 mt-0.5">
                              {company.address}
                              {company.city ? ` — ${company.city}/${company.state}` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div className="flex gap-1.5">
                            <input
                              required
                              placeholder="CEP (00000-000)"
                              maxLength={9}
                              value={shippingCep}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const digits = raw.replace(/\D/g, '').slice(0, 8);
                                const formatted =
                                  digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
                                setShippingCep(formatted);
                                setCepError('');
                                if (digits.length === 8) {
                                  void handleCepLookup(digits);
                                }
                              }}
                              className="w-full min-w-0 rounded-[4px] border border-zinc-300 px-3 py-2 text-sm font-mono-num"
                            />
                            <button
                              type="button"
                              onClick={() => handleCepLookup(shippingCep)}
                              disabled={cepLoading}
                              title="Buscar endereço pelo CEP"
                              className="shrink-0 rounded-[4px] border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 px-2.5 text-xs font-semibold text-zinc-700 cursor-pointer disabled:opacity-50"
                            >
                              {cepLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'CEP'}
                            </button>
                          </div>
                          <input
                            required
                            placeholder="Rua, número, bairro, cidade/UF"
                            value={shippingAddress}
                            onChange={(e) => setShippingAddress(e.target.value)}
                            className="sm:col-span-2 rounded-[4px] border border-zinc-300 px-3 py-2 text-sm"
                          />
                        </div>
                        {cepError && <p className="text-[11px] text-red-600">{cepError}</p>}
                        {shippingRules.freeShippingMin > 0 && !qualifiesFreeShipping && (
                          <p className="text-[11px] text-zinc-500">
                            Faltam{' '}
                            <strong className="font-mono-num text-zinc-800">
                              {formatCurrency(shippingRules.freeShippingMin - cartSubtotal, currency)}
                            </strong>{' '}
                            para ganhar <strong>Frete Grátis</strong>!
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-[6px] border border-zinc-200 bg-white p-5 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                    <CreditCard className="w-4 h-4 text-[#E74C3C]" />
                    Forma de Pagamento
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(['PIX', 'Cartão de Crédito', 'Cartão de Débito', 'Boleto'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`py-2.5 px-3 rounded-[4px] border text-xs font-semibold transition-colors cursor-pointer ${
                          paymentMethod === m
                            ? 'border-[#2B323C] bg-[#2B323C] text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  {paymentMethod === 'PIX' && (() => {
                    const pixCfg = getCompanyPixConfig(company);
                    const normalized = normalizePixKey(pixCfg.pixKey, pixCfg.pixKeyType);
                    return (
                      <div className="rounded-[4px] bg-[#F6F7F9] border border-zinc-200 p-3 text-xs text-zinc-600 space-y-1">
                        <p className="font-semibold text-zinc-800">
                          QR Code PIX + Copia e Cola com valor automático ({formatCurrency(cartTotal, currency)})
                        </p>
                        {normalized ? (
                          <p>
                            Beneficiário: <strong className="text-zinc-900">{pixCfg.merchantName}</strong> · Chave ({PIX_KEY_TYPE_LABELS[pixCfg.pixKeyType]}):{' '}
                            <span className="font-mono-num text-zinc-900">{normalized}</span>
                          </p>
                        ) : (
                          <p className="text-amber-700">
                            A chave PIX desta empresa ainda não foi configurada no painel administrativo.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  {paymentMethod === 'Cartão de Crédito' && (
                    <div>
                      <label className="block text-xs text-zinc-600 mb-1">Parcelamento</label>
                      <select
                        value={installments}
                        onChange={(e) => setInstallments(Number(e.target.value))}
                        className="w-full rounded-[4px] border border-zinc-300 px-3 py-2 text-sm bg-white"
                      >
                        {[1, 2, 3, 4, 6].map((n) => (
                          <option key={n} value={n}>
                            {n}x de {formatCurrency(cartTotal / n, currency)} sem juros
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {checkoutError && (
                  <div className="rounded-[4px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                    {checkoutError}
                  </div>
                )}
              </div>

              {/* Order Summary */}
              <div className="lg:col-span-5 rounded-[6px] border border-zinc-200 bg-white p-6 space-y-4 h-fit">
                <h2 className="text-sm font-bold uppercase tracking-wide text-[#2B323C]">Resumo do Pedido</h2>
                <div className="divide-y divide-zinc-100 text-sm">
                  {cart.map((c, idx) => (
                    <div key={idx} className="py-2.5 flex justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-900 truncate">{c.product.name}</p>
                        <p className="text-xs text-zinc-500">
                          {c.quantity}x {c.selectedVariation ? `· ${c.selectedVariation}` : ''}
                        </p>
                      </div>
                      <span className="font-mono-num font-semibold shrink-0">
                        {formatCurrency(Number(c.product.promoPrice ?? c.product.salePrice) * c.quantity, currency)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5 pt-2">
                  <div className="flex gap-2">
                    <input
                      placeholder="Código do cupom promocional"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleApplyCoupon();
                        }
                      }}
                      className="flex-1 rounded-[4px] border border-zinc-300 px-3 py-2 text-xs font-mono-num uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => handleApplyCoupon()}
                      disabled={validatingCoupon || !couponCode.trim()}
                      className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2B323C] hover:bg-[#1F242D] px-3 py-2 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {validatingCoupon ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Tag className="w-3.5 h-3.5" />
                      )}
                      Aplicar
                    </button>
                  </div>
                  {couponFeedback && (
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`text-[11px] font-medium ${
                          couponFeedback.ok ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {couponFeedback.text}
                      </p>
                      {appliedCoupon && (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCoupon(null);
                            setCouponCode('');
                            setCouponFeedback(null);
                          }}
                          className="text-[11px] text-zinc-500 hover:text-red-600 underline cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-zinc-100 pt-3 text-xs font-mono-num">
                  <div className="flex justify-between text-zinc-600">
                    <span>Subtotal</span>
                    <span>{formatCurrency(cartSubtotal, currency)}</span>
                  </div>
                  {couponDiscount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Cupom ({appliedCoupon?.code})</span>
                      <span>- {formatCurrency(couponDiscount, currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-zinc-600">
                    <span>{isStorePickup ? 'Retirada na Loja' : 'Frete'}</span>
                    <span>{freightCost === 0 ? 'Grátis' : formatCurrency(freightCost, currency)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#1F242D] pt-2 border-t border-zinc-100">
                    <span>Total</span>
                    <span className="text-[#E74C3C]">{formatCurrency(cartTotal, currency)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={checkoutSubmitting || cart.length === 0}
                  className="w-full rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] py-3 text-xs font-bold uppercase tracking-wider text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  {!user
                    ? 'Entrar com Usuário e Senha para Concluir'
                    : checkoutSubmitting
                      ? 'Processando...'
                      : `Finalizar Pedido · ${formatCurrency(cartTotal, currency)}`}
                </button>
              </div>
            </form>
          )}
        </main>
      )}

      {/* ============================================================ */}
      {/* VIEW 5: CLIENT PORTAL — MEUS PEDIDOS, ARTE & DOWNLOADS       */}
      {/* ============================================================ */}
      {view === 'orders' && (
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-store-fade-up">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#1F242D]">Meus Pedidos & Acompanhamento</h1>
            <p className="text-sm text-zinc-500">
              Acompanhe produção, entregas, pagamentos PIX, aprovação de artes e downloads digitais adquiridos.
            </p>
          </div>

          {!user ? (
            <div className="rounded-[6px] border border-zinc-200 bg-white p-8 text-center space-y-4">
              <p className="text-sm text-zinc-600">
                Faça login com seu usuário e senha para consultar seus pedidos, aprovar artes e baixar seus arquivos digitais.
              </p>
              <button
                type="button"
                onClick={onOpenCustomerLogin}
                className="inline-flex items-center gap-2 rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-5 py-2.5 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                Entrar com Usuário e Senha
              </button>
            </div>
          ) : (
            <>
              {portalMsg && (
                <div className="rounded-[4px] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                  {portalMsg}
                </div>
              )}

              {portalLoading ? (
                <div className="p-8 text-center text-sm text-zinc-500">Carregando seus pedidos...</div>
              ) : portalOrders.length === 0 ? (
                <div className="rounded-[6px] border border-zinc-200 bg-white p-10 text-center space-y-3">
                  <p className="text-sm text-zinc-600">Você ainda não possui pedidos nesta loja.</p>
                  <button
                    type="button"
                    onClick={() => setView('catalog')}
                    className="rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-5 py-2.5 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
                  >
                    Explorar Produtos
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  {portalOrders.map((o) => {
                    const stepIdx = getStepIndex(o.status);
                    const draft = artDrafts[o.id] || {
                      fileUrl: o.artFileUrl || '',
                      instructions: o.artInstructions || '',
                    };
                    const hasCustomizable = (o.items || []).some((i) =>
                      ['personalized', 'service', 'kit'].includes(i.productType),
                    );

                    return (
                      <div key={o.id} className="rounded-[6px] border border-zinc-200 bg-white p-5 sm:p-6 space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-100 pb-4">
                          <div>
                            <p className="font-mono-num text-sm font-bold text-[#1F242D]">
                              Pedido {o.orderNumber}
                            </p>
                            <p className="text-xs text-zinc-500">
                              Realizado em {formatDate(o.createdAt)} · {o.paymentMethod} (
                              {o.paymentStatus === 'confirmed' ? 'Confirmado' : 'Aguardando'})
                            </p>
                          </div>
                          <div className="text-left sm:text-right space-y-1.5">
                            <p className="text-base font-extrabold font-mono-num text-[#E74C3C]">
                              {formatCurrency(o.total, currency)}
                            </p>
                            <p className="text-xs font-semibold text-zinc-700">{o.status}</p>
                            <div className="flex flex-wrap sm:justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  void generateOrderPdf(company, o);
                                }}
                                className="inline-flex items-center gap-1 rounded-[4px] border border-zinc-300 bg-white hover:bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-800 cursor-pointer"
                              >
                                <FileDown className="w-3 h-3" />
                                Pedido Oficial
                              </button>
                              {o.paymentStatus === 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={() => generateSalesReceiptPdf(company, o)}
                                  className="inline-flex items-center gap-1 rounded-[4px] bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                  title="Nota comercial no padrão DANFE — Sem Valor Fiscal"
                                >
                                  <ReceiptText className="w-3 h-3" />
                                  Nota de Venda (Não Fiscal)
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Visual Order Tracking Timeline */}
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                          {ORDER_TRACK_STEPS.map((label, idx) => (
                            <div key={label} className="space-y-1.5">
                              <div
                                className={`h-1.5 rounded-full ${
                                  idx <= stepIdx ? 'bg-[#E74C3C]' : 'bg-zinc-200'
                                }`}
                              />
                              <p
                                className={`text-[10px] leading-tight ${
                                  idx <= stepIdx ? 'font-semibold text-[#1F242D]' : 'text-zinc-400'
                                }`}
                              >
                                {label}
                              </p>
                            </div>
                          ))}
                        </div>

                        {o.trackingCode && (
                          <div className="flex items-center gap-2 text-xs text-zinc-700 bg-zinc-50 rounded-[4px] px-3 py-2 border border-zinc-200/70">
                            <Truck className="w-4 h-4 text-[#E74C3C] shrink-0" />
                            <span>
                              {o.carrier || 'Transportadora'} · Rastreio:{' '}
                              <strong className="font-mono-num">{o.trackingCode}</strong> · Previsão:{' '}
                              {formatDate(o.estimatedDelivery)}
                            </span>
                          </div>
                        )}

                        {o.paymentStatus !== 'confirmed' && o.status !== 'Cancelado' && (
                          <PixPaymentCard
                            company={company}
                            amount={o.total}
                            referenceCode={o.orderNumber}
                            description={`Pedido ${o.orderNumber}`}
                            title={`Pagar Pedido ${o.orderNumber} via PIX`}
                            compact
                          />
                        )}

                        {/* Items & Digital Downloads */}
                        <div className="divide-y divide-zinc-100">
                          {(o.items || []).map((item) => (
                            <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <ImageWithFallback
                                  src={item.imageUrl}
                                  alt={item.productName}
                                  className="w-10 h-10 rounded-[4px] object-cover shrink-0 border border-zinc-200"
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-zinc-900 truncate">{item.productName}</p>
                                  <p className="text-xs text-zinc-500 font-mono-num">
                                    {item.quantity}x {formatCurrency(item.unitPrice, currency)}
                                  </p>
                                </div>
                              </div>
                              {item.productType === 'digital' && (
                                <button
                                  type="button"
                                  disabled={o.paymentStatus !== 'confirmed'}
                                  onClick={() => handleDownloadDigital(o.id, item.id, item.sku)}
                                  className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  {o.paymentStatus === 'confirmed' ? 'Baixar Arquivo' : 'Aguardando Pgto'}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        {/* Art Personalization & Proof Approval */}
                        {hasCustomizable && (
                          <div className="rounded-[4px] bg-[#F6F7F9] border border-zinc-200 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
                                <FileUp className="w-4 h-4 text-[#E74C3C]" />
                                Personalização & Aprovação de Arte
                              </p>
                              {o.artApproved && (
                                <span className="text-xs font-semibold text-emerald-700">
                                  Arte aprovada em {formatDate(o.artApprovedAt)}
                                </span>
                              )}
                            </div>

                            {o.artPreviewUrl && (
                              <div className="flex items-center gap-3 bg-white rounded-[4px] p-2.5 border border-zinc-200">
                                <ImageWithFallback
                                  src={o.artPreviewUrl}
                                  alt="Prévia da arte"
                                  className="w-16 h-12 rounded object-cover"
                                />
                                <p className="text-xs text-zinc-600">
                                  Prévia disponibilizada pela equipe gráfica. Revise e clique em aprovar para liberar a impressão.
                                </p>
                              </div>
                            )}

                            {!o.artApproved && (
                              <div className="space-y-2.5">
                                <BrandImagePicker
                                  label="Enviar Arte / Foto de Personalização"
                                  helperText="Carregue do computador/celular ou cole a URL de uma imagem da web."
                                  value={draft.fileUrl}
                                  onChange={(nextVal) =>
                                    setArtDrafts({
                                      ...artDrafts,
                                      [o.id]: { ...draft, fileUrl: nextVal },
                                    })
                                  }
                                  variant="artwork"
                                  companyName={company?.tradeName || 'Pedido'}
                                  compact
                                />
                                <input
                                  placeholder="Textos personalizados / instruções para a equipe"
                                  value={draft.instructions}
                                  onChange={(e) =>
                                    setArtDrafts({
                                      ...artDrafts,
                                      [o.id]: { ...draft, instructions: e.target.value },
                                    })
                                  }
                                  className="w-full rounded-[4px] border border-zinc-300 bg-white px-3 py-2 text-xs"
                                />
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitArt(o.id, false)}
                                    className="rounded-[4px] border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                                  >
                                    Enviar Arquivos / Instruções
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitArt(o.id, true)}
                                    className="rounded-[4px] bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                                  >
                                    Aprovar Arte para Produção
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Post-payment Direct Contact with Seller & File Upload (WhatsApp / Email / ERP Inbox) */}
                        {o.paymentStatus === 'confirmed' && (
                          <PostPaymentSellerContact
                            company={company}
                            order={o}
                            customer={portalCustomer}
                            user={user}
                            onSent={() => {
                              void loadPortal();
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </main>
      )}

      {/* ============================================================ */}
      {/* VIEW 6: CLIENT PORTAL — MINHA CONTA & SUPORTE                */}
      {/* ============================================================ */}
      {view === 'account' && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-store-fade-up">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1F242D]">Minha Conta</h1>
              <p className="text-sm text-zinc-500">
                Gerencie seus dados pessoais, endereços e suporte ao cliente.
              </p>
            </div>
            {user && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:border-[#E74C3C] hover:text-[#E74C3C] transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            )}
          </div>

          {!user ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-[6px] border border-zinc-200 bg-white p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#1F242D]">Conta do Cliente</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    Entre com usuário e senha ou crie seu cadastro para acompanhar compras e aprovar artes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenCustomerLogin}
                  className="inline-flex items-center gap-2 rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-5 py-2.5 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  Entrar / Criar Conta de Cliente
                </button>
              </div>
              <div className="rounded-[6px] border border-zinc-200 bg-white p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#1F242D]">Módulo Administrativo (ERP)</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    Área corporativa para administradores, operadores e equipe interna com login e senha.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAdminAccess}
                  className="inline-flex items-center gap-2 rounded-[4px] bg-[#2B323C] hover:bg-[#1F242D] px-5 py-2.5 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  Entrar no Módulo Administrativo
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {portalMsg && (
                <div className="rounded-[4px] border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                  {portalMsg}
                </div>
              )}

              {canAccessErp && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-zinc-200 bg-white p-4">
                  <div>
                    <p className="text-sm font-semibold text-zinc-900">Acesso Administrativo Autorizado</p>
                    <p className="text-xs text-zinc-500">
                      Usuário <strong>{user.username}</strong> ({user.role}) com acesso ao Painel ERP de {company?.tradeName}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenAdminAccess}
                    className="inline-flex items-center gap-2 rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LayoutDashboard className="w-4 h-4" />
                    Abrir Painel ERP
                  </button>
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="rounded-[6px] border border-zinc-200 bg-white p-6 space-y-4">
                <h2 className="text-sm font-semibold text-zinc-900">Dados Cadastrais & Endereço Principal</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input required placeholder="Nome completo" value={profileForm.name} onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })} className="rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                  <input placeholder="CPF ou CNPJ" value={profileForm.document} onChange={(e) => setProfileForm({ ...profileForm, document: e.target.value })} className="rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                  <input placeholder="WhatsApp / Telefone" value={profileForm.whatsapp} onChange={(e) => setProfileForm({ ...profileForm, whatsapp: e.target.value, phone: e.target.value })} className="rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                  <input placeholder="CEP" value={profileForm.cep} onChange={(e) => setProfileForm({ ...profileForm, cep: e.target.value })} className="rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                  <input placeholder="Endereço completo" value={profileForm.address} onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })} className="sm:col-span-2 rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                  <input placeholder="Cidade" value={profileForm.city} onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })} className="rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                  <input placeholder="UF" value={profileForm.state} onChange={(e) => setProfileForm({ ...profileForm, state: e.target.value })} className="rounded-[4px] border border-zinc-300 px-3 py-2 text-sm" />
                </div>
                <div className="flex items-center justify-between pt-2">
                  <PWAInstallButton company={company} />
                  <button type="submit" className="rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer">
                    Salvar Dados
                  </button>
                </div>
              </form>

              <form onSubmit={handleCreateTicket} className="rounded-[6px] border border-zinc-200 bg-white p-6 space-y-3">
                <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#E74C3C]" />
                  Solicitar Suporte
                </h2>
                <input
                  required
                  placeholder="Assunto (ex: Dúvida sobre fechamento de arquivo PDF ou restauração)"
                  value={ticketForm.subject}
                  onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                  className="w-full rounded-[4px] border border-zinc-300 px-3 py-2 text-sm"
                />
                <textarea
                  required
                  rows={3}
                  placeholder="Descreva como podemos ajudar..."
                  value={ticketForm.message}
                  onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })}
                  className="w-full rounded-[4px] border border-zinc-300 px-3 py-2 text-sm"
                />
                <div className="flex justify-end">
                  <button type="submit" className="rounded-[4px] bg-[#2B323C] hover:bg-[#E74C3C] px-4 py-2 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer">
                    Enviar Solicitação
                  </button>
                </div>

                {portalTickets.length > 0 && (
                  <div className="border-t border-zinc-100 pt-3 space-y-2">
                    <p className="text-xs font-semibold text-zinc-700">Chamados Enviados</p>
                    {portalTickets.map((t) => (
                      <div key={t.id} className="text-xs text-zinc-600 flex justify-between">
                        <span>{t.subject}</span>
                        <span className="font-mono-num text-zinc-400">{formatDate(t.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>
          )}
        </main>
      )}

      {/* ============================================================ */}
      {/* QUICK VIEW MODAL                                             */}
      {/* ============================================================ */}
      {quickViewProduct && (
        <ProductQuickViewModal
          product={quickViewProduct}
          currency={currency}
          isWishlisted={wishlistIds.includes(quickViewProduct.id)}
          onToggleWishlist={toggleWishlist}
          onClose={() => setQuickViewProduct(null)}
          onAddToCart={(prod, qty, variation) =>
            addToCart(prod, qty, variation, undefined, undefined, false)
          }
          onOpenFullPage={openProduct}
        />
      )}

      {/* ============================================================ */}
      {/* FLOATING NON-BLOCKING CART FEEDBACK TOAST                    */}
      {/* ============================================================ */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 rounded-[6px] bg-[#2B323C] text-white px-4 py-3 shadow-xl border border-white/10 flex items-center gap-3 animate-store-fade-up max-w-sm"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <p className="text-xs font-medium truncate">{toastMsg}</p>
          <button
            type="button"
            onClick={() => {
              setToastMsg(null);
              setCartOpen(true);
            }}
            className="text-xs font-bold text-[#F5B041] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ver Carrinho
          </button>
        </div>
      )}

      {/* ============================================================ */}
      {/* SLIDE-OVER SHOPPING CART DRAWER                              */}
      {/* ============================================================ */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-[#1B2028]/50 backdrop-blur-[1px]" onClick={() => setCartOpen(false)} />
          <div className="relative w-full max-w-md bg-white h-full flex flex-col shadow-2xl z-10 animate-store-drawer">
            <div className="h-16 px-5 bg-[#2B323C] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-[#E74C3C]" />
                <h2 className="font-display text-sm font-bold uppercase tracking-wider">
                  Meu Carrinho ({cartCount})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-2 text-zinc-300 hover:text-white cursor-pointer"
                aria-label="Fechar carrinho"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="text-center py-14 space-y-3">
                  <ShoppingCart className="w-10 h-10 text-zinc-300 mx-auto" />
                  <p className="text-sm text-zinc-500">Seu carrinho está vazio.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setCartOpen(false);
                      setView('catalog');
                    }}
                    className="rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-4 py-2 text-xs font-bold uppercase text-white cursor-pointer"
                  >
                    Ver Produtos
                  </button>
                </div>
              ) : (
                cart.map((item, idx) => (
                  <div key={idx} className="flex gap-3 border-b border-zinc-100 pb-4">
                    <ImageWithFallback
                      src={item.product.imageUrl}
                      alt={item.product.name}
                      className="w-16 h-16 rounded-[4px] object-cover border border-zinc-200 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-[#1F242D] truncate">{item.product.name}</p>
                      {item.selectedVariation && (
                        <p className="text-xs text-zinc-500">{item.selectedVariation}</p>
                      )}
                      <p className="text-sm font-bold font-mono-num text-[#E74C3C] mt-1">
                        {formatCurrency(Number(item.product.promoPrice ?? item.product.salePrice), currency)}
                      </p>
                      <div className="flex items-center justify-between mt-2">
                        <div className="inline-flex items-center border border-zinc-200 rounded-[4px]">
                          <button
                            type="button"
                            onClick={() => updateCartQty(idx, -1)}
                            className="px-2 py-1 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2.5 text-xs font-mono-num font-semibold">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(idx, 1)}
                            className="px-2 py-1 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateCartQty(idx, -item.quantity)}
                          className="text-zinc-400 hover:text-[#E74C3C] cursor-pointer"
                          aria-label="Remover item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-5 border-t border-zinc-200 bg-[#F6F7F9] space-y-3">
                {hasPhysical && shippingRules.freeShippingMin > 0 && cartSubtotal < shippingRules.freeShippingMin && (
                  <p className="text-[11px] text-zinc-600">
                    Faltam{' '}
                    <strong className="font-mono-num text-[#2B323C]">
                      {formatCurrency(shippingRules.freeShippingMin - cartSubtotal, currency)}
                    </strong>{' '}
                    para <strong>Frete Grátis</strong>!
                  </p>
                )}
                {hasPhysical && qualifiesFreeShipping && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    Parabéns! Você ganhou Frete Grátis neste pedido.
                  </p>
                )}
                <div className="flex justify-between text-sm font-mono-num">
                  <span className="text-zinc-600">Subtotal</span>
                  <span className="font-extrabold text-[#1F242D]">{formatCurrency(cartSubtotal, currency)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    setCreatedOrder(null);
                    setView('checkout');
                  }}
                  className="w-full rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] py-3 text-xs font-bold uppercase tracking-wider text-white transition-colors cursor-pointer"
                >
                  Ir para Pagamento
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MOBILE THUMB-ZONE BOTTOM NAVIGATION                          */}
      {/* ============================================================ */}
      <nav
        aria-label="Navegação Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {[
            { id: 'home', label: 'Início', icon: Home, onClick: () => setView('home') },
            { id: 'catalog', label: 'Catálogo', icon: Search, onClick: () => setView('catalog') },
            { id: 'cart', label: `Cesta (${cartCount})`, icon: ShoppingCart, onClick: () => setCartOpen(true) },
            { id: 'orders', label: 'Pedidos', icon: Package, onClick: () => setView('orders') },
            { id: 'account', label: 'Conta', icon: User, onClick: () => setView('account') },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={tab.onClick}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                  active ? 'text-[#E74C3C] font-bold' : 'text-zinc-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ============================================================ */}
      {/* CLEAN CORPORATE E-COMMERCE FOOTER (DESKTOP)                  */}
      {/* ============================================================ */}
      <footer className="hidden md:block bg-[#2B323C] text-zinc-300 mt-auto">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10 grid grid-cols-4 gap-8 text-xs">
          <div className="space-y-2.5">
            <p className="font-display text-lg font-extrabold tracking-tight">
              <span className="text-[#E74C3C]">{brandFirst}</span>
              <span className="text-zinc-300 font-bold">{brandRest}</span>
            </p>
            <p className="text-zinc-400 leading-relaxed">
              {websiteConfig.footerTagline ||
                'Laboratório fotográfico, restauração de imagens, ímãs personalizados, broches e impressão corporativa sob medida.'}
            </p>
            <p className="text-zinc-400 font-mono-num">
              {company?.cnpj ? `CNPJ ${company.cnpj}` : ''}
              {company?.city ? ` · ${company.city}/${company.state}` : ''}
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-bold uppercase tracking-wider text-white">Departamentos</p>
            <ul className="space-y-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setSearchQuery('Restauração');
                    setView('catalog');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-[#E74C3C] transition-colors cursor-pointer"
                >
                  Restauração & Fotos
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('all');
                    setSearchQuery('Ímã');
                    setView('catalog');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-[#E74C3C] transition-colors cursor-pointer"
                >
                  Ímãs & Broches Personalizados
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('kits');
                    setSearchQuery('');
                    setView('catalog');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-[#E74C3C] transition-colors cursor-pointer"
                >
                  Kits Gráficos Corporativos
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="font-bold uppercase tracking-wider text-white">Portal do Cliente</p>
            <ul className="space-y-1.5">
              <li>
                <button type="button" onClick={() => setView('orders')} className="hover:text-[#E74C3C] transition-colors cursor-pointer">
                  Acompanhar Meus Pedidos
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setView('account')} className="hover:text-[#E74C3C] transition-colors cursor-pointer">
                  Minha Conta & Suporte
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedOrder(null);
                    setView('checkout');
                  }}
                  className="hover:text-[#E74C3C] transition-colors cursor-pointer"
                >
                  Finalizar Compra (PIX)
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
              <Headphones className="w-3.5 h-3.5 text-[#E74C3C]" />
              Fale Conosco / SAC
            </p>
            {(() => {
              const companyLabel = company?.tradeName || company?.legalName || '';
              const social = parseSocialLinks(company?.socialLinksJson);
              const whatsappRaw = company?.whatsapp || company?.phone || '';
              const whatsappUrl = buildWhatsAppDirectUrl(whatsappRaw, companyLabel);
              const emailRaw = (company?.email || '').trim();
              const emailUrl = buildEmailDirectUrl(emailRaw, companyLabel);
              const instagramUrl = normalizeSocialUrl(social.instagram, 'instagram');
              const instagramDisplay = formatInstagramDisplay(social.instagram);
              const extraSocials = [
                {
                  key: 'facebook',
                  label: 'Facebook',
                  url: normalizeSocialUrl(social.facebook, 'facebook'),
                  icon: <Facebook className="w-3.5 h-3.5" />,
                },
                {
                  key: 'tiktok',
                  label: 'TikTok',
                  url: normalizeSocialUrl(social.tiktok, 'tiktok'),
                  icon: <ExternalLink className="w-3.5 h-3.5" />,
                },
                {
                  key: 'youtube',
                  label: 'YouTube',
                  url: normalizeSocialUrl(social.youtube, 'youtube'),
                  icon: <Youtube className="w-3.5 h-3.5" />,
                },
                {
                  key: 'linkedin',
                  label: 'LinkedIn',
                  url: normalizeSocialUrl(social.linkedin, 'linkedin'),
                  icon: <Linkedin className="w-3.5 h-3.5" />,
                },
                {
                  key: 'twitter',
                  label: 'X',
                  url: normalizeSocialUrl(social.twitter, 'twitter'),
                  icon: <Twitter className="w-3.5 h-3.5" />,
                },
                {
                  key: 'pinterest',
                  label: 'Pinterest',
                  url: normalizeSocialUrl(social.pinterest, 'pinterest'),
                  icon: <ExternalLink className="w-3.5 h-3.5" />,
                },
                {
                  key: 'website',
                  label: 'Site',
                  url: normalizeSocialUrl(company?.website, 'website'),
                  icon: <Globe className="w-3.5 h-3.5" />,
                },
              ].filter((item) => Boolean(item.url));

              return (
                <>
                  <ul className="space-y-1.5 text-xs">
                    <li>
                      {whatsappUrl ? (
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 text-zinc-200 hover:text-emerald-400 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="font-mono-num">WhatsApp: {whatsappRaw}</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-zinc-500">
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp: não configurado</span>
                        </span>
                      )}
                    </li>
                    <li>
                      {emailUrl ? (
                        <a
                          href={emailUrl}
                          className="inline-flex items-center gap-2 text-zinc-200 hover:text-[#E74C3C] transition-colors break-all"
                        >
                          <Mail className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span>{emailRaw}</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-zinc-500">
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span>E-mail: não configurado</span>
                        </span>
                      )}
                    </li>
                    <li>
                      {instagramUrl ? (
                        <a
                          href={instagramUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 text-zinc-200 hover:text-pink-400 transition-colors"
                        >
                          <Instagram className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                          <span>Instagram: {instagramDisplay}</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-zinc-500">
                          <Instagram className="w-3.5 h-3.5 shrink-0" />
                          <span>Instagram: não configurado</span>
                        </span>
                      )}
                    </li>
                  </ul>

                  {extraSocials.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {extraSocials.map((item) => (
                        <a
                          key={item.key}
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={item.label}
                          className="inline-flex items-center gap-1 rounded-[4px] border border-white/15 bg-white/5 hover:bg-white/15 px-2 py-1 text-[11px] text-zinc-200 transition-colors"
                        >
                          {item.icon}
                          <span>{item.label}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}

            <div className="pt-1.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenAdminAccess}
                className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                Módulo Administrativo (ERP)
              </button>
              <PWAInstallButton company={company} />
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 py-4 flex flex-col md:flex-row items-center justify-between gap-2 text-[11px] text-zinc-400 text-center md:text-left">
            <span>
              © {new Date().getFullYear()} {company?.tradeName || company?.legalName || ''}. Todos os direitos reservados.
            </span>
            <span className="text-zinc-300">
              Desenvolvido por <strong className="font-semibold text-white">Patrick Pessoa</strong> ·{' '}
              <a
                href="mailto:patrickrodack@gmail.com"
                className="underline decoration-white/30 hover:text-white transition-colors"
              >
                patrickrodack@gmail.com
              </a>
            </span>
            <span>Pagamento seguro via PIX, Cartão e Boleto</span>
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp Direct Contact CTA */}
      {floatingWhatsAppUrl && !cartOpen && (
        <a
          href={floatingWhatsAppUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={`Falar com ${companyDisplayName || 'atendimento'} no WhatsApp`}
          aria-label="Fale conosco no WhatsApp"
          className="fixed bottom-16 md:bottom-5 right-4 md:right-5 z-30 inline-flex items-center gap-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-3 shadow-lg shadow-emerald-900/25 transition-all hover:scale-105"
        >
          <MessageCircle className="w-5 h-5 shrink-0" />
          <span className="hidden sm:inline text-xs font-bold tracking-wide">WhatsApp</span>
        </a>
      )}
    </div>
  );
};
