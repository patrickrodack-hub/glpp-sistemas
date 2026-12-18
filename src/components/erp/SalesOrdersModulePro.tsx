import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Package,
  Plus,
  QrCode,
  ReceiptText,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import { formatCurrency, formatDate, ORDER_STATUSES, parseJsonSafe } from '../../lib/format.ts';
import {
  exportToExcel,
  generateOrderPdf,
  generateSalesReceiptPdf,
  generateShippingLabelPdf,
} from '../../lib/pdfExport.ts';
import { PixPaymentModal } from '../PixPaymentCard.tsx';
import { BrandImagePicker } from './BrandImagePicker.tsx';
import { TableActionMenu } from './TableActionMenu.tsx';
import type {
  Company,
  Customer,
  Order,
  OrderChecklist,
  Product,
  Seller,
} from '../../types.ts';

const SALES_CHANNELS = [
  'ERP / Direto',
  'Loja Virtual',
  'WhatsApp',
  'Balcão / PDV',
  'Mercado Livre',
  'Shopee',
  'Amazon',
  'Instagram',
  'Representante',
];

const SHIPPING_METHODS = [
  'Envio Padrão',
  'Correios PAC',
  'Correios SEDEX',
  'Transportadora',
  'Mercado Envios',
  'Shopee Xpress',
  'Motoboy / Entrega Local',
  'Retirada na Loja',
  'Entrega Digital',
];

const PAYMENT_METHODS = [
  'PIX',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Boleto Bancário',
  'Transferência Bancária',
  'Faturado Corporativo',
  'Dinheiro',
];

type PipelineBucket =
  | 'all'
  | 'awaiting_payment'
  | 'to_prepare'
  | 'in_production'
  | 'ready_to_ship'
  | 'in_transit'
  | 'delivered'
  | 'cancelled';

const PIPELINE_TABS: Array<{ id: PipelineBucket; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'awaiting_payment', label: 'Aguardando Pgto' },
  { id: 'to_prepare', label: 'Prontos p/ Preparar' },
  { id: 'in_production', label: 'Em Produção' },
  { id: 'ready_to_ship', label: 'Pronto p/ Envio' },
  { id: 'in_transit', label: 'Em Trânsito' },
  { id: 'delivered', label: 'Entregues' },
  { id: 'cancelled', label: 'Cancelados' },
];

function matchPipelineBucket(order: Order, bucket: PipelineBucket): boolean {
  if (bucket === 'all') return true;
  if (bucket === 'cancelled') return order.status === 'Cancelado';
  if (order.status === 'Cancelado') return false;
  if (bucket === 'awaiting_payment') {
    return order.status === 'Aguardando pagamento' || order.paymentStatus !== 'confirmed';
  }
  if (bucket === 'to_prepare') {
    return ['Pagamento confirmado', 'Aguardando arquivos', 'Em análise'].includes(order.status);
  }
  if (bucket === 'in_production') {
    return ['Em produção', 'Em acabamento'].includes(order.status);
  }
  if (bucket === 'ready_to_ship') return order.status === 'Pronto para envio';
  if (bucket === 'in_transit') return order.status === 'Enviado';
  if (bucket === 'delivered') return ['Entregue', 'Concluído'].includes(order.status);
  return true;
}

const CHECKLIST_ITEMS: Array<{ key: keyof OrderChecklist; label: string }> = [
  { key: 'paymentVerified', label: 'Pgto conferido' },
  { key: 'artApproved', label: 'Arte aprovada' },
  { key: 'separated', label: 'Separado' },
  { key: 'packed', label: 'Embalado' },
  { key: 'invoiced', label: 'NF-e emitida' },
  { key: 'shipped', label: 'Despachado' },
  { key: 'delivered', label: 'Entregue' },
];

const STEPPER_STAGES = [
  { key: 'created', label: 'Recebido' },
  { key: 'paid', label: 'Pago' },
  { key: 'prod', label: 'Produção' },
  { key: 'ready', label: 'Pronto Envio' },
  { key: 'shipped', label: 'Em Trânsito' },
  { key: 'delivered', label: 'Entregue' },
];

function getStepperIndex(order: Order): number {
  if (order.status === 'Cancelado') return -1;
  if (['Entregue', 'Concluído'].includes(order.status)) return 5;
  if (order.status === 'Enviado') return 4;
  if (order.status === 'Pronto para envio') return 3;
  if (['Em produção', 'Em acabamento'].includes(order.status)) return 2;
  if (order.paymentStatus === 'confirmed' || ['Pagamento confirmado', 'Aguardando arquivos', 'Em análise'].includes(order.status)) {
    return 1;
  }
  return 0;
}

interface NewOrderItemRow {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
}

const createEmptyOrderForm = () => ({
  customerId: '',
  customerName: '',
  customerEmail: '',
  salesChannel: 'ERP / Direto',
  externalOrderId: '',
  priority: 'normal' as 'normal' | 'urgent' | 'vip',
  sellerId: '',
  sellerName: '',
  commissionRate: 0,
  paymentMethod: 'PIX',
  installments: 1,
  paymentConditions: 'À vista',
  discount: 0,
  freight: 0,
  marketplaceFee: 0,
  shippingMethod: 'Envio Padrão',
  carrier: '',
  trackingCode: '',
  shippingDeadline: '',
  estimatedDelivery: '',
  invoiceNumber: '',
  shipCep: '',
  shipAddress: '',
  shipNumber: '',
  shipComplement: '',
  shipNeighborhood: '',
  shipCity: '',
  shipState: '',
  notes: '',
  internalNotes: '',
  confirmImmediately: false,
  items: [
    { productId: '', productName: '', sku: '', quantity: 1, unitPrice: 0, unitCost: 0 },
  ] as NewOrderItemRow[],
});

