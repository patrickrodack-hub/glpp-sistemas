import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  FileSpreadsheet,
  Plus,
  QrCode,
  ReceiptText,
  Save,
  Share2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { buildTenantUrl } from '../../lib/api.ts';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatDate, parseJsonSafe } from '../../lib/format.ts';
import { parseSocialLinks } from '../../lib/socialLinks.ts';
import {
  exportToExcel,
  generateOrderPdf,
  generateReportPdf,
  generateSalesReceiptPdf,
} from '../../lib/pdfExport.ts';
import { getCompanyPixConfig, PIX_KEY_TYPE_LABELS } from '../../lib/pix.ts';
import { PixPaymentCard, PixPaymentModal } from '../PixPaymentCard.tsx';
import { BrandImagePicker } from './BrandImagePicker.tsx';
import type {
  BudgetComparisonRow,
  Company,
  DbUser,
  FinancialTransaction,
  Order,
  PixKeyType,
} from '../../types.ts';

// ============================================================
// 1. CONTROLE FINANCEIRO (AP, AR, FLUXO DE CAIXA, DRE)
// ============================================================
export const FinanceModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [txs, setTxs] = useState<FinancialTransaction[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [filter, setFilter] = useState<'all' | 'receivable' | 'payable'>('all');
  const [showForm, setShowForm] = useState(false);
  const [pixTx, setPixTx] = useState<FinancialTransaction | null>(null);
  const [form, setForm] = useState({
    type: 'payable' as 'payable' | 'receivable',
    category: 'Despesas Operacionais',
    costCenter: 'Administrativo',
    expenseNature: 'fixa',
    description: '',
    amount: 0,
    dueDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'PIX',
    status: 'pending',
  });

  const load = async () => {
    const res = await authFetch('/api/finance', { headers: { 'x-tenant-id': String(tenantId) } });
    if (res.ok) {
      const json = await res.json();
      setTxs(json.transactions || []);
      setSummary(json.summary || null);
    }
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/finance', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setShowForm(false);
      setForm({ ...form, description: '', amount: 0 });
      await load();
    }
  };

  const markPaid = async (id: number) => {
    const res = await authFetch(`/api/finance/${id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ status: 'paid', reconciled: true }),
    });
    if (res.ok) await load();
  };

  const currency = company?.currency || 'BRL';
  const filtered = txs.filter((t) => (filter === 'all' ? true : t.type === filter));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Controle Financeiro & Fluxo de Caixa</h1>
          <p className="text-sm text-zinc-500">
            Contas a receber, contas a pagar, centros de custo, conciliação bancária e DRE vinculados aos pedidos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() =>
              exportToExcel(
                `financeiro-${new Date().toISOString().slice(0, 10)}`,
                filtered.map((t) => ({
                  Tipo: t.type === 'receivable' ? 'Receber' : 'Pagar',
                  Descricao: t.description,
                  Categoria: t.category,
                  CentroCusto: t.costCenter,
                  Vencimento: formatDate(t.dueDate),
                  Valor: t.amount,
                  Status: t.status === 'paid' ? 'Liquidado' : 'Pendente',
                  FormaPagamento: t.paymentMethod,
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
            onClick={() => setShowForm(!showForm)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Lançamento
          </button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Saldo em Caixa (Liquidado)</p>
            <p className="text-xl font-bold font-mono-num text-zinc-900 mt-1">
              {formatCurrency(summary.balance, currency)}
            </p>
            <p className="text-xs text-zinc-500 mt-1 tabular-nums">
              Entradas: {formatCurrency(summary.totalReceived, currency)} · Saídas:{' '}
              {formatCurrency(summary.totalPaid, currency)}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Contas a Receber (Pendente)</p>
            <p className="text-xl font-bold font-mono-num text-emerald-700 mt-1">
              {formatCurrency(summary.pendingReceivable, currency)}
            </p>
            <p className="text-xs text-zinc-500 mt-1 tabular-nums">
              Inadimplência: {formatCurrency(summary.overdueReceivable, currency)}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Contas a Pagar (Pendente)</p>
            <p className="text-xl font-bold font-mono-num text-red-700 mt-1">
              {formatCurrency(summary.pendingPayable, currency)}
            </p>
            <p className="text-xs text-zinc-500 mt-1">Fornecedores e despesas fixas</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Saldo Projetado</p>
            <p className="text-xl font-bold font-mono-num text-zinc-900 mt-1">
              {formatCurrency(summary.projectedBalance, currency)}
            </p>
            <p className="text-xs text-zinc-500 mt-1">Caixa atual + a receber − a pagar</p>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="rounded-xl border border-zinc-200 bg-white p-5 grid grid-cols-1 md:grid-cols-4 gap-3">
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as any })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
            <option value="payable">Conta a Pagar (Despesa)</option>
            <option value="receivable">Conta a Receber (Receita)</option>
          </select>
          <input required placeholder="Descrição *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input type="number" step="0.01" required placeholder="Valor (R$) *" value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <input placeholder="Categoria (Plano de Contas)" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="Centro de Custo" value={form.costCenter} onChange={(e) => setForm({ ...form, costCenter: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input type="date" required value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
            <option value="pending">Pendente</option>
            <option value="paid">Liquidado / Pago</option>
          </select>
          <div className="md:col-span-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-xs text-zinc-600 cursor-pointer">Cancelar</button>
            <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer">Registrar Lançamento</button>
          </div>
        </form>
      )}

      <div className="inline-flex items-center p-1 bg-zinc-100 rounded-lg border border-zinc-200/80">
        {(
          [
            ['all', 'Todos os Lançamentos'],
            ['receivable', 'Contas a Receber'],
            ['payable', 'Contas a Pagar'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filter === k ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Vencimento</th>
              <th className="py-3 px-4">Descrição · Origem</th>
              <th className="py-3 px-4">Plano / Centro</th>
              <th className="py-3 px-4">Situação</th>
              <th className="py-3 px-4 text-right">Valor</th>
              <th className="py-3 px-4 text-right">Baixa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {filtered.map((t) => (
              <tr key={t.id}>
                <td className="py-3 px-4 text-xs font-mono-num text-zinc-600">{formatDate(t.dueDate)}</td>
                <td className="py-3 px-4">
                  <p className="font-medium text-zinc-900">{t.description}</p>
                  <p className="text-xs text-zinc-500">
                    {t.paymentMethod} {t.totalInstallments > 1 ? `· Parcela ${t.installmentNumber}/${t.totalInstallments}` : ''} · {t.reconciled ? 'Conciliado' : 'Não conciliado'}
                  </p>
                </td>
                <td className="py-3 px-4 text-xs text-zinc-600">
                  {t.category} · {t.costCenter}
                </td>
                <td className="py-3 px-4 text-xs font-medium">
                  {t.status === 'paid' ? (
                    <span className="text-emerald-700">Liquidado</span>
                  ) : t.computedStatus === 'overdue' ? (
                    <span className="text-red-700">Vencido</span>
                  ) : (
                    <span className="text-amber-700">Pendente</span>
                  )}
                </td>
                <td
                  className={`py-3 px-4 text-right font-mono-num font-semibold ${
                    t.type === 'receivable' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {t.type === 'receivable' ? '+' : '-'} {formatCurrency(t.amount, currency)}
                </td>
                <td className="py-3 px-4 text-right">
                  {t.status !== 'paid' && (
                    <div className="inline-flex items-center justify-end gap-3">
                      {t.type === 'receivable' && (
                        <button
                          type="button"
                          onClick={() => setPixTx(t)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                          title="Gerar cobrança PIX com valor e dados completos"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          PIX
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => markPaid(t.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 underline cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Liquidar
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pixTx && (
        <PixPaymentModal
          company={company}
          amount={Math.max(0, Number(pixTx.amount || 0) - Number(pixTx.paidAmount || 0))}
          referenceCode={`FIN${pixTx.id}`}
          description={pixTx.description}
          title="Cobrança PIX — Conta a Receber"
          subtitle={`Lançamento #${pixTx.id} · Vencimento ${formatDate(pixTx.dueDate)}`}
          onClose={() => setPixTx(null)}
        />
      )}
    </div>
  );
};

// ============================================================
// 2. PLANEJAMENTO ORÇAMENTÁRIO (ORÇADO VS REALIZADO)
// ============================================================
export const BudgetPlanningModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, setRows] = useState<BudgetComparisonRow[]>([]);
  const [editMonth, setEditMonth] = useState(new Date().getMonth() + 1);
  const [targetForm, setTargetForm] = useState({
    targetRevenue: 25000,
    targetSalesCount: 45,
    targetProfit: 11000,
    targetExpenses: 8500,
    targetPurchases: 5000,
    targetInvestments: 2000,
    targetCashFlow: 9500,
  });
  const [msg, setMsg] = useState('');

  const load = async () => {
    const res = await authFetch(`/api/budgets?year=${year}`, {
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) setRows((await res.json()).comparison || []);
  };

  useEffect(() => {
    load();
  }, [tenantId, year]);

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/budgets', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ year, month: editMonth, ...targetForm }),
    });
    if (res.ok) {
      setMsg(`Meta orçamentária salva para ${String(editMonth).padStart(2, '0')}/${year}.`);
      await load();
    }
  };

  const currency = company?.currency || 'BRL';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Planejamento Orçamentário</h1>
          <p className="text-sm text-zinc-500">
            Defina metas mensais/anuais de faturamento, despesas e lucro comparadas aos valores realizados do banco.
          </p>
        </div>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-mono-num"
        >
          {[year - 1, year, year + 1].map((y) => (
            <option key={y} value={y}>
              Ano {y}
            </option>
          ))}
        </select>
      </div>

      {msg && (
        <div className="rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800">
          {msg}
        </div>
      )}

      {/* Orçado vs Realizado Chart */}
      <div className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-900 mb-4">
          Receita Prevista vs Receita Efetiva ({year})
        </h2>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
              <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#71717a' }} />
              <YAxis tick={{ fontSize: 11, fill: '#71717a' }} />
              <Tooltip formatter={(v: any) => formatCurrency(Number(v), currency)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="targetRevenue" name="Receita Orçada" fill="#a1a1aa" radius={[4, 4, 0, 0]} />
              <Bar
                dataKey="actualRevenue"
                name="Receita Realizada"
                fill={company?.primaryColor || '#1D4ED8'}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Editor for Monthly Targets */}
      <form onSubmit={handleSaveTarget} className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-semibold text-zinc-900">Definir / Atualizar Meta Mensal</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Mês</label>
            <select
              value={editMonth}
              onChange={(e) => setEditMonth(Number(e.target.value))}
              className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm bg-white"
            >
              {rows.map((r) => (
                <option key={r.month} value={r.month}>
                  {r.monthLabel}
                </option>
              ))}
            </select>
          </div>
          {[
            ['targetRevenue', 'Meta Faturamento'],
            ['targetExpenses', 'Meta Despesas'],
            ['targetProfit', 'Meta Lucro'],
            ['targetPurchases', 'Meta Compras'],
            ['targetInvestments', 'Investimentos'],
            ['targetCashFlow', 'Fluxo de Caixa'],
          ].map(([k, label]) => (
            <div key={k}>
              <label className="block text-[11px] text-zinc-500 mb-1">{label}</label>
              <input
                type="number"
                value={(targetForm as any)[k]}
                onChange={(e) => setTargetForm({ ...targetForm, [k]: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Salvar Meta do Mês
          </button>
        </div>
      </form>

      {/* Comparison Table */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Mês</th>
              <th className="py-3 px-4 text-right">Receita Orç.</th>
              <th className="py-3 px-4 text-right">Receita Real.</th>
              <th className="py-3 px-4 text-right">Despesa Orç.</th>
              <th className="py-3 px-4 text-right">Despesa Real.</th>
              <th className="py-3 px-4 text-right">Lucro Real.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm font-mono-num">
            {rows.map((r) => (
              <tr key={r.month}>
                <td className="py-2.5 px-4 font-sans font-medium text-zinc-900 capitalize">{r.monthLabel}</td>
                <td className="py-2.5 px-4 text-right text-zinc-500">{formatCurrency(r.targetRevenue, currency)}</td>
                <td className="py-2.5 px-4 text-right font-semibold text-zinc-900">{formatCurrency(r.actualRevenue, currency)}</td>
                <td className="py-2.5 px-4 text-right text-zinc-500">{formatCurrency(r.targetExpenses, currency)}</td>
                <td className="py-2.5 px-4 text-right text-red-700">{formatCurrency(r.actualExpenses, currency)}</td>
                <td className={`py-2.5 px-4 text-right font-semibold ${r.actualProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {formatCurrency(r.actualProfit, currency)}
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
// 3. CENTRO DE RELATÓRIOS (PDF + EXCEL)
// ============================================================
export const ReportsModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [reportType, setReportType] = useState('sales');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [report, setReport] = useState<{ title: string; columns: string[]; rows: Record<string, any>[] } | null>(null);
  const [ordersForDocs, setOrdersForDocs] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);

  const loadReport = async (typeOverride?: string) => {
    setLoading(true);
    const t = typeOverride || reportType;
    const qs = new URLSearchParams({ type: t });
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const [res, ordRes] = await Promise.all([
      authFetch(`/api/reports?${qs.toString()}`, {
        headers: { 'x-tenant-id': String(tenantId) },
      }),
      t === 'sales'
        ? authFetch('/api/orders', { headers: { 'x-tenant-id': String(tenantId) } })
        : Promise.resolve(null),
    ]);
    if (res.ok) setReport(await res.json());
    if (ordRes && ordRes.ok) {
      setOrdersForDocs((await ordRes.json()).orders || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadReport();
  }, [tenantId, reportType]);

  const periodLabel = from && to ? `${formatDate(from)} a ${formatDate(to)}` : 'Todo o período';

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Centro de Relatórios, Pedidos Oficiais & Notas de Venda
          </h1>
          <p className="text-sm text-slate-500">
            Emita relatórios gerenciais, pedidos no formato oficial e notas comerciais de venda (sem valor fiscal) de {company?.tradeName}.
          </p>
        </div>

        {report && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                generateReportPdf(company, report.title, periodLabel, report.columns, report.rows)
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 shadow-xs cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              Exportar Relatório PDF
            </button>
            <button
              type="button"
              onClick={() => exportToExcel(`relatorio-${reportType}`, report.rows)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/90 bg-white/80 backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-white shadow-xs cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Exportar Excel (.xls)
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl erp-glass-card p-4">
        <div className="inline-flex items-center p-1 bg-slate-900/6 rounded-xl">
          {[
            ['sales', 'Vendas & Pedidos'],
            ['financial', 'Financeiro'],
            ['inventory', 'Estoque & Inventário'],
            ['production', 'Produção'],
            ['purchases', 'Compras'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setReportType(k)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                reportType === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-slate-200 bg-white/90 px-2.5 py-1.5 text-xs" />
          <span className="text-xs text-slate-400">a</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-slate-200 bg-white/90 px-2.5 py-1.5 text-xs" />
          <button type="button" onClick={() => loadReport()} className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer">
            Filtrar
          </button>
        </div>
      </div>

      {/* Official Order & Non-Fiscal Sales Note Panel when viewing Sales */}
      {reportType === 'sales' && ordersForDocs.length > 0 && (
        <div className="rounded-2xl erp-glass-card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Emissão Individual — Pedido Oficial & Nota de Venda (Sem Valor Fiscal)
              </h2>
              <p className="text-xs text-slate-500">
                Gere o documento padronizado do pedido ou a nota de venda no layout DANFE (explicitamente sinalizada sem valor fiscal) após confirmação do pagamento.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/60 text-[11px] font-semibold text-slate-500 uppercase">
                  <th className="py-3 px-4">Pedido</th>
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Pagamento</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Documentos Oficiais</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/50 text-xs">
                {ordersForDocs.map((o) => (
                  <tr key={o.id} className="hover:bg-white/60 transition-colors">
                    <td className="py-3 px-4 font-mono-num">
                      <p className="font-bold text-slate-900">{o.orderNumber}</p>
                      <p className="text-[11px] text-slate-500">{formatDate(o.createdAt)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{o.customerName}</p>
                      <p className="text-[11px] text-slate-500">{o.status}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-800">{o.paymentMethod}</p>
                      <p className={o.paymentStatus === 'confirmed' ? 'text-emerald-700 font-semibold' : 'text-amber-700'}>
                        {o.paymentStatus === 'confirmed' ? 'Pagamento Confirmado' : 'Aguardando Pagamento'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-slate-900">
                      {formatCurrency(o.total, company?.currency)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          void generateOrderPdf(company, o);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-900 hover:text-white transition-colors cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        Pedido Oficial (PDF)
                      </button>
                      {o.paymentStatus === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => generateSalesReceiptPdf(company, o)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                          title="Nota no padrão de nota fiscal — sinalizada sem valor fiscal"
                        >
                          <ReceiptText className="w-3.5 h-3.5" />
                          Nota de Venda (Não Fiscal)
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Table preview */}
      <div className="rounded-2xl erp-glass-card overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Compilando relatório...</div>
        ) : report && report.rows.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/60 text-[11px] font-semibold text-slate-500 uppercase">
                {report.columns.map((c) => (
                  <th key={c} className="py-3 px-4">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/50 text-sm">
              {report.rows.map((r, idx) => (
                <tr key={idx} className="hover:bg-white/60 transition-colors">
                  {report.columns.map((c) => (
                    <td key={c} className="py-2.5 px-4 text-xs text-slate-800 font-mono-num">
                      {typeof r[c] === 'number' &&
                      ['Total', 'Valor', 'CustoUnit', 'ValorEstoque', 'CustoReal'].includes(c)
                        ? formatCurrency(r[c], company?.currency)
                        : String(r[c] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum registro encontrado para este filtro.
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================
// 4. CADASTRO DA EMPRESA & IDENTIDADE VISUAL
// ============================================================
export const CompanySettingsModule: React.FC<{
  company: Company | null;
  tenantId: number;
  onRefreshBootstrap: () => Promise<void>;
}> = ({ company, tenantId, onRefreshBootstrap }) => {
  const [form, setForm] = useState<any>({});
  const [testPixAmount, setTestPixAmount] = useState<number>(150);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (company) {
      const bank = parseJsonSafe<any>(company.bankInfoJson, {});
      const social = parseSocialLinks(company.socialLinksJson);
      const pix = getCompanyPixConfig(company);
      setForm({
        legalName: company.legalName,
        tradeName: company.tradeName,
        cnpj: company.cnpj,
        stateRegistration: company.stateRegistration,
        municipalRegistration: company.municipalRegistration,
        address: company.address,
        cep: company.cep,
        city: company.city,
        state: company.state,
        phone: company.phone,
        whatsapp: company.whatsapp,
        email: company.email,
        website: company.website,
        logoUrl: company.logoUrl || '',
        appIconUrl: company.appIconUrl || '',
        socialInstagram: social.instagram || '',
        socialFacebook: social.facebook || '',
        socialTiktok: social.tiktok || '',
        socialYoutube: social.youtube || '',
        socialLinkedin: social.linkedin || '',
        socialTwitter: social.twitter || '',
        socialPinterest: social.pinterest || '',
        pixKey: pix.pixKey || company.pixKey || '',
        pixEnabled: pix.enabled,
        pixKeyType: pix.pixKeyType,
        pixMerchantName: pix.merchantName,
        pixMerchantCity: pix.merchantCity,
        pixTxidPrefix: pix.txidPrefix,
        pixDefaultDescription: pix.defaultDescription,
        pixBankName: pix.bankName || bank.banco || '',
        taxRegime: company.taxRegime,
        defaultTaxRate: company.defaultTaxRate,
        currency: company.currency,
        primaryColor: company.primaryColor,
        accentColor: company.accentColor,
        banco: bank.banco || '',
        agencia: bank.agencia || '',
        conta: bank.conta || '',
      });
    }
  }, [company]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    const pixConfig = {
      enabled: form.pixEnabled !== false,
      pixKey: String(form.pixKey || '').trim(),
      pixKeyType: (form.pixKeyType || 'email') as PixKeyType,
      merchantName: String(form.pixMerchantName || form.tradeName || '').trim(),
      merchantCity: String(form.pixMerchantCity || form.city || 'SAO PAULO').trim(),
      txidPrefix: String(form.pixTxidPrefix || 'PED').trim(),
      defaultDescription: String(form.pixDefaultDescription || '').trim(),
      bankName: String(form.pixBankName || form.banco || '').trim(),
    };
    const res = await authFetch('/api/company', {
      method: 'PUT',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({
        ...form,
        socialLinks: {
          instagram: String(form.socialInstagram || '').trim(),
          facebook: String(form.socialFacebook || '').trim(),
          tiktok: String(form.socialTiktok || '').trim(),
          youtube: String(form.socialYoutube || '').trim(),
          linkedin: String(form.socialLinkedin || '').trim(),
          twitter: String(form.socialTwitter || '').trim(),
          pinterest: String(form.socialPinterest || '').trim(),
        },
        pixKey: pixConfig.pixKey,
        pixConfig,
        bankInfo: {
          banco: form.banco || pixConfig.bankName,
          agencia: form.agencia,
          conta: form.conta,
        },
      }),
    });
      if (res.ok) {
        setMsg(
          'Dados da empresa, logotipo, ícone do navegador/app (PC, Android e iOS) e PIX aplicados automaticamente para este ID SaaS.',
        );
        await onRefreshBootstrap();
      } else {
        const errJson = await res.json().catch(() => ({}));
        setMsg(errJson.error || 'Não foi possível salvar os dados da empresa.');
      }
      setSaving(false);
  };

  const handleDemoAction = async (action: 'clear' | 'seed') => {
    const res = await authFetch('/api/company/demo-action', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      const json = await res.json();
      setMsg(json.message);
      await onRefreshBootstrap();
    }
  };

  const livePixOverride = {
    enabled: form.pixEnabled !== false,
    pixKey: String(form.pixKey || ''),
    pixKeyType: (form.pixKeyType || 'email') as PixKeyType,
    merchantName: String(form.pixMerchantName || form.tradeName || ''),
    merchantCity: String(form.pixMerchantCity || form.city || 'SAO PAULO'),
    txidPrefix: String(form.pixTxidPrefix || 'PED'),
    defaultDescription: String(form.pixDefaultDescription || ''),
    bankName: String(form.pixBankName || form.banco || ''),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Empresa, PIX & Identidade Visual</h1>
          <p className="text-sm text-zinc-500">
            Logotipo, dados fiscais, configuração central do PIX e cores aplicados automaticamente na Loja Virtual, Portal do Cliente, Financeiro e documentos PDF.
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleDemoAction('clear')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Limpar Movimentações de Exemplo
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {msg}
        </div>
      )}

      {/* Identificação SaaS Isolada do Banco */}
      {company && (
        <div className="rounded-xl erp-glass-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-2.5 py-1 font-mono-num font-bold">
              ID SaaS #{company.id}
            </span>
            <span className="text-slate-600">
              Ambiente isolado: somente os dados cadastrados para <strong>{company.tradeName}</strong> (slug:{' '}
              <span className="font-mono-num">{company.slug}</span>) são exibidos e salvos neste ID.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono-num text-[11px] text-slate-500">
              Link exclusivo:{' '}
              <strong className="text-slate-800 select-all">{buildTenantUrl(company.id)}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                const fullUrl = buildTenantUrl(company.id);
                navigator.clipboard?.writeText(fullUrl).catch(() => {});
                setMsg(`Link exclusivo copiado: ${fullUrl}`);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Copy className="w-3 h-3" /> Copiar Link
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Bloco 1: Logotipo da Empresa & Ícone do Sistema (PC, Android e iOS) */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              Logotipo da Empresa & Ícone do Sistema (Navegador, PC, Android e iOS)
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Carregue imagens diretamente do seu computador ou informe um link da web. O ícone escolhido é aplicado automaticamente na aba do navegador e na instalação do aplicativo.
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BrandImagePicker
              label="Logotipo da Empresa"
              helperText="Exibido na Loja Virtual, Menu do ERP, tela de login, Pedidos Oficiais e Notas em PDF."
              value={form.logoUrl || ''}
              onChange={(val) => setForm({ ...form, logoUrl: val })}
              variant="logo"
              companyName={form.tradeName || company?.tradeName || ''}
            />
            <BrandImagePicker
              label="Ícone do Sistema (Favicon & App PWA)"
              helperText="Exibido na aba dos navegadores e como ícone do app após instalação no computador, Android e iOS."
              value={form.appIconUrl || ''}
              onChange={(val) => setForm({ ...form, appIconUrl: val })}
              variant="icon"
              companyName={form.tradeName || company?.tradeName || ''}
            />
          </div>
        </div>

        {/* Bloco 2: Dados Cadastrais & Identidade */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Dados Cadastrais, Fiscais & Marca</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Informações institucionais exibidas no cabeçalho da loja, orçamentos, pedidos e relatórios.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Razão Social *</label>
              <input required value={form.legalName || ''} onChange={(e) => setForm({ ...form, legalName: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Nome Fantasia *</label>
              <input required value={form.tradeName || ''} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">CNPJ</label>
              <input value={form.cnpj || ''} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Inscrição Estadual</label>
              <input value={form.stateRegistration || ''} onChange={(e) => setForm({ ...form, stateRegistration: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Inscrição Municipal</label>
              <input value={form.municipalRegistration || ''} onChange={(e) => setForm({ ...form, municipalRegistration: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Site Oficial</label>
              <input value={form.website || ''} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://suaempresa.com.br" className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-zinc-600 mb-1">Endereço Completo</label>
              <input value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Cidade / UF</label>
              <div className="flex gap-2">
                <input value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm" placeholder="Cidade" />
                <input value={form.state || ''} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-16 rounded-lg border border-zinc-300 px-2 py-2 text-sm" placeholder="UF" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Telefone / WhatsApp</label>
              <input value={form.whatsapp || ''} onChange={(e) => setForm({ ...form, whatsapp: e.target.value, phone: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">E-mail Comercial</label>
              <input value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Regime Tributário</label>
              <select value={form.taxRegime || 'Simples Nacional'} onChange={(e) => setForm({ ...form, taxRegime: e.target.value })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
                <option>Simples Nacional</option>
                <option>Lucro Presumido</option>
                <option>Lucro Real</option>
                <option>MEI</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Imposto Padrão (%)</label>
              <input type="number" step="0.1" value={form.defaultTaxRate ?? 6} onChange={(e) => setForm({ ...form, defaultTaxRate: Number(e.target.value) })} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Cor Primária da Marca</label>
              <div className="flex items-center gap-2">
                <input type="color" value={form.primaryColor || '#1D4ED8'} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="h-9 w-12 rounded border border-zinc-300 cursor-pointer" />
                <input value={form.primaryColor || '#1D4ED8'} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1">Banco</label>
                <input value={form.banco || ''} onChange={(e) => setForm({ ...form, banco: e.target.value })} placeholder="Ex: Itaú" className="w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1">Agência</label>
                <input value={form.agencia || ''} onChange={(e) => setForm({ ...form, agencia: e.target.value })} placeholder="0001" className="w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm font-mono-num" />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 mb-1">Conta</label>
                <input value={form.conta || ''} onChange={(e) => setForm({ ...form, conta: e.target.value })} placeholder="12345-6" className="w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm font-mono-num" />
              </div>
            </div>
          </div>
        </div>

        {/* Bloco 3: Redes Sociais & Canais do Fale Conosco / SAC */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-5">
          <div className="flex items-start gap-2.5 border-b border-zinc-100 pb-4">
            <Share2 className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">
                Redes Sociais & Canais de Atendimento (Fale Conosco / SAC)
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Informe os links (ou @usuário) das principais redes sociais da empresa. Junto com o WhatsApp e o E-mail Comercial cadastrados acima, eles aparecem automaticamente com link direto no Fale Conosco / SAC da Loja Virtual.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Instagram</label>
              <input
                value={form.socialInstagram || ''}
                onChange={(e) => setForm({ ...form, socialInstagram: e.target.value })}
                placeholder="https://instagram.com/suaempresa ou @suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Facebook</label>
              <input
                value={form.socialFacebook || ''}
                onChange={(e) => setForm({ ...form, socialFacebook: e.target.value })}
                placeholder="https://facebook.com/suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">TikTok</label>
              <input
                value={form.socialTiktok || ''}
                onChange={(e) => setForm({ ...form, socialTiktok: e.target.value })}
                placeholder="https://tiktok.com/@suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">YouTube</label>
              <input
                value={form.socialYoutube || ''}
                onChange={(e) => setForm({ ...form, socialYoutube: e.target.value })}
                placeholder="https://youtube.com/@suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">LinkedIn</label>
              <input
                value={form.socialLinkedin || ''}
                onChange={(e) => setForm({ ...form, socialLinkedin: e.target.value })}
                placeholder="https://linkedin.com/company/suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">X (Twitter)</label>
              <input
                value={form.socialTwitter || ''}
                onChange={(e) => setForm({ ...form, socialTwitter: e.target.value })}
                placeholder="https://x.com/suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Pinterest</label>
              <input
                value={form.socialPinterest || ''}
                onChange={(e) => setForm({ ...form, socialPinterest: e.target.value })}
                placeholder="https://pinterest.com/suaempresa"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Bloco 4: Área Dedicada de Configuração do PIX */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 pb-4">
            <div className="flex items-start gap-2.5">
              <QrCode className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">
                  Área de Configuração do PIX (Recebimento Automático)
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Estes dados serão usados automaticamente em todas as cobranças da plataforma (Checkout da Loja, Portal do Cliente, Pedidos, Orçamentos, Contas a Receber e PDFs) já com valor exato, recebedor, cidade, identificador e CRC16 oficial do Banco Central.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={form.pixEnabled !== false}
                onChange={(e) => setForm({ ...form, pixEnabled: e.target.checked })}
                className="rounded border-zinc-300"
              />
              Ativar PIX automático
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Tipo da Chave PIX *</label>
              <select
                value={form.pixKeyType || 'email'}
                onChange={(e) => setForm({ ...form, pixKeyType: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
              >
                {(Object.entries(PIX_KEY_TYPE_LABELS) as [PixKeyType, string][]).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-zinc-600 mb-1">Chave PIX da Empresa *</label>
              <input
                value={form.pixKey || ''}
                onChange={(e) => setForm({ ...form, pixKey: e.target.value })}
                placeholder="Ex: 12.345.678/0001-90, financeiro@empresa.com.br, +5511999999999 ou chave EVP"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">
                Nome do Recebedor no PIX (máx. 25)
              </label>
              <input
                maxLength={25}
                value={form.pixMerchantName || ''}
                onChange={(e) => setForm({ ...form, pixMerchantName: e.target.value })}
                placeholder="Ex: ESTUDIO CROMA"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">
                Cidade do Recebedor (máx. 15)
              </label>
              <input
                maxLength={15}
                value={form.pixMerchantCity || ''}
                onChange={(e) => setForm({ ...form, pixMerchantCity: e.target.value })}
                placeholder="Ex: SAO PAULO"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Instituição / Banco do PIX</label>
              <input
                value={form.pixBankName || ''}
                onChange={(e) => setForm({ ...form, pixBankName: e.target.value })}
                placeholder="Ex: Banco Itaú, Inter, Mercado Pago"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Prefixo do Identificador (TXID)</label>
              <input
                maxLength={10}
                value={form.pixTxidPrefix || ''}
                onChange={(e) => setForm({ ...form, pixTxidPrefix: e.target.value })}
                placeholder="Ex: CROMA"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num uppercase"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-zinc-600 mb-1">
                Descrição Padrão Enviada no Código PIX
              </label>
              <input
                maxLength={60}
                value={form.pixDefaultDescription || ''}
                onChange={(e) => setForm({ ...form, pixDefaultDescription: e.target.value })}
                placeholder="Ex: Pagamento Estudio Croma"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Prévia em tempo real do código completo gerado */}
          <div className="pt-4 border-t border-zinc-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-zinc-900">
                  Simulação em Tempo Real do PIX Gerado pelo Sistema
                </p>
                <p className="text-[11px] text-zinc-500">
                  Confira exatamente como o QR Code e o Copia e Cola serão emitidos com valor preenchido para seus clientes.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-zinc-500">Valor de teste (R$):</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={testPixAmount}
                  onChange={(e) => setTestPixAmount(Math.max(0, Number(e.target.value)))}
                  className="w-28 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
            </div>

            <PixPaymentCard
              company={company}
              amount={testPixAmount}
              referenceCode="TESTE001"
              description={form.pixDefaultDescription || `Pagamento ${form.tradeName || ''}`}
              overrideConfig={livePixOverride}
              title="Prévia Real — QR Code & BR Code Completo (EMVCo / Banco Central)"
              compact
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-zinc-800 cursor-pointer">
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : 'Salvar Configurações da Empresa e PIX'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================
// 5. USUÁRIOS, PERMISSÕES (RBAC) & AUDITORIA
// ============================================================
const PERMISSION_MODULES: Array<{ id: string; label: string; group: string }> = [
  { id: 'dashboard', label: 'Dashboard Executivo', group: 'Principal' },
  { id: 'messages', label: 'Caixa de Mensagens', group: 'Comercial' },
  { id: 'orders', label: 'Pedidos de Venda', group: 'Comercial' },
  { id: 'quotes', label: 'Orçamentos', group: 'Comercial' },
  { id: 'customers', label: 'Clientes', group: 'Comercial' },
  { id: 'products', label: 'Produtos & Kits', group: 'Catálogo' },
  { id: 'pricing', label: 'Preços & Tabelas', group: 'Catálogo' },
  { id: 'raw-materials', label: 'Matérias-Primas & Estoque', group: 'Catálogo' },
  { id: 'suppliers', label: 'Fornecedores', group: 'Suprimentos' },
  { id: 'purchases', label: 'Pedidos de Compra', group: 'Suprimentos' },
  { id: 'production', label: 'Produção Gráfica', group: 'Suprimentos' },
  { id: 'finance', label: 'Financeiro & Caixa', group: 'Financeiro' },
  { id: 'budgets', label: 'Orçamento & Metas', group: 'Financeiro' },
  { id: 'reports', label: 'Relatórios PDF/Excel', group: 'Financeiro' },
  { id: 'website', label: 'Web Site & Banners', group: 'Administração' },
  { id: 'company', label: 'Empresa & Marca', group: 'Administração' },
  { id: 'security', label: 'Usuários & Auditoria', group: 'Administração' },
];

const ROLE_DEFAULT_MODULES: Record<string, string[]> = {
  super_admin: PERMISSION_MODULES.map((m) => m.id),
  admin: PERMISSION_MODULES.map((m) => m.id),
  financeiro: ['dashboard', 'orders', 'customers', 'pricing', 'suppliers', 'purchases', 'finance', 'budgets', 'reports'],
  comercial: ['dashboard', 'messages', 'orders', 'quotes', 'customers', 'products', 'pricing', 'production', 'reports'],
  estoque: ['dashboard', 'orders', 'products', 'raw-materials', 'suppliers', 'purchases', 'reports'],
  producao: ['dashboard', 'messages', 'orders', 'raw-materials', 'production', 'reports'],
  cliente: [],
};

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Desenvolvedor (Acesso Total SaaS)',
  admin: 'Administrador',
  financeiro: 'Financeiro',
  comercial: 'Comercial',
  estoque: 'Estoque & Compras',
  producao: 'Produção Gráfica',
  cliente: 'Cliente (Somente Loja)',
};

export const SecurityAndUsersModule: React.FC<{ tenantId: number; currentUser?: DbUser }> = ({
  tenantId,
  currentUser,
}) => {
  const [usersList, setUsersList] = useState<DbUser[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [createForm, setCreateForm] = useState({
    name: '',
    username: '',
    password: '',
    phone: '',
    role: 'comercial',
    permissions: [...ROLE_DEFAULT_MODULES.comercial],
  });
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    role: string;
    active: boolean;
    password: string;
    permissions: string[];
  }>({ name: '', role: 'comercial', active: true, password: '', permissions: [] });

  const isSuperAdmin = currentUser?.role === 'super_admin';

  const load = async () => {
    const [uRes, lRes] = await Promise.all([
      authFetch('/api/users', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/audit-logs', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (uRes.ok) {
      const rawUsers: DbUser[] = (await uRes.json()).users || [];
      setUsersList(
        rawUsers.filter((u) => {
          const uid = String(u.uid || '').trim().toLowerCase();
          const uname = String(u.username || '').trim().toLowerCase();
          return (
            uid !== 'local:patrick-pessoa' &&
            uid !== 'local:adm' &&
            uname !== 'patrick pessoa' &&
            uname !== 'adm'
          );
        }),
      );
    }
    if (lRes.ok) setLogs((await lRes.json()).logs || []);
  };

  useEffect(() => {
    load();
  }, [tenantId]);

  const parseUserPerms = (u: DbUser): string[] => {
    if (u.role === 'super_admin') return PERMISSION_MODULES.map((m) => m.id);
    const parsed = parseJsonSafe<string[]>(u.permissionsJson, []);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return ROLE_DEFAULT_MODULES[u.role] || [];
  };

  const toggleCreatePermission = (modId: string) => {
    setCreateForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(modId)
        ? prev.permissions.filter((p) => p !== modId)
        : [...prev.permissions, modId],
    }));
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    const res = await authFetch('/api/users', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(createForm),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrMsg(json.error || 'Não foi possível cadastrar o usuário.');
      return;
    }
    setMsg(`Usuário "${json.user?.username}" cadastrado com sucesso.`);
    setShowCreateForm(false);
    setCreateForm({
      name: '',
      username: '',
      password: '',
      phone: '',
      role: 'comercial',
      permissions: [...ROLE_DEFAULT_MODULES.comercial],
    });
    await load();
  };

  const startEdit = (u: DbUser) => {
    setEditingUserId(u.id);
    setErrMsg('');
    setMsg('');
    setEditDraft({
      name: u.name || u.username,
      role: u.role,
      active: u.active,
      password: '',
      permissions: parseUserPerms(u),
    });
  };

  const toggleEditPermission = (modId: string) => {
    setEditDraft((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(modId)
        ? prev.permissions.filter((p) => p !== modId)
        : [...prev.permissions, modId],
    }));
  };

  const saveEdit = async (id: number) => {
    setMsg('');
    setErrMsg('');
    const payload: Record<string, unknown> = {
      name: editDraft.name,
      role: editDraft.role,
      active: editDraft.active,
      permissions: editDraft.permissions,
    };
    if (editDraft.password.trim().length > 0) {
      payload.password = editDraft.password.trim();
    }
    const res = await authFetch(`/api/users/${id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrMsg(json.error || 'Não foi possível atualizar o usuário.');
      return;
    }
    setMsg(`Permissões e dados de "${json.user?.username}" atualizados com sucesso.`);
    setEditingUserId(null);
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Usuários, Permissões & Auditoria</h1>
          <p className="text-sm text-zinc-500">
            Cadastre usuários com login e senha próprios, defina o cargo e personalize exatamente quais módulos cada colaborador pode acessar.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowCreateForm(!showCreateForm);
            setErrMsg('');
            setMsg('');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Cadastrar Novo Usuário
        </button>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {errMsg}
        </div>
      )}

      {/* Formulário de Cadastro de Novo Usuário */}
      {showCreateForm && (
        <form onSubmit={handleCreateUser} className="rounded-xl border border-zinc-200 bg-white p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-900">Novo Usuário do Sistema</h2>
            <span className="text-xs text-zinc-500">Login direto por usuário e senha (sem vínculo com e-mail)</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Nome Completo *</label>
              <input
                required
                placeholder="Ex: Maria Silva"
                value={createForm.name}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Usuário de Login *</label>
              <input
                required
                autoComplete="off"
                placeholder=""
                value={createForm.username}
                onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Senha de Acesso *</label>
              <input
                type="password"
                required
                minLength={3}
                autoComplete="new-password"
                placeholder=""
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Telefone / WhatsApp</label>
              <input
                placeholder="(11) 99999-9999"
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-zinc-600 mb-1">Nível / Perfil de Acesso *</label>
              <select
                value={createForm.role}
                onChange={(e) => {
                  const nextRole = e.target.value;
                  setCreateForm({
                    ...createForm,
                    role: nextRole,
                    permissions: [...(ROLE_DEFAULT_MODULES[nextRole] || [])],
                  });
                }}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                {isSuperAdmin && <option value="super_admin">Desenvolvedor (Acesso Total SaaS)</option>}
                <option value="admin">Administrador (Acesso Completo ERP)</option>
                <option value="financeiro">Financeiro</option>
                <option value="comercial">Comercial / Vendas</option>
                <option value="estoque">Estoque & Compras</option>
                <option value="producao">Produção Gráfica</option>
                <option value="cliente">Cliente (Somente Loja Virtual)</option>
              </select>
            </div>
          </div>

          {createForm.role !== 'cliente' && (
            <div className="space-y-2.5 border-t border-zinc-100 pt-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-zinc-800">
                  Permissões por Módulo ({createForm.permissions.length}/{PERMISSION_MODULES.length})
                </p>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setCreateForm({ ...createForm, permissions: PERMISSION_MODULES.map((m) => m.id) })
                    }
                    className="text-zinc-700 underline cursor-pointer"
                  >
                    Marcar todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, permissions: [] })}
                    className="text-zinc-500 underline cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                {PERMISSION_MODULES.map((mod) => {
                  const checked = createForm.permissions.includes(mod.id);
                  return (
                    <label
                      key={mod.id}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-zinc-900 bg-zinc-900/5 text-zinc-900 font-medium'
                          : 'border-zinc-200 bg-white text-zinc-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCreatePermission(mod.id)}
                        className="accent-zinc-900"
                      />
                      <span className="truncate">{mod.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs text-zinc-600 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar Usuário
            </button>
          </div>
        </form>
      )}

      {/* Tabela de Usuários Cadastrados */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <div className="px-4 py-3 border-b border-zinc-100 flex items-center gap-2 text-xs font-semibold text-zinc-800">
          <ShieldCheck className="w-4 h-4" />
          Usuários e Permissões Cadastrados ({usersList.length})
        </div>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-3 px-4">Nome</th>
              <th className="py-3 px-4">Usuário (Login)</th>
              <th className="py-3 px-4">Nível / Perfil</th>
              <th className="py-3 px-4">Módulos Liberados</th>
              <th className="py-3 px-4">Situação</th>
              <th className="py-3 px-4 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-sm">
            {usersList.map((u) => {
              const perms = parseUserPerms(u);
              const isEditing = editingUserId === u.id;
              const lockedSuperAdmin = u.role === 'super_admin' && !isSuperAdmin;

              return (
                <React.Fragment key={u.id}>
                  <tr>
                    <td className="py-3 px-4 font-medium text-zinc-900">{u.name || u.username}</td>
                    <td className="py-3 px-4 text-xs font-mono-num text-zinc-700">{u.username}</td>
                    <td className="py-3 px-4 text-xs text-zinc-700">{ROLE_LABELS[u.role] || u.role}</td>
                    <td className="py-3 px-4 text-xs font-mono-num text-zinc-600">
                      {u.role === 'super_admin'
                        ? 'Todos + SaaS'
                        : u.role === 'cliente'
                          ? 'Somente Loja'
                          : `${perms.length} módulos`}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={u.active ? 'text-emerald-700' : 'text-red-700'}>
                        {u.active ? 'Ativo' : 'Desativado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!lockedSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingUserId(null) : startEdit(u))}
                          className="text-xs font-semibold text-zinc-800 hover:underline cursor-pointer"
                        >
                          {isEditing ? 'Fechar' : 'Editar Permissões / Senha'}
                        </button>
                      )}
                    </td>
                  </tr>

                  {isEditing && (
                    <tr className="bg-[#FAF9F7]">
                      <td colSpan={6} className="p-4">
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 mb-1">Nome</label>
                              <input
                                value={editDraft.name}
                                onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 mb-1">Perfil / Cargo</label>
                              <select
                                value={editDraft.role}
                                onChange={(e) => {
                                  const nextRole = e.target.value;
                                  setEditDraft({
                                    ...editDraft,
                                    role: nextRole,
                                    permissions: [...(ROLE_DEFAULT_MODULES[nextRole] || [])],
                                  });
                                }}
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs"
                              >
                                {isSuperAdmin && <option value="super_admin">Desenvolvedor (SaaS)</option>}
                                <option value="admin">Administrador</option>
                                <option value="financeiro">Financeiro</option>
                                <option value="comercial">Comercial</option>
                                <option value="estoque">Estoque & Compras</option>
                                <option value="producao">Produção Gráfica</option>
                                <option value="cliente">Cliente (Somente Loja)</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                                Redefinir Senha (opcional)
                              </label>
                              <input
                                type="password"
                                placeholder="Deixe vazio para manter"
                                value={editDraft.password}
                                onChange={(e) => setEditDraft({ ...editDraft, password: e.target.value })}
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 mb-1">Status da Conta</label>
                              <select
                                value={editDraft.active ? 'active' : 'inactive'}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, active: e.target.value === 'active' })
                                }
                                className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs"
                              >
                                <option value="active">Ativo (Permitir Login)</option>
                                <option value="inactive">Desativado (Bloquear Login)</option>
                              </select>
                            </div>
                          </div>

                          {editDraft.role !== 'cliente' && (
                            <div className="space-y-2">
                              <p className="text-xs font-semibold text-zinc-700">Módulos Permitidos</p>
                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                                {PERMISSION_MODULES.map((mod) => {
                                  const checked = editDraft.permissions.includes(mod.id);
                                  return (
                                    <label
                                      key={mod.id}
                                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                                        checked
                                          ? 'border-zinc-900 bg-white text-zinc-900 font-medium'
                                          : 'border-zinc-200 bg-white/60 text-zinc-500'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleEditPermission(mod.id)}
                                        className="accent-zinc-900"
                                      />
                                      <span className="truncate">{mod.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingUserId(null)}
                              className="px-3 py-1.5 text-xs text-zinc-600 cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEdit(u.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              Salvar Alterações
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white overflow-x-auto">
        <div className="px-4 py-3 border-b border-zinc-100 text-xs font-semibold text-zinc-800">
          Registro de Auditoria Recente
        </div>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-100 text-[11px] font-semibold text-zinc-500 uppercase">
              <th className="py-2.5 px-4">Data</th>
              <th className="py-2.5 px-4">Usuário</th>
              <th className="py-2.5 px-4">Ação</th>
              <th className="py-2.5 px-4">Entidade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-xs">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="py-2 px-4 font-mono-num text-zinc-500">{formatDate(l.createdAt)}</td>
                <td className="py-2 px-4 text-zinc-800">{l.userEmail}</td>
                <td className="py-2 px-4 font-mono-num font-medium text-zinc-900">{l.action}</td>
                <td className="py-2 px-4 text-zinc-600">
                  {l.entity} #{l.entityId}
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
// 6. SUPERADMIN SAAS (MULTIEMPRESA)
// ============================================================
export const SuperAdminSaasModule: React.FC<{
  activeTenantId: number;
  onSwitchTenant: (id: number) => void;
}> = ({ activeTenantId, onSwitchTenant }) => {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [copiedCompanyId, setCopiedCompanyId] = useState<number | null>(null);
  const [form, setForm] = useState({
    legalName: '',
    tradeName: '',
    cnpj: '',
    email: '',
    plan: 'Pro',
    primaryColor: '#0F766E',
    logoUrl: '',
    appIconUrl: '',
    pixKeyType: 'cnpj' as PixKeyType,
    pixKey: '',
    pixMerchantName: '',
    pixMerchantCity: '',
    pixBankName: '',
  });

  const load = async () => {
    const res = await authFetch('/api/superadmin/companies');
    if (res.ok) setCompanies((await res.json()).companies || []);
  };

  useEffect(() => {
    load();
  }, []);

  const createCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/superadmin/companies', {
      method: 'POST',
      body: JSON.stringify({
        legalName: form.legalName,
        tradeName: form.tradeName,
        cnpj: form.cnpj,
        email: form.email,
        plan: form.plan,
        primaryColor: form.primaryColor,
        logoUrl: form.logoUrl,
        appIconUrl: form.appIconUrl,
        city: form.pixMerchantCity,
        pixKey: form.pixKey.trim(),
        pixConfig: {
          enabled: true,
          pixKey: form.pixKey.trim(),
          pixKeyType: form.pixKeyType,
          merchantName: (form.pixMerchantName || form.tradeName).trim(),
          merchantCity: (form.pixMerchantCity || 'SAO PAULO').trim(),
          txidPrefix: 'PED',
          defaultDescription: `Pagamento ${form.tradeName}`.trim(),
          bankName: form.pixBankName.trim(),
        },
      }),
    });
    if (res.ok) {
      setForm({
        legalName: '',
        tradeName: '',
        cnpj: '',
        email: '',
        plan: 'Pro',
        primaryColor: '#0F766E',
        logoUrl: '',
        appIconUrl: '',
        pixKeyType: 'cnpj',
        pixKey: '',
        pixMerchantName: '',
        pixMerchantCity: '',
        pixBankName: '',
      });
      await load();
    }
  };

  const toggleStatus = async (c: Company) => {
    const next = c.subscriptionStatus === 'active' ? 'suspended' : 'active';
    await authFetch(`/api/superadmin/companies/${c.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ subscriptionStatus: next }),
    });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900">Painel Superadministrador (SaaS Multiempresa)</h1>
        <p className="text-sm text-zinc-500">
          Cadastre empresas contratantes já com seus dados de recebimento PIX, gerencie assinaturas e alterne o contexto isolado de ERP + Loja.
        </p>
      </div>

      <form onSubmit={createCompany} className="rounded-xl border border-zinc-200 bg-white p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input required placeholder="Razão Social da Contratante *" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input required placeholder="Nome Fantasia *" value={form.tradeName} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <input placeholder="CNPJ" value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" />
          <input placeholder="E-mail Administrativo" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
          <select value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white">
            <option value="Starter">Plano Starter</option>
            <option value="Pro">Plano Pro</option>
            <option value="Enterprise">Plano Enterprise</option>
          </select>
          <div className="flex items-center gap-2">
            <input type="color" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="h-9 w-11 rounded border border-zinc-300 cursor-pointer" />
            <input value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num" placeholder="#0F766E" />
          </div>
        </div>

        {/* Logotipo e Ícone da Nova Empresa (Computador ou Web) */}
        <div className="pt-3 border-t border-zinc-100 grid grid-cols-1 md:grid-cols-2 gap-3">
          <BrandImagePicker
            label="Logotipo da Empresa (Opcional)"
            helperText="Carregue do computador ou informe a URL da web."
            value={form.logoUrl}
            onChange={(nextVal) => setForm({ ...form, logoUrl: nextVal })}
            variant="logo"
            companyName={form.tradeName || 'Nova Empresa'}
            compact
          />
          <BrandImagePicker
            label="Ícone do App / Favicon (Opcional)"
            helperText="Carregue do computador ou informe a URL da web."
            value={form.appIconUrl}
            onChange={(nextVal) => setForm({ ...form, appIconUrl: nextVal })}
            variant="icon"
            companyName={form.tradeName || 'Nova Empresa'}
            compact
          />
        </div>

        {/* Área do PIX da Contratante */}
        <div className="pt-3 border-t border-zinc-100 space-y-2.5">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-emerald-700" />
            <p className="text-xs font-semibold text-zinc-800">Configuração do PIX da Empresa Contratante</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={form.pixKeyType}
              onChange={(e) => setForm({ ...form, pixKeyType: e.target.value as PixKeyType })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
            >
              {(Object.entries(PIX_KEY_TYPE_LABELS) as [PixKeyType, string][]).map(([val, label]) => (
                <option key={val} value={val}>
                  Tipo PIX: {label}
                </option>
              ))}
            </select>
            <input
              placeholder="Chave PIX (CNPJ, E-mail, Telefone ou EVP)"
              value={form.pixKey}
              onChange={(e) => setForm({ ...form, pixKey: e.target.value })}
              className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
            />
            <input
              maxLength={25}
              placeholder="Nome Recebedor no PIX (máx. 25)"
              value={form.pixMerchantName}
              onChange={(e) => setForm({ ...form, pixMerchantName: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            <input
              maxLength={15}
              placeholder="Cidade do Recebedor (máx. 15)"
              value={form.pixMerchantCity}
              onChange={(e) => setForm({ ...form, pixMerchantCity: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Banco / Instituição do PIX"
              value={form.pixBankName}
              onChange={(e) => setForm({ ...form, pixBankName: e.target.value })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 cursor-pointer">
            + Provisionar Nova Empresa
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {companies.map((c) => {
          const pix = getCompanyPixConfig(c);
          return (
            <div key={c.id} className="rounded-xl border border-zinc-200 bg-white p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-zinc-600 shrink-0" />
                      <h3 className="text-base font-semibold text-zinc-900 truncate">{c.tradeName}</h3>
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono-num font-bold text-white shrink-0">
                        ID #{c.id}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">
                      {c.legalName} · {c.cnpj || 'CNPJ não informado'}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-zinc-600">
                      <span className="font-mono-num truncate max-w-[260px] text-zinc-700" title={buildTenantUrl(c.id)}>
                        {buildTenantUrl(c.id)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(buildTenantUrl(c.id)).catch(() => {});
                          setCopiedCompanyId(c.id);
                          window.setTimeout(() => setCopiedCompanyId((prev) => (prev === c.id ? null : prev)), 2200);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-semibold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                      >
                        {copiedCompanyId === c.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" /> Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copiar Link
                          </>
                        )}
                      </button>
                    </div>
                  <p className="text-xs text-zinc-600 mt-1">
                    Plano <strong>{c.plan}</strong> · Assinatura:{' '}
                    <span className={c.subscriptionStatus === 'active' ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                      {c.subscriptionStatus === 'active' ? 'Ativa' : 'Suspensa'}
                    </span>
                  </p>
                  <p className="text-xs text-zinc-600 mt-1.5 flex items-center gap-1.5 truncate">
                    <QrCode className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    {pix.pixKey ? (
                      <span className="truncate">
                        PIX ({PIX_KEY_TYPE_LABELS[pix.pixKeyType]}):{' '}
                        <strong className="font-mono-num text-zinc-900">{pix.pixKey}</strong>
                      </span>
                    ) : (
                      <span className="text-amber-700">PIX ainda não configurado</span>
                    )}
                  </p>
                </div>
                <span
                  className="w-5 h-5 rounded border border-zinc-200 shrink-0"
                  style={{ backgroundColor: c.primaryColor }}
                  title={`Cor da marca: ${c.primaryColor}`}
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => toggleStatus(c)}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-900 underline cursor-pointer"
                >
                  {c.subscriptionStatus === 'active' ? 'Suspender Assinatura' : 'Reativar Assinatura'}
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchTenant(c.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    activeTenantId === c.id
                      ? 'bg-zinc-100 text-zinc-600'
                      : 'bg-zinc-900 text-white hover:bg-zinc-800'
                  }`}
                >
                  {activeTenantId === c.id ? 'Contexto Atual' : 'Acessar ERP & Loja'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
