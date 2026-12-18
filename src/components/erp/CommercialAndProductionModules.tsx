import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  FileDown,
  Kanban,
  LayoutList,
  MessageCircle,
  Plus,
  Printer,
  QrCode,
  Search,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import {
  formatCurrency,
  formatDate,
  parseJsonSafe,
  PRODUCTION_STAGES,
} from '../../lib/format.ts';
import {
  generateProductionOrderPdf,
  generateQuotePdf,
} from '../../lib/pdfExport.ts';
import { PixPaymentModal } from '../PixPaymentCard.tsx';
import { TableActionMenu } from './TableActionMenu.tsx';
import type {
  Company,
  Customer,
  Order,
  Product,
  ProductionOrder,
  Quote,
} from '../../types.ts';

// ============================================================
// 1. CLIENTES (CRM PROFISSIONAL PF/PJ INTEGRADO)
// ============================================================
export { CustomersModulePro as CustomersModule } from './CustomersModulePro.tsx';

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
// 4. PEDIDOS DE VENDA (CENTRAL OMNICHANNEL PRO + COMISSÕES)
// ============================================================
export { SalesOrdersModulePro as SalesOrdersModule } from './SalesOrdersModulePro.tsx';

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
