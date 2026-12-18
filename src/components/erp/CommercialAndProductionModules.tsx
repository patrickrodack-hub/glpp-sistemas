import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  History,
  Kanban,
  LayoutList,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  Search,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import {
  formatCurrency,
  formatDate,
  ORDER_STATUSES,
  parseJsonSafe,
  PRODUCTION_STAGES,
} from '../../lib/format.ts';
import {
  exportToExcel,
  generateOrderPdf,
  generateProductionOrderPdf,
  generateQuotePdf,
  generateSalesReceiptPdf,
} from '../../lib/pdfExport.ts';
import { PixPaymentModal } from '../PixPaymentCard.tsx';
import { BrandImagePicker } from './BrandImagePicker.tsx';
import { TableActionMenu, type TableActionItem } from './TableActionMenu.tsx';
import type {
  Company,
  Customer,
  Order,
  Product,
  ProductionOrder,
  Quote,
} from '../../types.ts';

// ============================================================
// 1. CLIENTES (ERP + LOJA VIRTUAL INTEGRADOS)
// ============================================================
export const CustomersModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<number | null>(null);
  const [historyModal, setHistoryModal] = useState<{ customer: Customer; data: any } | null>(null);
  const emptyCustomerForm = {
    name: '',
    document: '',
    phone: '',
    whatsapp: '',
    email: '',
    address: '',
    cep: '',
    city: '',
    state: '',
    customerGroup: 'Varejo',
    creditLimit: 2000,
    paymentTerms: 'PIX / Cartão',
    authorizedDiscount: 5,
    notes: '',
  };
  const [form, setForm] = useState(emptyCustomerForm);

  const load = async () => {
    const res = await authFetch('/api/customers', { headers: { 'x-tenant-id': String(tenantId) } });
    if (res.ok) setCustomers((await res.json()).customers || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const openNewCustomer = () => {
    setEditingCustomerId(null);
    setForm(emptyCustomerForm);
    setShowForm(true);
  };

  const openEditCustomer = (c: Customer) => {
    setEditingCustomerId(c.id);
    setForm({
      name: c.name || '',
      document: c.document || '',
      phone: c.phone || '',
      whatsapp: c.whatsapp || c.phone || '',
      email: c.email || '',
      address: c.address || '',
      cep: c.cep || '',
      city: c.city || '',
      state: c.state || '',
      customerGroup: c.customerGroup || 'Varejo',
      creditLimit: Number(c.creditLimit || 0),
      paymentTerms: c.paymentTerms || 'PIX / Cartão',
      authorizedDiscount: Number(c.authorizedDiscount || 0),
      notes: c.notes || '',
    });
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editingCustomerId ? `/api/customers/${editingCustomerId}` : '/api/customers';
    const method = editingCustomerId ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setShowForm(false);
      setEditingCustomerId(null);
      setForm(emptyCustomerForm);
      await load();
    }
  };

  const openHistory = async (c: Customer) => {
    const res = await authFetch(`/api/customers/${c.id}/history`, {
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      setHistoryModal({ customer: c, data: await res.json() });
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (groupFilter !== 'all' && (c.customerGroup || '') !== groupFilter) return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.document || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.whatsapp || '').toLowerCase().includes(q) ||
        (c.code || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q)
      );
    });
  }, [customers, searchQuery, groupFilter]);

  const customerGroups = useMemo(
    () => Array.from(new Set(customers.map((c) => c.customerGroup).filter(Boolean))),
    [customers],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Cadastro de Clientes
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Clientes cadastrados na Loja Virtual entram automaticamente aqui com histórico unificado.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={customers.length === 0}
            onClick={() =>
              exportToExcel(
                `clientes-${new Date().toISOString().slice(0, 10)}`,
                customers.map((c) => ({
                  Codigo: c.code,
                  Nome: c.name,
                  Documento: c.document,
                  Email: c.email,
                  WhatsApp: c.whatsapp || c.phone,
                  Cidade: c.city,
                  UF: c.state,
                  Grupo: c.customerGroup,
                  LimiteCredito: c.creditLimit,
                  Condicao: c.paymentTerms,
                })),
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-white shadow-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={openNewCustomer}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-2xl erp-glass-card p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-3 flex items-center justify-between border-b border-slate-200/70 pb-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              {editingCustomerId ? 'Editar Cliente' : 'Cadastrar Novo Cliente'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingCustomerId(null);
              }}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <input required placeholder="Nome completo ou Razão Social *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="CPF ou CNPJ" value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="Telefone / WhatsApp" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value, phone: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="Cidade" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <select value={form.customerGroup} onChange={(e) => setForm({ ...form, customerGroup: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
            <option value="Varejo">Varejo</option>
            <option value="Corporativo">Corporativo</option>
            <option value="Agências">Agências</option>
            <option value="Revendedores">Revendedores</option>
          </select>
          <input placeholder="Endereço completo" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input type="number" placeholder="Limite de crédito" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <div className="md:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingCustomerId(null);
              }}
              className="px-4 py-2 text-xs text-zinc-600 cursor-pointer"
            >
              Cancelar
            </button>
            <button type="submit" className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer">
              {editingCustomerId ? 'Atualizar Cliente' : 'Salvar Cliente'}
            </button>
          </div>
        </form>
      )}

      {/* Barra de Busca e Filtro por Grupo */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar cliente por nome, CPF/CNPJ, e-mail, WhatsApp ou cidade..."
            className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-8 py-2 text-xs text-zinc-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700"
        >
          <option value="all">Todos os grupos ({customers.length})</option>
          {customerGroups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <th className="py-3 px-4">Cliente</th>
              <th className="py-3 px-4">Contato</th>
              <th className="py-3 px-4">Grupo · Condição</th>
              <th className="py-3 px-4 text-right">Limite Crédito</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 text-sm">
            {filteredCustomers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                  Nenhum cliente encontrado para o filtro selecionado.
                </td>
              </tr>
            ) : (
              filteredCustomers.map((c) => {
                const waUrl = buildWhatsAppDirectUrl(
                  c.whatsapp || c.phone,
                  company?.tradeName || company?.legalName,
                  `Olá ${c.name}, tudo bem? Falamos da ${company?.tradeName || 'nossa equipe'}.`,
                );
                return (
                  <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openHistory(c)}
                        className="text-left group cursor-pointer"
                      >
                        <p className="font-medium text-slate-900 group-hover:text-[var(--theme-accent)] transition-colors">{c.name}</p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          {c.code} {c.document ? `· ${c.document}` : ''}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p>{c.email || '—'}</p>
                      <p>{c.whatsapp || c.phone || '—'}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {c.customerGroup} · {c.paymentTerms}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-900">
                      {formatCurrency(c.creditLimit, company?.currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openHistory(c)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                          Ficha 360º
                        </button>
                        <TableActionMenu
                          ariaLabel={`Mais ações para ${c.name}`}
                          items={[
                            {
                              key: 'edit',
                              label: 'Editar cliente',
                              icon: <Pencil className="w-3.5 h-3.5" />,
                              onClick: () => openEditCustomer(c),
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

      {historyModal && (() => {
        const custOrders: Order[] = historyModal.data?.orders || [];
        const custQuotes: Quote[] = historyModal.data?.quotes || [];
        const totalLtv = custOrders
          .filter((o) => o.status !== 'Cancelado')
          .reduce((acc, o) => acc + Number(o.total || 0), 0);
        const modalWaUrl = buildWhatsAppDirectUrl(
          historyModal.customer.whatsapp || historyModal.customer.phone,
          company?.tradeName || company?.legalName,
          `Olá ${historyModal.customer.name}, tudo bem? Falamos da ${company?.tradeName || 'nossa equipe'}.`,
        );

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
            onClick={() => setHistoryModal(null)}
          >
            <div
              className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-zinc-200 dark:border-slate-700 p-6 max-h-[85vh] overflow-y-auto space-y-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-zinc-100 dark:border-slate-800 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                      {historyModal.customer.name}
                    </h3>
                    <span className="rounded-full bg-zinc-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:text-slate-300">
                      {historyModal.customer.customerGroup || 'Varejo'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-slate-400 mt-0.5">
                    {historyModal.customer.email || 'Sem e-mail'} · {historyModal.customer.whatsapp || historyModal.customer.phone || 'Sem telefone'}
                    {historyModal.customer.city ? ` · ${historyModal.customer.city}/${historyModal.customer.state || ''}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {modalWaUrl && (
                    <a
                      href={modalWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setHistoryModal(null)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* KPIs 360º do Cliente */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Total Comprado</p>
                  <p className="text-sm font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatCurrency(totalLtv, company?.currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Pedidos</p>
                  <p className="text-sm font-bold font-mono-num text-zinc-900 dark:text-white mt-0.5">
                    {custOrders.length}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Orçamentos</p>
                  <p className="text-sm font-bold font-mono-num text-zinc-900 dark:text-white mt-0.5">
                    {custQuotes.length}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-slate-800 bg-zinc-50 dark:bg-slate-800/50 p-3">
                  <p className="text-[10px] font-semibold uppercase text-zinc-500">Limite Crédito</p>
                  <p className="text-sm font-bold font-mono-num text-zinc-900 dark:text-white mt-0.5">
                    {formatCurrency(historyModal.customer.creditLimit, company?.currency)}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold text-zinc-700 dark:text-slate-300 uppercase mb-2">
                  Últimos Pedidos ({custOrders.length})
                </h4>
                {custOrders.length === 0 ? (
                  <p className="text-xs text-zinc-500">Nenhum pedido registrado.</p>
                ) : (
                  <div className="divide-y divide-zinc-100 dark:divide-slate-800 text-xs rounded-xl border border-zinc-200 dark:border-slate-800">
                    {custOrders.map((o: Order) => (
                      <div key={o.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-num font-bold text-zinc-900 dark:text-white">{o.orderNumber}</span>
                          <span className="text-zinc-500 ml-2">{formatDate(o.createdAt)}</span>
                          <span className="ml-2 rounded bg-zinc-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 dark:text-slate-300">
                            {o.status}
                          </span>
                        </div>
                        <span className="font-mono-num font-semibold text-zinc-900 dark:text-white">
                          {formatCurrency(o.total, company?.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-xs font-bold text-zinc-700 dark:text-slate-300 uppercase mb-2">
                  Orçamentos ({custQuotes.length})
                </h4>
                {custQuotes.length === 0 ? (
                  <p className="text-xs text-zinc-500">Nenhum orçamento registrado.</p>
                ) : (
                  <div className="divide-y divide-zinc-100 dark:divide-slate-800 text-xs rounded-xl border border-zinc-200 dark:border-slate-800">
                    {custQuotes.map((q: Quote) => (
                      <div key={q.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-num font-bold text-zinc-900 dark:text-white">{q.quoteNumber}</span>
                          <span className="text-zinc-500 ml-2">Válido até {formatDate(q.validUntil)}</span>
                          <span className="ml-2 rounded bg-zinc-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium capitalize text-zinc-700 dark:text-slate-300">
                            {q.status}
                          </span>
                        </div>
                        <span className="font-mono-num font-semibold text-zinc-900 dark:text-white">
                          {formatCurrency(q.total, company?.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

// ============================================================
// 2. FORNECEDORES (MÓDULO PROFISSIONAL)
// ============================================================
export { SuppliersModulePro as SuppliersModule } from './SuppliersModulePro.tsx';

// ============================================================
// 3. ORÇAMENTOS COMERCIAIS (PDF + CONVERSÃO EM PEDIDO)
// ============================================================
export const QuotesModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'converted'>('all');
  const [showForm, setShowForm] = useState(false);
  const [pixQuote, setPixQuote] = useState<Quote | null>(null);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({
    customerId: '',
    discount: 0,
    freight: 0,
    paymentTerms: '50% na aprovação + 50% na entrega',
    deliveryDays: 5,
    notes: '',
    items: [{ productId: '', productName: '', quantity: 1, unitPrice: 0 }],
  });

  const load = async () => {
    const [qRes, cRes, pRes] = await Promise.all([
      authFetch('/api/quotes', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/customers', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/products', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (qRes.ok) setQuotes((await qRes.json()).quotes || []);
    if (cRes.ok) setCustomers((await cRes.json()).customers || []);
    if (pRes.ok) setProducts((await pRes.json()).products || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = form.items
      .filter((i) => i.productId)
      .map((i) => ({
        productId: Number(i.productId),
        productName: i.productName,
        quantity: Number(i.quantity),
        unitPrice: Number(i.unitPrice),
        totalPrice: Number(i.quantity) * Number(i.unitPrice),
      }));
    const res = await authFetch('/api/quotes', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({
        ...form,
        customerId: form.customerId ? Number(form.customerId) : null,
        items: validItems,
      }),
    });
    if (res.ok) {
      setShowForm(false);
      setMsg('Orçamento emitido com sucesso.');
      await load();
    }
  };

  const handleConvert = async (id: number) => {
    const res = await authFetch(`/api/quotes/${id}/convert`, {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    const json = await res.json();
    if (res.ok) {
      setMsg(`Orçamento convertido automaticamente no Pedido ${json.order.orderNumber}!`);
      await load();
    } else {
      setMsg(json.error || 'Erro ao converter orçamento.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Orçamentos Comerciais
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Emita orçamentos com a identidade visual da empresa em PDF e converta em pedido de venda com 1 clique.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo Orçamento
        </button>
      </div>

      {msg && (
        <div className="rounded-xl border border-slate-200/80 bg-white/90 px-4 py-2.5 text-xs font-medium text-slate-800 shadow-xs">
          {msg}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="rounded-2xl erp-glass-card p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              required
              value={form.customerId}
              onChange={(e) => setForm({ ...form, customerId: e.target.value })}
              className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Selecione o cliente *</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Condições de pagamento"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              placeholder="Prazo entrega (dias)"
              value={form.deliveryDays}
              onChange={(e) => setForm({ ...form, deliveryDays: Number(e.target.value) })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-700">Itens do Orçamento</span>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    items: [...form.items, { productId: '', productName: '', quantity: 1, unitPrice: 0 }],
                  })
                }
                className="text-xs font-medium text-zinc-700 underline cursor-pointer"
              >
                + Adicionar Item
              </button>
            </div>
            {form.items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  required
                  value={item.productId}
                  onChange={(e) => {
                    const prod = products.find((p) => String(p.id) === e.target.value);
                    const copy = [...form.items];
                    copy[idx] = {
                      productId: e.target.value,
                      productName: prod?.name || '',
                      quantity: copy[idx].quantity,
                      unitPrice: prod ? Number(prod.promoPrice ?? prod.salePrice) : 0,
                    };
                    setForm({ ...form, items: copy });
                  }}
                  className="sm:col-span-6 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm bg-white"
                >
                  <option value="">Escolha um produto/serviço...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatCurrency(p.promoPrice ?? p.salePrice)})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={item.quantity}
                  onChange={(e) => {
                    const copy = [...form.items];
                    copy[idx].quantity = Number(e.target.value);
                    setForm({ ...form, items: copy });
                  }}
                  className="sm:col-span-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
                <input
                  type="number"
                  step="0.01"
                  value={item.unitPrice}
                  onChange={(e) => {
                    const copy = [...form.items];
                    copy[idx].unitPrice = Number(e.target.value);
                    setForm({ ...form, items: copy });
                  }}
                  className="sm:col-span-3 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
                <button
                  type="button"
                  onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== idx) })}
                  className="sm:col-span-1 text-xs text-red-600 cursor-pointer"
                >
                  Remover
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="number"
              step="0.01"
              placeholder="Desconto (R$)"
              value={form.discount}
              onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Frete (R$)"
              value={form.freight}
              onChange={(e) => setForm({ ...form, freight: Number(e.target.value) })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
            />
            <input
              placeholder="Observações comerciais"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs text-slate-600 cursor-pointer">Cancelar</button>
            <button type="submit" className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer">Emitir Orçamento</button>
          </div>
        </form>
      )}

      {/* Busca e Filtro de Orçamentos */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar orçamento por número ou nome do cliente..."
            className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-8 py-2 text-xs text-zinc-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | 'converted')}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700"
        >
          <option value="all">Todos ({quotes.length})</option>
          <option value="open">Em aberto</option>
          <option value="converted">Convertidos em pedido</option>
        </select>
      </div>

      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <th className="py-3 px-4">Nº / Data</th>
              <th className="py-3 px-4">Cliente</th>
              <th className="py-3 px-4">Validade · Status</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 text-sm">
            {quotes
              .filter((q) => {
                if (statusFilter === 'open' && q.convertedOrderId) return false;
                if (statusFilter === 'converted' && !q.convertedOrderId) return false;
                if (!searchQuery.trim()) return true;
                const s = searchQuery.trim().toLowerCase();
                return (
                  (q.quoteNumber || '').toLowerCase().includes(s) ||
                  (q.customerName || '').toLowerCase().includes(s)
                );
              })
              .map((q) => {
                const cust = customers.find((c) => c.id === q.customerId);
                const waText = `Olá ${q.customerName}! Segue o orçamento ${q.quoteNumber} da ${company?.tradeName || 'nossa equipe'} no valor de ${formatCurrency(q.total, company?.currency)} (válido até ${formatDate(q.validUntil)}). Podemos dar andamento?`;
                const waHref =
                  buildWhatsAppDirectUrl(cust?.whatsapp || cust?.phone, company?.tradeName, waText) ||
                  `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;
                return (
                  <tr key={q.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono-num">
                      <p className="font-semibold text-slate-900">{q.quoteNumber}</p>
                      <p className="text-xs text-slate-500">{formatDate(q.createdAt)}</p>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">{q.customerName}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      Válido até {formatDate(q.validUntil)} · <span className="font-medium capitalize">{q.status}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                      {formatCurrency(q.total, company?.currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!q.convertedOrderId ? (
                          <button
                            type="button"
                            onClick={() => handleConvert(q.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            Converter
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              void generateQuotePdf(company, q);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            PDF
                          </button>
                        )}
                        <TableActionMenu
                          ariaLabel={`Mais ações para orçamento ${q.quoteNumber}`}
                          items={[
                            ...(!q.convertedOrderId
                              ? [
                                  {
                                    key: 'pdf',
                                    label: 'Baixar orçamento (PDF)',
                                    icon: <FileDown className="w-3.5 h-3.5" />,
                                    onClick: () => {
                                      void generateQuotePdf(company, q);
                                    },
                                  },
                                ]
                              : []),
                            {
                              key: 'pix',
                              label: 'Gerar cobrança PIX',
                              icon: <QrCode className="w-3.5 h-3.5" />,
                              onClick: () => setPixQuote(q),
                              tone: 'emerald',
                            },
                            {
                              key: 'whatsapp',
                              label: 'Enviar pelo WhatsApp',
                              icon: <MessageCircle className="w-3.5 h-3.5" />,
                              href: waHref,
                              tone: 'emerald',
                              dividerBefore: true,
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {pixQuote && (
        <PixPaymentModal
          company={company}
          amount={pixQuote.total}
          referenceCode={pixQuote.quoteNumber}
          description={`Orcamento ${pixQuote.quoteNumber} ${pixQuote.customerName}`}
          title={`Cobrança PIX — Orçamento ${pixQuote.quoteNumber}`}
          subtitle={`Cliente: ${pixQuote.customerName} · Código gerado automaticamente com o PIX da empresa contratante`}
          onClose={() => setPixQuote(null)}
        />
      )}
    </div>
  );
};

// ============================================================
// 4. PEDIDOS DE VENDA (UNIFICADO ERP + LOJA VIRTUAL)
// ============================================================
export const SalesOrdersModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'pending' | 'confirmed'>('all');
  const [showPosForm, setShowPosForm] = useState(false);
  const [posSaving, setPosSaving] = useState(false);
  const [posForm, setPosForm] = useState({
    customerId: '',
    customerName: '',
    customerEmail: '',
    paymentMethod: 'PIX',
    discount: 0,
    freight: 0,
    notes: '',
    confirmImmediately: false,
    items: [{ productId: '', productName: '', quantity: 1, unitPrice: 0 }],
  });
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [pixOrder, setPixOrder] = useState<Order | null>(null);
  const [recentlyPaidOrder, setRecentlyPaidOrder] = useState<Order | null>(null);
  const [trackingForm, setTrackingForm] = useState({ status: '', trackingCode: '', carrier: '', artPreviewUrl: '' });
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [oRes, cRes, pRes] = await Promise.all([
      authFetch('/api/orders', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/customers', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/products', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (oRes.ok) setOrders((await oRes.json()).orders || []);
    if (cRes.ok) setCustomers((await cRes.json()).customers || []);
    if (pRes.ok) setProducts((await pRes.json()).products || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const customersMap = useMemo(() => {
    const map: Record<number, Customer> = {};
    customers.forEach((c) => {
      map[c.id] = c;
    });
    return map;
  }, [customers]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (paymentFilter === 'confirmed' && o.paymentStatus !== 'confirmed') return false;
      if (paymentFilter === 'pending' && o.paymentStatus === 'confirmed') return false;
      if (!q) return true;
      return (
        (o.orderNumber || '').toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q) ||
        (o.customerEmail || '').toLowerCase().includes(q) ||
        (o.trackingCode || '').toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, statusFilter, paymentFilter]);

  const posSubtotal = posForm.items.reduce(
    (acc, item) => acc + Math.max(1, Number(item.quantity || 1)) * Math.max(0, Number(item.unitPrice || 0)),
    0,
  );
  const posTotal = Math.max(0, posSubtotal - Number(posForm.discount || 0) + Number(posForm.freight || 0));

  const handleCreatePosOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = posForm.items
      .filter((i) => i.productId || i.productName.trim())
      .map((i) => ({
        productId: i.productId ? Number(i.productId) : null,
        productName: i.productName.trim() || 'Serviço Gráfico',
        quantity: Math.max(1, Number(i.quantity || 1)),
        unitPrice: Math.max(0, Number(i.unitPrice || 0)),
      }));
    if (validItems.length === 0) {
      setMsg('Adicione pelo menos 1 produto ou serviço ao pedido.');
      return;
    }

    setPosSaving(true);
    setMsg('');
    try {
      const selectedCust = posForm.customerId ? customersMap[Number(posForm.customerId)] : undefined;
      const res = await authFetch('/api/orders', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          source: 'erp',
          customerId: selectedCust ? selectedCust.id : null,
          customerName: selectedCust?.name || posForm.customerName.trim() || 'Cliente Balcão',
          customerEmail: selectedCust?.email || posForm.customerEmail.trim() || '',
          paymentMethod: posForm.paymentMethod,
          discount: Number(posForm.discount || 0),
          freight: Number(posForm.freight || 0),
          notes: posForm.notes.trim(),
          items: validItems,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg(json.error || 'Erro ao registrar pedido de balcão.');
        return;
      }

      const created: Order = json.order;
      if (posForm.confirmImmediately && created?.id) {
        await confirmPayment(created.id);
      } else {
        setMsg(`Pedido ${created?.orderNumber || ''} lançado com sucesso no balcão/ERP!`);
        await load();
      }

      setShowPosForm(false);
      setPosForm({
        customerId: '',
        customerName: '',
        customerEmail: '',
        paymentMethod: 'PIX',
        discount: 0,
        freight: 0,
        notes: '',
        confirmImmediately: false,
        items: [{ productId: '', productName: '', quantity: 1, unitPrice: 0 }],
      });
    } finally {
      setPosSaving(false);
    }
  };

  const confirmPayment = async (orderId: number) => {
    const res = await authFetch(`/api/orders/${orderId}/confirm-payment`, {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      const json = await res.json();
      const updatedOrder: Order | undefined = json.order;
      setMsg('Pagamento confirmado! Financeiro, Estoque, Produção e Nota de Venda (Sem Valor Fiscal) liberados automaticamente.');
      if (updatedOrder) {
        setRecentlyPaidOrder(updatedOrder);
        generateSalesReceiptPdf(company, updatedOrder);
      }
      await load();
    }
  };

  const openManage = (o: Order) => {
    setSelectedOrder(o);
    setTrackingForm({
      status: o.status,
      trackingCode: o.trackingCode || '',
      carrier: o.carrier || '',
      artPreviewUrl: o.artPreviewUrl || '',
    });
  };

  const saveOrderUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    const res = await authFetch(`/api/orders/${selectedOrder.id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(trackingForm),
    });
    if (res.ok) {
      setSelectedOrder(null);
      setMsg('Pedido atualizado e sincronizado com o Portal do Cliente.');
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Pedidos de Venda
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Vendas da Loja Virtual, Orçamentos convertidos e lançamentos diretos de Balcão/WhatsApp em um único fluxo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filteredOrders.length === 0}
            onClick={() =>
              exportToExcel(
                `pedidos-venda-${new Date().toISOString().slice(0, 10)}`,
                filteredOrders.map((o) => ({
                  Pedido: o.orderNumber,
                  Data: formatDate(o.createdAt),
                  Canal: o.source,
                  Cliente: o.customerName,
                  Email: o.customerEmail,
                  Status: o.status,
                  Pagamento: o.paymentMethod,
                  StatusPagamento: o.paymentStatus === 'confirmed' ? 'Confirmado' : 'Pendente',
                  Subtotal: o.subtotal,
                  Desconto: o.discount,
                  Frete: o.freight,
                  Total: o.total,
                  Cupom: o.couponCode || '',
                })),
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => setShowPosForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-4 h-4" />
            Novo Pedido (Balcão)
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 backdrop-blur-md px-4 py-3 text-xs font-medium text-emerald-900 flex flex-wrap items-center justify-between gap-3">
          <span>{msg}</span>
          {recentlyPaidOrder && (
            <button
              type="button"
              onClick={() => generateSalesReceiptPdf(company, recentlyPaidOrder)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <ReceiptText className="w-3.5 h-3.5" />
              Baixar Nota de Venda ({recentlyPaidOrder.orderNumber})
            </button>
          )}
        </div>
      )}

      {/* Formulário PDV / Venda Balcão Rápida */}
      {showPosForm && (
        <form onSubmit={handleCreatePosOrder} className="rounded-2xl erp-glass-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200/70 pb-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">Venda Direta / Balcão (PDV Rápido)</h2>
              <p className="text-[11px] text-zinc-500">
                Registre um pedido direto sem precisar passar por orçamento.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPosForm(false)}
              className="text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={posForm.customerId}
              onChange={(e) => setPosForm({ ...posForm, customerId: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-xs bg-white"
            >
              <option value="">Cliente avulso (digitar abaixo)...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.whatsapp || c.phone ? `(${c.whatsapp || c.phone})` : ''}
                </option>
              ))}
            </select>
            {!posForm.customerId && (
              <>
                <input
                  required
                  placeholder="Nome do cliente *"
                  value={posForm.customerName}
                  onChange={(e) => setPosForm({ ...posForm, customerName: e.target.value })}
                  className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                />
                <input
                  placeholder="E-mail (opcional)"
                  value={posForm.customerEmail}
                  onChange={(e) => setPosForm({ ...posForm, customerEmail: e.target.value })}
                  className="rounded-lg border border-zinc-300 px-3 py-2 text-xs"
                />
              </>
            )}
            <select
              value={posForm.paymentMethod}
              onChange={(e) => setPosForm({ ...posForm, paymentMethod: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-xs bg-white"
            >
              <option value="PIX">PIX</option>
              <option value="Dinheiro">Dinheiro</option>
              <option value="Cartão de Crédito">Cartão de Crédito</option>
              <option value="Cartão de Débito">Cartão de Débito</option>
              <option value="Boleto">Boleto</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-700">Itens da Venda</span>
              <button
                type="button"
                onClick={() =>
                  setPosForm({
                    ...posForm,
                    items: [...posForm.items, { productId: '', productName: '', quantity: 1, unitPrice: 0 }],
                  })
                }
                className="text-xs font-semibold text-zinc-700 underline cursor-pointer"
              >
                + Adicionar Item
              </button>
            </div>
            {posForm.items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  value={item.productId}
                  onChange={(e) => {
                    const prod = products.find((p) => String(p.id) === e.target.value);
                    const copy = [...posForm.items];
                    copy[idx] = {
                      productId: e.target.value,
                      productName: prod?.name || copy[idx].productName,
                      quantity: copy[idx].quantity,
                      unitPrice: prod ? Number(prod.promoPrice ?? prod.salePrice) : copy[idx].unitPrice,
                    };
                    setPosForm({ ...posForm, items: copy });
                  }}
                  className="sm:col-span-5 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs bg-white"
                >
                  <option value="">Selecionar produto do catálogo (ou digitar)...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrency(p.promoPrice ?? p.salePrice, company?.currency)}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Descrição do item *"
                  value={item.productName}
                  onChange={(e) => {
                    const copy = [...posForm.items];
                    copy[idx].productName = e.target.value;
                    setPosForm({ ...posForm, items: copy });
                  }}
                  className="sm:col-span-3 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  value={item.quantity}
                  onChange={(e) => {
                    const copy = [...posForm.items];
                    copy[idx].quantity = Number(e.target.value);
                    setPosForm({ ...posForm, items: copy });
                  }}
                  className="sm:col-span-1 rounded-lg border border-zinc-300 px-2 py-1.5 text-xs font-mono-num"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={item.unitPrice}
                  onChange={(e) => {
                    const copy = [...posForm.items];
                    copy[idx].unitPrice = Number(e.target.value);
                    setPosForm({ ...posForm, items: copy });
                  }}
                  className="sm:col-span-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-mono-num"
                />
                {posForm.items.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPosForm({ ...posForm, items: posForm.items.filter((_, i) => i !== idx) })
                    }
                    className="sm:col-span-1 text-xs text-red-600 cursor-pointer"
                  >
                    Remover
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
            <input
              type="number"
              step="0.01"
              min={0}
              placeholder="Desconto (R$)"
              value={posForm.discount}
              onChange={(e) => setPosForm({ ...posForm, discount: Number(e.target.value) })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono-num"
            />
            <input
              type="number"
              step="0.01"
              min={0}
              placeholder="Frete (R$)"
              value={posForm.freight}
              onChange={(e) => setPosForm({ ...posForm, freight: Number(e.target.value) })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono-num"
            />
            <input
              placeholder="Observações / acabamento"
              value={posForm.notes}
              onChange={(e) => setPosForm({ ...posForm, notes: e.target.value })}
              className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-xs"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-100">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={posForm.confirmImmediately}
                onChange={(e) => setPosForm({ ...posForm, confirmImmediately: e.target.checked })}
                className="rounded border-zinc-300"
              />
              Pagamento já recebido (liberar financeiro, produção e nota agora)
            </label>
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold font-mono-num text-zinc-900">
                Total: {formatCurrency(posTotal, company?.currency)}
              </span>
              <button
                type="submit"
                disabled={posSaving}
                className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {posSaving ? 'Registrando...' : 'Finalizar Venda'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Barra de Busca e Filtros de Pedidos */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar pedido por nº, cliente, e-mail ou código de rastreio..."
            className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-8 py-2 text-xs text-zinc-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700"
        >
          <option value="all">Todos os status ({orders.length})</option>
          {ORDER_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value as 'all' | 'pending' | 'confirmed')}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700"
        >
          <option value="all">Pgto: Todos</option>
          <option value="pending">Pgto: Aguardando</option>
          <option value="confirmed">Pgto: Confirmado</option>
        </select>
      </div>

      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <th className="py-3 px-4">Pedido</th>
              <th className="py-3 px-4">Cliente · Origem</th>
              <th className="py-3 px-4">Pagamento</th>
              <th className="py-3 px-4">Status Atual</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/60 text-sm">
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                  Nenhum pedido encontrado para os filtros aplicados.
                </td>
              </tr>
            ) : (
              filteredOrders.map((o) => {
                const cust = o.customerId ? customersMap[o.customerId] : undefined;
                const waText = `Olá ${o.customerName}! Atualização do seu pedido ${o.orderNumber} (${company?.tradeName || 'nossa equipe'}): status atual "${o.status}" · Total ${formatCurrency(o.total, company?.currency)}${o.trackingCode ? ` · Rastreio: ${o.trackingCode}` : ''}.`;
                const waHref =
                  buildWhatsAppDirectUrl(cust?.whatsapp || cust?.phone, company?.tradeName, waText) ||
                  `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;
                const menuItems: TableActionItem[] = [
                  ...(o.paymentStatus !== 'confirmed'
                    ? [
                        {
                          key: 'manage',
                          label: 'Gerenciar rastreio e arte',
                          icon: <Truck className="w-3.5 h-3.5" />,
                          onClick: () => openManage(o),
                        },
                        {
                          key: 'pix',
                          label: 'Gerar cobrança PIX',
                          icon: <QrCode className="w-3.5 h-3.5" />,
                          onClick: () => setPixOrder(o),
                          tone: 'emerald' as const,
                        },
                      ]
                    : [
                        {
                          key: 'receipt',
                          label: 'Nota de Venda (Não Fiscal)',
                          icon: <ReceiptText className="w-3.5 h-3.5" />,
                          onClick: () => generateSalesReceiptPdf(company, o),
                          tone: 'emerald' as const,
                        },
                      ]),
                  {
                    key: 'order-pdf',
                    label: 'Pedido Oficial (PDF)',
                    icon: <FileDown className="w-3.5 h-3.5" />,
                    onClick: () => {
                      void generateOrderPdf(company, o);
                    },
                  },
                  {
                    key: 'whatsapp',
                    label: 'Atualizar via WhatsApp',
                    icon: <MessageCircle className="w-3.5 h-3.5" />,
                    href: waHref,
                    tone: 'emerald',
                    dividerBefore: true,
                  },
                ];
                return (
                  <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono-num">
                      <p className="font-semibold text-slate-900">{o.orderNumber}</p>
                      <p className="text-xs text-slate-500">{formatDate(o.createdAt)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{o.customerName}</p>
                      <p className="text-xs text-slate-500">
                        {o.source === 'store' ? 'Loja Virtual' : o.source === 'quote' ? 'Orçamento' : 'ERP / Balcão'}
                        {o.artApproved ? ' · Arte Aprovada' : o.artFileUrl ? ' · Arte Enviada' : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-medium text-slate-800">{o.paymentMethod}</p>
                      <p className={o.paymentStatus === 'confirmed' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        {o.paymentStatus === 'confirmed' ? 'Confirmado' : 'Aguardando'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-800">{o.status}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                      {formatCurrency(o.total, company?.currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {o.paymentStatus !== 'confirmed' ? (
                          <button
                            type="button"
                            onClick={() => confirmPayment(o.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirmar Pgto
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openManage(o)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                            Gerenciar
                          </button>
                        )}
                        <TableActionMenu
                          ariaLabel={`Mais ações para pedido ${o.orderNumber}`}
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

      {pixOrder && (
        <PixPaymentModal
          company={company}
          amount={pixOrder.total}
          referenceCode={pixOrder.orderNumber}
          description={`Pedido ${pixOrder.orderNumber} ${pixOrder.customerName}`}
          title={`Cobrança PIX — Pedido ${pixOrder.orderNumber}`}
          subtitle={`Cliente: ${pixOrder.customerName} · Valor e dados preenchidos automaticamente`}
          onClose={() => setPixOrder(null)}
        />
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={saveOrderUpdate} className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <h3 className="text-base font-semibold text-zinc-900">
                Atualizar Pedido {selectedOrder.orderNumber}
              </h3>
              <button type="button" onClick={() => setSelectedOrder(null)} className="text-zinc-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Status do Pedido</label>
              <select
                value={trackingForm.status}
                onChange={(e) => setTrackingForm({ ...trackingForm, status: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
              >
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1">Transportadora</label>
                <input
                  value={trackingForm.carrier}
                  onChange={(e) => setTrackingForm({ ...trackingForm, carrier: e.target.value })}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  placeholder="Correios / Jadlog"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1">Código de Rastreio</label>
                <input
                  value={trackingForm.trackingCode}
                  onChange={(e) => setTrackingForm({ ...trackingForm, trackingCode: e.target.value })}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
                />
              </div>
            </div>
            <BrandImagePicker
              label="Prévia da Arte (para aprovação no Portal do Cliente)"
              helperText="Carregue a imagem da prova digital do computador ou cole a URL da web."
              value={trackingForm.artPreviewUrl}
              onChange={(nextVal) => setTrackingForm({ ...trackingForm, artPreviewUrl: nextVal })}
              variant="artwork"
              companyName={company?.tradeName || 'Pedido'}
              compact
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedOrder(null)} className="px-4 py-2 text-xs text-zinc-600 cursor-pointer">
                Cancelar
              </button>
              <button type="submit" className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer">
                Salvar & Sincronizar Portal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 5. PEDIDOS DE COMPRA (MÓDULO PROFISSIONAL)
// ============================================================
export { PurchaseOrdersModulePro as PurchaseOrdersModule } from './PurchaseOrdersModulePro.tsx';

// ============================================================
// 6. CONTROLE DE PRODUÇÃO GRÁFICA (9 ETAPAS + SYNC PORTAL)
// ============================================================
export const ProductionModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [ops, setOps] = useState<ProductionOrder[]>([]);
  const [ordersMap, setOrdersMap] = useState<Record<number, Order>>({});
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [prodRes, ordRes] = await Promise.all([
      authFetch('/api/production', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/orders', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (prodRes.ok) setOps((await prodRes.json()).productionOrders || []);
    if (ordRes.ok) {
      const ords: Order[] = (await ordRes.json()).orders || [];
      const map: Record<number, Order> = {};
      ords.forEach((o) => {
        map[o.id] = o;
      });
      setOrdersMap(map);
    }
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const updateStage = async (op: ProductionOrder, nextStage: string, consumeMaterials = false) => {
    const res = await authFetch(`/api/production/${op.id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ stage: nextStage, consumeMaterials }),
    });
    if (res.ok) {
      setMsg(
        `Ordem ${op.opNumber} movida para "${nextStage}" e sincronizada com o acompanhamento do cliente.`,
      );
      await load();
    }
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const getDeadlineFlag = (op: ProductionOrder): 'overdue' | 'today' | 'ok' => {
    if (!op.deadline || op.stage === 'Concluído' || op.stage === 'Enviado') return 'ok';
    const d = String(op.deadline).slice(0, 10);
    if (d < todayIso) return 'overdue';
    if (d === todayIso) return 'today';
    return 'ok';
  };

  const overdueCount = ops.filter((op) => getDeadlineFlag(op) === 'overdue').length;
  const dueTodayCount = ops.filter((op) => getDeadlineFlag(op) === 'today').length;

  const filteredOps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ops.filter((op) => {
      if (stageFilter !== 'all' && op.stage !== stageFilter) return false;
      if (onlyOverdue && getDeadlineFlag(op) !== 'overdue') return false;
      if (!q) return true;
      return (
        (op.opNumber || '').toLowerCase().includes(q) ||
        (op.orderNumber || '').toLowerCase().includes(q) ||
        (op.productName || '').toLowerCase().includes(q) ||
        (op.assignedTo || '').toLowerCase().includes(q)
      );
    });
  }, [ops, searchQuery, stageFilter, onlyOverdue]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Controle de Produção Gráfica
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Alterne entre Lista e Quadro Kanban, monitore prazos críticos e imprima a Ficha OS para o chão de fábrica.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-900/6 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-all ${
              viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" />
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-all ${
              viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" />
            Kanban
          </button>
        </div>
      </div>

      {(overdueCount > 0 || dueTodayCount > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="font-medium">
            {overdueCount > 0 && (
              <strong className="text-red-700 mr-2">{overdueCount} OP(s) com prazo atrasado</strong>
            )}
            {dueTodayCount > 0 && <span>{dueTodayCount} OP(s) vencendo hoje</span>}
          </span>
          {overdueCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyOverdue((v) => !v)}
              className={`ml-auto rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                onlyOverdue
                  ? 'bg-red-700 text-white'
                  : 'border border-red-300 bg-white text-red-700 hover:bg-red-50'
              }`}
            >
              {onlyOverdue ? 'Mostrando só atrasadas' : 'Filtrar só atrasadas'}
            </button>
          )}
        </div>
      )}

      {msg && (
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800">
          {msg}
        </div>
      )}

      {/* Barra de Busca e Filtro de Etapa */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar OP por número, pedido, produto ou responsável..."
            className="w-full rounded-lg border border-zinc-300 bg-white pl-9 pr-8 py-2 text-xs text-zinc-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {viewMode === 'list' && (
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700"
          >
            <option value="all">Todas as etapas ({ops.length})</option>
            {PRODUCTION_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        )}
      </div>

      {filteredOps.length === 0 ? (
        <div className="rounded-2xl erp-glass-card p-10 text-center text-sm text-slate-500">
          {ops.length === 0
            ? 'Nenhuma ordem de produção ativa. Elas são geradas automaticamente ao confirmar o pagamento de um pedido.'
            : 'Nenhuma ordem de produção corresponde aos filtros selecionados.'}
        </div>
      ) : viewMode === 'kanban' ? (
        <div className="overflow-x-auto pb-3">
          <div className="flex gap-3 min-w-max">
            {PRODUCTION_STAGES.map((stage) => {
              const stageOps = filteredOps.filter((op) => op.stage === stage);
              const nextStage = PRODUCTION_STAGES[PRODUCTION_STAGES.indexOf(stage) + 1];
              return (
                <div
                  key={stage}
                  className="w-72 shrink-0 rounded-2xl erp-glass-card flex flex-col max-h-[72vh] overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-200/70 flex items-center justify-between bg-white/70">
                    <span className="text-xs font-bold text-slate-800 truncate">{stage}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-mono-num font-bold text-slate-700">
                      {stageOps.length}
                    </span>
                  </div>
                  <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                    {stageOps.length === 0 ? (
                      <p className="text-[11px] text-slate-400 text-center py-6">Sem OPs nesta etapa</p>
                    ) : (
                      stageOps.map((op) => {
                        const flag = getDeadlineFlag(op);
                        const linkedOrder = op.orderId ? ordersMap[op.orderId] : undefined;
                        return (
                          <div
                            key={op.id}
                            className={`rounded-xl border bg-white p-3 space-y-2.5 shadow-xs ${
                              flag === 'overdue'
                                ? 'border-red-300 ring-1 ring-red-200'
                                : flag === 'today'
                                  ? 'border-amber-300'
                                  : 'border-slate-200/80'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[10px] font-mono-num">
                              <span className="font-bold text-slate-900">{op.opNumber}</span>
                              {flag === 'overdue' ? (
                                <span className="rounded bg-red-100 px-1.5 py-0.5 font-bold text-red-700">
                                  ATRASADA
                                </span>
                              ) : flag === 'today' ? (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-800">
                                  VENCE HOJE
                                </span>
                              ) : (
                                <span className="text-slate-500">{formatDate(op.deadline)}</span>
                              )}
                            </div>
                            <div>
                              <p className="text-xs font-semibold text-slate-900 leading-snug">
                                {op.productName} ({op.quantity} un.)
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                Pedido {op.orderNumber || 'Avulso'} · {op.assignedTo}
                              </p>
                            </div>
                            <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => generateProductionOrderPdf(company, op, linkedOrder)}
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-blue-800 hover:bg-blue-100 transition-colors cursor-pointer"
                              >
                                <FileDown className="w-3 h-3" />
                                OS PDF
                              </button>
                              {nextStage && (
                                <button
                                  type="button"
                                  onClick={() => updateStage(op, nextStage)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-2.5 py-1 text-[10px] font-semibold text-white transition-colors cursor-pointer"
                                  title={`Avançar para ${nextStage}`}
                                >
                                  Avançar
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOps.map((op) => {
            const stageIdx = Math.max(0, PRODUCTION_STAGES.indexOf(op.stage));
            const nextStage = PRODUCTION_STAGES[stageIdx + 1];
            const consumed = parseJsonSafe<any[]>(op.materialsConsumedJson, []);
            const linkedOrder = op.orderId ? ordersMap[op.orderId] : undefined;
            const flag = getDeadlineFlag(op);

            return (
              <div
                key={op.id}
                className={`rounded-2xl erp-glass-card p-5 space-y-4 ${
                  flag === 'overdue'
                    ? 'ring-1 ring-red-300'
                    : flag === 'today'
                      ? 'ring-1 ring-amber-300'
                      : ''
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-num">
                      <span className="font-semibold text-slate-900">{op.opNumber}</span>
                      <span>·</span>
                      <span>Pedido {op.orderNumber || 'Avulso'}</span>
                      <span>·</span>
                      <span>Prazo: {formatDate(op.deadline)}</span>
                      {flag === 'overdue' && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                          ATRASADA
                        </span>
                      )}
                      {flag === 'today' && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          VENCE HOJE
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                      {op.productName} ({op.quantity} un.)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Responsável: {op.assignedTo} · Custo Real: {formatCurrency(op.realCost, company?.currency)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={op.stage}
                      onChange={(e) => updateStage(op, e.target.value)}
                      className="rounded-xl border border-slate-200/90 px-3 py-1.5 text-xs bg-white font-medium text-slate-700"
                    >
                      {PRODUCTION_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => generateProductionOrderPdf(company, op, linkedOrder)}
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Ficha OS (PDF)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStage(op, op.stage, true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/85 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white transition-colors cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Baixar Insumos
                    </button>
                    {nextStage && (
                      <button
                        type="button"
                        onClick={() => updateStage(op, nextStage)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                      >
                        Avançar: {nextStage}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Bar across 9 graphic stages */}
                <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5">
                  {PRODUCTION_STAGES.map((st, idx) => (
                    <div key={st} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          idx <= stageIdx ? 'bg-[var(--theme-accent)]' : 'bg-slate-200'
                        }`}
                      />
                      <p
                        className={`text-[10px] truncate ${
                          idx === stageIdx ? 'font-semibold text-slate-900' : 'text-slate-400'
                        }`}
                        title={st}
                      >
                        {st}
                      </p>
                    </div>
                  ))}
                </div>

                {consumed.length > 0 && (
                  <p className="text-xs text-slate-500 border-t border-slate-200/60 pt-2">
                    Insumos baixados:{' '}
                    {consumed.map((c, i) => `${c.material} (${c.qty} ${c.unit})`).join(' · ')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
