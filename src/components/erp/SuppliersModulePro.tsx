import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CreditCard,
  FileSpreadsheet,
  History,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import { exportToExcel } from '../../lib/pdfExport.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import { TableActionMenu, type TableActionItem } from './TableActionMenu.tsx';
import type { PurchaseOrder, Supplier, SupplierItemHistory } from '../../types.ts';

const SUPPLIER_CATEGORIES = [
  'Papéis & Substratos',
  'Tintas & Suprimentos',
  'Embalagens & Acabamentos',
  'Brindes & Personalizados',
  'Equipamentos & Manutenção',
  'Logística & Transportes',
  'Serviços Terceirizados',
  'Geral',
];

const PAYMENT_METHODS = [
  'Boleto Bancário',
  'PIX',
  'Transferência TED/DOC',
  'Cartão Corporativo',
  'Dinheiro',
  'Cheque',
];

const STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  active: {
    label: 'Ativo',
    tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60',
  },
  homologation: {
    label: 'Em Homologação',
    tone: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/60',
  },
  inactive: {
    label: 'Inativo',
    tone: 'text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700',
  },
};

const PO_STATUS_LABELS: Record<string, string> = {
  requisition: 'Requisição',
  quoting: 'Em Cotação',
  approved: 'Aprovado',
  ordered: 'Pedido Enviado',
  in_transit: 'Em Trânsito',
  received: 'Entregue',
  cancelled: 'Cancelado',
};

interface SupplierFormState {
  code: string;
  legalName: string;
  tradeName: string;
  cnpj: string;
  stateRegistration: string;
  category: string;
  status: 'active' | 'homologation' | 'inactive';
  rating: number;
  commercialContact: string;
  financialContact: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  cep: string;
  address: string;
  city: string;
  state: string;
  suppliedProductsText: string;
  defaultPaymentMethod: string;
  paymentTerms: string;
  freightPolicy: 'CIF' | 'FOB' | 'RETIRA';
  minOrderValue: number;
  leadTimeDays: number;
  pixKey: string;
  bankInfo: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  code: '',
  legalName: '',
  tradeName: '',
  cnpj: '',
  stateRegistration: '',
  category: 'Papéis & Substratos',
  status: 'active',
  rating: 5,
  commercialContact: '',
  financialContact: '',
  phone: '',
  whatsapp: '',
  email: '',
  website: '',
  cep: '',
  address: '',
  city: '',
  state: '',
  suppliedProductsText: '',
  defaultPaymentMethod: 'Boleto Bancário',
  paymentTerms: '30 dias',
  freightPolicy: 'CIF',
  minOrderValue: 0,
  leadTimeDays: 5,
  pixKey: '',
  bankInfo: '',
  notes: '',
};

const inputClass =
  'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/30 focus:border-[var(--theme-accent)] transition-colors';

const labelClass =
  'block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1';

