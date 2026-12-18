import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  History,
  Pencil,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  Truck,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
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
  generatePurchaseOrderPdf,
  generateQuotePdf,
  generateSalesReceiptPdf,
} from '../../lib/pdfExport.ts';
import { PixPaymentModal } from '../PixPaymentCard.tsx';
import { BrandImagePicker } from './BrandImagePicker.tsx';
import type {
  Company,
  Customer,
  Order,
  Product,
  ProductionOrder,
  PurchaseOrder,
  Quote,
  RawMaterial,
  Supplier,
} from '../../types.ts';

// ============================================================
// 1. CLIENTES (ERP + LOJA VIRTUAL INTEGRADOS)
// ============================================================
export const CustomersModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Cadastro de Clientes</h1>
          <p className="text-sm text-zinc-500">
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={openNewCustomer}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-xl border border-zinc-200 bg-white p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-3 flex items-center justify-between border-b border-zinc-100 pb-2">
            <h2 className="text-sm font-semibold text-zinc-900">
              {editingCustomerId ? 'Editar Cliente' : 'Cadastrar Novo Cliente'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingCustomerId(null);
              }}
              className="text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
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
            <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">
              {editingCustomerId ? 'Atualizar Cliente' : 'Salvar Cliente'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Cliente</th>
              <th className="py-3 px-4">Contato</th>
              <th className="py-3 px-4">Grupo · Condição</th>
              <th className="py-3 px-4 text-right">Limite Crédito</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {customers.map((c) => (
              <tr key={c.id} className="hover:bg-zinc-50/70">
                <td className="py-3 px-4">
                  <p className="font-medium text-zinc-900">{c.name}</p>
                  <p className="text-xs text-zinc-500 font-mono-num">
                    {c.code} {c.document ? `· ${c.document}` : ''}
                  </p>
                </td>
                <td className="py-3 px-4 text-xs text-zinc-600">
                  <p>{c.email || '—'}</p>
                  <p>{c.whatsapp || c.phone || '—'}</p>
                </td>
                <td className="py-3 px-4 text-xs text-zinc-600">
                  {c.customerGroup} · {c.paymentTerms}
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-zinc-900">
                  {formatCurrency(c.creditLimit, company?.currency)}
                </td>
                <td className="py-3 px-4 text-right">
                  <div className="inline-flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openEditCustomer(c)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-4 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => openHistory(c)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-4 cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                      Histórico
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-xl bg-white p-6 max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-zinc-900">{historyModal.customer.name}</h3>
                <p className="text-xs text-zinc-500">
                  {historyModal.customer.email} · {historyModal.customer.city}/{historyModal.customer.state}
                </p>
              </div>
              <button type="button" onClick={() => setHistoryModal(null)} className="p-1 text-zinc-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-zinc-700 uppercase mb-2">
                Pedidos ({historyModal.data.orders.length})
              </h4>
              {historyModal.data.orders.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhum pedido registrado.</p>
              ) : (
                <div className="divide-y divide-zinc-100 text-xs">
                  {historyModal.data.orders.map((o: Order) => (
                    <div key={o.id} className="py-2 flex items-center justify-between">
                      <span>{o.orderNumber} · {o.status}</span>
                      <span className="font-mono-num font-semibold">{formatCurrency(o.total, company?.currency)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h4 className="text-xs font-semibold text-zinc-700 uppercase mb-2">
                Orçamentos ({historyModal.data.quotes.length})
              </h4>
              {historyModal.data.quotes.length === 0 ? (
                <p className="text-xs text-zinc-500">Nenhum orçamento registrado.</p>
              ) : (
                <div className="divide-y divide-zinc-100 text-xs">
                  {historyModal.data.quotes.map((q: Quote) => (
                    <div key={q.id} className="py-2 flex items-center justify-between">
                      <span>{q.quoteNumber} · {q.status}</span>
                      <span className="font-mono-num font-semibold">{formatCurrency(q.total, company?.currency)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 2. FORNECEDORES
// ============================================================
export const SuppliersModule: React.FC<{ tenantId: number }> = ({ tenantId }) => {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<number | null>(null);
  const emptySupplierForm = {
    legalName: '',
    tradeName: '',
    cnpj: '',
    email: '',
    whatsapp: '',
    commercialContact: '',
    suppliedProductsText: '',
    paymentTerms: '30 dias',
    leadTimeDays: 5,
  };
  const [form, setForm] = useState(emptySupplierForm);

  const load = async () => {
    const res = await authFetch('/api/suppliers', { headers: { 'x-tenant-id': String(tenantId) } });
    if (res.ok) setSuppliers((await res.json()).suppliers || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const openNewSupplier = () => {
    setEditingSupplierId(null);
    setForm(emptySupplierForm);
    setShowForm(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSupplierId(s.id);
    setForm({
      legalName: s.legalName || '',
      tradeName: s.tradeName || '',
      cnpj: s.cnpj || '',
      email: s.email || '',
      whatsapp: s.whatsapp || s.phone || '',
      commercialContact: s.commercialContact || '',
      suppliedProductsText: s.suppliedProductsText || '',
      paymentTerms: s.paymentTerms || '30 dias',
      leadTimeDays: Number(s.leadTimeDays || 5),
    });
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editingSupplierId ? `/api/suppliers/${editingSupplierId}` : '/api/suppliers';
    const method = editingSupplierId ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setShowForm(false);
      setEditingSupplierId(null);
      setForm(emptySupplierForm);
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Cadastro de Fornecedores</h1>
          <p className="text-sm text-zinc-500">
            Fornecedores de papéis especiais, tintas, vinis e embalagens integrados às compras.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewSupplier}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo Fornecedor
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="rounded-xl border border-zinc-200 bg-white p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-3 flex items-center justify-between border-b border-zinc-100 pb-2">
            <h2 className="text-sm font-semibold text-zinc-900">
              {editingSupplierId ? 'Editar Fornecedor' : 'Cadastrar Novo Fornecedor'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingSupplierId(null);
              }}
              className="text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <input required placeholder="Razão Social *" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input required placeholder="Nome Fantasia *" value={form.tradeName} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="CNPJ" value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="Contato Comercial" value={form.commercialContact} onChange={(e) => setForm({ ...form, commercialContact: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="E-mail" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="WhatsApp" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="Insumos fornecidos" value={form.suppliedProductsText} onChange={(e) => setForm({ ...form, suppliedProductsText: e.target.value })} className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input type="number" placeholder="Prazo entrega (dias)" value={form.leadTimeDays} onChange={(e) => setForm({ ...form, leadTimeDays: Number(e.target.value) })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <div className="md:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingSupplierId(null);
              }}
              className="px-4 py-2 text-xs text-zinc-600 cursor-pointer"
            >
              Cancelar
            </button>
            <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">
              {editingSupplierId ? 'Atualizar Fornecedor' : 'Salvar Fornecedor'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Fornecedor</th>
              <th className="py-3 px-4">Contato</th>
              <th className="py-3 px-4">Produtos Fornecidos</th>
              <th className="py-3 px-4 text-right">Condição · Prazo</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {suppliers.map((s) => (
              <tr key={s.id} className="hover:bg-zinc-50/70">
                <td className="py-3 px-4">
                  <p className="font-medium text-zinc-900">{s.tradeName}</p>
                  <p className="text-xs text-zinc-500 font-mono-num">{s.code} · {s.cnpj}</p>
                </td>
                <td className="py-3 px-4 text-xs text-zinc-600">
                  <p>{s.commercialContact}</p>
                  <p>{s.email} · {s.whatsapp}</p>
                </td>
                <td className="py-3 px-4 text-xs text-zinc-600 max-w-xs">{s.suppliedProductsText}</td>
                <td className="py-3 px-4 text-right text-xs text-zinc-700 font-mono-num">
                  {s.paymentTerms} · {s.leadTimeDays}d
                </td>
                <td className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => openEditSupplier(s)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-4 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Orçamentos Comerciais</h1>
          <p className="text-sm text-zinc-500">
            Emita orçamentos com a identidade visual da empresa em PDF e converta em pedido de venda com 1 clique.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo Orçamento
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800">
          {msg}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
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
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs text-zinc-600 cursor-pointer">Cancelar</button>
            <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">Emitir Orçamento</button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Nº / Data</th>
              <th className="py-3 px-4">Cliente</th>
              <th className="py-3 px-4">Validade · Status</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {quotes.map((q) => (
              <tr key={q.id}>
                <td className="py-3 px-4 font-mono-num">
                  <p className="font-semibold text-zinc-900">{q.quoteNumber}</p>
                  <p className="text-xs text-zinc-500">{formatDate(q.createdAt)}</p>
                </td>
                <td className="py-3 px-4 font-medium text-zinc-800">{q.customerName}</td>
                <td className="py-3 px-4 text-xs text-zinc-600">
                  Válido até {formatDate(q.validUntil)} · <span className="font-medium capitalize">{q.status}</span>
                </td>
                <td className="py-3 px-4 text-right font-mono-num font-semibold text-zinc-900">
                  {formatCurrency(q.total, company?.currency)}
                </td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setPixQuote(q)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    PIX
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void generateQuotePdf(company, q);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 underline cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF
                  </button>
                  {!q.convertedOrderId && (
                    <button
                      type="button"
                      onClick={() => handleConvert(q.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                    >
                      Converter em Pedido
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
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
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [pixOrder, setPixOrder] = useState<Order | null>(null);
  const [recentlyPaidOrder, setRecentlyPaidOrder] = useState<Order | null>(null);
  const [trackingForm, setTrackingForm] = useState({ status: '', trackingCode: '', carrier: '', artPreviewUrl: '' });
  const [msg, setMsg] = useState('');

  const load = async () => {
    const res = await authFetch('/api/orders', { headers: { 'x-tenant-id': String(tenantId) } });
    if (res.ok) setOrders((await res.json()).orders || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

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
          <h1 className="text-2xl font-bold text-zinc-900">Pedidos de Venda</h1>
          <p className="text-sm text-zinc-500">
            Todas as vendas da Loja Virtual, Orçamentos convertidos e lançamentos do ERP em um único fluxo.
          </p>
        </div>
        <button
          type="button"
          disabled={orders.length === 0}
          onClick={() =>
            exportToExcel(
              `pedidos-venda-${new Date().toISOString().slice(0, 10)}`,
              orders.map((o) => ({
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
          Exportar Excel
        </button>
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

      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Pedido</th>
              <th className="py-3 px-4">Cliente · Origem</th>
              <th className="py-3 px-4">Pagamento</th>
              <th className="py-3 px-4">Status Atual</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-zinc-50/70">
                <td className="py-3 px-4 font-mono-num">
                  <p className="font-semibold text-zinc-900">{o.orderNumber}</p>
                  <p className="text-xs text-zinc-500">{formatDate(o.createdAt)}</p>
                </td>
                <td className="py-3 px-4">
                  <p className="font-medium text-zinc-900">{o.customerName}</p>
                  <p className="text-xs text-zinc-500">
                    {o.source === 'store' ? 'Loja Virtual' : o.source === 'quote' ? 'Orçamento' : 'ERP'}
                    {o.artApproved ? ' · Arte Aprovada' : o.artFileUrl ? ' · Arte Enviada' : ''}
                  </p>
                </td>
                <td className="py-3 px-4 text-xs">
                  <p className="font-medium text-zinc-800">{o.paymentMethod}</p>
                  <p className={o.paymentStatus === 'confirmed' ? 'text-emerald-700' : 'text-amber-700'}>
                    {o.paymentStatus === 'confirmed' ? 'Confirmado' : 'Aguardando'}
                  </p>
                </td>
                <td className="py-3 px-4 text-xs font-medium text-zinc-800">{o.status}</td>
                <td className="py-3 px-4 text-right font-mono-num font-semibold text-zinc-900">
                  {formatCurrency(o.total, company?.currency)}
                </td>
                <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                  {o.paymentStatus !== 'confirmed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPixOrder(o)}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-700 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        PIX
                      </button>
                      <button
                        type="button"
                        onClick={() => confirmPayment(o.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Confirmar Pgto
                      </button>
                    </>
                  )}
                  {o.paymentStatus === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => generateSalesReceiptPdf(company, o)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                      title="Emitir Nota de Venda no padrão DANFE (Sem Valor Fiscal)"
                    >
                      <ReceiptText className="w-3.5 h-3.5" />
                      Nota de Venda
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openManage(o)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 underline cursor-pointer"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Gerenciar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void generateOrderPdf(company, o);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 underline cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Pedido Oficial
                  </button>
                </td>
              </tr>
            ))}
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
              <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">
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
// 5. PEDIDOS DE COMPRA (COTAÇÃO + RECEBIMENTO AUTOMÁTICO)
// ============================================================
export const PurchaseOrdersModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({
    supplierId: '',
    rawMaterialId: '',
    quantity: 50,
    unitCost: 15,
    freight: 35,
    paymentTerms: '30 dias',
    notes: '',
  });

  const load = async () => {
    const [poRes, sRes, rmRes] = await Promise.all([
      authFetch('/api/purchases', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/suppliers', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/raw-materials', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (poRes.ok) setPos((await poRes.json()).purchaseOrders || []);
    if (sRes.ok) setSuppliers((await sRes.json()).suppliers || []);
    if (rmRes.ok) setRawMaterials((await rmRes.json()).rawMaterials || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const rm = rawMaterials.find((r) => String(r.id) === form.rawMaterialId);
    const res = await authFetch('/api/purchases', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({
        supplierId: Number(form.supplierId),
        freight: Number(form.freight),
        paymentTerms: form.paymentTerms,
        notes: form.notes,
        items: [
          {
            rawMaterialId: rm?.id ?? null,
            description: rm?.description || 'Insumo gráfico',
            quantity: Number(form.quantity),
            unitCost: Number(form.unitCost),
            total: Number(form.quantity) * Number(form.unitCost),
          },
        ],
      }),
    });
    if (res.ok) {
      setShowForm(false);
      setMsg('Pedido de compra emitido.');
      await load();
    }
  };

  const handleReceive = async (id: number) => {
    const res = await authFetch(`/api/purchases/${id}/receive`, {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    const json = await res.json();
    if (res.ok) {
      setMsg('Mercadoria recebida! Estoque, Custo Médio e Contas a Pagar atualizados automaticamente.');
      await load();
    } else {
      setMsg(json.error || 'Erro ao receber compra.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Pedidos de Compra & Cotações</h1>
          <p className="text-sm text-zinc-500">
            Ao confirmar o recebimento, o sistema dá entrada no estoque, recalcula o custo médio e lança Contas a Pagar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(!showForm)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo Pedido de Compra
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800">
          {msg}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="rounded-xl border border-zinc-200 bg-white p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          <select required value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
            <option value="">Fornecedor *</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.tradeName}</option>
            ))}
          </select>
          <select required value={form.rawMaterialId} onChange={(e) => {
            const rm = rawMaterials.find((r) => String(r.id) === e.target.value);
            setForm({ ...form, rawMaterialId: e.target.value, unitCost: rm?.acquisitionCost ?? 15 });
          }} className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
            <option value="">Matéria-Prima *</option>
            {rawMaterials.map((r) => (
              <option key={r.id} value={r.id}>{r.code} — {r.description} (Saldo: {r.quantity} {r.unit})</option>
            ))}
          </select>
          <input type="number" required placeholder="Quantidade" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <input type="number" step="0.01" required placeholder="Custo Unitário" value={form.unitCost} onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <input type="number" step="0.01" placeholder="Frete" value={form.freight} onChange={(e) => setForm({ ...form, freight: Number(e.target.value) })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <div className="md:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs text-zinc-600 cursor-pointer">Cancelar</button>
            <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">Emitir Pedido de Compra</button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Nº Compra</th>
              <th className="py-3 px-4">Fornecedor</th>
              <th className="py-3 px-4">Status · Previsão</th>
              <th className="py-3 px-4 text-right">Total</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {pos.map((po) => (
              <tr key={po.id}>
                <td className="py-3 px-4 font-mono-num font-semibold text-zinc-900">{po.poNumber}</td>
                <td className="py-3 px-4 text-zinc-800">{po.supplierName}</td>
                <td className="py-3 px-4 text-xs text-zinc-600">
                  <span className="font-medium capitalize">{po.status}</span> · Prev. {formatDate(po.expectedDate)}
                </td>
                <td className="py-3 px-4 text-right font-mono-num font-semibold">
                  {formatCurrency(po.total, company?.currency)}
                </td>
                <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => generatePurchaseOrderPdf(company, po)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 underline cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    PDF
                  </button>
                  {po.status !== 'received' && (
                    <button
                      type="button"
                      onClick={() => handleReceive(po.id)}
                      className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      Confirmar Recebimento
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ============================================================
// 6. CONTROLE DE PRODUÇÃO GRÁFICA (9 ETAPAS + SYNC PORTAL)
// ============================================================
export const ProductionModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [ops, setOps] = useState<ProductionOrder[]>([]);
  const [ordersMap, setOrdersMap] = useState<Record<number, Order>>({});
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900">Controle de Produção Gráfica</h1>
        <p className="text-sm text-zinc-500">
          Acompanhe cada etapa de impressão e acabamento. Imprima a Ficha OS com arte e checklist para o chão de fábrica.
        </p>
      </div>

      {msg && (
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800">
          {msg}
        </div>
      )}

      {ops.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
          Nenhuma ordem de produção ativa. Elas são geradas automaticamente ao confirmar o pagamento de um pedido.
        </div>
      ) : (
        <div className="space-y-4">
          {ops.map((op) => {
            const stageIdx = Math.max(0, PRODUCTION_STAGES.indexOf(op.stage));
            const nextStage = PRODUCTION_STAGES[stageIdx + 1];
            const consumed = parseJsonSafe<any[]>(op.materialsConsumedJson, []);
            const linkedOrder = op.orderId ? ordersMap[op.orderId] : undefined;

            return (
              <div key={op.id} className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-zinc-500 font-mono-num">
                      <span className="font-semibold text-zinc-900">{op.opNumber}</span>
                      <span>·</span>
                      <span>Pedido {op.orderNumber || 'Avulso'}</span>
                      <span>·</span>
                      <span>Prazo: {formatDate(op.deadline)}</span>
                    </div>
                    <h3 className="text-base font-semibold text-zinc-900 mt-0.5">
                      {op.productName} ({op.quantity} un.)
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Responsável: {op.assignedTo} · Custo Real: {formatCurrency(op.realCost, company?.currency)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={op.stage}
                      onChange={(e) => updateStage(op, e.target.value)}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs bg-white font-medium"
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
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Ficha OS (PDF)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStage(op, op.stage, true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Baixar Insumos
                    </button>
                    {nextStage && (
                      <button
                        type="button"
                        onClick={() => updateStage(op, nextStage)}
                        className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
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
                        className={`h-1.5 rounded-full ${
                          idx <= stageIdx ? 'bg-zinc-900' : 'bg-zinc-200'
                        }`}
                      />
                      <p
                        className={`text-[10px] truncate ${
                          idx === stageIdx ? 'font-semibold text-zinc-900' : 'text-zinc-400'
                        }`}
                        title={st}
                      >
                        {st}
                      </p>
                    </div>
                  ))}
                </div>

                {consumed.length > 0 && (
                  <p className="text-xs text-zinc-500 border-t border-zinc-100 pt-2">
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
