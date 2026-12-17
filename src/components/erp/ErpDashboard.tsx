import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatPercent } from '../../lib/format.ts';
import { useTheme } from '../../lib/theme.tsx';
import type { Company } from '../../types.ts';

interface ErpDashboardProps {
  company: Company | null;
  tenantId: number;
  onNavigate: (tab: string) => void;
}

type PeriodKey = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'custom';

const STAGE_BAR_COLORS: Record<string, string> = {
  Pendentes: '#F59E0B',
  Produção: '#2563EB',
  Enviados: '#6366F1',
  Entregues: '#10B981',
  Cancelados: '#EF4444',
};

export const ErpDashboard: React.FC<ErpDashboardProps> = ({ company, tenantId, onNavigate }) => {
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ period });
      if (period === 'custom' && from && to) {
        qs.set('from', from);
        qs.set('to', to);
      }
      const res = await authFetch(`/api/dashboard?${qs.toString()}`, {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (!res.ok) throw new Error('Falha ao carregar indicadores.');
      setData(await res.json());
    } catch (e: any) {
      setError(e.message || 'Erro ao buscar dados do painel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [tenantId, period]);

  const { prefs, isDark } = useTheme();
  const currency = company?.currency || 'BRL';
  const primaryColor = prefs.accent || company?.primaryColor || '#7C3AED';
  const chartTickColor = isDark ? '#94A3B8' : '#64748B';
  const chartGridColor = isDark ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.28)';
  const maxTopProductRevenue = Math.max(
    1,
    ...(data?.commercial?.topProducts || []).map((p: any) => Number(p.revenue || 0)),
  );

  return (
    <div className="space-y-6">
      {/* Header & Translucent Period Segmented Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[1.65rem] font-bold tracking-tight text-slate-900">
            Visão Executiva · {company?.tradeName || 'ERP Gráfico'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Indicadores financeiros, comerciais e operacionais atualizados em tempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-white/70 backdrop-blur-md rounded-xl border border-white/90 shadow-xs">
            {(
              [
                ['day', 'Dia'],
                ['week', 'Semana'],
                ['month', 'Mês'],
                ['quarter', 'Trimestre'],
                ['year', 'Ano'],
                ['custom', 'Personalizado'],
              ] as [PeriodKey, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPeriod(k)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  period === k
                    ? 'text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
                style={period === k ? { backgroundColor: primaryColor } : undefined}
              >
                {label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="rounded-xl border border-white/90 bg-white/80 backdrop-blur-md px-2.5 py-1.5 text-xs shadow-xs"
              />
              <span className="text-xs text-slate-400">a</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="rounded-xl border border-white/90 bg-white/80 backdrop-blur-md px-2.5 py-1.5 text-xs shadow-xs"
              />
              <button
                type="button"
                onClick={loadDashboard}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                Aplicar
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/90 bg-white/75 backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-white shadow-xs transition-all cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50/90 backdrop-blur-md px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 rounded-2xl erp-glass-card animate-pulse" />
          ))}
        </div>
      ) : (
        data && (
          <>
            {/* Financial Glass KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl erp-glass-card p-5 transition-all duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-500">Faturamento no Período</p>
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-xs shrink-0"
                    style={{ backgroundColor: primaryColor }}
                  >
                    <TrendingUp className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 font-mono-num tracking-tight">
                  {formatCurrency(data.financial.periodRevenue, currency)}
                </p>
                <p className="text-xs text-slate-500 mt-2 tabular-nums">
                  Hoje: {formatCurrency(data.financial.dailyRevenue, currency)} · Ano:{' '}
                  {formatCurrency(data.financial.annualRevenue, currency)}
                </p>
              </div>

              <div className="rounded-2xl erp-glass-card p-5 transition-all duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-500">Lucro Bruto & Margem</p>
                  <span className="w-8 h-8 rounded-xl bg-emerald-600/12 text-emerald-700 flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 font-mono-num tracking-tight">
                  {formatCurrency(data.financial.grossProfit, currency)}
                </p>
                <p className="text-xs text-emerald-700 mt-2 tabular-nums font-semibold">
                  Margem Bruta: {formatPercent(data.financial.profitMargin)} · Líquido:{' '}
                  {formatCurrency(data.financial.netProfit, currency)}
                </p>
              </div>

              <div className="rounded-2xl erp-glass-card p-5 transition-all duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-500">Fluxo de Caixa Realizado</p>
                  <span className="w-8 h-8 rounded-xl bg-indigo-600/12 text-indigo-700 flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 font-mono-num tracking-tight">
                  {formatCurrency(data.financial.cashFlowBalance, currency)}
                </p>
                <p className="text-xs text-slate-500 mt-2 tabular-nums">
                  A receber: {formatCurrency(data.financial.receivablesPending, currency)} · A pagar:{' '}
                  {formatCurrency(data.financial.payablesPending, currency)}
                </p>
              </div>

              <div className="rounded-2xl erp-glass-card p-5 transition-all duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-500">Pedidos & Ticket Médio</p>
                  <span className="w-8 h-8 rounded-xl bg-slate-900/10 text-slate-800 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </span>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-2 font-mono-num tracking-tight">
                  {data.commercial.total} pedidos
                </p>
                <p className="text-xs text-slate-500 mt-2 tabular-nums">
                  Ticket Médio: {formatCurrency(data.commercial.avgOrderValue, currency)} · Em produção:{' '}
                  {data.commercial.producao}
                </p>
              </div>
            </div>

            {/* Interactive Translucent Operational Strip */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Pendentes', value: data.commercial.pendentes, tab: 'orders', accent: 'text-amber-700' },
                { label: 'Em Produção', value: data.commercial.producao, tab: 'production', accent: 'text-blue-700' },
                { label: 'Enviados', value: data.commercial.enviados, tab: 'orders', accent: 'text-indigo-700' },
                { label: 'Entregues', value: data.commercial.entregues, tab: 'orders', accent: 'text-emerald-700' },
                { label: 'Produtos Ativos', value: data.inventory.availableProductsCount, tab: 'products', accent: 'text-slate-900' },
                {
                  label: 'Reposição Urgente',
                  value: data.inventory.needsPurchaseCount,
                  tab: 'raw-materials',
                  accent: data.inventory.needsPurchaseCount > 0 ? 'text-amber-700' : 'text-slate-900',
                },
              ].map((stat) => (
                <button
                  key={stat.label}
                  type="button"
                  onClick={() => onNavigate(stat.tab)}
                  className="group text-left rounded-2xl erp-glass-card px-4 py-3.5 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-medium text-slate-500 truncate">{stat.label}</p>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-700 transition-colors shrink-0" />
                  </div>
                  <p className={`text-2xl font-extrabold mt-1 font-mono-num ${stat.accent}`}>
                    {stat.value}
                  </p>
                </button>
              ))}
            </div>

            {/* Modernized Translucent Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 rounded-2xl erp-glass-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Receitas vs Despesas (Últimos 6 Meses)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Evolução consolidada dos lançamentos de Contas a Receber e Contas a Pagar
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                      <span
                        className="w-2.5 h-2.5 rounded-sm inline-block"
                        style={{ backgroundColor: primaryColor }}
                      />
                      Receitas
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                      Despesas
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('finance')}
                      className="text-xs font-semibold text-slate-700 hover:text-slate-950 underline underline-offset-4 cursor-pointer"
                    >
                      Ver Financeiro
                    </button>
                  </div>
                </div>
                <div className="h-68 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.charts.monthlyCashFlow} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="erpRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={primaryColor} stopOpacity={0.34} />
                          <stop offset="95%" stopColor={primaryColor} stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="erpExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#F43F5E" stopOpacity={0.24} />
                          <stop offset="95%" stopColor="#F43F5E" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 4" stroke={chartGridColor} vertical={false} />
                      <XAxis
                        dataKey="month"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: chartTickColor }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: chartTickColor }}
                      />
                      <Tooltip
                        formatter={(value: any) => formatCurrency(Number(value), currency)}
                        contentStyle={{
                          borderRadius: 12,
                          border: '1px solid rgba(255,255,255,0.15)',
                          backgroundColor: 'rgba(15,23,42,0.92)',
                          color: '#F8FAFC',
                          fontSize: 12,
                          boxShadow: '0 12px 30px rgba(15,23,42,0.28)',
                        }}
                        itemStyle={{ color: '#F8FAFC', fontFamily: 'var(--font-mono)' }}
                        labelStyle={{ color: '#CBD5E1', marginBottom: 4, fontWeight: 600 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="receitas"
                        name="Receitas"
                        stroke={primaryColor}
                        fill="url(#erpRevenueGrad)"
                        strokeWidth={2.6}
                        activeDot={{ r: 5, strokeWidth: 2, stroke: '#ffffff' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="despesas"
                        name="Despesas"
                        stroke="#F43F5E"
                        fill="url(#erpExpenseGrad)"
                        strokeWidth={2.2}
                        activeDot={{ r: 5, strokeWidth: 2, stroke: '#ffffff' }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-2xl erp-glass-card p-6">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">Pedidos por Etapa</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Distribuição operacional do período</p>
                  </div>
                </div>
                <div className="h-68 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.ordersByStatus} layout="vertical" margin={{ left: 6, right: 12 }}>
                      <CartesianGrid strokeDasharray="3 4" stroke={chartGridColor} horizontal={false} />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: chartTickColor }}
                      />
                      <YAxis
                        dataKey="name"
                        type="category"
                        width={76}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: isDark ? '#E2E8F0' : '#334155', fontWeight: 500 }}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                        contentStyle={{
                          borderRadius: 12,
                          border: '1px solid rgba(255,255,255,0.15)',
                          backgroundColor: 'rgba(15,23,42,0.92)',
                          color: '#F8FAFC',
                          fontSize: 12,
                        }}
                        itemStyle={{ color: '#F8FAFC', fontFamily: 'var(--font-mono)' }}
                        labelStyle={{ color: '#CBD5E1', fontWeight: 600 }}
                      />
                      <Bar dataKey="value" name="Pedidos" radius={[0, 8, 8, 0]} barSize={22}>
                        {(data.charts.ordersByStatus || []).map((entry: any) => (
                          <Cell
                            key={entry.name}
                            fill={STAGE_BAR_COLORS[entry.name] || primaryColor}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Bottom 3-Column Translucent Insights */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="rounded-2xl erp-glass-card p-5">
                <h3 className="font-display text-sm font-bold text-slate-900 mb-3">Produtos Mais Vendidos</h3>
                {data.commercial.topProducts.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Nenhuma venda registrada neste período.</p>
                ) : (
                  <div className="space-y-3.5">
                    {data.commercial.topProducts.map((p: any) => {
                      const pct = Math.max(8, Math.round((Number(p.revenue || 0) / maxTopProductRevenue) * 100));
                      return (
                        <div key={p.name} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                              <p className="text-xs text-slate-500 tabular-nums">{p.qty} unidades vendidas</p>
                            </div>
                            <span className="text-sm font-bold text-slate-900 font-mono-num shrink-0">
                              {formatCurrency(p.revenue, currency)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200/70 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{ width: `${pct}%`, backgroundColor: primaryColor }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl erp-glass-card p-5">
                <h3 className="font-display text-sm font-bold text-slate-900 mb-3">Clientes que Mais Compram</h3>
                {data.commercial.topCustomers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Sem histórico de compras no período.</p>
                ) : (
                  <div className="divide-y divide-slate-200/60">
                    {data.commercial.topCustomers.map((c: any) => (
                      <div key={c.name} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-xl bg-slate-900/8 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0">
                            {String(c.name || 'C').slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">{c.name}</p>
                            <p className="text-xs text-slate-500 tabular-nums">{c.orders} pedido(s)</p>
                          </div>
                        </div>
                        <span className="text-sm font-bold text-slate-900 font-mono-num shrink-0">
                          {formatCurrency(c.total, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl erp-glass-card p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-sm font-bold text-slate-900">Alertas de Estoque & Reposição</h3>
                  <button
                    type="button"
                    onClick={() => onNavigate('purchases')}
                    className="text-xs font-semibold text-slate-700 hover:text-slate-950 underline underline-offset-4 cursor-pointer"
                  >
                    Emitir Compra
                  </button>
                </div>
                {data.inventory.lowRawMaterials.length === 0 && data.inventory.lowStockItems.length === 0 ? (
                  <p className="text-xs text-emerald-700 py-4 font-medium">
                    Todos os produtos e matérias-primas estão acima do estoque mínimo.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200/60">
                    {data.inventory.lowRawMaterials.map((r: any) => (
                      <div key={`rm-${r.id}`} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="w-8 h-8 rounded-xl bg-amber-500/12 text-amber-700 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">{r.name}</p>
                            <p className="text-xs text-slate-500">Matéria-Prima · Mín: {r.min} {r.unit}</p>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-amber-700 font-mono-num shrink-0">
                          {r.qty} {r.unit}
                        </span>
                      </div>
                    ))}
                    {data.inventory.lowStockItems.map((p: any) => (
                      <div key={`pr-${p.id}`} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="w-8 h-8 rounded-xl bg-red-500/12 text-red-700 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                            <p className="text-xs text-slate-500">Produto Acabado · Mín: {p.min}</p>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-red-700 font-mono-num shrink-0">
                          {p.qty} un
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
};