export const SuppliersModulePro: React.FC<{ tenantId: number }> = ({ tenantId }) => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create / Edit modal state
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);

  // History / Details modal state
  const [inspectSupplier, setInspectSupplier] = useState<Supplier | null>(null);
  const [historyItems, setHistoryItems] = useState<SupplierItemHistory[]>([]);
  const [recentOrders, setRecentOrders] = useState<PurchaseOrder[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Inline Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSuppliers = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/suppliers', {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const data = await res.json();
        setSuppliers(data.suppliers || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
  }, [tenantId]);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowFormModal(true);
  };

  const openEditModal = (s: Supplier) => {
    setEditingId(s.id);
    setForm({
      code: s.code || '',
      legalName: s.legalName || '',
      tradeName: s.tradeName || '',
      cnpj: s.cnpj || '',
      stateRegistration: s.stateRegistration || '',
      category: s.category || 'Geral',
      status: (s.status as 'active' | 'homologation' | 'inactive') || 'active',
      rating: Number(s.rating || 5),
      commercialContact: s.commercialContact || '',
      financialContact: s.financialContact || '',
      phone: s.phone || '',
      whatsapp: s.whatsapp || '',
      email: s.email || '',
      website: s.website || '',
      cep: s.cep || '',
      address: s.address || '',
      city: s.city || '',
      state: s.state || '',
      suppliedProductsText: s.suppliedProductsText || '',
      defaultPaymentMethod: s.defaultPaymentMethod || 'Boleto Bancário',
      paymentTerms: s.paymentTerms || '30 dias',
      freightPolicy: (s.freightPolicy as 'CIF' | 'FOB' | 'RETIRA') || 'CIF',
      minOrderValue: Number(s.minOrderValue || 0),
      leadTimeDays: Number(s.leadTimeDays || 5),
      pixKey: s.pixKey || '',
      bankInfo: s.bankInfo || '',
      notes: s.notes || '',
    });
    setShowFormModal(true);
  };

  const handleCepLookup = async (rawCep: string) => {
    const clean = rawCep.replace(/\D/g, '');
    if (clean.length !== 8) return;
    setCepLoading(true);
    try {
      const resp = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      if (resp.ok) {
        const data = await resp.json();
        if (!data.erro) {
          setForm((prev) => ({
            ...prev,
            address: [data.logradouro, data.bairro].filter(Boolean).join(' - ') || prev.address,
            city: data.localidade || prev.city,
            state: data.uf || prev.state,
          }));
        }
      }
    } catch {
      // Ignore network failure on optional CEP lookup
    } finally {
      setCepLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.legalName.trim() || !form.tradeName.trim()) {
      showToast('error', 'Informe a Razão Social e o Nome Fantasia do fornecedor.');
      return;
    }
    setSaving(true);
    try {
      const url = editingId ? `/api/suppliers/${editingId}` : '/api/suppliers';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          ...form,
          minOrderValue: Number(form.minOrderValue || 0),
          leadTimeDays: Number(form.leadTimeDays || 5),
          rating: Number(form.rating || 5),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setShowFormModal(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
        showToast(
          'success',
          editingId ? 'Cadastro do fornecedor atualizado com sucesso.' : 'Fornecedor cadastrado com sucesso.',
        );
        await loadSuppliers();
      } else {
        showToast('error', json.error || 'Não foi possível salvar o fornecedor.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleInspectHistory = async (supplier: Supplier) => {
    setInspectSupplier(supplier);
    setHistoryItems([]);
    setRecentOrders([]);
    setHistoryLoading(true);
    try {
      const res = await authFetch(`/api/suppliers/${supplier.id}/items-history`, {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const data = await res.json();
        setHistoryItems(data.items || []);
        setRecentOrders(data.recentOrders || []);
      }
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/suppliers/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        setDeleteTarget(null);
        showToast('success', `Fornecedor "${deleteTarget.tradeName}" removido.`);
        await loadSuppliers();
      } else {
        const json = await res.json();
        showToast('error', json.error || 'Erro ao excluir fornecedor.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (categoryFilter !== 'all' && (s.category || 'Geral') !== categoryFilter) return false;
      if (statusFilter !== 'all' && (s.status || 'active') !== statusFilter) return false;
      if (!q) return true;
      return (
        s.tradeName.toLowerCase().includes(q) ||
        s.legalName.toLowerCase().includes(q) ||
        (s.cnpj || '').toLowerCase().includes(q) ||
        (s.code || '').toLowerCase().includes(q) ||
        (s.suppliedProductsText || '').toLowerCase().includes(q) ||
        (s.commercialContact || '').toLowerCase().includes(q) ||
        (s.city || '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, searchQuery, categoryFilter, statusFilter]);

  const kpis = useMemo(() => {
    const activeCount = suppliers.filter((s) => (s.status || 'active') === 'active').length;
    const otherCount = suppliers.length - activeCount;
    const totalBought = suppliers.reduce((acc, s) => acc + Number(s.totalPurchasedAmount || 0), 0);
    const avgLeadTime =
      suppliers.length > 0
        ? Math.round(suppliers.reduce((acc, s) => acc + Number(s.leadTimeDays || 0), 0) / suppliers.length)
        : 0;
    return { activeCount, otherCount, totalBought, avgLeadTime };
  }, [suppliers]);

  const handleExportExcel = () => {
    exportToExcel(
      'Fornecedores-Cadastro',
      filteredSuppliers.map((s) => ({
        Código: s.code,
        'Nome Fantasia': s.tradeName,
        'Razão Social': s.legalName,
        CNPJ: s.cnpj,
        'Inscrição Estadual': s.stateRegistration || '',
        Categoria: s.category || 'Geral',
        Status: STATUS_LABELS[s.status || 'active']?.label || 'Ativo',
        'Avaliação (1-5)': s.rating || 5,
        'Contato Comercial': s.commercialContact,
        'Contato Financeiro': s.financialContact || '',
        WhatsApp: s.whatsapp,
        'E-mail': s.email,
        'Cidade / UF': [s.city, s.state].filter(Boolean).join(' / '),
        'Forma Pgto Padrão': s.defaultPaymentMethod || '',
        'Condição Pgto': s.paymentTerms,
        'Política Frete': s.freightPolicy || 'CIF',
        'Pedido Mínimo': Number(s.minOrderValue || 0),
        'Prazo Entrega (dias)': s.leadTimeDays,
        'Chave PIX': s.pixKey || '',
        'Total Comprado': Number(s.totalPurchasedAmount || 0),
        'Qtd Pedidos': Number(s.totalOrdersCount || 0),
        'Insumos Fornecidos': s.suppliedProductsText,
      })),
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Gestão de Fornecedores
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Cadastro comercial, dados bancários, condições de frete e histórico de itens comprados por parceiro.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo Fornecedor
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

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Fornecedores Ativos
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {kpis.activeCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {suppliers.length} cadastrado{suppliers.length === 1 ? '' : 's'} no total
          </p>
        </div>
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Homologação / Inativos
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {kpis.otherCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Em avaliação ou pausados</p>
        </div>
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Volume Comprado (Histórico)
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {formatCurrency(kpis.totalBought)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Pedidos ativos e entregues</p>
        </div>
        <div className="rounded-2xl erp-glass-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Prazo Médio de Entrega
          </p>
          <p className="mt-1.5 text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {kpis.avgLeadTime} <span className="text-sm font-medium text-slate-500">dias</span>
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Lead time médio da base</p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl erp-glass-card p-3.5 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome fantasia, razão social, CNPJ, cidade ou insumo..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/30"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todas as categorias</option>
          {SUPPLIER_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os status</option>
          <option value="active">Ativo</option>
          <option value="homologation">Em Homologação</option>
          <option value="inactive">Inativo</option>
        </select>
      </div>

      {/* Suppliers Table */}
      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <th className="py-3 px-4">Fornecedor · Categoria</th>
              <th className="py-3 px-4">Contatos & Cidade</th>
              <th className="py-3 px-4">Condições Comerciais</th>
              <th className="py-3 px-4 text-right">Compras · Volume</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-sm">
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                  Carregando fornecedores...
                </td>
              </tr>
            ) : filteredSuppliers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                  Nenhum fornecedor encontrado com os filtros atuais.
                </td>
              </tr>
            ) : (
              filteredSuppliers.map((s) => {
                const statusInfo = STATUS_LABELS[s.status || 'active'] || STATUS_LABELS.active;
                const rating = Math.max(1, Math.min(5, Number(s.rating || 5)));
                const waUrl = s.whatsapp
                  ? buildWhatsAppDirectUrl(
                      s.whatsapp,
                      `Olá ${s.commercialContact || s.tradeName}, tudo bem? Gostaria de solicitar uma cotação comercial.`,
                    )
                  : '';

                const menuItems: TableActionItem[] = [
                  {
                    key: 'edit',
                    label: 'Editar cadastro completo',
                    icon: <Pencil className="w-3.5 h-3.5" />,
                    onClick: () => openEditModal(s),
                  },
                  {
                    key: 'history',
                    label: 'Ver histórico & itens comprados',
                    icon: <History className="w-3.5 h-3.5" />,
                    onClick: () => handleInspectHistory(s),
                  },
                ];
                if (waUrl) {
                  menuItems.push({
                    key: 'whatsapp',
                    label: 'Contatar no WhatsApp',
                    icon: <MessageCircle className="w-3.5 h-3.5" />,
                    onClick: () => {
                      const a = document.createElement('a');
                      a.href = waUrl;
                      a.target = '_blank';
                      a.rel = 'noopener noreferrer';
                      a.click();
                    },
                  });
                }
                menuItems.push({
                  key: 'delete',
                  label: 'Excluir fornecedor',
                  icon: <Trash2 className="w-3.5 h-3.5" />,
                  tone: 'danger',
                  dividerBefore: true,
                  onClick: () => setDeleteTarget(s),
                });

                return (
                  <tr
                    key={s.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4 align-top">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {s.tradeName}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${statusInfo.tone}`}
                        >
                          {statusInfo.label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                        {s.code} · {s.cnpj || 'CNPJ não informado'}
                      </p>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{s.category || 'Geral'}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5 text-amber-500">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`w-3 h-3 ${i < rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'}`}
                            />
                          ))}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-800 dark:text-slate-100">
                        {s.commercialContact || 'Sem contato definido'}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {[s.whatsapp || s.phone, s.email].filter(Boolean).join(' · ') || '—'}
                      </p>
                      {(s.city || s.state) && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {[s.city, s.state].filter(Boolean).join(' / ')}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-800 dark:text-slate-100">
                        {s.defaultPaymentMethod || 'Boleto'} · {s.paymentTerms || '30 dias'}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                        Frete {s.freightPolicy || 'CIF'} · Prazo {s.leadTimeDays || 5}d
                        {Number(s.minOrderValue || 0) > 0
                          ? ` · Mín. ${formatCurrency(Number(s.minOrderValue))}`
                          : ''}
                      </p>
                      {s.suppliedProductsText && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1 max-w-xs">
                          {s.suppliedProductsText}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-right font-mono-num">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {formatCurrency(Number(s.totalPurchasedAmount || 0))}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {Number(s.totalOrdersCount || 0)} pedido
                        {Number(s.totalOrdersCount || 0) === 1 ? '' : 's'}
                      </p>
                      {s.lastPurchaseDate && (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                          Últ. {formatDate(s.lastPurchaseDate)}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleInspectHistory(s)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          Histórico
                        </button>
                        <TableActionMenu
                          ariaLabel={`Ações para fornecedor ${s.tradeName}`}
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

      {/* CREATE / EDIT SUPPLIER MODAL */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {editingId ? 'Editar Cadastro de Fornecedor' : 'Cadastrar Novo Fornecedor'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Preencha os dados fiscais, endereço, condições comerciais e conta/PIX para compras ágeis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-6">
              {/* Section 1: Dados Fiscais & Classificação */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 border-b border-slate-200/70 dark:border-slate-800 pb-2">
                  <Building2 className="w-4 h-4 text-[var(--theme-accent)]" />
                  Identificação Fiscal & Classificação
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div>
                    <label className={labelClass}>Nome Fantasia *</label>
                    <input
                      required
                      value={form.tradeName}
                      onChange={(e) => setForm({ ...form, tradeName: e.target.value })}
                      placeholder="Ex.: Atlântica Papéis Fine Art"
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>Razão Social *</label>
                    <input
                      required
                      value={form.legalName}
                      onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                      placeholder="Ex.: Atlântica Distribuidora de Papéis Ltda"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>CNPJ / CPF</label>
                    <input
                      value={form.cnpj}
                      onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
                      placeholder="00.000.000/0001-00"
                      className={`${inputClass} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Inscrição Estadual (IE)</label>
                    <input
                      value={form.stateRegistration}
                      onChange={(e) => setForm({ ...form, stateRegistration: e.target.value })}
                      placeholder="Isento ou nº IE"
                      className={`${inputClass} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Código Interno</label>
                    <input
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value })}
                      placeholder="Automático se vazio"
                      className={`${inputClass} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Categoria Principal</label>
                    <select
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      className={inputClass}
                    >
                      {SUPPLIER_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Situação Cadastral</label>
                    <select
                      value={form.status}
                      onChange={(e) =>
                        setForm({ ...form, status: e.target.value as SupplierFormState['status'] })
                      }
                      className={inputClass}
                    >
                      <option value="active">Ativo (Homologado)</option>
                      <option value="homologation">Em Homologação</option>
                      <option value="inactive">Inativo / Bloqueado</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Avaliação do Fornecedor</label>
                    <div className="flex items-center gap-1.5 h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/90">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setForm({ ...form, rating: star })}
                          className="p-0.5 cursor-pointer"
                          title={`Nota ${star} de 5`}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              star <= form.rating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      ))}
                      <span className="ml-auto text-xs font-mono-num text-slate-500">
                        {form.rating}/5
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: Contatos & Endereço */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 border-b border-slate-200/70 dark:border-slate-800 pb-2">
                  <MapPin className="w-4 h-4 text-[var(--theme-accent)]" />
                  Contatos & Endereço
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div>
                    <label className={labelClass}>Contato Comercial (Vendedor)</label>
                    <input
                      value={form.commercialContact}
                      onChange={(e) => setForm({ ...form, commercialContact: e.target.value })}
                      placeholder="Nome do representante"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Contato Financeiro / Cobrança</label>
                    <input
                      value={form.financialContact}
                      onChange={(e) => setForm({ ...form, financialContact: e.target.value })}
                      placeholder="Nome ou setor financeiro"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>WhatsApp Comercial</label>
                    <input
                      value={form.whatsapp}
                      onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                      placeholder="(11) 99999-9999"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Telefone Fixo</label>
                    <input
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="(11) 3333-4444"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>E-mail de Pedidos / NF-e</label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="pedidos@fornecedor.com.br"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Website / Catálogo Online</label>
                    <input
                      value={form.website}
                      onChange={(e) => setForm({ ...form, website: e.target.value })}
                      placeholder="https://fornecedor.com.br"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>
                      CEP {cepLoading ? '(Buscando...)' : ''}
                    </label>
                    <input
                      value={form.cep}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm({ ...form, cep: val });
                        if (val.replace(/\D/g, '').length === 8) {
                          handleCepLookup(val);
                        }
                      }}
                      placeholder="00000-000"
                      className={`${inputClass} font-mono-num`}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>Endereço Completo</label>
                    <input
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="Rua, nº, complemento, bairro"
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>Cidade</label>
                    <input
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      placeholder="Ex.: São Paulo"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>UF</label>
                    <input
                      maxLength={2}
                      value={form.state}
                      onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })}
                      placeholder="SP"
                      className={`${inputClass} uppercase`}
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Condições Comerciais & Logística */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 border-b border-slate-200/70 dark:border-slate-800 pb-2">
                  <Truck className="w-4 h-4 text-[var(--theme-accent)]" />
                  Condições Comerciais & Logística (Padrão para Pedidos de Compra)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div>
                    <label className={labelClass}>Forma de Pagamento Padrão</label>
                    <select
                      value={form.defaultPaymentMethod}
                      onChange={(e) => setForm({ ...form, defaultPaymentMethod: e.target.value })}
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
                      placeholder="Ex.: 30 dias, 30/60 dias, À vista"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Política de Frete</label>
                    <select
                      value={form.freightPolicy}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          freightPolicy: e.target.value as SupplierFormState['freightPolicy'],
                        })
                      }
                      className={inputClass}
                    >
                      <option value="CIF">CIF (Frete por conta do Fornecedor)</option>
                      <option value="FOB">FOB (Frete por conta da Empresa)</option>
                      <option value="RETIRA">RETIRA (Retirada no Fornecedor)</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Pedido Mínimo (R$)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.minOrderValue}
                      onChange={(e) => setForm({ ...form, minOrderValue: Number(e.target.value) })}
                      className={`${inputClass} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Prazo Médio de Entrega (Dias)</label>
                    <input
                      type="number"
                      min={0}
                      value={form.leadTimeDays}
                      onChange={(e) => setForm({ ...form, leadTimeDays: Number(e.target.value) })}
                      className={`${inputClass} font-mono-num`}
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className={labelClass}>Principais Insumos / Produtos Fornecidos</label>
                    <input
                      value={form.suppliedProductsText}
                      onChange={(e) => setForm({ ...form, suppliedProductsText: e.target.value })}
                      placeholder="Ex.: Papel Couché 300g, Vinil Adesivo Fosco, Tinta Eco-Solvente CMYK, Embalagens Kraft"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Dados Bancários & Observações */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 border-b border-slate-200/70 dark:border-slate-800 pb-2">
                  <CreditCard className="w-4 h-4 text-[var(--theme-accent)]" />
                  Dados Bancários, PIX & Observações
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className={labelClass}>Chave PIX para Pagamentos</label>
                    <input
                      value={form.pixKey}
                      onChange={(e) => setForm({ ...form, pixKey: e.target.value })}
                      placeholder="CNPJ, e-mail, telefone ou chave aleatória"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Dados Bancários (Banco / Ag / Conta)</label>
                    <input
                      value={form.bankInfo}
                      onChange={(e) => setForm({ ...form, bankInfo: e.target.value })}
                      placeholder="Ex.: Itaú 341 · Ag 1234 · C/C 56789-0"
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>Observações Comerciais / SLA</label>
                    <textarea
                      rows={2}
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Horário de faturamento, política de trocas, descontos por volume..."
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                >
                  {saving
                    ? 'Salvando...'
                    : editingId
                      ? 'Salvar Alterações'
                      : 'Cadastrar Fornecedor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUPPLIER HISTORY & DETAILS MODAL */}
      {inspectSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {inspectSupplier.tradeName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {inspectSupplier.legalName} · CNPJ {inspectSupplier.cnpj || '—'} ·{' '}
                  {inspectSupplier.category || 'Geral'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectSupplier;
                    setInspectSupplier(null);
                    openEditModal(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Editar Cadastro
                </button>
                <button
                  type="button"
                  onClick={() => setInspectSupplier(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Total Comprado
                  </p>
                  <p className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                    {formatCurrency(Number(inspectSupplier.totalPurchasedAmount || 0))}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Pedidos Realizados
                  </p>
                  <p className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                    {Number(inspectSupplier.totalOrdersCount || 0)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Condição · Frete
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                    {inspectSupplier.paymentTerms || '30 dias'} · {inspectSupplier.freightPolicy || 'CIF'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Prazo Entrega
                  </p>
                  <p className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                    {inspectSupplier.leadTimeDays || 5} dias
                  </p>
                </div>
              </div>

              {/* Commercial & Banking Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 bg-slate-50/60 dark:bg-slate-800/30">
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-white">Contatos & Endereço</p>
                  <p>Comercial: {inspectSupplier.commercialContact || '—'}</p>
                  {inspectSupplier.financialContact && (
                    <p>Financeiro: {inspectSupplier.financialContact}</p>
                  )}
                  <p>
                    WhatsApp/Tel: {[inspectSupplier.whatsapp, inspectSupplier.phone].filter(Boolean).join(' · ') || '—'}
                  </p>
                  <p>E-mail: {inspectSupplier.email || '—'}</p>
                  {(inspectSupplier.address || inspectSupplier.city) && (
                    <p>
                      Endereço:{' '}
                      {[inspectSupplier.address, inspectSupplier.city, inspectSupplier.state, inspectSupplier.cep]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-white">Pagamento & Dados Bancários</p>
                  <p>Forma padrão: {inspectSupplier.defaultPaymentMethod || 'Boleto Bancário'}</p>
                  <p>Chave PIX: {inspectSupplier.pixKey || 'Não cadastrada'}</p>
                  <p>Banco: {inspectSupplier.bankInfo || 'Não informado'}</p>
                  {Number(inspectSupplier.minOrderValue || 0) > 0 && (
                    <p>Pedido mínimo: {formatCurrency(Number(inspectSupplier.minOrderValue))}</p>
                  )}
                  {inspectSupplier.notes && <p className="pt-1 text-slate-500">Obs.: {inspectSupplier.notes}</p>}
                </div>
              </div>

              {/* Previously Purchased Items */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  <Package className="w-4 h-4 text-[var(--theme-accent)]" />
                  Itens Já Comprados & Insumos Vinculados ({historyItems.length})
                </div>
                {historyLoading ? (
                  <p className="text-xs text-slate-500 py-4">Consultando histórico de itens...</p>
                ) : historyItems.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center">
                    Ainda não há itens comprados ou insumos vinculados a este fornecedor.
                  </p>
                ) : (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-3">Item / Descrição</th>
                          <th className="py-2.5 px-3 text-right">Últ. Custo</th>
                          <th className="py-2.5 px-3 text-right">Custo Médio</th>
                          <th className="py-2.5 px-3 text-right">Compras</th>
                          <th className="py-2.5 px-3 text-right">Última Compra</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                        {historyItems.map((item) => (
                          <tr key={item.key}>
                            <td className="py-2.5 px-3">
                              <p className="font-medium text-slate-900 dark:text-white">
                                {item.description}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono-num">
                                {item.sku ? `${item.sku} · ` : ''}
                                Un.: {item.unit}
                                {item.currentStock !== null ? ` · Estoque atual: ${item.currentStock}` : ''}
                              </p>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                              {formatCurrency(item.lastUnitCost)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 dark:text-slate-300">
                              {formatCurrency(item.avgUnitCost)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num text-slate-600 dark:text-slate-300">
                              {item.timesPurchased > 0 ? `${item.timesPurchased}x` : 'Vinculado'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num text-slate-500">
                              {item.lastPoNumber ? `${item.lastPoNumber} · ${formatDate(item.lastPurchaseDate)}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent POs */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  <History className="w-4 h-4 text-[var(--theme-accent)]" />
                  Últimos Pedidos de Compra ({recentOrders.length})
                </div>
                {recentOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">Nenhum pedido emitido para este fornecedor ainda.</p>
                ) : (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-2 px-3">Nº Compra</th>
                          <th className="py-2 px-3">Emissão</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">NF-e</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                        {recentOrders.map((po) => (
                          <tr key={po.id}>
                            <td className="py-2 px-3 font-mono-num font-semibold text-slate-900 dark:text-white">
                              {po.poNumber}
                            </td>
                            <td className="py-2 px-3 font-mono-num text-slate-600 dark:text-slate-300">
                              {formatDate(po.createdAt)}
                            </td>
                            <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                              {PO_STATUS_LABELS[po.status] || po.status}
                            </td>
                            <td className="py-2 px-3 font-mono-num text-slate-500">
                              {po.invoiceNumber || '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                              {formatCurrency(po.total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Excluir Fornecedor
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tem certeza que deseja remover <span className="font-semibold">{deleteTarget.tradeName}</span>?
              Os pedidos de compra já emitidos continuarão preservados no histórico.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
