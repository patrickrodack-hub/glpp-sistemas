import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  FileDown,
  FileSpreadsheet,
  History,
  MessageCircle,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatDate, parseJsonSafe } from '../../lib/format.ts';
import { exportToExcel, generatePurchaseOrderPdf } from '../../lib/pdfExport.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import { TableActionMenu, type TableActionItem } from './TableActionMenu.tsx';
import type {
  BankAccount,
  Company,
  Product,
  PurchaseOrder,
  PurchaseOrderItem,
  RawMaterial,
  Supplier,
  SupplierItemHistory,
} from '../../types.ts';

const PO_STATUS_CONFIG: Record<string, { label: string; tone: string }> = {
  requisition: {
    label: 'Requisição',
    tone: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
  },
  quoting: {
    label: 'Em Cotação',
    tone: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200/80 dark:border-indigo-800/60',
  },
  approved: {
    label: 'Aprovado',
    tone: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border-sky-200/80 dark:border-sky-800/60',
  },
  ordered: {
    label: 'Pedido Enviado',
    tone: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/60',
  },
  in_transit: {
    label: 'Em Trânsito',
    tone: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/50 border-violet-200/80 dark:border-violet-800/60',
  },
  received: {
    label: 'Entregue',
    tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60',
  },
  cancelled: {
    label: 'Cancelado',
    tone: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/60',
  },
};

const PAYMENT_METHODS = [
  'Boleto Bancário',
  'PIX',
  'Transferência TED/DOC',
  'Cartão Corporativo',
  'Dinheiro',
  'Cheque',
];

const COST_CENTERS = [
  'Produção Gráfica',
  'Estoque & Insumos',
  'Comercial & Vendas',
  'Administrativo',
  'Logística & Embalagens',
  'Manutenção & Equipamentos',
];

interface DraftPoItem {
  localId: string;
  rawMaterialId: number | null;
  productId: number | null;
  sku: string;
  description: string;
  unit: string;
  quantity: number;
  unitCost: number;
  discount: number;
}

interface PoFormState {
  supplierId: string;
  status: string;
  paymentMethod: string;
  paymentTerms: string;
  installments: number;
  firstDueDate: string;
  freightType: 'CIF' | 'FOB' | 'RETIRA';
  freight: number;
  carrier: string;
  discount: number;
  taxAmount: number;
  buyerName: string;
  costCenter: string;
  deliveryAddress: string;
  expectedDate: string;
  invoiceNumber: string;
  bankAccountId: string;
  notes: string;
  generateFinancialNow: boolean;
}

const inputClass =
  'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/30 focus:border-[var(--theme-accent)] transition-colors';

const labelClass =
  'block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1';

