import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  FileSpreadsheet,
  History,
  Loader2,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import { formatCurrency, formatDate, parseJsonSafe } from '../../lib/format.ts';
import { exportToExcel } from '../../lib/pdfExport.ts';
import { TableActionMenu } from './TableActionMenu.tsx';
import type {
  Company,
  Customer,
  FinancialTransaction,
  Order,
  PriceTable,
  Quote,
  Seller,
} from '../../types.ts';

const CUSTOMER_GROUPS = ['Varejo', 'Corporativo', 'Agências', 'Revendedores', 'VIP / Recorrente'];
const ORIGIN_CHANNELS = [
  'Loja Virtual',
  'WhatsApp',
  'Instagram',
  'Indicação',
  'Mercado Livre',
  'Shopee',
  'Amazon',
  'Prospecção Ativa',
  'Balcão / Presencial',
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

const STATUS_LABELS: Record<string, { label: string; dot: string; text: string }> = {
  active: { label: 'Ativo', dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' },
  inactive: { label: 'Inativo', dot: 'bg-slate-400', text: 'text-slate-600 dark:text-slate-400' },
  blocked: { label: 'Bloqueado', dot: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400' },
};

const EMPTY_CUSTOMER_FORM = {
  code: '',
  personType: 'PF' as 'PF' | 'PJ',
  name: '',
  tradeName: '',
  document: '',
  stateRegistration: '',
  municipalRegistration: '',
  birthOrFoundationDate: '',
  contactPerson: '',
  phone: '',
  whatsapp: '',
  email: '',
  billingEmail: '',
  website: '',
  cep: '',
  address: '',
  addressNumber: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: '',
  customerGroup: 'Varejo',
  segment: '',
  originChannel: 'WhatsApp',
  sellerId: '',
  priceTableId: '',
  defaultPaymentMethod: 'PIX',
  paymentTerms: 'À vista / PIX',
  creditLimit: 2000,
  authorizedDiscount: 5,
  status: 'active',
  tagsText: '',
  notes: '',
};

export const CustomersModulePro: React.FC<{
  company: Company | null;
  tenantId: number;
}> = ({ company, tenantId }) => {
  const currency = company?.currency || 'BRL';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [priceTables, setPriceTables] = useState<PriceTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'PF' | 'PJ'>('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [sellerFilter, setSellerFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Create / Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formSection, setFormSection] = useState<'id' | 'address' | 'commercial'>('id');
  const [form, setForm] = useState(EMPTY_CUSTOMER_FORM);
  const [saving, setSaving] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  // 360 Profile Modal
  const [profileModal, setProfileModal] = useState<{
    customer: Customer;
    orders: Order[];
    quotes: Quote[];
    financial: FinancialTransaction[];
  } | null>(null);
  const [profileTab, setProfileTab] = useState<'orders' | 'quotes' | 'finance'>('orders');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cRes, sRes, pRes] = await Promise.all([
        authFetch('/api/customers', { headers: { 'x-tenant-id': String(tenantId) } }),
        authFetch('/api/sellers', { headers: { 'x-tenant-id': String(tenantId) } }).catch(() => null),
        authFetch('/api/price-tables', { headers: { 'x-tenant-id': String(tenantId) } }).catch(() => null),
      ]);
      if (cRes.ok) setCustomers((await cRes.json()).customers || []);
      if (sRes && sRes.ok) setSellers((await sRes.json()).sellers || []);
      if (pRes && pRes.ok) setPriceTables((await pRes.json()).priceTables || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [tenantId]);

  const openNew = () => {
    setEditingId(null);
    setForm(EMPTY_CUSTOMER_FORM);
    setFormSection('id');
    setShowModal(true);
  };

  const openEdit = (c: Customer) => {
    const tags = parseJsonSafe<string[]>(c.tagsJson, []);
    setEditingId(c.id);
    setForm({
      code: c.code || '',
      personType: (c.personType === 'PJ' ? 'PJ' : 'PF') as 'PF' | 'PJ',
      name: c.name || '',
      tradeName: c.tradeName || '',
      document: c.document || '',
      stateRegistration: c.stateRegistration || '',
      municipalRegistration: c.municipalRegistration || '',
      birthOrFoundationDate: c.birthOrFoundationDate ? String(c.birthOrFoundationDate).slice(0, 10) : '',
      contactPerson: c.contactPerson || '',
      phone: c.phone || '',
      whatsapp: c.whatsapp || c.phone || '',
      email: c.email || '',
      billingEmail: c.billingEmail || '',
      website: c.website || '',
      cep: c.cep || '',
      address: c.address || '',
      addressNumber: c.addressNumber || '',
      complement: c.complement || '',
      neighborhood: c.neighborhood || '',
      city: c.city || '',
      state: c.state || '',
      customerGroup: c.customerGroup || 'Varejo',
      segment: c.segment || '',
      originChannel: c.originChannel || 'Loja Virtual',
      sellerId: c.sellerId ? String(c.sellerId) : '',
      priceTableId: c.priceTableId ? String(c.priceTableId) : '',
      defaultPaymentMethod: c.defaultPaymentMethod || 'PIX',
      paymentTerms: c.paymentTerms || 'À vista / PIX',
      creditLimit: Number(c.creditLimit || 0),
      authorizedDiscount: Number(c.authorizedDiscount || 0),
      status: c.status || 'active',
      tagsText: Array.isArray(tags) ? tags.join(', ') : '',
      notes: c.notes || '',
    });
    setFormSection('id');
    setShowModal(true);
  };

  const handleLookupCep = async () => {
    const digits = form.cep.replace(/\D/g, '');
    if (digits.length !== 8) {
      setFeedback({ type: 'error', text: 'Informe um CEP válido com 8 dígitos.' });
      return;
    }
    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = await res.json();
      if (data && !data.erro) {
        setForm((prev) => ({
          ...prev,
          cep: `${digits.slice(0, 5)}-${digits.slice(5)}`,
          address: data.logradouro || prev.address,
          neighborhood: data.bairro || prev.neighborhood,
          city: data.localidade || prev.city,
          state: data.uf || prev.state,
          complement: data.complemento || prev.complement,
        }));
      } else {
        setFeedback({ type: 'error', text: 'CEP não encontrado na base dos Correios.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível consultar o CEP no momento.' });
    } finally {
      setCepLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const tagsArray = form.tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        ...form,
        sellerId: form.sellerId ? Number(form.sellerId) : null,
        priceTableId: form.priceTableId ? Number(form.priceTableId) : null,
        creditLimit: Number(form.creditLimit || 0),
        authorizedDiscount: Number(form.authorizedDiscount || 0),
        tagsJson: JSON.stringify(tagsArray),
      };

      const url = editingId ? `/api/customers/${editingId}` : '/api/customers';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setShowModal(false);
        setEditingId(null);
        setFeedback({
          type: 'success',
          text: editingId
            ? `Cadastro de ${form.name} atualizado com sucesso.`
            : `Cliente ${form.name} cadastrado com sucesso.`,
        });
        await loadAll();
      } else {
        setFeedback({ type: 'error', text: json.error || 'Erro ao salvar cliente.' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const res = await authFetch(`/api/customers/${deleteTarget.id}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      setFeedback({ type: 'success', text: `Cliente ${deleteTarget.name} excluído.` });
      setDeleteTarget(null);
      await loadAll();
    } else {
      const json = await res.json().catch(() => ({}));
      setFeedback({ type: 'error', text: json.error || 'Não foi possível excluir o cliente.' });
    }
  };

  const openProfile = async (c: Customer) => {
    setProfileTab('orders');
    const res = await authFetch(`/api/customers/${c.id}/history`, {
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      const data = await res.json();
      setProfileModal({
        customer: c,
        orders: data.orders || [],
        quotes: data.quotes || [],
        financial: data.financial || data.transactions || [],
      });
    }
  };

  const metrics = useMemo(() => {
    const activeCount = customers.filter((c) => (c.status || 'active') === 'active').length;
    const pjCount = customers.filter(
      (c) => c.personType === 'PJ' || String(c.document || '').replace(/\D/g, '').length === 14,
    ).length;
    const totalLtv = customers.reduce((acc, c) => acc + Number(c.totalSpent || 0), 0);
    const totalOrders = customers.reduce((acc, c) => acc + Number(c.ordersCount || 0), 0);
    return {
      total: customers.length,
      activeCount,
      pjCount,
      pfCount: Math.max(0, customers.length - pjCount),
      totalLtv,
      totalOrders,
      avgTicket: totalOrders > 0 ? totalLtv / totalOrders : 0,
    };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      const isPj = c.personType === 'PJ' || String(c.document || '').replace(/\D/g, '').length === 14;
      if (typeFilter === 'PJ' && !isPj) return false;
      if (typeFilter === 'PF' && isPj) return false;
      if (groupFilter !== 'all' && (c.customerGroup || '') !== groupFilter) return false;
      if (sellerFilter !== 'all') {
        if (sellerFilter === 'none' && c.sellerId) return false;
        if (sellerFilter !== 'none' && String(c.sellerId || '') !== sellerFilter) return false;
      }
      if (statusFilter !== 'all' && (c.status || 'active') !== statusFilter) return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.tradeName || '').toLowerCase().includes(q) ||
        (c.document || '').toLowerCase().includes(q) ||
        (c.code || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.whatsapp || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (c.segment || '').toLowerCase().includes(q) ||
        (c.sellerName || '').toLowerCase().includes(q)
      );
    });
  }, [customers, searchQuery, typeFilter, groupFilter, sellerFilter, statusFilter]);

  const availableGroups = useMemo(
    () => Array.from(new Set([...CUSTOMER_GROUPS, ...customers.map((c) => c.customerGroup).filter(Boolean)])),
    [customers],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            CRM & Cadastro de Clientes
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Gestão completa PF/PJ com dados fiscais, endereço via CEP, carteira de vendedor, limite de crédito e LTV 360°.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={customers.length === 0}
            onClick={() =>
              exportToExcel(
                `clientes-crm-${new Date().toISOString().slice(0, 10)}`,
                filteredCustomers.map((c) => ({
                  Codigo: c.code,
                  Tipo: c.personType || 'PF',
                  NomeRazaoSocial: c.name,
                  NomeFantasia: c.tradeName || '',
                  Documento: c.document,
                  InscricaoEstadual: c.stateRegistration || '',
                  Email: c.email,
                  EmailFinanceiro: c.billingEmail || '',
                  WhatsApp: c.whatsapp || c.phone,
                  Contato: c.contactPerson || '',
                  CEP: c.cep,
                  Endereco: `${c.address || ''}${c.addressNumber ? `, ${c.addressNumber}` : ''}`,
                  Bairro: c.neighborhood || '',
                  Cidade: c.city,
                  UF: c.state,
                  Grupo: c.customerGroup,
                  Segmento: c.segment || '',
                  Origem: c.originChannel || '',
                  VendedorResponsavel: c.sellerName || '',
                  FormaPgto: c.defaultPaymentMethod || '',
                  CondicaoPgto: c.paymentTerms,
                  LimiteCredito: c.creditLimit,
                  DescontoAutorizadoPct: c.authorizedDiscount,
                  TotalPedidos: c.ordersCount || 0,
                  TotalCompradoLTV: c.totalSpent || 0,
                  TicketMedio: c.avgTicket || 0,
                  Status: c.status,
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
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Clientes Ativos</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {metrics.activeCount}
            <span className="text-xs font-normal text-slate-400 ml-1.5">/ {metrics.total}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {metrics.pfCount} PF · {metrics.pjCount} PJ (Empresas)
          </p>
        </div>

        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Carteira B2B (PJ)</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {metrics.pjCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            {metrics.total > 0 ? `${((metrics.pjCount / metrics.total) * 100).toFixed(0)}% da base cadastrada` : '0% da base'}
          </p>
        </div>

        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Receita Total da Carteira (LTV)</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
            {formatCurrency(metrics.totalLtv, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            {metrics.totalOrders} pedido(s) válidos acumulados
          </p>
        </div>

        <div className="rounded-2xl erp-glass-card p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ticket Médio dos Clientes</p>
          <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
            {formatCurrency(metrics.avgTicket, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Média por pedido fechado
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <div className="relative lg:col-span-4">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome, fantasia, CPF/CNPJ, cidade, e-mail..."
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
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | 'PF' | 'PJ')}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">PF e PJ</option>
          <option value="PF">Pessoa Física (PF)</option>
          <option value="PJ">Pessoa Jurídica (PJ)</option>
        </select>

        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os grupos</option>
          {availableGroups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>

        <select
          value={sellerFilter}
          onChange={(e) => setSellerFilter(e.target.value)}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os vendedores</option>
          <option value="none">Sem vendedor atribuído</option>
          {sellers.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="all">Todos os status</option>
          <option value="active">Ativos</option>
          <option value="inactive">Inativos</option>
          <option value="blocked">Bloqueados</option>
        </select>
      </div>

      {/* Customers Table */}
      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <th className="py-3 px-4">Cliente / Documento</th>
              <th className="py-3 px-4">Contato & Cidade</th>
              <th className="py-3 px-4">Carteira & Comercial</th>
              <th className="py-3 px-4 text-right">Compras (LTV)</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-sm">
            {loading ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                  Carregando base de clientes...
                </td>
              </tr>
            ) : filteredCustomers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum cliente encontrado para os filtros aplicados.
                </td>
              </tr>
            ) : (
              filteredCustomers.map((c) => {
                const isPj = c.personType === 'PJ' || String(c.document || '').replace(/\D/g, '').length === 14;
                const st = STATUS_LABELS[c.status || 'active'] || STATUS_LABELS.active;
                const tags = parseJsonSafe<string[]>(c.tagsJson, []);
                const waUrl = buildWhatsAppDirectUrl(
                  c.whatsapp || c.phone,
                  company?.tradeName || company?.legalName,
                  `Olá ${c.contactPerson || c.name}, tudo bem? Falamos da ${company?.tradeName || 'nossa equipe'}.`,
                );

                return (
                  <tr
                    key={c.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => void openProfile(c)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} title={st.label} />
                          <span className="font-semibold text-slate-900 dark:text-white group-hover:text-[var(--theme-accent)] transition-colors">
                            {c.tradeName ? `${c.tradeName}` : c.name}
                          </span>
                          <span className="text-[10px] font-bold font-mono-num text-slate-400">
                            {isPj ? 'PJ' : 'PF'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                          {c.code}
                          {c.document ? ` · ${c.document}` : ''}
                          {c.tradeName && c.name !== c.tradeName ? ` · ${c.name}` : ''}
                        </p>
                        {tags.length > 0 && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                            {tags.slice(0, 3).map((t) => `#${t}`).join('  ')}
                          </p>
                        )}
                      </button>
                    </td>

                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                      <p className="truncate max-w-[210px]">{c.email || 'Sem e-mail'}</p>
                      <p className="font-mono-num text-slate-500 dark:text-slate-400">
                        {c.whatsapp || c.phone || '—'}
                      </p>
                      {(c.city || c.state) && (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">
                          {c.city}
                          {c.state ? `/${c.state}` : ''}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-xs">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {c.customerGroup || 'Varejo'}
                        {c.segment ? ` · ${c.segment}` : ''}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {c.sellerName ? `Vendedor: ${c.sellerName}` : 'Carteira geral'}
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 font-mono-num">
                        Lim.: {formatCurrency(Number(c.creditLimit || 0), currency)} · Desc. até{' '}
                        {Number(c.authorizedDiscount || 0)}%
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-right font-mono-num">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {formatCurrency(Number(c.totalSpent || 0), currency)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {c.ordersCount || 0} pedido{(c.ordersCount || 0) === 1 ? '' : 's'}
                        {Number(c.avgTicket || 0) > 0
                          ? ` · TM ${formatCurrency(Number(c.avgTicket || 0), currency)}`
                          : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openProfile(c)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                          Perfil 360°
                        </button>
                        <TableActionMenu
                          ariaLabel={`Mais ações para ${c.name}`}
                          items={[
                            {
                              key: 'edit',
                              label: 'Editar cadastro',
                              icon: <Pencil className="w-3.5 h-3.5" />,
                              onClick: () => openEdit(c),
                            },
                            {
                              key: 'profile',
                              label: 'Perfil & Histórico 360°',
                              icon: <History className="w-3.5 h-3.5" />,
                              onClick: () => void openProfile(c),
                              tone: 'accent',
                            },
                            ...(waUrl
                              ? [
                                  {
                                    key: 'whatsapp',
                                    label: 'Conversar no WhatsApp',
                                    icon: <MessageCircle className="w-3.5 h-3.5" />,
                                    href: waUrl,
                                    tone: 'emerald' as const,
                                    dividerBefore: true,
                                  },
                                ]
                              : []),
                            {
                              key: 'delete',
                              label: 'Excluir cliente',
                              icon: <Trash2 className="w-3.5 h-3.5" />,
                              onClick: () => setDeleteTarget(c),
                              tone: 'danger',
                              dividerBefore: !waUrl,
                            },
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
      {/* MODAL: CADASTRAR / EDITAR CLIENTE (CRM PROFISSIONAL PF/PJ)        */}
      {/* ================================================================= */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setShowModal(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {editingId ? 'Editar Cadastro de Cliente' : 'Novo Cliente — CRM Profissional'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Preencha dados fiscais, endereço via CEP e política comercial vinculada ao vendedor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Section Tabs */}
            <div className="flex items-center gap-1 px-6 pt-3 border-b border-slate-200 dark:border-slate-800">
              {[
                { id: 'id' as const, label: '1. Identificação & Fiscal' },
                { id: 'address' as const, label: '2. Contatos & Endereço' },
                { id: 'commercial' as const, label: '3. Comercial, Crédito & Carteira' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFormSection(t.id)}
                  className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    formSection === t.id
                      ? 'border-[var(--theme-accent)] text-[var(--theme-accent)]'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {formSection === 'id' && (
                <>
                  {/* PF / PJ Segmented Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, personType: 'PF' })}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                          form.personType === 'PF'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" />
                        Pessoa Física (PF)
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, personType: 'PJ' })}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                          form.personType === 'PJ'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        Pessoa Jurídica (PJ)
                      </button>
                    </div>

                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                    >
                      <option value="active">Status: Ativo</option>
                      <option value="inactive">Status: Inativo</option>
                      <option value="blocked">Status: Bloqueado</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {form.personType === 'PJ' ? 'Razão Social *' : 'Nome Completo *'}
                      </label>
                      <input
                        required
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder={
                          form.personType === 'PJ'
                            ? 'Ex.: Studio Criativo Comunicação Ltda'
                            : 'Ex.: Carlos Eduardo Silva'
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Código Interno
                      </label>
                      <input
                        value={form.code}
                        onChange={(e) => setForm({ ...form, code: e.target.value })}
                        placeholder="Auto (CLI-001)"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>

                    {form.personType === 'PJ' && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Nome Fantasia
                        </label>
                        <input
                          value={form.tradeName}
                          onChange={(e) => setForm({ ...form, tradeName: e.target.value })}
                          placeholder="Nome comercial da empresa"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    )}

                    <div className={form.personType === 'PJ' ? '' : 'sm:col-span-1'}>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {form.personType === 'PJ' ? 'CNPJ' : 'CPF'}
                      </label>
                      <input
                        value={form.document}
                        onChange={(e) => setForm({ ...form, document: e.target.value })}
                        placeholder={form.personType === 'PJ' ? '00.000.000/0001-00' : '000.000.000-00'}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {form.personType === 'PJ' ? 'Inscrição Estadual (IE)' : 'RG'}
                      </label>
                      <input
                        value={form.stateRegistration}
                        onChange={(e) => setForm({ ...form, stateRegistration: e.target.value })}
                        placeholder={form.personType === 'PJ' ? 'Isento ou número IE' : 'Número do RG'}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>

                    {form.personType === 'PJ' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Inscrição Municipal (IM)
                        </label>
                        <input
                          value={form.municipalRegistration}
                          onChange={(e) => setForm({ ...form, municipalRegistration: e.target.value })}
                          placeholder="Opcional"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {form.personType === 'PJ' ? 'Data de Fundação' : 'Data de Nascimento'}
                      </label>
                      <input
                        type="date"
                        value={form.birthOrFoundationDate}
                        onChange={(e) => setForm({ ...form, birthOrFoundationDate: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </>
              )}

              {formSection === 'address' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Pessoa de Contato
                      </label>
                      <input
                        value={form.contactPerson}
                        onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                        placeholder="Comprador / Responsável"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        WhatsApp
                      </label>
                      <input
                        value={form.whatsapp}
                        onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                        placeholder="(11) 99999-9999"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Telefone Fixo / Secundário
                      </label>
                      <input
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        placeholder="(11) 3333-4444"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        E-mail Principal
                      </label>
                      <input
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        placeholder="contato@cliente.com.br"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        E-mail Financeiro / NF-e
                      </label>
                      <input
                        type="email"
                        value={form.billingEmail}
                        onChange={(e) => setForm({ ...form, billingEmail: e.target.value })}
                        placeholder="financeiro@cliente.com.br"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Website / Instagram
                      </label>
                      <input
                        value={form.website}
                        onChange={(e) => setForm({ ...form, website: e.target.value })}
                        placeholder="@instagram ou site.com.br"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Structured Address with ViaCEP */}
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                      Endereço Principal / Entrega
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          CEP
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            value={form.cep}
                            onChange={(e) => setForm({ ...form, cep: e.target.value })}
                            placeholder="00000-000"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => void handleLookupCep()}
                            disabled={cepLoading}
                            className="inline-flex items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                          >
                            {cepLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Buscar'}
                          </button>
                        </div>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Logradouro (Rua / Av.)
                        </label>
                        <input
                          value={form.address}
                          onChange={(e) => setForm({ ...form, address: e.target.value })}
                          placeholder="Av. Paulista"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Número
                        </label>
                        <input
                          value={form.addressNumber}
                          onChange={(e) => setForm({ ...form, addressNumber: e.target.value })}
                          placeholder="1000"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Complemento
                        </label>
                        <input
                          value={form.complement}
                          onChange={(e) => setForm({ ...form, complement: e.target.value })}
                          placeholder="Sala, Bloco, Apto"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Bairro
                        </label>
                        <input
                          value={form.neighborhood}
                          onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Cidade
                        </label>
                        <input
                          value={form.city}
                          onChange={(e) => setForm({ ...form, city: e.target.value })}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          UF
                        </label>
                        <input
                          maxLength={2}
                          value={form.state}
                          onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })}
                          placeholder="SP"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm uppercase font-mono-num text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}

              {formSection === 'commercial' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Grupo / Perfil
                      </label>
                      <select
                        value={form.customerGroup}
                        onChange={(e) => setForm({ ...form, customerGroup: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      >
                        {CUSTOMER_GROUPS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Segmento de Atuação
                      </label>
                      <input
                        value={form.segment}
                        onChange={(e) => setForm({ ...form, segment: e.target.value })}
                        placeholder="Ex.: Fotografia, Eventos, Moda"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Canal de Aquisição
                      </label>
                      <select
                        value={form.originChannel}
                        onChange={(e) => setForm({ ...form, originChannel: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      >
                        {ORIGIN_CHANNELS.map((ch) => (
                          <option key={ch} value={ch}>
                            {ch}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Vendedor Responsável (Carteira)
                      </label>
                      <select
                        value={form.sellerId}
                        onChange={(e) => setForm({ ...form, sellerId: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      >
                        <option value="">Sem vendedor fixo</option>
                        {sellers.map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {s.name} ({Number(s.defaultCommissionRate || 0).toFixed(1)}%)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Tabela de Preços
                      </label>
                      <select
                        value={form.priceTableId}
                        onChange={(e) => setForm({ ...form, priceTableId: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      >
                        <option value="">Tabela padrão do catálogo</option>
                        {priceTables.map((pt) => (
                          <option key={pt.id} value={String(pt.id)}>
                            {pt.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Forma de Pagamento Preferencial
                      </label>
                      <select
                        value={form.defaultPaymentMethod}
                        onChange={(e) => setForm({ ...form, defaultPaymentMethod: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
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
                        Condição de Pagamento
                      </label>
                      <input
                        value={form.paymentTerms}
                        onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                        placeholder="Ex.: 30/60 dias, 50% entrada"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Limite de Crédito ({currency})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={form.creditLimit}
                        onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Desconto Autorizado (%)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        value={form.authorizedDiscount}
                        onChange={(e) => setForm({ ...form, authorizedDiscount: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Tags CRM (separadas por vírgula)
                    </label>
                    <input
                      value={form.tagsText}
                      onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                      placeholder="Ex.: VIP, Recorrente, Corporativo, Nota Fiscal Obrigatória"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Observações Comerciais & Atendimento
                    </label>
                    <textarea
                      rows={3}
                      value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Preferências de entrega, restrições de horário, observações para faturamento..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                {formSection !== 'id' && (
                  <button
                    type="button"
                    onClick={() => setFormSection(formSection === 'commercial' ? 'address' : 'id')}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Anterior
                  </button>
                )}
                {formSection !== 'commercial' && (
                  <button
                    type="button"
                    onClick={() => setFormSection(formSection === 'id' ? 'address' : 'commercial')}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Próxima etapa
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                >
                  {saving ? 'Salvando...' : editingId ? 'Atualizar Cliente' : 'Salvar Cliente'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: PERFIL & HISTÓRICO 360° DO CLIENTE                         */}
      {/* ================================================================= */}
      {profileModal && (() => {
        const c = profileModal.customer;
        const validOrders = profileModal.orders.filter((o) => o.status !== 'Cancelado');
        const ltv = validOrders.reduce((acc, o) => acc + Number(o.total || 0), 0);
        const avgTicket = validOrders.length > 0 ? ltv / validOrders.length : 0;
        const modalWaUrl = buildWhatsAppDirectUrl(
          c.whatsapp || c.phone,
          company?.tradeName || company?.legalName,
          `Olá ${c.contactPerson || c.name}, tudo bem? Falamos da ${company?.tradeName || 'nossa equipe'}.`,
        );

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
            onClick={() => setProfileModal(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
            >
              <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {c.tradeName || c.name}
                    </h3>
                    <span className="text-[11px] font-bold font-mono-num text-slate-400">
                      {c.personType || 'PF'} · {c.code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {c.document || 'Sem CPF/CNPJ'}
                    {c.sellerName ? ` · Carteira: ${c.sellerName}` : ''}
                    {c.originChannel ? ` · Origem: ${c.originChannel}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileModal(null);
                      openEdit(c);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Editar
                  </button>
                  {modalWaUrl && (
                    <a
                      href={modalWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setProfileModal(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {/* 4 KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Comprado (LTV)</p>
                    <p className="text-base font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {formatCurrency(ltv, currency)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Pedidos Válidos</p>
                    <p className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                      {validOrders.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Ticket Médio</p>
                    <p className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                      {formatCurrency(avgTicket, currency)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Crédito / Desconto</p>
                    <p className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                      {formatCurrency(Number(c.creditLimit || 0), currency)}
                    </p>
                    <p className="text-[10px] text-slate-500 font-mono-num">
                      Desc. até {Number(c.authorizedDiscount || 0)}%
                    </p>
                  </div>
                </div>

                {/* Cadastro Resumido */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                  <div className="space-y-1 text-slate-600 dark:text-slate-300">
                    <p><strong className="text-slate-900 dark:text-white">Contato:</strong> {c.contactPerson || c.name}</p>
                    <p><strong className="text-slate-900 dark:text-white">E-mail:</strong> {c.email || '—'}{c.billingEmail ? ` (NF-e: ${c.billingEmail})` : ''}</p>
                    <p><strong className="text-slate-900 dark:text-white">WhatsApp / Tel:</strong> {c.whatsapp || c.phone || '—'}</p>
                  </div>
                  <div className="space-y-1 text-slate-600 dark:text-slate-300">
                    <p>
                      <strong className="text-slate-900 dark:text-white">Endereço:</strong>{' '}
                      {[c.address, c.addressNumber ? `nº ${c.addressNumber}` : null, c.neighborhood, c.city ? `${c.city}/${c.state || ''}` : null, c.cep ? `CEP ${c.cep}` : null]
                        .filter(Boolean)
                        .join(', ') || 'Não cadastrado'}
                    </p>
                    <p><strong className="text-slate-900 dark:text-white">Condição:</strong> {c.defaultPaymentMethod || 'PIX'} · {c.paymentTerms}</p>
                    {c.notes && <p><strong className="text-slate-900 dark:text-white">Obs.:</strong> {c.notes}</p>}
                  </div>
                </div>

                {/* History Tabs */}
                <div className="flex items-center gap-4 border-b border-slate-200 dark:border-slate-800">
                  {[
                    { id: 'orders' as const, label: `Pedidos (${profileModal.orders.length})` },
                    { id: 'quotes' as const, label: `Orçamentos (${profileModal.quotes.length})` },
                    { id: 'finance' as const, label: `Financeiro (${profileModal.financial.length})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setProfileTab(tab.id)}
                      className={`pb-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                        profileTab === tab.id
                          ? 'border-[var(--theme-accent)] text-[var(--theme-accent)]'
                          : 'border-transparent text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {profileTab === 'orders' && (
                  profileModal.orders.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhum pedido registrado para este cliente.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      {profileModal.orders.map((o) => (
                        <div key={o.id} className="px-4 py-3 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                              {o.orderNumber}
                            </span>
                            <span className="text-slate-500 ml-2">{formatDate(o.createdAt)}</span>
                            <span className="text-slate-500 ml-2">· {o.salesChannel || 'ERP'}</span>
                            <span className="text-slate-700 dark:text-slate-300 font-medium ml-2">· {o.status}</span>
                          </div>
                          <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                            {formatCurrency(o.total, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {profileTab === 'quotes' && (
                  profileModal.quotes.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhum orçamento emitido para este cliente.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      {profileModal.quotes.map((q) => (
                        <div key={q.id} className="px-4 py-3 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                              {q.quoteNumber}
                            </span>
                            <span className="text-slate-500 ml-2">Válido até {formatDate(q.validUntil)}</span>
                            <span className="text-slate-600 dark:text-slate-300 capitalize ml-2">· {q.status}</span>
                          </div>
                          <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                            {formatCurrency(q.total, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {profileTab === 'finance' && (
                  profileModal.financial.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhum título financeiro vinculado diretamente a este cliente.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      {profileModal.financial.map((tx) => (
                        <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-2">
                          <div>
                            <p className="font-medium text-slate-900 dark:text-white">{tx.description}</p>
                            <p className="text-slate-500">
                              Venc.: {formatDate(tx.dueDate)} · {tx.status === 'paid' ? 'Pago' : 'Em aberto'}
                            </p>
                          </div>
                          <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                            {formatCurrency(tx.amount, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Excluir cliente?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              O cadastro de <strong>{deleteTarget.name}</strong> será removido da lista de clientes. Pedidos e
              documentos históricos permanecem intactos no sistema.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Sim, Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