export const SalesOrdersModulePro: React.FC<{
  company: Company | null;
  tenantId: number;
}> = ({ company, tenantId }) => {
  const currency = company?.currency || 'BRL';

  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [recentlyPaidOrder, setRecentlyPaidOrder] = useState<Order | null>(null);

  // Filters & Pipeline
  const [pipelineTab, setPipelineTab] = useState<PipelineBucket>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState('all');
  const [sellerFilter, setSellerFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'pending' | 'confirmed'>('all');

  // Bulk Selection
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkStatusTarget, setBulkStatusTarget] = useState('Em produção');
  const [bulkUpdating, setBulkUpdating] = useState(false);

  // Create Order Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState(createEmptyOrderForm);
  const [creating, setCreating] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);

  // Command Center Modal (Edit / Inspect Order)
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [cmdTab, setCmdTab] = useState<'summary' | 'logistics' | 'commission' | 'fiscal' | 'timeline'>('summary');
  const [cmdSaving, setCmdSaving] = useState(false);
  const [cmdForm, setCmdForm] = useState({
    status: '',
    priority: 'normal',
    salesChannel: 'ERP / Direto',
    externalOrderId: '',
    shippingMethod: 'Envio Padrão',
    carrier: '',
    trackingCode: '',
    shippingDeadline: '',
    estimatedDelivery: '',
    sellerId: '',
    commissionRate: 0,
    commissionStatus: 'pending',
    invoiceNumber: '',
    invoiceKey: '',
    paymentMethod: 'PIX',
    paymentConditions: '',
    marketplaceFee: 0,
    artPreviewUrl: '',
    notes: '',
    internalNotes: '',
    checklist: {} as OrderChecklist,
  });

  // Auxiliary Modals
  const [pixOrder, setPixOrder] = useState<Order | null>(null);
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [oRes, cRes, pRes, sRes] = await Promise.all([
        authFetch('/api/orders', { headers: { 'x-tenant-id': String(tenantId) } }),
        authFetch('/api/customers', { headers: { 'x-tenant-id': String(tenantId) } }),
        authFetch('/api/products', { headers: { 'x-tenant-id': String(tenantId) } }),
        authFetch('/api/sellers', { headers: { 'x-tenant-id': String(tenantId) } }).catch(() => null),
      ]);
      if (oRes.ok) setOrders((await oRes.json()).orders || []);
      if (cRes.ok) setCustomers((await cRes.json()).customers || []);
      if (pRes.ok) setProducts((await pRes.json()).products || []);
      if (sRes && sRes.ok) setSellers((await sRes.json()).sellers || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [tenantId]);

  const customersMap = useMemo(() => {
    const map: Record<number, Customer> = {};
    customers.forEach((c) => {
      map[c.id] = c;
    });
    return map;
  }, [customers]);

  const sellersMap = useMemo(() => {
    const map: Record<number, Seller> = {};
    sellers.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [sellers]);

  const todayIso = new Date().toISOString().slice(0, 10);

  // Executive KPIs
  const kpis = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'Cancelado');
    const revenue = activeOrders.reduce((acc, o) => acc + Number(o.total || 0), 0);
    const toPrepare = activeOrders.filter((o) =>
      ['Pagamento confirmado', 'Aguardando arquivos', 'Em análise', 'Em produção', 'Em acabamento', 'Pronto para envio'].includes(
        o.status,
      ),
    );
    const overdueSla = toPrepare.filter(
      (o) => o.shippingDeadline && String(o.shippingDeadline).slice(0, 10) < todayIso,
    ).length;
    const inTransit = activeOrders.filter((o) => o.status === 'Enviado').length;
    const delivered = activeOrders.filter((o) => ['Entregue', 'Concluído'].includes(o.status)).length;
    const netProfit = activeOrders.reduce((acc, o) => acc + Number(o.estimatedNetProfit || 0), 0);
    const totalCommission = activeOrders.reduce((acc, o) => acc + Number(o.commissionAmount || 0), 0);

    return {
      activeCount: activeOrders.length,
      revenue,
      avgTicket: activeOrders.length > 0 ? revenue / activeOrders.length : 0,
      toPrepareCount: toPrepare.length,
      overdueSla,
      inTransit,
      delivered,
      netProfit,
      totalCommission,
    };
  }, [orders, todayIso]);

  // Pipeline tab counts
  const pipelineCounts = useMemo(() => {
    const counts: Record<PipelineBucket, number> = {
      all: orders.length,
      awaiting_payment: 0,
      to_prepare: 0,
      in_production: 0,
      ready_to_ship: 0,
      in_transit: 0,
      delivered: 0,
      cancelled: 0,
    };
    orders.forEach((o) => {
      PIPELINE_TABS.forEach((tab) => {
        if (tab.id !== 'all' && matchPipelineBucket(o, tab.id)) {
          counts[tab.id] += 1;
        }
      });
    });
    return counts;
  }, [orders]);

  // Filtered Orders
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (!matchPipelineBucket(o, pipelineTab)) return false;
      if (channelFilter !== 'all' && (o.salesChannel || 'ERP / Direto') !== channelFilter) return false;
      if (sellerFilter !== 'all') {
        if (sellerFilter === 'none' && o.sellerId) return false;
        if (sellerFilter !== 'none' && String(o.sellerId || '') !== sellerFilter) return false;
      }
      if (paymentFilter === 'confirmed' && o.paymentStatus !== 'confirmed') return false;
      if (paymentFilter === 'pending' && o.paymentStatus === 'confirmed') return false;
      if (!q) return true;
      const itemsMatch = (o.items || []).some(
        (i) =>
          (i.productName || '').toLowerCase().includes(q) ||
          (i.sku || '').toLowerCase().includes(q),
      );
      return (
        itemsMatch ||
        (o.orderNumber || '').toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.customerDocument || '').toLowerCase().includes(q) ||
        (o.externalOrderId || '').toLowerCase().includes(q) ||
        (o.trackingCode || '').toLowerCase().includes(q) ||
        (o.invoiceNumber || '').toLowerCase().includes(q) ||
        (o.sellerName || '').toLowerCase().includes(q)
      );
    });
  }, [orders, pipelineTab, channelFilter, sellerFilter, paymentFilter, searchQuery]);

  // Open Command Center
  const openCommandCenter = (
    o: Order,
    initialTab: 'summary' | 'logistics' | 'commission' | 'fiscal' | 'timeline' = 'summary',
  ) => {
    const checklist = parseJsonSafe<OrderChecklist>(o.checklistJson, {});
    setActiveOrder(o);
    setCmdTab(initialTab);
    setCmdForm({
      status: o.status || 'Aguardando pagamento',
      priority: o.priority || 'normal',
      salesChannel: o.salesChannel || 'ERP / Direto',
      externalOrderId: o.externalOrderId || '',
      shippingMethod: o.shippingMethod || 'Envio Padrão',
      carrier: o.carrier || '',
      trackingCode: o.trackingCode || '',
      shippingDeadline: o.shippingDeadline ? String(o.shippingDeadline).slice(0, 10) : '',
      estimatedDelivery: o.estimatedDelivery ? String(o.estimatedDelivery).slice(0, 10) : '',
      sellerId: o.sellerId ? String(o.sellerId) : '',
      commissionRate: Number(o.commissionRate || 0),
      commissionStatus: o.commissionStatus || 'pending',
      invoiceNumber: o.invoiceNumber || '',
      invoiceKey: o.invoiceKey || '',
      paymentMethod: o.paymentMethod || 'PIX',
      paymentConditions: o.paymentConditions || '',
      marketplaceFee: Number(o.marketplaceFee || 0),
      artPreviewUrl: o.artPreviewUrl || '',
      notes: o.notes || '',
      internalNotes: o.internalNotes || '',
      checklist: {
        paymentVerified: checklist.paymentVerified ?? o.paymentStatus === 'confirmed',
        artApproved: checklist.artApproved ?? Boolean(o.artApproved),
        separated: Boolean(checklist.separated),
        packed: Boolean(checklist.packed),
        invoiced: checklist.invoiced ?? Boolean(o.invoiceNumber),
        shipped: checklist.shipped ?? ['Enviado', 'Entregue', 'Concluído'].includes(o.status),
        delivered: checklist.delivered ?? ['Entregue', 'Concluído'].includes(o.status),
      },
    });
  };

  // Confirm Payment
  const handleConfirmPayment = async (order: Order) => {
    setFeedback(null);
    const res = await authFetch(`/api/orders/${order.id}/confirm-payment`, {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      const updatedOrder: Order = {
        ...order,
        paymentStatus: 'confirmed',
        status: json.status || 'Pagamento confirmado',
      };
      setRecentlyPaidOrder(updatedOrder);
      setFeedback({
        type: 'success',
        text: `Pagamento do pedido ${order.orderNumber} confirmado! Estoque, produção e financeiro sincronizados.`,
      });
      if (activeOrder && activeOrder.id === order.id) {
        setActiveOrder(updatedOrder);
        setCmdForm((prev) => ({
          ...prev,
          status: updatedOrder.status,
          checklist: { ...prev.checklist, paymentVerified: true },
        }));
      }
      await loadAll();
    } else {
      setFeedback({ type: 'error', text: json.error || 'Erro ao confirmar pagamento.' });
    }
  };

  // Quick Mark Delivered
  const handleQuickDeliver = async (order: Order) => {
    const res = await authFetch(`/api/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({
        status: 'Entregue',
        deliveredAt: new Date().toISOString(),
        checklist: {
          ...parseJsonSafe<OrderChecklist>(order.checklistJson, {}),
          shipped: true,
          delivered: true,
        },
      }),
    });
    if (res.ok) {
      setFeedback({ type: 'success', text: `Pedido ${order.orderNumber} marcado como Entregue.` });
      await loadAll();
    }
  };

  // Save Command Center Changes
  const handleSaveCommandCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    setCmdSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/orders/${activeOrder.id}`, {
        method: 'PATCH',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          status: cmdForm.status,
          priority: cmdForm.priority,
          salesChannel: cmdForm.salesChannel,
          externalOrderId: cmdForm.externalOrderId,
          shippingMethod: cmdForm.shippingMethod,
          carrier: cmdForm.carrier,
          trackingCode: cmdForm.trackingCode,
          shippingDeadline: cmdForm.shippingDeadline,
          estimatedDelivery: cmdForm.estimatedDelivery,
          sellerId: cmdForm.sellerId ? Number(cmdForm.sellerId) : null,
          commissionRate: Number(cmdForm.commissionRate || 0),
          commissionStatus: cmdForm.commissionStatus,
          invoiceNumber: cmdForm.invoiceNumber,
          invoiceKey: cmdForm.invoiceKey,
          paymentMethod: cmdForm.paymentMethod,
          paymentConditions: cmdForm.paymentConditions,
          marketplaceFee: Number(cmdForm.marketplaceFee || 0),
          artPreviewUrl: cmdForm.artPreviewUrl,
          notes: cmdForm.notes,
          internalNotes: cmdForm.internalNotes,
          checklist: cmdForm.checklist,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `Pedido ${activeOrder.orderNumber} atualizado e sincronizado com o Portal do Cliente.`,
        });
        setActiveOrder(null);
        await loadAll();
      } else {
        setFeedback({ type: 'error', text: json.error || 'Erro ao atualizar pedido.' });
      }
    } finally {
      setCmdSaving(false);
    }
  };

  // Cancel Order
  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalOrder) return;
    const res = await authFetch(`/api/orders/${cancelModalOrder.id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({
        status: 'Cancelado',
        commissionStatus: 'cancelled',
        cancellationReason: cancelReason.trim() || 'Cancelado pelo gestor',
      }),
    });
    if (res.ok) {
      setFeedback({ type: 'success', text: `Pedido ${cancelModalOrder.orderNumber} cancelado.` });
      setCancelModalOrder(null);
      setCancelReason('');
      await loadAll();
    }
  };

  // Bulk Status Update
  const handleBulkStatus = async () => {
    if (selectedIds.length === 0) return;
    setBulkUpdating(true);
    try {
      const res = await authFetch('/api/orders/bulk-status', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({ orderIds: selectedIds, status: bulkStatusTarget }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `${json.updated || selectedIds.length} pedido(s) movido(s) para "${bulkStatusTarget}".`,
        });
        setSelectedIds([]);
        await loadAll();
      } else {
        setFeedback({ type: 'error', text: json.error || 'Erro ao atualizar pedidos em lote.' });
      }
    } finally {
      setBulkUpdating(false);
    }
  };

  // New Order Live Calculations
  const createPreview = useMemo(() => {
    const subtotal = createForm.items.reduce(
      (acc, i) => acc + Math.max(1, Number(i.quantity || 1)) * Math.max(0, Number(i.unitPrice || 0)),
      0,
    );
    const itemsCost = createForm.items.reduce(
      (acc, i) => acc + Math.max(1, Number(i.quantity || 1)) * Math.max(0, Number(i.unitCost || 0)),
      0,
    );
    const discount = Math.max(0, Number(createForm.discount || 0));
    const freight = Math.max(0, Number(createForm.freight || 0));
    const marketplaceFee = Math.max(0, Number(createForm.marketplaceFee || 0));
    const total = Math.max(0, subtotal - discount + freight);
    const taxRate = Number(company?.defaultTaxRate || 6);
    const taxEst = (total * taxRate) / 100;

    const sel = createForm.sellerId ? sellersMap[Number(createForm.sellerId)] : null;
    const baseType = sel?.commissionBase || 'net_products';
    let commBase = Math.max(0, subtotal - discount);
    if (baseType === 'order_total') commBase = total;
    if (baseType === 'gross_profit') commBase = Math.max(0, subtotal - discount - itemsCost);
    const rate = Math.max(0, Number(createForm.commissionRate || 0));
    const commissionAmt = (commBase * rate) / 100;
    const netProfit = total - itemsCost - taxEst - marketplaceFee - commissionAmt;
    const netMarginPct = total > 0 ? (netProfit / total) * 100 : 0;

    return { subtotal, itemsCost, discount, freight, marketplaceFee, total, taxEst, commBase, commissionAmt, netProfit, netMarginPct };
  }, [createForm, sellersMap, company?.defaultTaxRate]);

  // Select customer on Create Order -> auto-populate address, payment, wallet seller & commission
  const handleSelectCreateCustomer = (customerIdStr: string) => {
    const cust = customers.find((c) => String(c.id) === customerIdStr);
    if (!cust) {
      setCreateForm((prev) => ({ ...prev, customerId: '' }));
      return;
    }
    const walletSeller = cust.sellerId ? sellersMap[cust.sellerId] : null;
    setCreateForm((prev) => ({
      ...prev,
      customerId: customerIdStr,
      customerName: cust.name || '',
      customerEmail: cust.email || '',
      paymentMethod: cust.defaultPaymentMethod || prev.paymentMethod,
      paymentConditions: cust.paymentTerms || prev.paymentConditions,
      sellerId: walletSeller ? String(walletSeller.id) : prev.sellerId,
      sellerName: walletSeller ? walletSeller.name : prev.sellerName,
      commissionRate: walletSeller ? Number(walletSeller.defaultCommissionRate || 0) : prev.commissionRate,
      shipCep: cust.cep || prev.shipCep,
      shipAddress: cust.address || prev.shipAddress,
      shipNumber: cust.addressNumber || prev.shipNumber,
      shipComplement: cust.complement || prev.shipComplement,
      shipNeighborhood: cust.neighborhood || prev.shipNeighborhood,
      shipCity: cust.city || prev.shipCity,
      shipState: cust.state || prev.shipState,
    }));
  };

  const handleSelectCreateSeller = (sellerIdStr: string) => {
    const sel = sellers.find((s) => String(s.id) === sellerIdStr);
    setCreateForm((prev) => ({
      ...prev,
      sellerId: sellerIdStr,
      sellerName: sel?.name || '',
      commissionRate: sel ? Number(sel.defaultCommissionRate || 0) : 0,
    }));
  };

  const handleLookupShipCep = async () => {
    const digits = createForm.shipCep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = await res.json();
      if (data && !data.erro) {
        setCreateForm((prev) => ({
          ...prev,
          shipCep: `${digits.slice(0, 5)}-${digits.slice(5)}`,
          shipAddress: data.logradouro || prev.shipAddress,
          shipNeighborhood: data.bairro || prev.shipNeighborhood,
          shipCity: data.localidade || prev.shipCity,
          shipState: data.uf || prev.shipState,
        }));
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setCepLoading(false);
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = createForm.items
      .filter((i) => i.productId || i.productName.trim())
      .map((i) => ({
        productId: i.productId ? Number(i.productId) : null,
        productName: i.productName.trim() || 'Item Comercial',
        sku: i.sku || '',
        quantity: Math.max(1, Number(i.quantity || 1)),
        unitPrice: Math.max(0, Number(i.unitPrice || 0)),
        unitCost: Math.max(0, Number(i.unitCost || 0)),
      }));
    if (validItems.length === 0) {
      setFeedback({ type: 'error', text: 'Adicione ao menos 1 item ao pedido de venda.' });
      return;
    }

    setCreating(true);
    setFeedback(null);
    try {
      const shippingAddress = {
        cep: createForm.shipCep,
        address: createForm.shipAddress,
        number: createForm.shipNumber,
        complement: createForm.shipComplement,
        neighborhood: createForm.shipNeighborhood,
        city: createForm.shipCity,
        state: createForm.shipState,
      };

      const res = await authFetch('/api/orders', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          source: 'erp',
          salesChannel: createForm.salesChannel,
          externalOrderId: createForm.externalOrderId,
          priority: createForm.priority,
          customerId: createForm.customerId ? Number(createForm.customerId) : null,
          customerName: createForm.customerName.trim() || 'Cliente Balcão',
          customerEmail: createForm.customerEmail.trim(),
          sellerId: createForm.sellerId ? Number(createForm.sellerId) : null,
          sellerName: createForm.sellerName,
          commissionRate: Number(createForm.commissionRate || 0),
          paymentMethod: createForm.paymentMethod,
          installments: Math.max(1, Number(createForm.installments || 1)),
          paymentConditions: createForm.paymentConditions,
          discount: Number(createForm.discount || 0),
          freight: Number(createForm.freight || 0),
          marketplaceFee: Number(createForm.marketplaceFee || 0),
          shippingMethod: createForm.shippingMethod,
          carrier: createForm.carrier,
          trackingCode: createForm.trackingCode,
          shippingDeadline: createForm.shippingDeadline,
          estimatedDelivery: createForm.estimatedDelivery,
          invoiceNumber: createForm.invoiceNumber,
          shippingAddress,
          notes: createForm.notes,
          internalNotes: createForm.internalNotes,
          items: validItems,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.order) {
        if (createForm.confirmImmediately) {
          await authFetch(`/api/orders/${json.order.id}/confirm-payment`, {
            method: 'POST',
            headers: { 'x-tenant-id': String(tenantId) },
          });
        }
        setShowCreateModal(false);
        setCreateForm(createEmptyOrderForm());
        setFeedback({
          type: 'success',
          text: `Pedido ${json.order.orderNumber} criado com sucesso${createForm.confirmImmediately ? ' e pagamento confirmado.' : '.'}`,
        });
        await loadAll();
      } else {
        setFeedback({ type: 'error', text: json.error || 'Erro ao criar pedido de venda.' });
      }
    } finally {
      setCreating(false);
    }
  };

  const toggleSelectOrder = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllFiltered = () => {
    if (selectedIds.length === filteredOrders.length && filteredOrders.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredOrders.map((o) => o.id));
    }
  };

  const buildOrderWhatsAppUrl = (order: Order) => {
    const cust = order.customerId ? customersMap[order.customerId] : undefined;
    const phone = order.customerWhatsapp || order.customerPhone || cust?.whatsapp || cust?.phone || '';
    const text = `Olá ${order.customerName}! Atualização do seu pedido ${order.orderNumber} na ${company?.tradeName || 'nossa loja'}:\n• Status: ${order.status}\n• Total: ${formatCurrency(order.total, currency)}${order.trackingCode ? `\n• Rastreio (${order.carrier || 'Envio'}): ${order.trackingCode}` : ''}`;
    return (
      buildWhatsAppDirectUrl(phone, company?.tradeName, text) ||
      `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Central de Pedidos de Venda
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Operação omnichannel (ERP, Loja, WhatsApp e Marketplaces) com SLA de envio, vendedor, comissão, NF-e e lucro real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={orders.length === 0}
            onClick={() =>
              exportToExcel(
                `pedidos-venda-${new Date().toISOString().slice(0, 10)}`,
                filteredOrders.map((o) => ({
                  Pedido: o.orderNumber,
                  Data: formatDate(o.createdAt),
                  Canal: o.salesChannel || o.source,
                  PedidoExterno: o.externalOrderId || '',
                  Prioridade: o.priority || 'normal',
                  Cliente: o.customerName,
                  Documento: o.customerDocument || '',
                  Vendedor: o.sellerName || '',
                  ComissaoPct: o.commissionRate || 0,
                  ComissaoValor: o.commissionAmount || 0,
                  StatusComissao: o.commissionStatus || 'pending',
                  StatusPedido: o.status,
                  Pagamento: o.paymentStatus === 'confirmed' ? 'Confirmado' : 'Pendente',
                  FormaPgto: o.paymentMethod,
                  Subtotal: o.subtotal,
                  Desconto: o.discount,
                  Frete: o.freight,
                  TaxaMarketplace: o.marketplaceFee || 0,
                  Total: o.total,
                  LucroEstimado: o.estimatedNetProfit || 0,
                  MetodoEnvio: o.shippingMethod || '',
                  Transportadora: o.carrier || '',
                  Rastreio: o.trackingCode || '',
                  PrazoPostagem: o.shippingDeadline || '',
                  NFe: o.invoiceNumber || '',
                })),
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/85 dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateForm(createEmptyOrderForm());
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Pedido de Venda
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <div className="flex items-center gap-2">
            {recentlyPaidOrder && feedback.type === 'success' && (
              <>
                <button
                  type="button"
                  onClick={() => void generateSalesReceiptPdf(company, recentlyPaidOrder)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <ReceiptText className="w-3 h-3" />
                  Nota Não Fiscal
                </button>
                <button
                  type="button"
                  onClick={() => void generateShippingLabelPdf(company, recentlyPaidOrder)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                >
                  <Tag className="w-3 h-3" />
                  Etiqueta Envio
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setRecentlyPaidOrder(null);
              }}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Faturamento Ativo ({kpis.activeCount} pedido{kpis.activeCount === 1 ? '' : 's'})
          </p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {formatCurrency(kpis.revenue, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            Ticket médio: {formatCurrency(kpis.avgTicket, currency)}
          </p>
        </div>

        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Fila de Preparação & Envio</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {kpis.toPrepareCount}
          </p>
          <p
            className={`mt-1 text-xs font-medium ${
              kpis.overdueSla > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {kpis.overdueSla > 0
              ? `${kpis.overdueSla} pedido(s) com prazo de postagem vencido`
              : 'Todos os prazos de postagem em dia'}
          </p>
        </div>

        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Expedição & Entregas</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {kpis.inTransit}
            <span className="text-xs font-normal text-slate-400 ml-1.5">em trânsito</span>
          </p>
          <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400 font-medium font-mono-num">
            {kpis.delivered} pedido(s) entregues / concluídos
          </p>
        </div>

        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Lucro Líquido Estimado</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
            {formatCurrency(kpis.netProfit, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            Comissões geradas: {formatCurrency(kpis.totalCommission, currency)}
          </p>
        </div>
      </div>

      {/* Marketplace-Style Pipeline Status Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {PIPELINE_TABS.map((tab) => {
            const active = pipelineTab === tab.id;
            const count = pipelineCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPipelineTab(tab.id);
                  setSelectedIds([]);
                }}
                className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[var(--theme-accent)] text-[var(--theme-accent)]'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
                <span className="ml-1.5 font-mono-num text-[11px] opacity-75">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <div className="relative lg:col-span-5">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar pedido, cliente, CPF/CNPJ, ID externo, rastreio, NF-e ou SKU..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os canais de venda</option>
          {SALES_CHANNELS.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>

        <select
          value={sellerFilter}
          onChange={(e) => setSellerFilter(e.target.value)}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos vendedores</option>
          <option value="none">Sem vendedor</option>
          {sellers.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value as 'all' | 'pending' | 'confirmed')}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Pgto: Todos</option>
          <option value="confirmed">Pgto: Confirmado</option>
          <option value="pending">Pgto: Pendente</option>
        </select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs">
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            {selectedIds.length} pedido(s) selecionado(s)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkStatusTarget}
              onChange={(e) => setBulkStatusTarget(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
            >
              {ORDER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  Mover para: {st}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkUpdating}
              onClick={() => void handleBulkStatus()}
              className="rounded-lg bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              {bulkUpdating ? 'Aplicando...' : 'Aplicar em Lote'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              Limpar
            </button>
          </div>
        </div>
      )}

      {/* High-Density Orders Table */}
      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <th className="py-3 px-4 w-9">
                <input
                  type="checkbox"
                  aria-label="Selecionar todos os pedidos visíveis"
                  checked={filteredOrders.length > 0 && selectedIds.length === filteredOrders.length}
                  onChange={toggleSelectAllFiltered}
                  className="rounded border-slate-300 dark:border-slate-600 cursor-pointer"
                />
              </th>
              <th className="py-3 px-4">Pedido · Canal</th>
              <th className="py-3 px-4">Cliente</th>
              <th className="py-3 px-4">Vendedor · Comissão</th>
              <th className="py-3 px-4">Status · Expedição / SLA</th>
              <th className="py-3 px-4 text-right">Total · Lucro</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                  Carregando central de pedidos...
                </td>
              </tr>
            ) : filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum pedido encontrado nesta etapa ou filtro.
                </td>
              </tr>
            ) : (
              filteredOrders.map((o) => {
                const isPaid = o.paymentStatus === 'confirmed';
                const isCancelled = o.status === 'Cancelado';
                const isSlaOverdue =
                  !isCancelled &&
                  !['Enviado', 'Entregue', 'Concluído'].includes(o.status) &&
                  Boolean(o.shippingDeadline) &&
                  String(o.shippingDeadline).slice(0, 10) < todayIso;

                const statusDot = isCancelled
                  ? 'bg-rose-500'
                  : ['Entregue', 'Concluído'].includes(o.status)
                    ? 'bg-emerald-500'
                    : o.status === 'Enviado'
                      ? 'bg-blue-500'
                      : isPaid
                        ? 'bg-[var(--theme-accent)]'
                        : 'bg-amber-500';

                const primaryAction = (() => {
                  if (isCancelled) {
                    return {
                      label: 'Detalhes',
                      onClick: () => openCommandCenter(o, 'summary'),
                      style:
                        'border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100',
                    };
                  }
                  if (!isPaid) {
                    return {
                      label: 'Confirmar Pgto',
                      onClick: () => void handleConfirmPayment(o),
                      style: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs',
                    };
                  }
                  if (
                    ['Pagamento confirmado', 'Aguardando arquivos', 'Em análise', 'Em produção', 'Em acabamento', 'Pronto para envio'].includes(
                      o.status,
                    )
                  ) {
                    return {
                      label: 'Despachar',
                      onClick: () => openCommandCenter(o, 'logistics'),
                      style:
                        'bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] text-white shadow-xs',
                    };
                  }
                  if (o.status === 'Enviado') {
                    return {
                      label: 'Entregue',
                      onClick: () => void handleQuickDeliver(o),
                      style: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs',
                    };
                  }
                  return {
                    label: 'Gerenciar',
                    onClick: () => openCommandCenter(o, 'summary'),
                    style:
                      'border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100',
                  };
                })();

                return (
                  <tr
                    key={o.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(o.id)}
                        onChange={() => toggleSelectOrder(o.id)}
                        className="rounded border-slate-300 dark:border-slate-600 cursor-pointer"
                      />
                    </td>

                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => openCommandCenter(o, 'summary')}
                        className="text-left group cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 font-mono-num">
                          <span className="font-bold text-slate-900 dark:text-white group-hover:text-[var(--theme-accent)] transition-colors">
                            {o.orderNumber}
                          </span>
                          {o.priority === 'urgent' && (
                            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                              URGENTE
                            </span>
                          )}
                          {o.priority === 'vip' && (
                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                              VIP
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatDate(o.createdAt)} · {o.salesChannel || 'ERP / Direto'}
                          {o.externalOrderId ? ` · #${o.externalOrderId}` : ''}
                        </p>
                      </button>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-900 dark:text-white leading-tight">
                        {o.customerName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {o.items?.length || 0} item(ns)
                        {o.customerCity ? ` · ${o.customerCity}${o.customerState ? `/${o.customerState}` : ''}` : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {o.sellerName || 'Venda Direta'}
                      </p>
                      {Number(o.commissionAmount || 0) > 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                          {Number(o.commissionRate || 0).toFixed(1)}% ·{' '}
                          {formatCurrency(Number(o.commissionAmount || 0), currency)}
                          {o.commissionStatus === 'paid'
                            ? ' (Paga)'
                            : o.commissionStatus === 'approved'
                              ? ' (Aprov.)'
                              : ''}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400 mt-0.5">Sem comissão</p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot}`} />
                        <span className="font-semibold text-slate-800 dark:text-slate-100">{o.status}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
                        {o.trackingCode ? (
                          <span>
                            {o.carrier || 'Rastreio'}: {o.trackingCode}
                          </span>
                        ) : isSlaOverdue ? (
                          <span className="text-rose-600 dark:text-rose-400 font-semibold inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            Postagem vencida ({formatDate(o.shippingDeadline)})
                          </span>
                        ) : o.shippingDeadline ? (
                          <span>Postar até {formatDate(o.shippingDeadline)}</span>
                        ) : (
                          <span>{o.shippingMethod || 'Envio Padrão'}</span>
                        )}
                        {o.invoiceNumber ? ` · NF ${o.invoiceNumber}` : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-right font-mono-num">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {formatCurrency(o.total, currency)}
                      </p>
                      <p className="text-[11px] mt-0.5">
                        <span
                          className={
                            isPaid
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-amber-600 dark:text-amber-400 font-semibold'
                          }
                        >
                          {isPaid ? 'Pago' : 'Pendente'}
                        </span>
                        {!isCancelled && typeof o.estimatedNetProfit === 'number' && (
                          <span className="text-slate-400 ml-1.5">
                            · Lucro {formatCurrency(o.estimatedNetProfit, currency)}
                          </span>
                        )}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={primaryAction.onClick}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${primaryAction.style}`}
                        >
                          {primaryAction.label}
                        </button>
                        <TableActionMenu
                          ariaLabel={`Ações do pedido ${o.orderNumber}`}
                          items={[
                            {
                              key: 'manage',
                              label: 'Painel completo do pedido',
                              icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
                              onClick: () => openCommandCenter(o, 'summary'),
                              tone: 'accent',
                            },
                            {
                              key: 'pdf',
                              label: 'Baixar Pedido Oficial (PDF)',
                              icon: <FileDown className="w-3.5 h-3.5" />,
                              onClick: () => void generateOrderPdf(company, o),
                            },
                            {
                              key: 'label',
                              label: 'Etiqueta de Envio (PDF)',
                              icon: <Tag className="w-3.5 h-3.5" />,
                              onClick: () => void generateShippingLabelPdf(company, o),
                            },
                            {
                              key: 'receipt',
                              label: 'Nota de Venda (Não Fiscal)',
                              icon: <ReceiptText className="w-3.5 h-3.5" />,
                              onClick: () => void generateSalesReceiptPdf(company, o),
                            },
                            {
                              key: 'pix',
                              label: 'Cobrança PIX / QR Code',
                              icon: <QrCode className="w-3.5 h-3.5" />,
                              onClick: () => setPixOrder(o),
                              tone: 'emerald',
                              dividerBefore: true,
                            },
                            {
                              key: 'whatsapp',
                              label: 'Notificar cliente (WhatsApp)',
                              icon: <MessageCircle className="w-3.5 h-3.5" />,
                              href: buildOrderWhatsAppUrl(o),
                              tone: 'emerald',
                            },
                            ...(!isCancelled
                              ? [
                                  {
                                    key: 'cancel',
                                    label: 'Cancelar pedido',
                                    icon: <XCircle className="w-3.5 h-3.5" />,
                                    onClick: () => {
                                      setCancelModalOrder(o);
                                      setCancelReason('');
                                    },
                                    tone: 'danger' as const,
                                    dividerBefore: true,
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ================================================================= */}
      {/* MODAL: NOVO PEDIDO DE VENDA PROFISSIONAL                          */}
      {/* ================================================================= */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateOrder}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Novo Pedido de Venda Profissional
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Vincule cliente, canal de venda, vendedor com comissão automática, logística e simule o lucro líquido em tempo real.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Row 1: Cliente, Canal, Vendedor & Comissão */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Cliente Cadastrado
                  </label>
                  <select
                    value={createForm.customerId}
                    onChange={(e) => handleSelectCreateCustomer(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Selecionar cliente (ou informar avulso)</option>
                    {customers.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.tradeName || c.name} {c.document ? `(${c.document})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Nome do Cliente *
                  </label>
                  <input
                    required
                    value={createForm.customerName}
                    onChange={(e) => setCreateForm({ ...createForm, customerName: e.target.value })}
                    placeholder="Nome ou Razão Social"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    E-mail do Cliente
                  </label>
                  <input
                    type="email"
                    value={createForm.customerEmail}
                    onChange={(e) => setCreateForm({ ...createForm, customerEmail: e.target.value })}
                    placeholder="cliente@email.com"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Canal de Venda
                  </label>
                  <select
                    value={createForm.salesChannel}
                    onChange={(e) => setCreateForm({ ...createForm, salesChannel: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    {SALES_CHANNELS.map((ch) => (
                      <option key={ch} value={ch}>
                        {ch}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Nº Pedido Externo (Mktplace)
                  </label>
                  <input
                    value={createForm.externalOrderId}
                    onChange={(e) => setCreateForm({ ...createForm, externalOrderId: e.target.value })}
                    placeholder="Ex.: MLB-20001234"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Prioridade
                  </label>
                  <select
                    value={createForm.priority}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, priority: e.target.value as 'normal' | 'urgent' | 'vip' })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgente</option>
                    <option value="vip">VIP</option>
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Vendedor Responsável
                  </label>
                  <select
                    value={createForm.sellerId}
                    onChange={(e) => handleSelectCreateSeller(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Venda Direta (sem vendedor)</option>
                    {sellers
                      .filter((s) => s.status !== 'inactive')
                      .map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.name} ({Number(s.defaultCommissionRate || 0).toFixed(1)}%)
                        </option>
                      ))}
                  </select>
                </div>

                <div className="md:col-span-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Com. (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={createForm.commissionRate}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, commissionRate: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Row 2: Itens do Pedido */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                    Itens do Pedido
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setCreateForm({
                        ...createForm,
                        items: [
                          ...createForm.items,
                          { productId: '', productName: '', sku: '', quantity: 1, unitPrice: 0, unitCost: 0 },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-accent)] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar Item
                  </button>
                </div>

                <div className="space-y-2">
                  {createForm.items.map((item, idx) => {
                    const lineTotal = Math.max(1, Number(item.quantity || 1)) * Math.max(0, Number(item.unitPrice || 0));
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                      >
                        <select
                          value={item.productId}
                          onChange={(e) => {
                            const prod = products.find((p) => String(p.id) === e.target.value);
                            const next = [...createForm.items];
                            next[idx] = {
                              ...next[idx],
                              productId: e.target.value,
                              productName: prod ? prod.name : next[idx].productName,
                              sku: prod ? prod.sku || prod.code : '',
                              unitPrice: prod ? Number(prod.promoPrice ?? prod.salePrice) : next[idx].unitPrice,
                              unitCost: prod ? Number(prod.cost || 0) : next[idx].unitCost,
                            };
                            setCreateForm({ ...createForm, items: next });
                          }}
                          className="sm:col-span-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                        >
                          <option value="">Item avulso / digitar descrição</option>
                          {products.map((p) => (
                            <option key={p.id} value={String(p.id)}>
                              {p.name} · {formatCurrency(p.promoPrice ?? p.salePrice, currency)} (Est: {p.stockQty})
                            </option>
                          ))}
                        </select>

                        <input
                          required
                          value={item.productName}
                          onChange={(e) => {
                            const next = [...createForm.items];
                            next[idx] = { ...next[idx], productName: e.target.value };
                            setCreateForm({ ...createForm, items: next });
                          }}
                          placeholder="Descrição do produto / serviço *"
                          className="sm:col-span-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                        />

                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => {
                            const next = [...createForm.items];
                            next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                            setCreateForm({ ...createForm, items: next });
                          }}
                          placeholder="Qtd"
                          className="sm:col-span-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono-num text-center text-slate-900 dark:text-white"
                        />

                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={item.unitPrice}
                          onChange={(e) => {
                            const next = [...createForm.items];
                            next[idx] = { ...next[idx], unitPrice: Number(e.target.value) };
                            setCreateForm({ ...createForm, items: next });
                          }}
                          placeholder="Preço Unit."
                          className="sm:col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-right text-slate-900 dark:text-white"
                        />

                        <div className="sm:col-span-1 text-right text-xs font-mono-num font-semibold text-slate-900 dark:text-white">
                          {formatCurrency(lineTotal, currency)}
                        </div>

                        <div className="sm:col-span-1 text-right">
                          {createForm.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setCreateForm({
                                  ...createForm,
                                  items: createForm.items.filter((_, i) => i !== idx),
                                })
                              }
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Row 3: Pagamento, Logística & Endereço + Painel de Rentabilidade */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 space-y-4">
                  {/* Pagamento & Valores */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Pagamento
                      </label>
                      <select
                        value={createForm.paymentMethod}
                        onChange={(e) => setCreateForm({ ...createForm, paymentMethod: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                      >
                        {PAYMENT_METHODS.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Parcelas
                      </label>
                      <select
                        value={createForm.installments}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, installments: Number(e.target.value) })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      >
                        {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                          <option key={n} value={n}>
                            {n}x
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Condição de Pagamento
                      </label>
                      <input
                        value={createForm.paymentConditions}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, paymentConditions: e.target.value })
                        }
                        placeholder="Ex.: 50% entrada + 50% entrega"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Desconto ({currency})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={createForm.discount}
                        onChange={(e) => setCreateForm({ ...createForm, discount: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Frete ({currency})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={createForm.freight}
                        onChange={(e) => setCreateForm({ ...createForm, freight: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Taxa Mktplace / Cartão
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={createForm.marketplaceFee}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, marketplaceFee: Number(e.target.value) })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Nº NF-e (opcional)
                      </label>
                      <input
                        value={createForm.invoiceNumber}
                        onChange={(e) => setCreateForm({ ...createForm, invoiceNumber: e.target.value })}
                        placeholder="000123"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Logística & SLA */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Método de Envio
                      </label>
                      <select
                        value={createForm.shippingMethod}
                        onChange={(e) => setCreateForm({ ...createForm, shippingMethod: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                      >
                        {SHIPPING_METHODS.map((sm) => (
                          <option key={sm} value={sm}>
                            {sm}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Transportadora
                      </label>
                      <input
                        value={createForm.carrier}
                        onChange={(e) => setCreateForm({ ...createForm, carrier: e.target.value })}
                        placeholder="Correios / Jadlog"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Prazo Postagem (SLA)
                      </label>
                      <input
                        type="date"
                        value={createForm.shippingDeadline}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, shippingDeadline: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Previsão Entrega
                      </label>
                      <input
                        type="date"
                        value={createForm.estimatedDelivery}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, estimatedDelivery: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Endereço de Entrega com ViaCEP */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    <div className="sm:col-span-2 flex gap-1.5">
                      <input
                        value={createForm.shipCep}
                        onChange={(e) => setCreateForm({ ...createForm, shipCep: e.target.value })}
                        placeholder="CEP Entrega"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLookupShipCep()}
                        disabled={cepLoading}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        {cepLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'CEP'}
                      </button>
                    </div>
                    <input
                      value={createForm.shipAddress}
                      onChange={(e) => setCreateForm({ ...createForm, shipAddress: e.target.value })}
                      placeholder="Endereço de entrega"
                      className="sm:col-span-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                    />
                    <input
                      value={createForm.shipNumber}
                      onChange={(e) => setCreateForm({ ...createForm, shipNumber: e.target.value })}
                      placeholder="Nº"
                      className="sm:col-span-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      value={createForm.notes}
                      onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })}
                      placeholder="Observações impressas no pedido do cliente"
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                    <input
                      value={createForm.internalNotes}
                      onChange={(e) => setCreateForm({ ...createForm, internalNotes: e.target.value })}
                      placeholder="Notas internas (equipe produção / financeiro)"
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* Live Profitability & Commission Panel */}
                <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-4 flex flex-col justify-between space-y-4">
                  <div className="space-y-2 text-xs">
                    <p className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 text-[11px]">
                      Resumo & Rentabilidade Real
                    </p>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Subtotal dos itens</span>
                      <span className="font-mono-num">{formatCurrency(createPreview.subtotal, currency)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Desconto</span>
                      <span className="font-mono-num">- {formatCurrency(createPreview.discount, currency)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Frete</span>
                      <span className="font-mono-num">{formatCurrency(createPreview.freight, currency)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white">
                      <span>Total ao Cliente</span>
                      <span className="font-mono-num">{formatCurrency(createPreview.total, currency)}</span>
                    </div>

                    <div className="pt-2 space-y-1.5 border-t border-slate-200 dark:border-slate-700 text-[11px]">
                      <div className="flex justify-between text-slate-500 dark:text-slate-400">
                        <span>Custo dos produtos</span>
                        <span className="font-mono-num">- {formatCurrency(createPreview.itemsCost, currency)}</span>
                      </div>
                      <div className="flex justify-between text-slate-500 dark:text-slate-400">
                        <span>Imposto est. ({company?.defaultTaxRate || 6}%)</span>
                        <span className="font-mono-num">- {formatCurrency(createPreview.taxEst, currency)}</span>
                      </div>
                      {createPreview.marketplaceFee > 0 && (
                        <div className="flex justify-between text-slate-500 dark:text-slate-400">
                          <span>Taxa Marketplace / Gateway</span>
                          <span className="font-mono-num">
                            - {formatCurrency(createPreview.marketplaceFee, currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-amber-700 dark:text-amber-400 font-medium">
                        <span>Comissão ({Number(createForm.commissionRate || 0).toFixed(1)}%)</span>
                        <span className="font-mono-num">
                          - {formatCurrency(createPreview.commissionAmt, currency)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        <span>Lucro Líquido Est.</span>
                        <span className="font-mono-num">
                          {formatCurrency(createPreview.netProfit, currency)} ({createPreview.netMarginPct.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer pt-2 border-t border-slate-200 dark:border-slate-700">
                    <input
                      type="checkbox"
                      checked={createForm.confirmImmediately}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, confirmImmediately: e.target.checked })
                      }
                      className="rounded border-slate-300 dark:border-slate-600 mt-0.5"
                    />
                    <span>Já confirmar pagamento, baixar estoque e gerar OS / Financeiro agora</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
              >
                {creating ? 'Emitindo Pedido...' : 'Emitir Pedido de Venda'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: PAINEL COMPLETO DO PEDIDO (ORDER COMMAND CENTER)           */}
      {/* ================================================================= */}
      {activeOrder && (() => {
        const stepIdx = getStepperIndex({ ...activeOrder, status: cmdForm.status });
        const timeline = parseJsonSafe<Array<{ date?: string; status?: string; note?: string }>>(
          activeOrder.timelineJson,
          [],
        );
        const shipping = parseJsonSafe<{
          cep?: string;
          address?: string;
          number?: string;
          complement?: string;
          neighborhood?: string;
          city?: string;
          state?: string;
        }>(activeOrder.shippingAddressJson, {});

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
            onClick={() => setActiveOrder(null)}
          >
            <form
              onSubmit={handleSaveCommandCenter}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                      {activeOrder.orderNumber}
                    </h2>
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      · {activeOrder.customerName}
                    </span>
                    <span className="text-xs font-semibold text-[var(--theme-accent)]">
                      · {cmdForm.salesChannel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Emitido em {formatDate(activeOrder.createdAt)} · Total:{' '}
                    <strong className="font-mono-num text-slate-900 dark:text-white">
                      {formatCurrency(activeOrder.total, currency)}
                    </strong>{' '}
                    · Pgto:{' '}
                    <strong
                      className={
                        activeOrder.paymentStatus === 'confirmed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {activeOrder.paymentStatus === 'confirmed' ? 'Confirmado' : 'Pendente'}
                    </strong>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveOrder(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 6-Step Progress Stepper + Operational Checklist */}
              <div className="px-6 py-3.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-6 gap-2">
                  {STEPPER_STAGES.map((st, idx) => (
                    <div key={st.key} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          stepIdx >= idx ? 'bg-[var(--theme-accent)]' : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                      />
                      <p
                        className={`text-[10px] truncate ${
                          stepIdx === idx
                            ? 'font-bold text-slate-900 dark:text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {st.label}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    Checklist:
                  </span>
                  {CHECKLIST_ITEMS.map((item) => (
                    <label
                      key={item.key}
                      className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(cmdForm.checklist[item.key])}
                        onChange={(e) =>
                          setCmdForm({
                            ...cmdForm,
                            checklist: { ...cmdForm.checklist, [item.key]: e.target.checked },
                          })
                        }
                        className="rounded border-slate-300 dark:border-slate-600"
                      />
                      {item.label}
                    </label>
                  ))}
                </div>
              </div>

              {/* Internal Modal Tabs */}
              <div className="flex items-center gap-1 px-6 pt-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
                {[
                  { id: 'summary' as const, label: 'Resumo & Itens' },
                  { id: 'logistics' as const, label: 'Logística & Rastreio' },
                  { id: 'commission' as const, label: 'Vendedor & Comissão' },
                  { id: 'fiscal' as const, label: 'NF-e & Financeiro' },
                  { id: 'timeline' as const, label: `Linha do Tempo (${timeline.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCmdTab(t.id)}
                    className={`px-3.5 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                      cmdTab === t.id
                        ? 'border-[var(--theme-accent)] text-[var(--theme-accent)]'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Modal Tab Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {cmdTab === 'summary' && (
                  <>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-500 uppercase text-[10px]">
                            <th className="py-2.5 px-3">SKU</th>
                            <th className="py-2.5 px-3">Produto / Serviço</th>
                            <th className="py-2.5 px-3 text-center">Qtd</th>
                            <th className="py-2.5 px-3 text-right">Unitário</th>
                            <th className="py-2.5 px-3 text-right">Subtotal</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {(activeOrder.items || []).map((i) => (
                            <tr key={i.id}>
                              <td className="py-2.5 px-3 font-mono-num text-slate-500">{i.sku || '—'}</td>
                              <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
                                {i.productName}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono-num">{i.quantity}</td>
                              <td className="py-2.5 px-3 text-right font-mono-num">
                                {formatCurrency(i.unitPrice, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900 dark:text-white">
                                {formatCurrency(i.totalPrice, currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5 text-slate-600 dark:text-slate-300">
                        <p className="font-bold text-slate-900 dark:text-white">Destinatário & Entrega</p>
                        <p>{activeOrder.customerName} {activeOrder.customerDocument ? `· ${activeOrder.customerDocument}` : ''}</p>
                        <p>{activeOrder.customerEmail || 'Sem e-mail'} · {activeOrder.customerWhatsapp || activeOrder.customerPhone || 'Sem WhatsApp'}</p>
                        <p>
                          {[shipping.address, shipping.number ? `nº ${shipping.number}` : null, shipping.neighborhood, shipping.city ? `${shipping.city}/${shipping.state || ''}` : null, shipping.cep ? `CEP ${shipping.cep}` : null]
                            .filter(Boolean)
                            .join(', ') || 'Retirada / Digital'}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5 font-mono-num">
                        <div className="flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Subtotal</span>
                          <span>{formatCurrency(activeOrder.subtotal, currency)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Desconto</span>
                          <span>- {formatCurrency(activeOrder.discount, currency)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600 dark:text-slate-300">
                          <span>Frete</span>
                          <span>{formatCurrency(activeOrder.freight, currency)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-slate-900 dark:text-white pt-1.5 border-t border-slate-200 dark:border-slate-700">
                          <span>Total do Pedido</span>
                          <span>{formatCurrency(activeOrder.total, currency)}</span>
                        </div>
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                          <span>Lucro Líquido Estimado</span>
                          <span>{formatCurrency(Number(activeOrder.estimatedNetProfit || 0), currency)}</span>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {cmdTab === 'logistics' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Status do Pedido
                        </label>
                        <select
                          value={cmdForm.status}
                          onChange={(e) => setCmdForm({ ...cmdForm, status: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          {ORDER_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Prioridade
                        </label>
                        <select
                          value={cmdForm.priority}
                          onChange={(e) => setCmdForm({ ...cmdForm, priority: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="normal">Normal</option>
                          <option value="urgent">Urgente</option>
                          <option value="vip">VIP</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Método de Envio
                        </label>
                        <select
                          value={cmdForm.shippingMethod}
                          onChange={(e) => setCmdForm({ ...cmdForm, shippingMethod: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          {SHIPPING_METHODS.map((sm) => (
                            <option key={sm} value={sm}>
                              {sm}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Transportadora
                        </label>
                        <input
                          value={cmdForm.carrier}
                          onChange={(e) => setCmdForm({ ...cmdForm, carrier: e.target.value })}
                          placeholder="Correios / Jadlog / Azul Cargo"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Código de Rastreio
                        </label>
                        <input
                          value={cmdForm.trackingCode}
                          onChange={(e) => setCmdForm({ ...cmdForm, trackingCode: e.target.value })}
                          placeholder="BR123456789BR"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Prazo Limite Postagem (SLA)
                        </label>
                        <input
                          type="date"
                          value={cmdForm.shippingDeadline}
                          onChange={(e) => setCmdForm({ ...cmdForm, shippingDeadline: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Previsão de Entrega
                        </label>
                        <input
                          type="date"
                          value={cmdForm.estimatedDelivery}
                          onChange={(e) => setCmdForm({ ...cmdForm, estimatedDelivery: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Canal de Venda
                        </label>
                        <select
                          value={cmdForm.salesChannel}
                          onChange={(e) => setCmdForm({ ...cmdForm, salesChannel: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          {SALES_CHANNELS.map((ch) => (
                            <option key={ch} value={ch}>
                              {ch}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          ID Externo Marketplace
                        </label>
                        <input
                          value={cmdForm.externalOrderId}
                          onChange={(e) => setCmdForm({ ...cmdForm, externalOrderId: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <BrandImagePicker
                      label="Prévia da Arte (para aprovação no Portal do Cliente)"
                      helperText="Carregue a prova digital do computador ou cole o link da imagem."
                      value={cmdForm.artPreviewUrl}
                      onChange={(nextVal) => setCmdForm({ ...cmdForm, artPreviewUrl: nextVal })}
                      variant="artwork"
                      companyName={company?.tradeName || 'Pedido'}
                      compact
                    />
                  </div>
                )}

                {cmdTab === 'commission' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Vendedor Responsável
                        </label>
                        <select
                          value={cmdForm.sellerId}
                          onChange={(e) => {
                            const sel = sellers.find((s) => String(s.id) === e.target.value);
                            setCmdForm({
                              ...cmdForm,
                              sellerId: e.target.value,
                              commissionRate: sel ? Number(sel.defaultCommissionRate || 0) : 0,
                            });
                          }}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="">Venda Direta (sem vendedor)</option>
                          {sellers.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                              {s.name} ({Number(s.defaultCommissionRate || 0).toFixed(1)}%)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Percentual de Comissão (%)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={100}
                          value={cmdForm.commissionRate}
                          onChange={(e) =>
                            setCmdForm({ ...cmdForm, commissionRate: Number(e.target.value) })
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Situação da Comissão
                        </label>
                        <select
                          value={cmdForm.commissionStatus}
                          onChange={(e) => setCmdForm({ ...cmdForm, commissionStatus: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="pending">Pendente</option>
                          <option value="approved">Aprovada (pronta p/ pagamento)</option>
                          <option value="paid">Paga</option>
                          <option value="cancelled">Cancelada</option>
                        </select>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono-num">
                      <div>
                        <p className="text-[11px] text-slate-500">Base Comissionável</p>
                        <p className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {formatCurrency(
                            Number(activeOrder.commissionBaseAmount || Math.max(0, activeOrder.subtotal - activeOrder.discount)),
                            currency,
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Valor Calculado da Comissão</p>
                        <p className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                          {formatCurrency(
                            (Number(activeOrder.commissionBaseAmount || Math.max(0, activeOrder.subtotal - activeOrder.discount)) *
                              Number(cmdForm.commissionRate || 0)) /
                              100,
                            currency,
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Pago em</p>
                        <p className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {activeOrder.commissionPaidAt ? formatDate(activeOrder.commissionPaidAt) : 'Em aberto'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {cmdTab === 'fiscal' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Número da NF-e / NFS-e
                        </label>
                        <input
                          value={cmdForm.invoiceNumber}
                          onChange={(e) => setCmdForm({ ...cmdForm, invoiceNumber: e.target.value })}
                          placeholder="Ex.: 000452"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Forma de Pagamento
                        </label>
                        <select
                          value={cmdForm.paymentMethod}
                          onChange={(e) => setCmdForm({ ...cmdForm, paymentMethod: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        >
                          {PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Chave de Acesso NF-e (44 dígitos)
                        </label>
                        <input
                          value={cmdForm.invoiceKey}
                          onChange={(e) => setCmdForm({ ...cmdForm, invoiceKey: e.target.value })}
                          placeholder="0000 0000 0000 0000 0000 0000 0000 0000 0000 0000 0000"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Condições de Pagamento
                        </label>
                        <input
                          value={cmdForm.paymentConditions}
                          onChange={(e) => setCmdForm({ ...cmdForm, paymentConditions: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Taxa de Marketplace / Gateway ({currency})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={cmdForm.marketplaceFee}
                          onChange={(e) =>
                            setCmdForm({ ...cmdForm, marketplaceFee: Number(e.target.value) })
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    {activeOrder.paymentStatus !== 'confirmed' && activeOrder.status !== 'Cancelado' && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-4">
                        <p className="text-xs text-amber-900 dark:text-amber-200">
                          Este pedido ainda aguarda confirmação de pagamento.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleConfirmPayment(activeOrder)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirmar Pagamento Agora
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {cmdTab === 'timeline' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Observações do Pedido (visível ao cliente)
                        </label>
                        <textarea
                          rows={3}
                          value={cmdForm.notes}
                          onChange={(e) => setCmdForm({ ...cmdForm, notes: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Notas Internas (uso exclusivo da equipe)
                        </label>
                        <textarea
                          rows={3}
                          value={cmdForm.internalNotes}
                          onChange={(e) => setCmdForm({ ...cmdForm, internalNotes: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        Histórico de Movimentações
                      </p>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                        {timeline.length === 0 ? (
                          <p className="p-4 text-slate-500">Sem eventos registrados.</p>
                        ) : (
                          timeline
                            .slice()
                            .reverse()
                            .map((ev, idx) => (
                              <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-2">
                                <div>
                                  <span className="font-semibold text-slate-900 dark:text-white">
                                    {ev.status || 'Atualização'}
                                  </span>
                                  {ev.note && (
                                    <span className="text-slate-500 dark:text-slate-400 ml-2">
                                      — {ev.note}
                                    </span>
                                  )}
                                </div>
                                <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                                  {ev.date ? formatDate(ev.date) : ''}
                                </span>
                              </div>
                            ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Sticky Footer with Document Actions + Save */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void generateOrderPdf(company, activeOrder)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Pedido PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void generateShippingLabelPdf(company, activeOrder)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Etiqueta
                  </button>
                  <button
                    type="button"
                    onClick={() => void generateSalesReceiptPdf(company, activeOrder)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <ReceiptText className="w-3.5 h-3.5" />
                    Recibo
                  </button>
                  <a
                    href={buildOrderWhatsAppUrl(activeOrder)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveOrder(null)}
                    className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Fechar
                  </button>
                  <button
                    type="submit"
                    disabled={cmdSaving}
                    className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                  >
                    {cmdSaving ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Cancel Order Modal */}
      {cancelModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setCancelModalOrder(null)}
        >
          <form
            onSubmit={handleConfirmCancel}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Cancelar Pedido {cancelModalOrder.orderNumber}?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              O status será alterado para Cancelado e a comissão vinculada será automaticamente cancelada.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Motivo do cancelamento
              </label>
              <input
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ex.: Desistência do cliente, pagamento expirado..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelModalOrder(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Confirmar Cancelamento
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PIX Charge Modal */}
      {pixOrder && (
        <PixPaymentModal
          company={company}
          amount={pixOrder.total}
          referenceCode={pixOrder.orderNumber}
          description={`Pedido ${pixOrder.orderNumber} ${pixOrder.customerName}`}
          title={`Cobrança PIX — Pedido ${pixOrder.orderNumber}`}
          subtitle={`Cliente: ${pixOrder.customerName} · QR Code gerado com a chave PIX da empresa`}
          onClose={() => setPixOrder(null)}
        />
      )}
    </div>
  );
};