function addDaysIso(days: number): string {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

function makeLocalId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const PurchaseOrdersModulePro: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [financeFilter, setFinanceFilter] = useState<'all' | 'generated' | 'pending'>('all');

  // Toast feedback
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Builder modal (Create / Edit / Duplicate)
  const [showBuilder, setShowBuilder] = useState(false);
  const [editingPoId, setEditingPoId] = useState<number | null>(null);
  const [savingPo, setSavingPo] = useState(false);
  const [form, setForm] = useState<PoFormState>(() => ({
    supplierId: '',
    status: 'ordered',
    paymentMethod: 'Boleto Bancário',
    paymentTerms: '30 dias',
    installments: 1,
    firstDueDate: addDaysIso(30),
    freightType: 'CIF',
    freight: 0,
    carrier: '',
    discount: 0,
    taxAmount: 0,
    buyerName: '',
    costCenter: 'Produção Gráfica',
    deliveryAddress: '',
    expectedDate: addDaysIso(5),
    invoiceNumber: '',
    bankAccountId: '',
    notes: '',
    generateFinancialNow: false,
  }));
  const [items, setItems] = useState<DraftPoItem[]>([]);

  // Supplier dynamic history items inside Builder
  const [supplierHistoryItems, setSupplierHistoryItems] = useState<SupplierItemHistory[]>([]);
  const [supplierHistoryLoading, setSupplierHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [quickAddSource, setQuickAddSource] = useState<'raw_material' | 'product' | 'custom'>('raw_material');
  const [quickAddId, setQuickAddId] = useState('');
  const [customItemDesc, setCustomItemDesc] = useState('');
  const [customItemUnit, setCustomItemUnit] = useState('un');
  const [customItemCost, setCustomItemCost] = useState(0);

  // Modals: Detail, Confirm Delivery, Generate Finance, Delete Confirm
  const [detailPo, setDetailPo] = useState<PurchaseOrder | null>(null);
  const [deliverPo, setDeliverPo] = useState<PurchaseOrder | null>(null);
  const [deliverForm, setDeliverForm] = useState({
    deliveredAt: new Date().toISOString().slice(0, 10),
    invoiceNumber: '',
    deliveredBy: '',
    deliveryNotes: '',
    updateStock: true,
    generateFinancial: true,
    installments: 1,
    firstDueDate: addDaysIso(30),
    paymentMethod: 'Boleto Bancário',
    bankAccountId: '',
  });
  const [deliverSubmitting, setDeliverSubmitting] = useState(false);

  const [financePo, setFinancePo] = useState<PurchaseOrder | null>(null);
  const [financeForm, setFinanceForm] = useState({
    paymentMethod: 'Boleto Bancário',
    installments: 1,
    firstDueDate: addDaysIso(30),
    bankAccountId: '',
    invoiceNumber: '',
  });
  const [financeSubmitting, setFinanceSubmitting] = useState(false);

  const [deletePo, setDeletePo] = useState<PurchaseOrder | null>(null);
  const [deleting, setDeleting] = useState(false);

  const defaultCompanyAddress = useMemo(() => {
    return [company?.address, company?.city, company?.state, company?.cep].filter(Boolean).join(', ');
  }, [company]);

  const suppliersById = useMemo(() => {
    const map = new Map<number, Supplier>();
    suppliers.forEach((s) => map.set(s.id, s));
    return map;
  }, [suppliers]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5500);
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const headers = { 'x-tenant-id': String(tenantId) };
      const [poRes, sRes, rmRes, pRes, finRes] = await Promise.all([
        authFetch('/api/purchases', { headers }),
        authFetch('/api/suppliers', { headers }),
        authFetch('/api/raw-materials', { headers }),
        authFetch('/api/products', { headers }),
        authFetch('/api/finance', { headers }).catch(() => null),
      ]);
      if (poRes.ok) setPos((await poRes.json()).purchaseOrders || []);
      if (sRes.ok) setSuppliers((await sRes.json()).suppliers || []);
      if (rmRes.ok) setRawMaterials((await rmRes.json()).rawMaterials || []);
      if (pRes.ok) setProducts((await pRes.json()).products || []);
      if (finRes && finRes.ok) {
        const finJson = await finRes.json();
        setBankAccounts((finJson.bankAccounts || []).filter((b: BankAccount) => b.active));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [tenantId]);

  // Fetch supplier item history whenever supplierId changes in builder
  useEffect(() => {
    if (!showBuilder || !form.supplierId) {
      setSupplierHistoryItems([]);
      return;
    }
    let cancelled = false;
    setSupplierHistoryLoading(true);
    authFetch(`/api/suppliers/${form.supplierId}/items-history`, {
      headers: { 'x-tenant-id': String(tenantId) },
    })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data) => {
        if (!cancelled) setSupplierHistoryItems(data.items || []);
      })
      .catch(() => {
        if (!cancelled) setSupplierHistoryItems([]);
      })
      .finally(() => {
        if (!cancelled) setSupplierHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showBuilder, form.supplierId, tenantId]);

  const handleSelectSupplierInBuilder = (newSupplierId: string) => {
    const sup = suppliers.find((s) => String(s.id) === newSupplierId);
    setHistorySearch('');
    setForm((prev) => ({
      ...prev,
      supplierId: newSupplierId,
      paymentMethod: sup?.defaultPaymentMethod || prev.paymentMethod || 'Boleto Bancário',
      paymentTerms: sup?.paymentTerms || prev.paymentTerms || '30 dias',
      freightType: ((sup?.freightPolicy as 'CIF' | 'FOB' | 'RETIRA') || prev.freightType || 'CIF'),
      expectedDate: sup?.leadTimeDays ? addDaysIso(Number(sup.leadTimeDays)) : prev.expectedDate,
    }));
  };

  const openNewPoModal = () => {
    const defaultBank = bankAccounts.find((b) => b.isDefault) || bankAccounts[0];
    setEditingPoId(null);
    setHistorySearch('');
    setQuickAddId('');
    setCustomItemDesc('');
    setCustomItemCost(0);
    setItems([]);
    setForm({
      supplierId: '',
      status: 'ordered',
      paymentMethod: 'Boleto Bancário',
      paymentTerms: '30 dias',
      installments: 1,
      firstDueDate: addDaysIso(30),
      freightType: 'CIF',
      freight: 0,
      carrier: '',
      discount: 0,
      taxAmount: 0,
      buyerName: '',
      costCenter: 'Produção Gráfica',
      deliveryAddress: defaultCompanyAddress,
      expectedDate: addDaysIso(5),
      invoiceNumber: '',
      bankAccountId: defaultBank ? String(defaultBank.id) : '',
      notes: '',
      generateFinancialNow: false,
    });
    setShowBuilder(true);
  };

  const openEditOrDuplicateModal = (po: PurchaseOrder, mode: 'edit' | 'duplicate') => {
    const parsedItems = parseJsonSafe<PurchaseOrderItem[]>(po.itemsJson, []);
    setEditingPoId(mode === 'edit' ? po.id : null);
    setHistorySearch('');
    setItems(
      parsedItems.map((it) => ({
        localId: makeLocalId(),
        rawMaterialId: it.rawMaterialId ?? null,
        productId: it.productId ?? null,
        sku: it.sku || '',
        description: it.description || 'Item',
        unit: it.unit || 'un',
        quantity: Number(it.quantity || 1),
        unitCost: Number(it.unitCost || 0),
        discount: Number(it.discount || 0),
      })),
    );
    setForm({
      supplierId: po.supplierId ? String(po.supplierId) : '',
      status: mode === 'edit' ? po.status : 'ordered',
      paymentMethod: po.paymentMethod || 'Boleto Bancário',
      paymentTerms: po.paymentTerms || '30 dias',
      installments: Math.max(1, Number(po.installments || 1)),
      firstDueDate: mode === 'edit' && po.firstDueDate ? po.firstDueDate.slice(0, 10) : addDaysIso(30),
      freightType: ((po.freightType as 'CIF' | 'FOB' | 'RETIRA') || 'CIF'),
      freight: Number(po.freight || 0),
      carrier: po.carrier || '',
      discount: Number(po.discount || 0),
      taxAmount: Number(po.taxAmount || 0),
      buyerName: po.buyerName || '',
      costCenter: po.costCenter || 'Produção Gráfica',
      deliveryAddress: po.deliveryAddress || defaultCompanyAddress,
      expectedDate: mode === 'edit' && po.expectedDate ? po.expectedDate.slice(0, 10) : addDaysIso(5),
      invoiceNumber: mode === 'edit' ? po.invoiceNumber || '' : '',
      bankAccountId: po.bankAccountId ? String(po.bankAccountId) : '',
      notes: po.notes || '',
      generateFinancialNow: false,
    });
    setShowBuilder(true);
  };

  const addItemToOrder = (newItem: Omit<DraftPoItem, 'localId'>) => {
    setItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) =>
          (newItem.rawMaterialId && it.rawMaterialId === newItem.rawMaterialId) ||
          (newItem.productId && it.productId === newItem.productId) ||
          (!newItem.rawMaterialId &&
            !newItem.productId &&
            it.description.trim().toLowerCase() === newItem.description.trim().toLowerCase()),
      );
      if (existingIdx >= 0) {
        return prev.map((it, idx) =>
          idx === existingIdx
            ? { ...it, quantity: Number((it.quantity + newItem.quantity).toFixed(2)) }
            : it,
        );
      }
      return [...prev, { ...newItem, localId: makeLocalId() }];
    });
  };

  const handleAddFromSupplierHistory = (hist: SupplierItemHistory) => {
    addItemToOrder({
      rawMaterialId: hist.rawMaterialId,
      productId: hist.productId,
      sku: hist.sku || '',
      description: hist.description,
      unit: hist.unit || 'un',
      quantity: Math.max(1, Number(hist.lastQuantity || 1)),
      unitCost: Number(hist.lastUnitCost || 0),
      discount: 0,
    });
  };

  const handleQuickAddItem = () => {
    if (quickAddSource === 'raw_material') {
      const rm = rawMaterials.find((r) => String(r.id) === quickAddId);
      if (!rm) return;
      addItemToOrder({
        rawMaterialId: rm.id,
        productId: null,
        sku: rm.code,
        description: rm.description,
        unit: rm.unit || 'un',
        quantity: Math.max(1, Math.round(Number(rm.minStock || 10))),
        unitCost: Number(rm.acquisitionCost || rm.avgCost || 0),
        discount: 0,
      });
      setQuickAddId('');
    } else if (quickAddSource === 'product') {
      const prod = products.find((p) => String(p.id) === quickAddId);
      if (!prod) return;
      addItemToOrder({
        rawMaterialId: null,
        productId: prod.id,
        sku: prod.sku || prod.code,
        description: prod.name,
        unit: prod.unit || 'un',
        quantity: 1,
        unitCost: Number(prod.cost || 0),
        discount: 0,
      });
      setQuickAddId('');
    } else {
      if (!customItemDesc.trim()) return;
      addItemToOrder({
        rawMaterialId: null,
        productId: null,
        sku: '',
        description: customItemDesc.trim(),
        unit: customItemUnit || 'un',
        quantity: 1,
        unitCost: Number(customItemCost || 0),
        discount: 0,
      });
      setCustomItemDesc('');
      setCustomItemCost(0);
    }
  };

  const updateDraftItem = (localId: string, patch: Partial<DraftPoItem>) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  };

  const removeDraftItem = (localId: string) => {
    setItems((prev) => prev.filter((it) => it.localId !== localId));
  };

  const builderTotals = useMemo(() => {
    const subtotal = items.reduce((acc, it) => {
      const line = Math.max(0, Number(it.quantity || 0) * Number(it.unitCost || 0) - Number(it.discount || 0));
      return acc + line;
    }, 0);
    const discount = Math.max(0, Number(form.discount || 0));
    const freight = Math.max(0, Number(form.freight || 0));
    const taxAmount = Math.max(0, Number(form.taxAmount || 0));
    const total = Math.max(0, subtotal - discount + freight + taxAmount);
    const installments = Math.max(1, Number(form.installments || 1));
    const installmentValue = total / installments;
    return { subtotal, discount, freight, taxAmount, total, installments, installmentValue };
  }, [items, form.discount, form.freight, form.taxAmount, form.installments]);

  const filteredSupplierHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return supplierHistoryItems;
    return supplierHistoryItems.filter(
      (h) =>
        h.description.toLowerCase().includes(q) ||
        (h.sku || '').toLowerCase().includes(q) ||
        (h.lastPoNumber || '').toLowerCase().includes(q),
    );
  }, [supplierHistoryItems, historySearch]);

  const handleSubmitPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.supplierId) {
      showToast('error', 'Selecione um fornecedor para emitir o pedido de compra.');
      return;
    }
    if (items.length === 0) {
      showToast('error', 'Adicione pelo menos um item ao pedido de compra.');
      return;
    }

    setSavingPo(true);
    try {
      const payload = {
        supplierId: Number(form.supplierId),
        status: form.status,
        paymentMethod: form.paymentMethod,
        paymentTerms: form.paymentTerms,
        installments: Number(form.installments || 1),
        firstDueDate: form.firstDueDate,
        freightType: form.freightType,
        freight: Number(form.freight || 0),
        carrier: form.carrier,
        discount: Number(form.discount || 0),
        taxAmount: Number(form.taxAmount || 0),
        buyerName: form.buyerName,
        costCenter: form.costCenter,
        deliveryAddress: form.deliveryAddress,
        expectedDate: form.expectedDate,
        invoiceNumber: form.invoiceNumber,
        bankAccountId: form.bankAccountId ? Number(form.bankAccountId) : null,
        notes: form.notes,
        generateFinancialNow: !editingPoId && form.generateFinancialNow,
        items: items.map((it) => ({
          rawMaterialId: it.rawMaterialId,
          productId: it.productId,
          sku: it.sku,
          description: it.description,
          unit: it.unit,
          quantity: Number(it.quantity || 1),
          unitCost: Number(it.unitCost || 0),
          discount: Number(it.discount || 0),
          total: Math.max(
            0,
            Number(it.quantity || 1) * Number(it.unitCost || 0) - Number(it.discount || 0),
          ),
        })),
      };

      const url = editingPoId ? `/api/purchases/${editingPoId}` : '/api/purchases';
      const method = editingPoId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok) {
        setShowBuilder(false);
        setEditingPoId(null);
        const finMsg =
          json.financialEntriesCreated > 0
            ? ` e ${json.financialEntriesCreated} lançamento(s) gerado(s) em Contas a Pagar.`
            : '.';
        showToast(
          'success',
          editingPoId
            ? 'Pedido de compra atualizado com sucesso.'
            : `Pedido ${json.purchaseOrder?.poNumber || ''} emitido com sucesso${finMsg}`,
        );
        await loadAll();
      } else {
        showToast('error', json.error || 'Erro ao salvar pedido de compra.');
      }
    } finally {
      setSavingPo(false);
    }
  };

  // Delivery Confirmation flow
  const openDeliveryModal = (po: PurchaseOrder) => {
    const defaultBank = bankAccounts.find((b) => b.isDefault) || bankAccounts[0];
    setDeliverPo(po);
    setDeliverForm({
      deliveredAt: new Date().toISOString().slice(0, 10),
      invoiceNumber: po.invoiceNumber || '',
      deliveredBy: po.buyerName || '',
      deliveryNotes: '',
      updateStock: true,
      generateFinancial: !po.financialGenerated,
      installments: Math.max(1, Number(po.installments || 1)),
      firstDueDate: po.firstDueDate ? po.firstDueDate.slice(0, 10) : addDaysIso(30),
      paymentMethod: po.paymentMethod || 'Boleto Bancário',
      bankAccountId: po.bankAccountId
        ? String(po.bankAccountId)
        : defaultBank
          ? String(defaultBank.id)
          : '',
    });
  };

  const handleConfirmDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliverPo) return;
    setDeliverSubmitting(true);
    try {
      const res = await authFetch(`/api/purchases/${deliverPo.id}/receive`, {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          deliveredAt: deliverForm.deliveredAt,
          invoiceNumber: deliverForm.invoiceNumber,
          deliveredBy: deliverForm.deliveredBy,
          deliveryNotes: deliverForm.deliveryNotes,
          updateStock: deliverForm.updateStock,
          generateFinancial: !deliverPo.financialGenerated && deliverForm.generateFinancial,
          installments: Number(deliverForm.installments || 1),
          firstDueDate: deliverForm.firstDueDate,
          paymentMethod: deliverForm.paymentMethod,
          bankAccountId: deliverForm.bankAccountId ? Number(deliverForm.bankAccountId) : null,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setDeliverPo(null);
        setDetailPo(null);
        showToast('success', json.message || 'Entrega confirmada com sucesso!');
        await loadAll();
      } else {
        showToast('error', json.error || 'Erro ao confirmar entrega.');
      }
    } finally {
      setDeliverSubmitting(false);
    }
  };

  // Standalone Generate Finance flow
  const openFinanceModal = (po: PurchaseOrder) => {
    const defaultBank = bankAccounts.find((b) => b.isDefault) || bankAccounts[0];
    setFinancePo(po);
    setFinanceForm({
      paymentMethod: po.paymentMethod || 'Boleto Bancário',
      installments: Math.max(1, Number(po.installments || 1)),
      firstDueDate: po.firstDueDate ? po.firstDueDate.slice(0, 10) : addDaysIso(30),
      bankAccountId: po.bankAccountId
        ? String(po.bankAccountId)
        : defaultBank
          ? String(defaultBank.id)
          : '',
      invoiceNumber: po.invoiceNumber || '',
    });
  };

  const handleGenerateFinance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!financePo) return;
    setFinanceSubmitting(true);
    try {
      const res = await authFetch(`/api/purchases/${financePo.id}/generate-finance`, {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          paymentMethod: financeForm.paymentMethod,
          installments: Number(financeForm.installments || 1),
          firstDueDate: financeForm.firstDueDate,
          bankAccountId: financeForm.bankAccountId ? Number(financeForm.bankAccountId) : null,
          invoiceNumber: financeForm.invoiceNumber,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setFinancePo(null);
        setDetailPo(null);
        showToast('success', json.message || 'Lançamento financeiro gerado em Contas a Pagar.');
        await loadAll();
      } else {
        showToast('error', json.error || 'Não foi possível gerar o financeiro.');
      }
    } finally {
      setFinanceSubmitting(false);
    }
  };

  const handleCancelPo = async (po: PurchaseOrder) => {
    const res = await authFetch(`/api/purchases/${po.id}`, {
      method: 'PUT',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    if (res.ok) {
      showToast('success', `Pedido ${po.poNumber} marcado como cancelado.`);
      await loadAll();
    } else {
      showToast('error', 'Não foi possível cancelar o pedido.');
    }
  };

  const handleDeletePo = async () => {
    if (!deletePo) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/purchases/${deletePo.id}`, {
        method: 'DELETE',
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        setDeletePo(null);
        showToast('success', `Pedido ${deletePo.poNumber} excluído.`);
        await loadAll();
      } else {
        const json = await res.json();
        showToast('error', json.error || 'Erro ao excluir pedido.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleWhatsAppShare = (po: PurchaseOrder) => {
    const sup = po.supplierId ? suppliersById.get(po.supplierId) : null;
    const phone = po.supplierWhatsapp || sup?.whatsapp || sup?.phone || '';
    const poItems = parseJsonSafe<PurchaseOrderItem[]>(po.itemsJson, []);
    const itemLines = poItems
      .map(
        (it) =>
          `• ${it.quantity} ${it.unit || 'un'} — ${it.description} (${formatCurrency(it.unitCost, company?.currency)}/un)`,
      )
      .join('\n');
    const msg = [
      `Olá ${sup?.commercialContact || po.supplierName}! Segue nosso *Pedido de Compra ${po.poNumber}* (${company?.tradeName || ''}):`,
      '',
      itemLines,
      '',
      `Pagamento: ${po.paymentMethod || 'Boleto'} (${po.installments || 1}x) · ${po.paymentTerms || '30 dias'}`,
      `Frete: ${po.freightType || 'CIF'} · Previsão: ${formatDate(po.expectedDate)}`,
      `*Total: ${formatCurrency(po.total, company?.currency)}*`,
      '',
      'Por favor, confirme o recebimento do pedido e o prazo de envio.',
    ].join('\n');

    const url = buildWhatsAppDirectUrl(phone, msg);
    if (!url) {
      showToast('error', 'Cadastre um número de WhatsApp no fornecedor para enviar o pedido.');
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const filteredPos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pos.filter((po) => {
      if (statusFilter !== 'all' && po.status !== statusFilter) return false;
      if (supplierFilter !== 'all' && String(po.supplierId || '') !== supplierFilter) return false;
      if (financeFilter === 'generated' && !po.financialGenerated) return false;
      if (financeFilter === 'pending' && (po.financialGenerated || po.status === 'cancelled')) return false;
      if (!q) return true;
      return (
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        (po.invoiceNumber || '').toLowerCase().includes(q) ||
        (po.buyerName || '').toLowerCase().includes(q) ||
        (po.itemsJson || '').toLowerCase().includes(q)
      );
    });
  }, [pos, searchQuery, statusFilter, supplierFilter, financeFilter]);

  const kpis = useMemo(() => {
    const valid = pos.filter((p) => p.status !== 'cancelled');
    const totalVolume = valid.reduce((acc, p) => acc + Number(p.total || 0), 0);
    const awaitingDelivery = valid.filter((p) => !p.deliveredConfirmed && p.status !== 'received').length;
    const deliveredCount = valid.filter((p) => p.deliveredConfirmed || p.status === 'received').length;
    const pendingFinance = valid.filter((p) => !p.financialGenerated);
    const pendingFinanceAmount = pendingFinance.reduce((acc, p) => acc + Number(p.total || 0), 0);
    return {
      totalVolume,
      totalCount: valid.length,
      awaitingDelivery,
      deliveredCount,
      pendingFinanceCount: pendingFinance.length,
      pendingFinanceAmount,
    };
  }, [pos]);

  const handleExportExcel = () => {
    exportToExcel(
      'Pedidos-de-Compra-Historico',
      filteredPos.map((po) => ({
        'Nº Pedido': po.poNumber,
        Emissão: formatDate(po.createdAt),
        Fornecedor: po.supplierName,
        Status: PO_STATUS_CONFIG[po.status]?.label || po.status,
        'Entrega Confirmada': po.deliveredConfirmed || po.status === 'received' ? 'Sim' : 'Não',
        'Data Entrega': po.receivedAt ? formatDate(po.receivedAt) : '',
        'NF-e': po.invoiceNumber || '',
        'Forma Pagamento': po.paymentMethod || '',
        Parcelas: po.installments || 1,
        'Condição Pgto': po.paymentTerms || '',
        'Frete Tipo': po.freightType || 'CIF',
        'Valor Frete': Number(po.freight || 0),
        Desconto: Number(po.discount || 0),
        Impostos: Number(po.taxAmount || 0),
        Total: Number(po.total || 0),
        'Lançado no Financeiro': po.financialGenerated ? 'Sim' : 'Pendente',
        Comprador: po.buyerName || '',
        'Centro de Custo': po.costCenter || '',
      })),
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Pedidos de Compra & Suprimentos
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Emita compras com histórico dinâmico por fornecedor, confirme entregas com NF-e e integre direto ao Financeiro.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Exportar Histórico
          </button>
          <button
            type="button"
            onClick={openNewPoModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo Pedido de Compra
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-200 dark:border-rose-800/70 bg-rose-50/90 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total em Compras
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {formatCurrency(kpis.totalVolume, company?.currency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {kpis.totalCount} pedido{kpis.totalCount === 1 ? '' : 's'} ativo{kpis.totalCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Aguardando Entrega
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-amber-600 dark:text-amber-400">
            {kpis.awaitingDelivery}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Pendentes de conferência
          </p>
        </div>
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Entregas Confirmadas
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
            {kpis.deliveredCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Recebidos no estoque
          </p>
        </div>
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Pendentes no Financeiro
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {kpis.pendingFinanceCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
            {formatCurrency(kpis.pendingFinanceAmount, company?.currency)} sem Contas a Pagar
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl erp-glass-card p-3.5 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="relative md:col-span-5">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nº pedido, fornecedor, NF-e ou item..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/30"
          />
        </div>
        <select
          value={supplierFilter}
          onChange={(e) => setSupplierFilter(e.target.value)}
          className="md:col-span-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os fornecedores</option>
          {suppliers.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.tradeName}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os status</option>
          {Object.entries(PO_STATUS_CONFIG).map(([key, cfg]) => (
            <option key={key} value={key}>
              {cfg.label}
            </option>
          ))}
        </select>
        <select
          value={financeFilter}
          onChange={(e) => setFinanceFilter(e.target.value as 'all' | 'generated' | 'pending')}
          className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Financeiro: Todos</option>
          <option value="generated">Financeiro Lançado</option>
          <option value="pending">Pendente Financeiro</option>
        </select>
      </div>

      {/* Purchase Orders History Table */}
      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <th className="py-3 px-4">Nº Compra · Emissão</th>
              <th className="py-3 px-4">Fornecedor · Itens</th>
              <th className="py-3 px-4">Pagamento</th>
              <th className="py-3 px-4">Entrega & NF-e</th>
              <th className="py-3 px-4">Financeiro</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                  Carregando histórico de pedidos de compra...
                </td>
              </tr>
            ) : filteredPos.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                  Nenhum pedido de compra encontrado para os filtros aplicados.
                </td>
              </tr>
            ) : (
              filteredPos.map((po) => {
                const statusInfo = PO_STATUS_CONFIG[po.status] || {
                  label: po.status,
                  tone: 'text-slate-600 bg-slate-100 border-slate-200',
                };
                const parsedItems = parseJsonSafe<PurchaseOrderItem[]>(po.itemsJson, []);
                const isDelivered = Boolean(po.deliveredConfirmed || po.status === 'received');
                const isCancelled = po.status === 'cancelled';
                const supObj = po.supplierId ? suppliersById.get(po.supplierId) : null;

                const menuItems: TableActionItem[] = [
                  {
                    key: 'details',
                    label: 'Ver detalhes & itens',
                    icon: <Eye className="w-3.5 h-3.5" />,
                    onClick: () => setDetailPo(po),
                  },
                ];
                if (!po.financialGenerated && !isCancelled) {
                  menuItems.push({
                    key: 'finance',
                    label: 'Gerar no Módulo Financeiro',
                    icon: <Wallet className="w-3.5 h-3.5" />,
                    onClick: () => openFinanceModal(po),
                  });
                }
                if (!isCancelled) {
                  menuItems.push({
                    key: 'edit',
                    label: 'Editar pedido',
                    icon: <Pencil className="w-3.5 h-3.5" />,
                    onClick: () => openEditOrDuplicateModal(po, 'edit'),
                  });
                }
                menuItems.push(
                  {
                    key: 'duplicate',
                    label: 'Duplicar pedido (Recompra)',
                    icon: <Copy className="w-3.5 h-3.5" />,
                    onClick: () => openEditOrDuplicateModal(po, 'duplicate'),
                  },
                  {
                    key: 'pdf',
                    label: 'Baixar PDF oficial',
                    icon: <FileDown className="w-3.5 h-3.5" />,
                    onClick: () => generatePurchaseOrderPdf(company, po, supObj),
                  },
                  {
                    key: 'whatsapp',
                    label: 'Enviar ao fornecedor (WhatsApp)',
                    icon: <MessageCircle className="w-3.5 h-3.5" />,
                    onClick: () => handleWhatsAppShare(po),
                  },
                );
                if (!isDelivered && !isCancelled) {
                  menuItems.push({
                    key: 'cancel',
                    label: 'Cancelar pedido',
                    icon: <XCircle className="w-3.5 h-3.5" />,
                    tone: 'danger',
                    dividerBefore: true,
                    onClick: () => handleCancelPo(po),
                  });
                }
                menuItems.push({
                  key: 'delete',
                  label: 'Excluir pedido',
                  icon: <Trash2 className="w-3.5 h-3.5" />,
                  tone: 'danger',
                  dividerBefore: isDelivered || isCancelled,
                  onClick: () => setDeletePo(po),
                });

                return (
                  <tr
                    key={po.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4 align-top">
                      <button
                        type="button"
                        onClick={() => setDetailPo(po)}
                        className="font-mono-num font-semibold text-slate-900 dark:text-white hover:text-[var(--theme-accent)] transition-colors cursor-pointer"
                      >
                        {po.poNumber}
                      </button>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                        Emissão {formatDate(po.createdAt)}
                      </p>
                      <span
                        className={`mt-1.5 inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${statusInfo.tone}`}
                      >
                        {statusInfo.label}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <p className="font-medium text-slate-900 dark:text-white">{po.supplierName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1 max-w-xs">
                        {parsedItems.length} {parsedItems.length === 1 ? 'item' : 'itens'}
                        {parsedItems[0]?.description ? ` · ${parsedItems[0].description}` : ''}
                        {parsedItems.length > 1 ? ` (+${parsedItems.length - 1})` : ''}
                      </p>
                      {po.buyerName && (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                          Comprador: {po.buyerName}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-800 dark:text-slate-100">
                        {po.paymentMethod || 'Boleto Bancário'}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {po.installments || 1}x · {po.paymentTerms || '30 dias'}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Frete {po.freightType || 'CIF'}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs">
                      {isDelivered ? (
                        <div>
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                            <PackageCheck className="w-3.5 h-3.5" />
                            Entregue {formatDate(po.receivedAt)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                            {po.invoiceNumber ? `NF-e ${po.invoiceNumber}` : 'Sem NF-e informada'}
                          </p>
                        </div>
                      ) : isCancelled ? (
                        <span className="text-slate-400">Cancelado</span>
                      ) : (
                        <div>
                          <p className="font-medium text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
                            <Truck className="w-3.5 h-3.5" />
                            Prev. {formatDate(po.expectedDate)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Aguardando entrega
                          </p>
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs">
                      {po.financialGenerated ? (
                        <div>
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                            Lançado ({po.linkedFinancialCount || po.installments || 1}x)
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {Number(po.linkedFinancialPaidCount || 0) > 0
                              ? `${po.linkedFinancialPaidCount} paga(s)`
                              : 'Em Contas a Pagar'}
                          </p>
                        </div>
                      ) : isCancelled ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openFinanceModal(po)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--theme-accent)] hover:underline cursor-pointer"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          Gerar Financeiro
                        </button>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-right font-mono-num">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {formatCurrency(po.total, company?.currency)}
                      </p>
                      {Number(po.freight || 0) > 0 && (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                          Frete {formatCurrency(po.freight, company?.currency)}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!isDelivered && !isCancelled ? (
                          <button
                            type="button"
                            onClick={() => openDeliveryModal(po)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirmar Entrega
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDetailPo(po)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Detalhes
                          </button>
                        )}
                        <TableActionMenu
                          ariaLabel={`Ações do pedido ${po.poNumber}`}
                          items={menuItems}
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
      {/* PURCHASE ORDER BUILDER MODAL (CREATE / EDIT / DUPLICATE)          */}
      {/* ================================================================= */}
      {showBuilder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4">
          <div className="w-full max-w-6xl max-h-[94vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {editingPoId ? 'Editar Pedido de Compra' : 'Novo Pedido de Compra'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Selecione o fornecedor para carregar os itens já comprados dele e monte o pedido com precisão comercial.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitPo} className="p-6 space-y-6">
              {/* Block 1: Supplier & Order Header */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                <div className="md:col-span-2">
                  <label className={labelClass}>Fornecedor *</label>
                  <select
                    required
                    value={form.supplierId}
                    onChange={(e) => handleSelectSupplierInBuilder(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Selecione o fornecedor...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.tradeName}
                        {s.cnpj ? ` · ${s.cnpj}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Status do Pedido</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className={inputClass}
                  >
                    <option value="requisition">Requisição Interna</option>
                    <option value="quoting">Em Cotação</option>
                    <option value="approved">Aprovado</option>
                    <option value="ordered">Pedido Enviado</option>
                    <option value="in_transit">Em Trânsito</option>
                    {editingPoId && <option value="received">Entregue</option>}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Previsão de Entrega</label>
                  <input
                    type="date"
                    value={form.expectedDate}
                    onChange={(e) => setForm({ ...form, expectedDate: e.target.value })}
                    className={`${inputClass} font-mono-num`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Comprador Responsável</label>
                  <input
                    value={form.buyerName}
                    onChange={(e) => setForm({ ...form, buyerName: e.target.value })}
                    placeholder="Nome do comprador"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Centro de Custo</label>
                  <select
                    value={form.costCenter}
                    onChange={(e) => setForm({ ...form, costCenter: e.target.value })}
                    className={inputClass}
                  >
                    {COST_CENTERS.map((cc) => (
                      <option key={cc} value={cc}>
                        {cc}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Nº Nota Fiscal (Opcional)</label>
                  <input
                    value={form.invoiceNumber}
                    onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                    placeholder="Ex.: NF-e 004512"
                    className={`${inputClass} font-mono-num`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Local de Entrega</label>
                  <input
                    value={form.deliveryAddress}
                    onChange={(e) => setForm({ ...form, deliveryAddress: e.target.value })}
                    placeholder="Endereço de recebimento"
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Block 2: Dynamic Supplier Previously Purchased Items Panel */}
              {form.supplierId && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                        <History className="w-4 h-4 text-[var(--theme-accent)]" />
                        Itens Já Comprados deste Fornecedor ({supplierHistoryItems.length})
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Clique em "+ Adicionar" para inserir rapidamente com o último custo negociado e quantidade sugerida.
                      </p>
                    </div>
                    {supplierHistoryItems.length > 3 && (
                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={historySearch}
                          onChange={(e) => setHistorySearch(e.target.value)}
                          placeholder="Filtrar itens do fornecedor..."
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                        />
                      </div>
                    )}
                  </div>

                  {supplierHistoryLoading ? (
                    <p className="text-xs text-slate-500 py-2">
                      Buscando histórico de itens do fornecedor...
                    </p>
                  ) : filteredSupplierHistory.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      Nenhum item encontrado no histórico deste fornecedor ainda. Adicione abaixo pela lista de matérias-primas, produtos ou item avulso.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
                      {filteredSupplierHistory.map((h) => (
                        <div
                          key={h.key}
                          className="flex items-start justify-between gap-2 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-900 p-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                              {h.description}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                              Últ.:{' '}
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {formatCurrency(h.lastUnitCost, company?.currency)}
                              </span>
                              /{h.unit}
                              {h.timesPurchased > 0 ? ` · ${h.timesPurchased}x` : ' · Catálogo'}
                            </p>
                            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                              {h.lastPoNumber ? `${h.lastPoNumber} (${formatDate(h.lastPurchaseDate)})` : 'Sem pedido anterior'}
                              {h.currentStock !== null ? ` · Est.: ${h.currentStock}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddFromSupplierHistory(h)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            Adicionar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Block 3: Quick Add Item Bar + Multi-Item Order Table */}
              <div className="space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-end gap-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-3.5 bg-white dark:bg-slate-900/70">
                  <div className="lg:w-44">
                    <label className={labelClass}>Inserir Item via</label>
                    <select
                      value={quickAddSource}
                      onChange={(e) => {
                        setQuickAddSource(e.target.value as 'raw_material' | 'product' | 'custom');
                        setQuickAddId('');
                      }}
                      className={inputClass}
                    >
                      <option value="raw_material">Matéria-Prima</option>
                      <option value="product">Produto do Catálogo</option>
                      <option value="custom">Item Avulso / Serviço</option>
                    </select>
                  </div>

                  {quickAddSource === 'raw_material' && (
                    <div className="flex-1">
                      <label className={labelClass}>Selecionar Matéria-Prima</label>
                      <select
                        value={quickAddId}
                        onChange={(e) => setQuickAddId(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">Escolha uma matéria-prima...</option>
                        {rawMaterials.map((r) => (
                          <option key={r.id} value={String(r.id)}>
                            {r.code} — {r.description} (Saldo: {r.quantity} {r.unit} · Custo:{' '}
                            {formatCurrency(r.acquisitionCost || r.avgCost, company?.currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {quickAddSource === 'product' && (
                    <div className="flex-1">
                      <label className={labelClass}>Selecionar Produto de Revenda</label>
                      <select
                        value={quickAddId}
                        onChange={(e) => setQuickAddId(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">Escolha um produto...</option>
                        {products.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.sku || p.code} — {p.name} (Estoque: {p.stockQty} · Custo:{' '}
                            {formatCurrency(p.cost, company?.currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {quickAddSource === 'custom' && (
                    <>
                      <div className="flex-1">
                        <label className={labelClass}>Descrição do Item Avulso</label>
                        <input
                          value={customItemDesc}
                          onChange={(e) => setCustomItemDesc(e.target.value)}
                          placeholder="Ex.: Bobina de Lona 440g 1,60m"
                          className={inputClass}
                        />
                      </div>
                      <div className="w-24">
                        <label className={labelClass}>Unidade</label>
                        <input
                          value={customItemUnit}
                          onChange={(e) => setCustomItemUnit(e.target.value)}
                          placeholder="un, kg, m²"
                          className={inputClass}
                        />
                      </div>
                      <div className="w-32">
                        <label className={labelClass}>Custo Unit. (R$)</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={customItemCost}
                          onChange={(e) => setCustomItemCost(Number(e.target.value))}
                          className={`${inputClass} font-mono-num`}
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleQuickAddItem}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white px-4 py-2 text-xs font-semibold h-[38px] transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Incluir Item
                  </button>
                </div>

                {/* Multi-Item Table with Explicit Labels */}
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/60 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3">Item / Descrição</th>
                        <th className="py-2.5 px-2 w-20">Un.</th>
                        <th className="py-2.5 px-2 w-24 text-right">Quantidade</th>
                        <th className="py-2.5 px-2 w-32 text-right">Custo Unit. (R$)</th>
                        <th className="py-2.5 px-2 w-28 text-right">Desconto (R$)</th>
                        <th className="py-2.5 px-3 w-32 text-right">Subtotal</th>
                        <th className="py-2.5 px-2 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800 text-xs">
                      {items.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            <ShoppingCart className="w-5 h-5 mx-auto mb-1.5 opacity-40" />
                            Nenhum item adicionado ao pedido. Use o histórico do fornecedor acima ou inclua um item.
                          </td>
                        </tr>
                      ) : (
                        items.map((it) => {
                          const lineTotal = Math.max(
                            0,
                            Number(it.quantity || 0) * Number(it.unitCost || 0) - Number(it.discount || 0),
                          );
                          return (
                            <tr key={it.localId}>
                              <td className="py-2 px-3">
                                <input
                                  value={it.description}
                                  onChange={(e) =>
                                    updateDraftItem(it.localId, { description: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-white"
                                />
                                {it.sku && (
                                  <span className="text-[10px] font-mono-num text-slate-400 mt-0.5 block">
                                    SKU: {it.sku}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  value={it.unit}
                                  onChange={(e) =>
                                    updateDraftItem(it.localId, { unit: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-center text-slate-700 dark:text-slate-200"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={0.01}
                                  step="0.01"
                                  value={it.quantity}
                                  onChange={(e) =>
                                    updateDraftItem(it.localId, {
                                      quantity: Math.max(0.01, Number(e.target.value)),
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-right font-mono-num text-slate-900 dark:text-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={it.unitCost}
                                  onChange={(e) =>
                                    updateDraftItem(it.localId, {
                                      unitCost: Math.max(0, Number(e.target.value)),
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-right font-mono-num text-slate-900 dark:text-white"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={it.discount}
                                  onChange={(e) =>
                                    updateDraftItem(it.localId, {
                                      discount: Math.max(0, Number(e.target.value)),
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-right font-mono-num text-slate-700 dark:text-slate-200"
                                />
                              </td>
                              <td className="py-2 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                                {formatCurrency(lineTotal, company?.currency)}
                              </td>
                              <td className="py-2 px-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeDraftItem(it.localId)}
                                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Remover item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Block 4: Payment, Logistics & Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
                <div className="lg:col-span-8 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className={labelClass}>Forma de Pagamento</label>
                      <select
                        value={form.paymentMethod}
                        onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                        className={inputClass}
                      >
                        {PAYMENT_METHODS.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Condição de Pagamento</label>
                      <input
                        value={form.paymentTerms}
                        onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                        placeholder="Ex.: 30 dias, 30/60/90"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Parcelas</label>
                      <select
                        value={form.installments}
                        onChange={(e) => setForm({ ...form, installments: Number(e.target.value) })}
                        className={`${inputClass} font-mono-num`}
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                          <option key={n} value={n}>
                            {n}x {n === 1 ? '(À vista / Parcela única)' : 'parcelas mensais'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>1º Vencimento (Financeiro)</label>
                      <input
                        type="date"
                        value={form.firstDueDate}
                        onChange={(e) => setForm({ ...form, firstDueDate: e.target.value })}
                        className={`${inputClass} font-mono-num`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Tipo de Frete</label>
                      <select
                        value={form.freightType}
                        onChange={(e) =>
                          setForm({ ...form, freightType: e.target.value as PoFormState['freightType'] })
                        }
                        className={inputClass}
                      >
                        <option value="CIF">CIF (Fornecedor paga)</option>
                        <option value="FOB">FOB (Empresa paga)</option>
                        <option value="RETIRA">RETIRA (No local)</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Valor do Frete (R$)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.freight}
                        onChange={(e) => setForm({ ...form, freight: Number(e.target.value) })}
                        className={`${inputClass} font-mono-num`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Transportadora</label>
                      <input
                        value={form.carrier}
                        onChange={(e) => setForm({ ...form, carrier: e.target.value })}
                        placeholder="Nome da transportadora"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Desconto Global (R$)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.discount}
                        onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })}
                        className={`${inputClass} font-mono-num`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Impostos / Outros (R$)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={form.taxAmount}
                        onChange={(e) => setForm({ ...form, taxAmount: Number(e.target.value) })}
                        className={`${inputClass} font-mono-num`}
                      />
                    </div>
                    {bankAccounts.length > 0 && (
                      <div className="sm:col-span-3">
                        <label className={labelClass}>Conta Bancária / Caixa (Módulo Financeiro)</label>
                        <select
                          value={form.bankAccountId}
                          onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}
                          className={inputClass}
                        >
                          <option value="">Conta padrão do financeiro</option>
                          {bankAccounts.map((acc) => (
                            <option key={acc.id} value={String(acc.id)}>
                              {acc.name} {acc.bankName ? `— ${acc.bankName}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="sm:col-span-3">
                      <label className={labelClass}>Observações Comerciais / Instruções de Entrega</label>
                      <textarea
                        rows={2}
                        value={form.notes}
                        onChange={(e) => setForm({ ...form, notes: e.target.value })}
                        placeholder="Condições especiais, horário de recebimento, exigência de laudo ou NF-e..."
                        className={inputClass}
                      />
                    </div>
                  </div>

                  {!editingPoId && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.generateFinancialNow}
                        onChange={(e) =>
                          setForm({ ...form, generateFinancialNow: e.target.checked })
                        }
                        className="mt-0.5 rounded border-slate-300 text-[var(--theme-accent)] focus:ring-[var(--theme-accent)]"
                      />
                      <span className="text-xs text-slate-700 dark:text-slate-200">
                        <strong className="font-semibold block">
                          Gerar Contas a Pagar no Módulo Financeiro ao emitir este pedido
                        </strong>
                        <span className="text-slate-500 dark:text-slate-400">
                          Lança {builderTotals.installments}x de{' '}
                          <span className="font-mono-num font-semibold">
                            {formatCurrency(builderTotals.installmentValue, company?.currency)}
                          </span>{' '}
                          a partir de {formatDate(form.firstDueDate)}. (Você também pode gerar depois ou na confirmação da entrega.)
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                {/* Financial Totals Summary Box */}
                <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 flex flex-col justify-between space-y-4">
                  <div className="space-y-2.5 text-xs">
                    <p className="font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Resumo Financeiro
                    </p>
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Subtotal ({items.length} {items.length === 1 ? 'item' : 'itens'})</span>
                      <span className="font-mono-num font-medium">
                        {formatCurrency(builderTotals.subtotal, company?.currency)}
                      </span>
                    </div>
                    {builderTotals.discount > 0 && (
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                        <span>Desconto global</span>
                        <span className="font-mono-num">
                          - {formatCurrency(builderTotals.discount, company?.currency)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>Frete ({form.freightType})</span>
                      <span className="font-mono-num">
                        {formatCurrency(builderTotals.freight, company?.currency)}
                      </span>
                    </div>
                    {builderTotals.taxAmount > 0 && (
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>Impostos / Encargos</span>
                        <span className="font-mono-num">
                          {formatCurrency(builderTotals.taxAmount, company?.currency)}
                        </span>
                      </div>
                    )}
                    <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5 flex items-baseline justify-between">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        Total do Pedido
                      </span>
                      <span className="text-xl font-bold font-mono-num text-[var(--theme-accent)]">
                        {formatCurrency(builderTotals.total, company?.currency)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num text-right">
                      {builderTotals.installments}x de{' '}
                      {formatCurrency(builderTotals.installmentValue, company?.currency)} ({form.paymentMethod})
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 pt-2">
                    <button
                      type="submit"
                      disabled={savingPo}
                      className="w-full rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-60 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                    >
                      {savingPo
                        ? 'Salvando pedido...'
                        : editingPoId
                          ? 'Salvar Alterações do Pedido'
                          : 'Emitir Pedido de Compra'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBuilder(false)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* CONFIRM DELIVERY MODAL                                            */}
      {/* ================================================================= */}
      {deliverPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Confirmar Entrega — {deliverPo.poNumber}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Fornecedor: {deliverPo.supplierName} · Total:{' '}
                  <span className="font-mono-num font-semibold">
                    {formatCurrency(deliverPo.total, company?.currency)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeliverPo(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDelivery} className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className={labelClass}>Data da Entrega *</label>
                  <input
                    type="date"
                    required
                    value={deliverForm.deliveredAt}
                    onChange={(e) => setDeliverForm({ ...deliverForm, deliveredAt: e.target.value })}
                    className={`${inputClass} font-mono-num`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Nº Nota Fiscal (NF-e)</label>
                  <input
                    value={deliverForm.invoiceNumber}
                    onChange={(e) =>
                      setDeliverForm({ ...deliverForm, invoiceNumber: e.target.value })
                    }
                    placeholder="Ex.: 001482"
                    className={`${inputClass} font-mono-num`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Recebido / Conferido por</label>
                  <input
                    value={deliverForm.deliveredBy}
                    onChange={(e) =>
                      setDeliverForm({ ...deliverForm, deliveredBy: e.target.value })
                    }
                    placeholder="Nome do responsável"
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className={labelClass}>Observações de Conferência / Divergências</label>
                  <textarea
                    rows={2}
                    value={deliverForm.deliveryNotes}
                    onChange={(e) =>
                      setDeliverForm({ ...deliverForm, deliveryNotes: e.target.value })
                    }
                    placeholder="Mercadoria conferida integralmente, lote válido..."
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Items preview */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Itens a Receber
                </p>
                {parseJsonSafe<PurchaseOrderItem[]>(deliverPo.itemsJson, []).map((it, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200"
                  >
                    <span>
                      {it.description} <span className="text-slate-400">({it.quantity} {it.unit || 'un'})</span>
                    </span>
                    <span className="font-mono-num font-medium">
                      {formatCurrency(it.total, company?.currency)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Stock Toggle */}
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deliverForm.updateStock}
                  onChange={(e) =>
                    setDeliverForm({ ...deliverForm, updateStock: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span className="text-xs text-slate-700 dark:text-slate-200">
                  <strong className="font-semibold block">
                    Dar entrada automática no Estoque e recalcular custo médio ponderado
                  </strong>
                  <span className="text-slate-500 dark:text-slate-400">
                    Atualiza saldos de matérias-primas e produtos vinculados e registra a movimentação de entrada.
                  </span>
                </span>
              </label>

              {/* Financial Generation inside Delivery Confirmation */}
              {deliverPo.financialGenerated ? (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
                  O financeiro deste pedido já foi gerado no Módulo Financeiro (evitando lançamentos duplicados).
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deliverForm.generateFinancial}
                      onChange={(e) =>
                        setDeliverForm({ ...deliverForm, generateFinancial: e.target.checked })
                      }
                      className="mt-0.5 rounded border-slate-300 text-[var(--theme-accent)] focus:ring-[var(--theme-accent)]"
                    />
                    <span className="text-xs text-slate-700 dark:text-slate-200">
                      <strong className="font-semibold block">
                        Gerar Contas a Pagar automaticamente no Módulo Financeiro
                      </strong>
                      <span className="text-slate-500 dark:text-slate-400">
                        Cria os lançamentos de pagamento vinculados a este pedido de compra.
                      </span>
                    </span>
                  </label>

                  {deliverForm.generateFinancial && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      <div>
                        <label className={labelClass}>Forma de Pagamento</label>
                        <select
                          value={deliverForm.paymentMethod}
                          onChange={(e) =>
                            setDeliverForm({ ...deliverForm, paymentMethod: e.target.value })
                          }
                          className={inputClass}
                        >
                          {PAYMENT_METHODS.map((pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelClass}>Parcelas</label>
                        <select
                          value={deliverForm.installments}
                          onChange={(e) =>
                            setDeliverForm({ ...deliverForm, installments: Number(e.target.value) })
                          }
                          className={`${inputClass} font-mono-num`}
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                            <option key={n} value={n}>
                              {n}x ({formatCurrency(deliverPo.total / n, company?.currency)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelClass}>1º Vencimento</label>
                        <input
                          type="date"
                          value={deliverForm.firstDueDate}
                          onChange={(e) =>
                            setDeliverForm({ ...deliverForm, firstDueDate: e.target.value })
                          }
                          className={`${inputClass} font-mono-num`}
                        />
                      </div>
                      {bankAccounts.length > 0 && (
                        <div className="sm:col-span-3">
                          <label className={labelClass}>Conta Bancária</label>
                          <select
                            value={deliverForm.bankAccountId}
                            onChange={(e) =>
                              setDeliverForm({ ...deliverForm, bankAccountId: e.target.value })
                            }
                            className={inputClass}
                          >
                            <option value="">Conta padrão do financeiro</option>
                            {bankAccounts.map((acc) => (
                              <option key={acc.id} value={String(acc.id)}>
                                {acc.name} {acc.bankName ? `— ${acc.bankName}` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setDeliverPo(null)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={deliverSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {deliverSubmitting ? 'Confirmando...' : 'Confirmar Entrega Agora'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STANDALONE GENERATE FINANCE MODAL                                 */}
      {/* ================================================================= */}
      {financePo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Gerar Financeiro — {financePo.poNumber}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {financePo.supplierName} · Valor total:{' '}
                  <span className="font-mono-num font-semibold">
                    {formatCurrency(financePo.total, company?.currency)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFinancePo(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateFinance} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={labelClass}>Forma de Pagamento</label>
                  <select
                    value={financeForm.paymentMethod}
                    onChange={(e) =>
                      setFinanceForm({ ...financeForm, paymentMethod: e.target.value })
                    }
                    className={inputClass}
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Número de Parcelas</label>
                  <select
                    value={financeForm.installments}
                    onChange={(e) =>
                      setFinanceForm({ ...financeForm, installments: Number(e.target.value) })
                    }
                    className={`${inputClass} font-mono-num`}
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                      <option key={n} value={n}>
                        {n}x de {formatCurrency(financePo.total / n, company?.currency)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Data do 1º Vencimento *</label>
                  <input
                    type="date"
                    required
                    value={financeForm.firstDueDate}
                    onChange={(e) =>
                      setFinanceForm({ ...financeForm, firstDueDate: e.target.value })
                    }
                    className={`${inputClass} font-mono-num`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Nº NF-e / Documento</label>
                  <input
                    value={financeForm.invoiceNumber}
                    onChange={(e) =>
                      setFinanceForm({ ...financeForm, invoiceNumber: e.target.value })
                    }
                    placeholder="Opcional"
                    className={`${inputClass} font-mono-num`}
                  />
                </div>
                {bankAccounts.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className={labelClass}>Conta Bancária / Caixa</label>
                    <select
                      value={financeForm.bankAccountId}
                      onChange={(e) =>
                        setFinanceForm({ ...financeForm, bankAccountId: e.target.value })
                      }
                      className={inputClass}
                    >
                      <option value="">Conta padrão do financeiro</option>
                      {bankAccounts.map((acc) => (
                        <option key={acc.id} value={String(acc.id)}>
                          {acc.name} {acc.bankName ? `— ${acc.bankName}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300">
                Será gerado em <strong>Contas a Pagar (Fornecedores & Compras)</strong>:{' '}
                <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                  {financeForm.installments} parcela{financeForm.installments > 1 ? 's' : ''} de{' '}
                  {formatCurrency(financePo.total / Math.max(1, financeForm.installments), company?.currency)}
                </span>{' '}
                iniciando em {formatDate(financeForm.firstDueDate)}.
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFinancePo(null)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={financeSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  {financeSubmitting ? 'Gerando...' : 'Lançar no Financeiro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PURCHASE ORDER DETAIL & HISTORY INSPECTION MODAL                  */}
      {/* ================================================================= */}
      {detailPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white font-mono-num">
                  {detailPo.poNumber} · {detailPo.supplierName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Emitido em {formatDate(detailPo.createdAt)} · Status:{' '}
                  {PO_STATUS_CONFIG[detailPo.status]?.label || detailPo.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailPo(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Info Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    Pagamento & Financeiro
                  </p>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {detailPo.paymentMethod || 'Boleto'} ({detailPo.installments || 1}x)
                  </p>
                  <p className="text-slate-500">Condição: {detailPo.paymentTerms || '30 dias'}</p>
                  <p className="text-slate-500">
                    1º Venc.: {detailPo.firstDueDate ? formatDate(detailPo.firstDueDate) : '—'}
                  </p>
                  <p
                    className={`font-semibold pt-1 ${
                      detailPo.financialGenerated
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {detailPo.financialGenerated
                      ? `Financeiro lançado (${detailPo.linkedFinancialCount || detailPo.installments || 1} parc.)`
                      : 'Pendente de lançamento financeiro'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    Entrega & Logística
                  </p>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {detailPo.deliveredConfirmed || detailPo.status === 'received'
                      ? `Entregue em ${formatDate(detailPo.receivedAt)}`
                      : `Previsão: ${formatDate(detailPo.expectedDate)}`}
                  </p>
                  <p className="text-slate-500">
                    Frete: {detailPo.freightType || 'CIF'}
                    {detailPo.carrier ? ` · ${detailPo.carrier}` : ''}
                  </p>
                  <p className="text-slate-500">NF-e: {detailPo.invoiceNumber || 'Não informada'}</p>
                  {detailPo.deliveredBy && (
                    <p className="text-slate-500">Conferido por: {detailPo.deliveredBy}</p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-1">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    Controle Interno
                  </p>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    Comprador: {detailPo.buyerName || 'Setor de Compras'}
                  </p>
                  <p className="text-slate-500">Centro de Custo: {detailPo.costCenter || '—'}</p>
                  {detailPo.deliveryAddress && (
                    <p className="text-slate-500 line-clamp-2">Entrega: {detailPo.deliveryAddress}</p>
                  )}
                </div>
              </div>

              {/* Items Table */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3">Item / Descrição</th>
                      <th className="py-2.5 px-3 text-center">Un.</th>
                      <th className="py-2.5 px-3 text-right">Qtd</th>
                      <th className="py-2.5 px-3 text-right">Custo Unit.</th>
                      <th className="py-2.5 px-3 text-right">Desconto</th>
                      <th className="py-2.5 px-3 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                    {parseJsonSafe<PurchaseOrderItem[]>(detailPo.itemsJson, []).map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
                          {it.sku ? `[${it.sku}] ` : ''}
                          {it.description}
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-500">{it.unit || 'un'}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num">{it.quantity}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num">
                          {formatCurrency(it.unitCost, company?.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-500">
                          {Number(it.discount || 0) > 0
                            ? `- ${formatCurrency(Number(it.discount), company?.currency)}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                          {formatCurrency(it.total, company?.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Notes & Totals */}
              <div className="flex flex-col sm:flex-row justify-between gap-4 pt-1">
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 max-w-md">
                  {detailPo.notes && (
                    <p>
                      <strong className="text-slate-900 dark:text-white">Observações:</strong>{' '}
                      {detailPo.notes}
                    </p>
                  )}
                  {detailPo.deliveryNotes && (
                    <p>
                      <strong className="text-slate-900 dark:text-white">Conferência da Entrega:</strong>{' '}
                      {detailPo.deliveryNotes}
                    </p>
                  )}
                </div>

                <div className="sm:w-64 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-mono-num">
                      {formatCurrency(detailPo.subtotal, company?.currency)}
                    </span>
                  </div>
                  {Number(detailPo.discount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Desconto</span>
                      <span className="font-mono-num">
                        - {formatCurrency(Number(detailPo.discount), company?.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-500">
                    <span>Frete</span>
                    <span className="font-mono-num">
                      {formatCurrency(detailPo.freight, company?.currency)}
                    </span>
                  </div>
                  {Number(detailPo.taxAmount || 0) > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Impostos</span>
                      <span className="font-mono-num">
                        {formatCurrency(Number(detailPo.taxAmount), company?.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-2 text-sm font-bold text-slate-900 dark:text-white">
                    <span>Total</span>
                    <span className="font-mono-num">
                      {formatCurrency(detailPo.total, company?.currency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-4 border-t border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() =>
                    generatePurchaseOrderPdf(
                      company,
                      detailPo,
                      detailPo.supplierId ? suppliersById.get(detailPo.supplierId) : null,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  PDF Oficial
                </button>
                <button
                  type="button"
                  onClick={() => handleWhatsAppShare(detailPo)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const po = detailPo;
                    setDetailPo(null);
                    openEditOrDuplicateModal(po, 'duplicate');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Duplicar (Recompra)
                </button>
                {!detailPo.financialGenerated && detailPo.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => openFinanceModal(detailPo)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    Gerar Financeiro
                  </button>
                )}
                {!detailPo.deliveredConfirmed &&
                  detailPo.status !== 'received' &&
                  detailPo.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => openDeliveryModal(detailPo)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirmar Entrega
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deletePo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Excluir Pedido de Compra
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Deseja realmente excluir o pedido <span className="font-mono-num font-semibold">{deletePo.poNumber}</span> ({deletePo.supplierName})?
              Esta ação não desfaz movimentações de estoque ou títulos já pagos no financeiro.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletePo(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeletePo}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {deleting ? 'Excluindo...' : 'Excluir Pedido'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
