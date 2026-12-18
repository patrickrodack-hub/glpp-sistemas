import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeftRight,
  Ban,
  Briefcase,
  CheckCircle2,
  Edit3,
  FileDown,
  FileSpreadsheet,
  Landmark,
  MessageCircle,
  PieChart,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import {
  exportToExcel,
  generateDrePdf,
  generatePaySlipPdf,
} from '../../lib/pdfExport.ts';
import { getCompanyPixConfig } from '../../lib/pix.ts';
import { PixPaymentModal } from '../PixPaymentCard.tsx';
import { TableActionMenu } from './TableActionMenu.tsx';
import {
  BankAccountModal,
  calcPersonNumbers,
  PersonModal,
  ProfitDistributionModal,
  SettleTransactionModal,
  TransactionModal,
  TransferModal,
} from './FinanceModals.tsx';
import type {
  BankAccount,
  CashFlowSeriesPoint,
  Company,
  DreReport,
  FinanceSummary,
  FinancialPerson,
  FinancialTransaction,
} from '../../types.ts';

type FinanceTab = 'overview' | 'ledger' | 'prolabore' | 'payroll' | 'dre' | 'treasury';

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  corrente: 'Conta Corrente',
  caixa: 'Caixa Interno',
  poupanca: 'Poupança / Reserva',
  investimento: 'Aplicação',
  cartao: 'Cartão Corporativo',
};

const CONTRACT_LABELS: Record<string, string> = {
  PRO_LABORE: 'Pró-Labore',
  CLT: 'CLT',
  PJ: 'PJ / MEI',
  ESTAGIO: 'Estágio',
  FREELANCER: 'Freelancer',
};

export const FinanceModulePro: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');
  const [loading, setLoading] = useState(true);
  const [txs, setTxs] = useState<FinancialTransaction[]>([]);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [people, setPeople] = useState<FinancialPerson[]>([]);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [dre, setDre] = useState<DreReport | null>(null);
  const [cashFlowSeries, setCashFlowSeries] = useState<CashFlowSeriesPoint[]>([]);
  const [breakdown, setBreakdown] = useState<{
    byCategory: { category: string; payable: number; receivable: number; count: number }[];
    byCostCenter: { costCenter: string; payable: number; receivable: number; count: number }[];
  }>({ byCategory: [], byCostCenter: [] });

  // DRE & Payroll Controls
  const currentMonthStr = new Date().toISOString().slice(0, 7);
  const currentYearStr = String(new Date().getFullYear());
  const [dreRegime, setDreRegime] = useState<'competencia' | 'caixa'>('competencia');
  const [drePeriodMode, setDrePeriodMode] = useState<'all' | 'year' | 'month'>('all');
  const [dreMonth, setDreMonth] = useState(currentMonthStr);
  const [payrollMonth, setPayrollMonth] = useState(currentMonthStr);
  const [includePayrollCharges, setIncludePayrollCharges] = useState(true);

  // Ledger Filters
  const [typeFilter, setTypeFilter] = useState<'all' | 'receivable' | 'payable'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'overdue' | 'paid' | 'cancelled'>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals & Notifications
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [txModalState, setTxModalState] = useState<{ open: boolean; editing: FinancialTransaction | null }>({
    open: false,
    editing: null,
  });
  const [settleTx, setSettleTx] = useState<FinancialTransaction | null>(null);
  const [pixTx, setPixTx] = useState<FinancialTransaction | null>(null);
  const [personModal, setPersonModal] = useState<{
    open: boolean;
    mode: 'socio' | 'funcionario';
    editing: FinancialPerson | null;
  }>({ open: false, mode: 'socio', editing: null });
  const [accountModal, setAccountModal] = useState<{ open: boolean; editing: BankAccount | null }>({
    open: false,
    editing: null,
  });
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [profitDistOpen, setProfitDistOpen] = useState(false);
  const [runningPayroll, setRunningPayroll] = useState(false);

  const currency = company?.currency || 'BRL';

  const resolvedDrePeriod =
    drePeriodMode === 'all' ? 'all' : drePeriodMode === 'year' ? currentYearStr : dreMonth;

  const notify = (text: string, tone: 'ok' | 'err' = 'ok') => {
    setFeedback({ tone, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 6000);
  };

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        dreRegime,
        drePeriod: resolvedDrePeriod,
      });
      const res = await authFetch(`/api/finance?${qs.toString()}`, {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const json = await res.json();
        setTxs(json.transactions || []);
        setAccounts(json.bankAccounts || []);
        setPeople(json.people || []);
        setSummary(json.summary || null);
        setDre(json.dre || null);
        setCashFlowSeries(json.cashFlowSeries || []);
        setBreakdown(json.breakdown || { byCategory: [], byCostCenter: [] });
      }
    } finally {
      setLoading(false);
    }
  }, [tenantId, dreRegime, resolvedDrePeriod]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const accountNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const a of accounts) map.set(a.id, a.name);
    return map;
  }, [accounts]);

  const partners = useMemo(() => people.filter((p) => p.personType === 'socio'), [people]);
  const employees = useMemo(() => people.filter((p) => p.personType !== 'socio'), [people]);

  const partnerMetrics = useMemo(() => {
    const active = partners.filter((p) => p.active);
    let gross = 0;
    let deductions = 0;
    let net = 0;
    let equity = 0;
    for (const p of active) {
      const c = calcPersonNumbers(p);
      gross += c.base;
      deductions += c.deductions;
      net += c.net;
      equity += Number(p.equityPercent || 0);
    }
    return { count: active.length, gross, deductions, net, equity };
  }, [partners]);

  const employeeMetrics = useMemo(() => {
    const active = employees.filter((p) => p.active);
    let base = 0;
    let benefits = 0;
    let net = 0;
    let charges = 0;
    let totalCost = 0;
    for (const p of active) {
      const c = calcPersonNumbers(p);
      base += c.base;
      benefits += c.benefits;
      net += c.net;
      charges += c.charges;
      totalCost += c.companyCost;
    }
    return { count: active.length, base, benefits, net, charges, totalCost };
  }, [employees]);

  // Ledger filtering
  const filteredTxs = useMemo(() => {
    return txs.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (statusFilter === 'paid' && t.status !== 'paid') return false;
      if (statusFilter === 'cancelled' && t.status !== 'cancelled') return false;
      if (statusFilter === 'pending' && (t.status !== 'pending' || t.computedStatus === 'overdue')) return false;
      if (statusFilter === 'overdue' && t.computedStatus !== 'overdue') return false;
      if (accountFilter !== 'all' && String(t.bankAccountId || '') !== accountFilter) return false;
      if (monthFilter && !String(t.dueDate || '').startsWith(monthFilter)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          (t.description || '').toLowerCase().includes(q) ||
          (t.category || '').toLowerCase().includes(q) ||
          (t.costCenter || '').toLowerCase().includes(q) ||
          (t.paymentMethod || '').toLowerCase().includes(q) ||
          (t.documentNumber || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [txs, typeFilter, statusFilter, accountFilter, monthFilter, searchQuery]);

  const unreconciledTxs = useMemo(
    () => txs.filter((t) => t.status === 'paid' && !t.reconciled),
    [txs],
  );

  // Handlers
  const handleSaveTx = async (payload: Record<string, any>, id?: number) => {
    const res = await authFetch(id ? `/api/finance/${id}` : '/api/finance', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify(json.error || 'Não foi possível salvar o lançamento.', 'err');
      return;
    }
    notify(
      id
        ? 'Lançamento atualizado com sucesso.'
        : json.transactions?.length > 1
          ? `${json.transactions.length} lançamentos programados registrados com sucesso.`
          : 'Lançamento registrado no financeiro.',
    );
    await loadFinance();
  };

  const handleSettleConfirm = async (payload: Record<string, any>) => {
    if (!settleTx) return;
    const res = await authFetch(`/api/finance/${settleTx.id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      notify('Baixa financeira registrada e saldo de conta atualizado.');
      await loadFinance();
    } else {
      const err = await res.json().catch(() => ({}));
      notify(err.error || 'Erro ao efetivar baixa.', 'err');
    }
  };

  const handleQuickPatchTx = async (id: number, patch: Record<string, any>, message: string) => {
    const res = await authFetch(`/api/finance/${id}`, {
      method: 'PATCH',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      notify(message);
      await loadFinance();
    }
  };

  const handleDeleteTx = async (id: number) => {
    const res = await authFetch(`/api/finance/${id}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      notify('Lançamento excluído.');
      await loadFinance();
    }
  };

  const handleSavePerson = async (payload: Record<string, any>, id?: number) => {
    const res = await authFetch(id ? `/api/finance/people/${id}` : '/api/finance/people', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify(json.error || 'Erro ao salvar cadastro.', 'err');
      return;
    }
    notify(id ? 'Cadastro atualizado com sucesso.' : 'Cadastro registrado na gestão financeira.');
    await loadFinance();
  };

  const handleDeletePerson = async (id: number) => {
    const res = await authFetch(`/api/finance/people/${id}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      notify('Cadastro removido.');
      await loadFinance();
    }
  };

  const handleRunPayroll = async (
    scope: 'pro_labore' | 'folha' | 'single',
    personId?: number,
  ) => {
    setRunningPayroll(true);
    try {
      const defaultAcc = accounts.find((a) => a.isDefault)?.id || accounts[0]?.id || null;
      const res = await authFetch('/api/finance/payroll/run', {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          competenceMonth: payrollMonth,
          scope,
          personId,
          bankAccountId: defaultAcc,
          includeCharges: includePayrollCharges,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify(json.error || 'Não foi possível gerar os lançamentos da folha.', 'err');
        return;
      }
      notify(json.message || 'Lançamentos gerados em Contas a Pagar.');
      await loadFinance();
    } finally {
      setRunningPayroll(false);
    }
  };

  const handleProfitDistribution = async (payload: Record<string, any>) => {
    const res = await authFetch('/api/finance/profit-distribution', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify(json.error || 'Erro ao distribuir lucros.', 'err');
      return;
    }
    notify(json.message || 'Distribuição de lucros lançada com sucesso.');
    await loadFinance();
  };

  const handleSaveAccount = async (payload: Record<string, any>, id?: number) => {
    const res = await authFetch(id ? `/api/finance/accounts/${id}` : '/api/finance/accounts', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify(json.error || 'Erro ao salvar conta bancária.', 'err');
      return;
    }
    notify(id ? 'Conta atualizada.' : 'Nova conta bancária cadastrada.');
    await loadFinance();
  };

  const handleDeleteAccount = async (id: number) => {
    const res = await authFetch(`/api/finance/accounts/${id}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      notify('Conta bancária removida.');
      await loadFinance();
    }
  };

  const handleTransfer = async (payload: Record<string, any>) => {
    const res = await authFetch('/api/finance/transfers', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify(json.error || 'Erro ao efetivar transferência.', 'err');
      return;
    }
    notify(json.message || 'Transferência registrada.');
    await loadFinance();
  };

  const exportLedgerExcel = () => {
    if (filteredTxs.length === 0) return;
    exportToExcel(
      `financeiro-lancamentos-${new Date().toISOString().slice(0, 10)}`,
      filteredTxs.map((t) => ({
        ID: t.id,
        Tipo: t.type === 'receivable' ? 'Receber' : 'Pagar',
        Vencimento: formatDate(t.dueDate),
        Competencia: t.competenceMonth || t.dueDate.slice(0, 7),
        Descricao: t.description,
        PlanoContas: t.category,
        CentroCusto: t.costCenter,
        Natureza: t.expenseNature,
        ContaBancaria: t.bankAccountId ? accountNameById.get(t.bankAccountId) || '' : 'Padrão',
        ValorOriginal: t.amount,
        ValorLiquidado: t.paidAmount,
        Situacao:
          t.status === 'paid'
            ? 'Liquidado'
            : t.status === 'cancelled'
              ? 'Cancelado'
              : t.computedStatus === 'overdue'
                ? 'Vencido'
                : 'Pendente',
        Conciliado: t.reconciled ? 'Sim' : 'Não',
        FormaPagamento: t.paymentMethod,
        Documento: t.documentNumber || '',
      })),
    );
  };

  const topCategories = useMemo(
    () => breakdown.byCategory.filter((c) => c.payable > 0).slice(0, 6),
    [breakdown],
  );
  const maxCategoryPayable = Math.max(1, ...topCategories.map((c) => c.payable));

  const tabs: { id: FinanceTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Visão Executiva' },
    { id: 'ledger', label: 'Lançamentos (AP/AR)', count: txs.filter((t) => t.status === 'pending').length },
    { id: 'prolabore', label: 'Pró-Labore & Sócios', count: partners.filter((p) => p.active).length },
    { id: 'payroll', label: 'Folha & Funcionários', count: employees.filter((p) => p.active).length },
    { id: 'dre', label: 'DRE Gerencial' },
    { id: 'treasury', label: 'Contas & Conciliação', count: summary?.unreconciledCount || undefined },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Gestão Financeira & Controladoria
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Fluxo de caixa, tesouraria multicontas, pró-labore, folha de pagamento, distribuição de lucros e DRE Gerencial.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadFinance()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
          <button
            type="button"
            onClick={exportLedgerExcel}
            disabled={filteredTxs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => setTxModalState({ open: true, editing: null })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Lançamento
          </button>
        </div>
      </div>

      {/* Interactive Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.tone === 'err'
              ? 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
              : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Segmented Executive Sub-navigation */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-900/[0.06] dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 min-w-max">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="font-mono-num text-[11px] text-slate-400 dark:text-slate-400">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ============================================================ */}
      {/* TAB 1: VISÃO EXECUTIVA & FLUXO DE CAIXA                      */}
      {/* ============================================================ */}
      {activeTab === 'overview' && summary && (
        <div className="space-y-6">
          {/* 4-Column CFO KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Saldo Consolidado em Contas
              </p>
              <p
                className={`text-2xl font-bold font-mono-num mt-1.5 ${
                  summary.bankAccountsBalance >= 0
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {formatCurrency(summary.bankAccountsBalance, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono-num">
                {accounts.filter((a) => a.active).length} conta(s) ativa(s) · Proj. 30d:{' '}
                {formatCurrency(summary.projected30d, currency)}
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Contas a Receber (Em Aberto)
              </p>
              <p className="text-2xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1.5">
                {formatCurrency(summary.pendingReceivable, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono-num">
                Vencido: {formatCurrency(summary.overdueReceivable, currency)} · Inadimp.{' '}
                {summary.delinquencyRate.toFixed(1)}%
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Contas a Pagar (Em Aberto)
              </p>
              <p className="text-2xl font-bold font-mono-num text-red-700 dark:text-red-400 mt-1.5">
                {formatCurrency(summary.pendingPayable, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono-num">
                Vencidos: {formatCurrency(summary.overduePayable, currency)} · Folha+Sócios:{' '}
                {formatCurrency(
                  summary.monthlyPayrollCommitment + summary.monthlyProLaboreCommitment,
                  currency,
                )}
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Resultado Líquido (DRE)
              </p>
              <p
                className={`text-2xl font-bold font-mono-num mt-1.5 ${
                  (dre?.netProfit || 0) >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {formatCurrency(dre?.netProfit || 0, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-mono-num">
                Margem Líq.: {(dre?.netMarginPercent || 0).toFixed(1)}% · EBITDA:{' '}
                {(dre?.ebitdaMarginPercent || 0).toFixed(1)}%
              </p>
            </div>
          </div>

          {/* Main Cash Flow Chart + 30/60/90d Horizon & Break-Even */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-2xl erp-glass-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Fluxo de Caixa Mensal & Saldo Acumulado
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Histórico realizado e projeção dos próximos 3 meses (transferências internas excluídas)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('dre')}
                  className="text-xs font-semibold text-[var(--theme-accent)] hover:underline cursor-pointer"
                >
                  Abrir DRE Completa →
                </button>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={cashFlowSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip
                      formatter={(val: any) => formatCurrency(Number(val), currency)}
                      contentStyle={{
                        borderRadius: 12,
                        border: '1px solid rgba(148,163,184,0.3)',
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="inflow" name="Entradas" fill="#10B981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="outflow" name="Saídas" fill="#EF4444" radius={[4, 4, 0, 0]} />
                    <Line
                      type="monotone"
                      dataKey="accumulated"
                      name="Saldo Acumulado"
                      stroke={company?.primaryColor || '#2563EB'}
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Right Executive Column: Liquidity Horizon & Fixed Commitments */}
            <div className="rounded-2xl erp-glass-card p-5 flex flex-col justify-between space-y-5">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Horizonte de Liquidez (Projeção)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Saldo em contas + títulos a vencer no período
                </p>
                <div className="mt-4 divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                  {[
                    ['Próximos 30 dias', summary.projected30d],
                    ['Próximos 60 dias', summary.projected60d],
                    ['Próximos 90 dias', summary.projected90d],
                    ['Saldo Projetado Total', summary.projectedBalance],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="py-2.5 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">{label}</span>
                      <span
                        className={`font-mono-num font-bold ${
                          Number(val) >= 0
                            ? 'text-slate-900 dark:text-slate-100'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(Number(val), currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5 text-xs">
                <h3 className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                  Compromisso Mensal Estrutural
                </h3>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Pró-Labore (Sócios)</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {formatCurrency(summary.monthlyProLaboreCommitment, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Folha Líquida (Equipe)</span>
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {formatCurrency(summary.monthlyPayrollCommitment, currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Encargos Patronais Est.</span>
                  <span className="font-mono-num font-semibold text-amber-700 dark:text-amber-400">
                    {formatCurrency(summary.monthlyEmployerCharges, currency)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Ponto de Equilíbrio</span>
                  <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                    {formatCurrency(dre?.breakEvenRevenue || 0, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Split: Expense Concentration by Category + Cost Centers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-2xl erp-glass-card p-5">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                Maiores Saídas por Plano de Contas
              </h2>
              {topCategories.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Nenhuma despesa registrada para compor o ranking.
                </p>
              ) : (
                <div className="space-y-3">
                  {topCategories.map((c) => {
                    const widthPct = Math.max(4, Math.round((c.payable / maxCategoryPayable) * 100));
                    return (
                      <div key={c.category} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 dark:text-slate-200 truncate pr-3">
                            {c.category}
                          </span>
                          <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                            {formatCurrency(c.payable, currency)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-slate-800 dark:bg-[var(--theme-accent)]"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                Resultado por Centro de Custo
              </h2>
              {breakdown.byCostCenter.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  Sem movimentações por centro de custo.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3">Centro de Custo</th>
                        <th className="py-2 px-2 text-right">Entradas</th>
                        <th className="py-2 px-2 text-right">Saídas</th>
                        <th className="py-2 pl-2 text-right">Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/50 dark:divide-slate-800/70 font-mono-num">
                      {breakdown.byCostCenter.slice(0, 6).map((cc) => {
                        const net = cc.receivable - cc.payable;
                        return (
                          <tr key={cc.costCenter}>
                            <td className="py-2.5 pr-3 font-sans font-medium text-slate-800 dark:text-slate-200">
                              {cc.costCenter}
                            </td>
                            <td className="py-2.5 px-2 text-right text-emerald-700 dark:text-emerald-400">
                              {formatCurrency(cc.receivable, currency)}
                            </td>
                            <td className="py-2.5 px-2 text-right text-red-700 dark:text-red-400">
                              {formatCurrency(cc.payable, currency)}
                            </td>
                            <td
                              className={`py-2.5 pl-2 text-right font-semibold ${
                                net >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {formatCurrency(net, currency)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: LANÇAMENTOS (CONTAS A PAGAR & RECEBER)                */}
      {/* ============================================================ */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 bg-slate-900/[0.06] dark:bg-slate-900 rounded-xl self-start">
              {(
                [
                  ['all', 'Todos'],
                  ['receivable', 'Contas a Receber'],
                  ['payable', 'Contas a Pagar'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTypeFilter(k)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    typeFilter === k
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar descrição, plano, NF..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all">Situação: Todas</option>
                <option value="overdue">Somente Vencidos</option>
                <option value="pending">Pendentes no Prazo</option>
                <option value="paid">Liquidados</option>
                <option value="cancelled">Cancelados</option>
              </select>

              <select
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all">Conta: Todas</option>
                {accounts.map((a) => (
                  <option key={a.id} value={String(a.id)}>
                    {a.name}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1 text-xs">
                <input
                  type="month"
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  aria-label="Filtrar por mês"
                  className="bg-transparent text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
                />
                {monthFilter && (
                  <button
                    type="button"
                    onClick={() => setMonthFilter('')}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    title="Limpar mês"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl erp-glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4">Descrição · Origem</th>
                  <th className="py-3 px-4">Plano / Centro / Conta</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 text-sm">
                {filteredTxs.map((t) => {
                  const accName = t.bankAccountId ? accountNameById.get(t.bankAccountId) : null;
                  const pixCfg = getCompanyPixConfig(company);
                  const reminderMsg = `Olá! Lembrete de pagamento (${company?.tradeName || 'nossa equipe'}): ${t.description} no valor de ${formatCurrency(t.amount, currency)} com vencimento em ${formatDate(t.dueDate)}.${pixCfg.pixKey ? ` Chave PIX: ${pixCfg.pixKey}` : ''}`;

                  const menuItems: any[] = [
                    {
                      key: 'edit',
                      label: 'Editar lançamento',
                      icon: <Edit3 className="w-3.5 h-3.5" />,
                      onClick: () => setTxModalState({ open: true, editing: t }),
                    },
                  ];

                  if (t.status === 'pending' && t.type === 'receivable') {
                    menuItems.push(
                      {
                        key: 'pix',
                        label: 'Gerar cobrança PIX',
                        icon: <QrCode className="w-3.5 h-3.5" />,
                        onClick: () => setPixTx(t),
                        tone: 'emerald',
                      },
                      {
                        key: 'whatsapp',
                        label: 'Enviar lembrete WhatsApp',
                        icon: <MessageCircle className="w-3.5 h-3.5" />,
                        href: `https://api.whatsapp.com/send?text=${encodeURIComponent(reminderMsg)}`,
                        tone: 'emerald',
                      },
                    );
                  }

                  if (t.status === 'paid') {
                    menuItems.push(
                      {
                        key: 'reconcile',
                        label: t.reconciled ? 'Remover conciliação' : 'Marcar conciliado',
                        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
                        onClick: () =>
                          void handleQuickPatchTx(
                            t.id,
                            { reconciled: !t.reconciled },
                            t.reconciled ? 'Conciliação removida.' : 'Lançamento conciliado.',
                          ),
                      },
                      {
                        key: 'reopen',
                        label: 'Estornar / Reabrir título',
                        icon: <RotateCcw className="w-3.5 h-3.5" />,
                        onClick: () =>
                          void handleQuickPatchTx(t.id, { status: 'pending' }, 'Título reaberto como pendente.'),
                      },
                    );
                  } else if (t.status === 'pending') {
                    menuItems.push({
                      key: 'cancel',
                      label: 'Cancelar título',
                      icon: <Ban className="w-3.5 h-3.5" />,
                      onClick: () =>
                        void handleQuickPatchTx(t.id, { status: 'cancelled' }, 'Lançamento cancelado.'),
                    });
                  }

                  menuItems.push({
                    key: 'delete',
                    label: 'Excluir permanentemente',
                    icon: <Trash2 className="w-3.5 h-3.5" />,
                    onClick: () => void handleDeleteTx(t.id),
                    tone: 'danger',
                  });

                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 text-xs font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <p>{formatDate(t.dueDate)}</p>
                        {t.paidAt && (
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            Pago {formatDate(t.paidAt)}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <p
                          className={`font-medium ${
                            t.status === 'cancelled'
                              ? 'line-through text-slate-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {t.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {t.paymentMethod}
                          {t.totalInstallments > 1 ? ` · Parcela ${t.installmentNumber}/${t.totalInstallments}` : ''}
                          {t.documentNumber ? ` · Doc. ${t.documentNumber}` : ''}
                          {` · ${t.reconciled ? 'Conciliado' : 'Não conciliado'}`}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        <p className="font-medium">{t.category}</p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {t.costCenter} {accName ? `· ${accName}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        {t.status === 'paid' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Liquidado</span>
                        ) : t.status === 'cancelled' ? (
                          <span className="text-slate-400">Cancelado</span>
                        ) : t.computedStatus === 'overdue' ? (
                          <span className="text-red-700 dark:text-red-400">Vencido</span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">Pendente</span>
                        )}
                        {t.status === 'pending' && Number(t.paidAmount || 0) > 0 && (
                          <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                            Parcial: {formatCurrency(t.paidAmount, currency)}
                          </p>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono-num font-semibold whitespace-nowrap ${
                          t.status === 'cancelled'
                            ? 'text-slate-400 line-through'
                            : t.type === 'receivable'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {t.type === 'receivable' ? '+' : '-'} {formatCurrency(t.amount, currency)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {t.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => setSettleTx(t)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              Baixar
                            </button>
                          )}
                          <TableActionMenu
                            ariaLabel={`Mais ações para ${t.description}`}
                            items={menuItems}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredTxs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Nenhum lançamento encontrado para os filtros aplicados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: PRÓ-LABORE & DISTRIBUIÇÃO DE LUCROS (SÓCIOS)          */}
      {/* ============================================================ */}
      {activeTab === 'prolabore' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pró-Labore Bruto Mensal</p>
              <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                {formatCurrency(partnerMetrics.gross, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {partnerMetrics.count} sócio(s) ativo(s)
              </p>
            </div>
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Retenções (INSS + IRRF)</p>
              <p className="text-xl font-bold font-mono-num text-amber-700 dark:text-amber-400 mt-1">
                {formatCurrency(partnerMetrics.deductions, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Guia GPS / DARF retida na fonte
              </p>
            </div>
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pró-Labore Líquido / Mês</p>
              <p className="text-xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
                {formatCurrency(partnerMetrics.net, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Transferência mensal aos sócios
              </p>
            </div>
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Quadro Societário (Cotas)</p>
              <p
                className={`text-xl font-bold font-mono-num mt-1 ${
                  Math.abs(partnerMetrics.equity - 100) < 0.01 || partnerMetrics.count === 0
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {partnerMetrics.equity.toFixed(1)}%
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Base para distribuição de lucros
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="rounded-2xl erp-glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>Competência:</span>
                <input
                  type="month"
                  value={payrollMonth}
                  onChange={(e) => setPayrollMonth(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-num"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePayrollCharges}
                  onChange={(e) => setIncludePayrollCharges(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Gerar guia de INSS/IRRF automaticamente
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={partners.filter((p) => p.active).length === 0}
                onClick={() => setProfitDistOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors cursor-pointer disabled:opacity-50"
              >
                <PieChart className="w-3.5 h-3.5" />
                Distribuir Lucros
              </button>
              <button
                type="button"
                disabled={runningPayroll || partners.filter((p) => p.active).length === 0}
                onClick={() => void handleRunPayroll('pro_labore')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {runningPayroll ? 'Gerando...' : 'Lançar Pró-Labore do Mês'}
              </button>
              <button
                type="button"
                onClick={() => setPersonModal({ open: true, mode: 'socio', editing: null })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Novo Sócio
              </button>
            </div>
          </div>

          <div className="rounded-2xl erp-glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Sócio · Cargo</th>
                  <th className="py-3 px-4 text-right">Cotas</th>
                  <th className="py-3 px-4 text-right">Pró-Labore Bruto</th>
                  <th className="py-3 px-4 text-right">INSS / IRRF</th>
                  <th className="py-3 px-4 text-right">Líquido Mensal</th>
                  <th className="py-3 px-4">Pgto · PIX</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 text-sm">
                {partners.map((p) => {
                  const calc = calcPersonNumbers(p);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {p.name} {!p.active && <span className="text-xs font-normal text-slate-400">· Inativo</span>}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {p.roleTitle || 'Sócio'} {p.document ? `· ${p.document}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {Number(p.equityPercent || 0).toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-800 dark:text-slate-200">
                        {formatCurrency(calc.base, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-red-700 dark:text-red-400">
                        - {formatCurrency(calc.deductions, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(calc.net, currency)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                        Dia {p.paymentDay} {p.pixKey ? `· ${p.pixKey}` : ''}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void generatePaySlipPdf(company, p, payrollMonth)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            Recibo PDF
                          </button>
                          <TableActionMenu
                            ariaLabel={`Ações para sócio ${p.name}`}
                            items={[
                              {
                                key: 'launch',
                                label: 'Lançar pró-labore deste mês',
                                icon: <Play className="w-3.5 h-3.5" />,
                                onClick: () => void handleRunPayroll('single', p.id),
                                tone: 'emerald',
                              },
                              {
                                key: 'edit',
                                label: 'Editar sócio',
                                icon: <Edit3 className="w-3.5 h-3.5" />,
                                onClick: () => setPersonModal({ open: true, mode: 'socio', editing: p }),
                              },
                              {
                                key: 'delete',
                                label: 'Remover cadastro',
                                icon: <Trash2 className="w-3.5 h-3.5" />,
                                onClick: () => void handleDeletePerson(p.id),
                                tone: 'danger',
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {partners.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      <p className="mb-3">Nenhum sócio cadastrado ainda para controle de Pró-Labore e Distribuição de Lucros.</p>
                      <button
                        type="button"
                        onClick={() => setPersonModal({ open: true, mode: 'socio', editing: null })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Cadastrar Primeiro Sócio
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: FOLHA DE PAGAMENTO & FUNCIONÁRIOS / PRESTADORES       */}
      {/* ============================================================ */}
      {activeTab === 'payroll' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Equipe Ativa</p>
              <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                {employeeMetrics.count} pessoa(s)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Salários base: {formatCurrency(employeeMetrics.base, currency)}
              </p>
            </div>
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Folha Líquida a Pagar</p>
              <p className="text-xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-1">
                {formatCurrency(employeeMetrics.net, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Inclui benefícios ({formatCurrency(employeeMetrics.benefits, currency)})
              </p>
            </div>
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Encargos Patronais (FGTS/INSS)</p>
              <p className="text-xl font-bold font-mono-num text-amber-700 dark:text-amber-400 mt-1">
                {formatCurrency(employeeMetrics.charges, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Provisões e guias trabalhistas
              </p>
            </div>
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Custo Total Empresa / Mês</p>
              <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100 mt-1">
                {formatCurrency(employeeMetrics.totalCost, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Salários + Benefícios + Encargos
              </p>
            </div>
          </div>

          <div className="rounded-2xl erp-glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>Competência da Folha:</span>
                <input
                  type="month"
                  value={payrollMonth}
                  onChange={(e) => setPayrollMonth(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-num"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePayrollCharges}
                  onChange={(e) => setIncludePayrollCharges(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Lançar guia consolidada de Encargos (FGTS/INSS/IRRF)
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningPayroll || employees.filter((e) => e.active).length === 0}
                onClick={() => void handleRunPayroll('folha')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Briefcase className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {runningPayroll ? 'Processando...' : 'Fechar Folha do Mês'}
              </button>
              <button
                type="button"
                onClick={() => setPersonModal({ open: true, mode: 'funcionario', editing: null })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Novo Funcionário / PJ
              </button>
            </div>
          </div>

          <div className="rounded-2xl erp-glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Colaborador · Cargo</th>
                  <th className="py-3 px-4">Vínculo · Setor</th>
                  <th className="py-3 px-4 text-right">Salário + Benef.</th>
                  <th className="py-3 px-4 text-right">Descontos</th>
                  <th className="py-3 px-4 text-right">Líquido</th>
                  <th className="py-3 px-4 text-right">Custo Empresa</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 text-sm">
                {employees.map((emp) => {
                  const calc = calcPersonNumbers(emp);
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {emp.name} {!emp.active && <span className="text-xs font-normal text-slate-400">· Inativo</span>}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {emp.roleTitle || 'Colaborador'} · Dia {emp.paymentDay}
                          {emp.pixKey ? ` · PIX: ${emp.pixKey}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        <p className="font-semibold">{CONTRACT_LABELS[emp.contractType] || emp.contractType}</p>
                        <p className="text-slate-500 dark:text-slate-400">{emp.department}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-800 dark:text-slate-200">
                        <p>{formatCurrency(calc.base, currency)}</p>
                        {calc.benefits > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            + {formatCurrency(calc.benefits, currency)} benef.
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-red-700 dark:text-red-400">
                        - {formatCurrency(calc.deductions, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(calc.net, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {formatCurrency(calc.companyCost, currency)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void generatePaySlipPdf(company, emp, payrollMonth)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            Holerite PDF
                          </button>
                          <TableActionMenu
                            ariaLabel={`Ações para ${emp.name}`}
                            items={[
                              {
                                key: 'launch',
                                label: 'Lançar pagamento deste mês',
                                icon: <Play className="w-3.5 h-3.5" />,
                                onClick: () => void handleRunPayroll('single', emp.id),
                                tone: 'emerald',
                              },
                              {
                                key: 'edit',
                                label: 'Editar colaborador',
                                icon: <Edit3 className="w-3.5 h-3.5" />,
                                onClick: () => setPersonModal({ open: true, mode: 'funcionario', editing: emp }),
                              },
                              {
                                key: 'delete',
                                label: 'Remover cadastro',
                                icon: <Trash2 className="w-3.5 h-3.5" />,
                                onClick: () => void handleDeletePerson(emp.id),
                                tone: 'danger',
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {employees.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      <p className="mb-3">
                        Nenhum funcionário ou prestador cadastrado. Cadastre sua equipe CLT, PJ ou estagiários para automatizar a folha mensal.
                      </p>
                      <button
                        type="button"
                        onClick={() => setPersonModal({ open: true, mode: 'funcionario', editing: null })}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Cadastrar Primeiro Colaborador
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 5: DRE GERENCIAL (COMPETÊNCIA VS CAIXA + BREAK-EVEN)     */}
      {/* ============================================================ */}
      {activeTab === 'dre' && dre && (
        <div className="space-y-6">
          <div className="rounded-2xl erp-glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex p-1 rounded-xl bg-slate-900/[0.06] dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setDreRegime('competencia')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    dreRegime === 'competencia'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Regime de Competência
                </button>
                <button
                  type="button"
                  onClick={() => setDreRegime('caixa')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    dreRegime === 'caixa'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Regime de Caixa (Realizado)
                </button>
              </div>

              <select
                value={drePeriodMode}
                onChange={(e) => setDrePeriodMode(e.target.value as any)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all">Período: Todo o Histórico</option>
                <option value="year">Exercício {currentYearStr}</option>
                <option value="month">Competência Mensal</option>
              </select>

              {drePeriodMode === 'month' && (
                <input
                  type="month"
                  value={dreMonth}
                  onChange={(e) => setDreMonth(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-mono-num"
                />
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void generateDrePdf(company, dre)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                Exportar DRE (PDF)
              </button>
              <button
                type="button"
                onClick={() =>
                  exportToExcel(
                    `dre-${dre.regime}-${new Date().toISOString().slice(0, 10)}`,
                    dre.lines.map((l) => ({
                      Codigo: l.code,
                      Estrutura: l.label,
                      Valor: l.amount,
                      AnaliseVerticalPct: `${l.verticalPercent.toFixed(1)}%`,
                    })),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Excel
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main DRE Accounting Statement */}
            <div className="lg:col-span-2 rounded-2xl erp-glass-card overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Demonstrativo do Resultado do Exercício (DRE)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {dre.periodLabel} · {dre.regime === 'caixa' ? 'Regime de Caixa' : 'Regime de Competência'}
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      <th className="py-3 px-4 w-12">Cód.</th>
                      <th className="py-3 px-4">Conta / Rubrica Gerencial</th>
                      <th className="py-3 px-4 text-right">Valor</th>
                      <th className="py-3 px-4 text-right">AV %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 text-sm">
                    {dre.lines.map((line) => {
                      const isStrong = line.kind === 'subtotal' || line.kind === 'result';
                      const rowBg =
                        line.kind === 'result'
                          ? 'bg-slate-100/90 dark:bg-slate-800/80'
                          : line.kind === 'subtotal'
                            ? 'bg-slate-50/80 dark:bg-slate-900/50'
                            : '';
                      const valueColor =
                        line.kind === 'result'
                          ? line.amount >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                          : line.amount < 0
                            ? 'text-red-700 dark:text-red-400'
                            : line.kind === 'revenue'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100';

                      return (
                        <tr key={line.code} className={rowBg}>
                          <td className="py-2.5 px-4 text-xs font-mono-num text-slate-400">
                            {line.code}
                          </td>
                          <td
                            className={`py-2.5 px-4 text-xs sm:text-sm ${
                              isStrong
                                ? 'font-bold text-slate-900 dark:text-slate-100'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {line.label}
                          </td>
                          <td className={`py-2.5 px-4 text-right font-mono-num ${isStrong ? 'font-bold' : 'font-medium'} ${valueColor} whitespace-nowrap`}>
                            {formatCurrency(line.amount, currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {line.verticalPercent.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right CFO Indicators & Break-Even Panel */}
            <div className="space-y-4">
              <div className="rounded-2xl erp-glass-card p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Indicadores de Rentabilidade
                </h3>
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                  {[
                    ['Margem Bruta', `${dre.grossMarginPercent.toFixed(1)}%`, dre.grossMarginPercent >= 35],
                    ['Margem de Contribuição', `${dre.contributionMarginPercent.toFixed(1)}%`, dre.contributionMarginPercent >= 30],
                    ['Margem Operacional (EBITDA)', `${dre.ebitdaMarginPercent.toFixed(1)}%`, dre.ebitdaMarginPercent >= 15],
                    ['Margem Líquida Final', `${dre.netMarginPercent.toFixed(1)}%`, dre.netMarginPercent >= 10],
                  ].map(([label, val, healthy]) => (
                    <div key={String(label)} className="py-2.5 flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">{label}</span>
                      <span
                        className={`font-mono-num font-bold ${
                          healthy
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {val}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl erp-glass-card p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Ponto de Equilíbrio (Break-Even)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Faturamento mínimo necessário para cobrir 100% dos custos fixos (pessoal, pró-labore e despesas estruturais).
                </p>
                <div className="pt-2 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Custos Fixos no Período</span>
                    <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatCurrency(dre.fixedCostsTotal, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Custos Variáveis no Período</span>
                    <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatCurrency(dre.variableCostsTotal, currency)}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800 flex justify-between items-baseline">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">Meta de Equilíbrio</span>
                    <span className="text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                      {formatCurrency(dre.breakEvenRevenue, currency)}
                    </span>
                  </div>
                  {dre.grossRevenue > 0 && dre.breakEvenRevenue > 0 && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      {dre.grossRevenue >= dre.breakEvenRevenue
                        ? `Receita atual está ${((dre.grossRevenue / dre.breakEvenRevenue - 1) * 100).toFixed(1)}% acima do ponto de equilíbrio.`
                        : `Faltam ${formatCurrency(dre.breakEvenRevenue - dre.grossRevenue, currency)} para atingir o ponto de equilíbrio.`}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 6: CONTAS BANCÁRIAS, TRANSFERÊNCIAS & CONCILIAÇÃO        */}
      {/* ============================================================ */}
      {activeTab === 'treasury' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Tesouraria Multicontas & Caixas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Saldo real por conta bancária considerando saldo de abertura, entradas, saídas e transferências internas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={accounts.length < 2}
                onClick={() => setTransferModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Transferir entre Contas
              </button>
              <button
                type="button"
                onClick={() => setAccountModal({ open: true, editing: null })}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nova Conta / Caixa
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {accounts.map((acc) => (
              <div key={acc.id} className="rounded-2xl erp-glass-card p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {acc.name}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {ACCOUNT_TYPE_LABELS[acc.accountType] || acc.accountType}
                      {acc.bankName ? ` · ${acc.bankName}` : ''}
                      {acc.isDefault ? ' · Padrão' : ''}
                    </p>
                  </div>
                  <TableActionMenu
                    ariaLabel={`Ações da conta ${acc.name}`}
                    items={[
                      {
                        key: 'edit',
                        label: 'Editar conta',
                        icon: <Edit3 className="w-3.5 h-3.5" />,
                        onClick: () => setAccountModal({ open: true, editing: acc }),
                      },
                      {
                        key: 'delete',
                        label: 'Excluir conta',
                        icon: <Trash2 className="w-3.5 h-3.5" />,
                        onClick: () => void handleDeleteAccount(acc.id),
                        tone: 'danger',
                      },
                    ]}
                  />
                </div>

                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Atual em Conta</p>
                  <p
                    className={`text-2xl font-bold font-mono-num mt-0.5 ${
                      (acc.currentBalance || 0) >= 0
                        ? 'text-slate-900 dark:text-slate-100'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {formatCurrency(acc.currentBalance || 0, currency)}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs font-mono-num">
                  <div>
                    <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Entradas</p>
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                      + {formatCurrency(acc.totalIn || 0, currency)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Saídas</p>
                    <p className="font-semibold text-red-700 dark:text-red-400">
                      - {formatCurrency(acc.totalOut || 0, currency)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Fast Bank Reconciliation Queue */}
          <div className="rounded-2xl erp-glass-card overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Pendências de Conciliação Bancária ({unreconciledTxs.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Lançamentos já liquidados que ainda não foram conferidos com o extrato do banco.
                </p>
              </div>
            </div>
            {unreconciledTxs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                <Wallet className="w-6 h-6 mx-auto mb-2 text-emerald-600 dark:text-emerald-400" />
                Todos os lançamentos liquidados estão 100% conciliados com o extrato.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                      <th className="py-2.5 px-4">Data Pgto</th>
                      <th className="py-2.5 px-4">Descrição</th>
                      <th className="py-2.5 px-4">Conta</th>
                      <th className="py-2.5 px-4 text-right">Valor</th>
                      <th className="py-2.5 px-4 text-right">Conciliar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                    {unreconciledTxs.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-4 font-mono-num text-slate-600 dark:text-slate-300">
                          {formatDate(t.paidAt || t.dueDate)}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {t.description}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">
                          {t.bankAccountId ? accountNameById.get(t.bankAccountId) : 'Conta padrão'}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono-num font-semibold ${
                            t.type === 'receivable'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {t.type === 'receivable' ? '+' : '-'}{' '}
                          {formatCurrency(t.paidAmount || t.amount, currency)}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void handleQuickPatchTx(
                                t.id,
                                { reconciled: true },
                                'Lançamento conciliado com o extrato bancário.',
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Conciliar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODALS                                                       */}
      {/* ============================================================ */}
      {txModalState.open && (
        <TransactionModal
          initial={txModalState.editing}
          accounts={accounts}
          currency={currency}
          onClose={() => setTxModalState({ open: false, editing: null })}
          onSave={handleSaveTx}
        />
      )}

      {settleTx && (
        <SettleTransactionModal
          tx={settleTx}
          accounts={accounts}
          currency={currency}
          onClose={() => setSettleTx(null)}
          onConfirm={handleSettleConfirm}
        />
      )}

      {personModal.open && (
        <PersonModal
          mode={personModal.mode}
          initial={personModal.editing}
          currency={currency}
          onClose={() => setPersonModal({ open: false, mode: 'socio', editing: null })}
          onSave={handleSavePerson}
        />
      )}

      {accountModal.open && (
        <BankAccountModal
          initial={accountModal.editing}
          onClose={() => setAccountModal({ open: false, editing: null })}
          onSave={handleSaveAccount}
        />
      )}

      {transferModalOpen && (
        <TransferModal
          accounts={accounts}
          currency={currency}
          onClose={() => setTransferModalOpen(false)}
          onTransfer={handleTransfer}
        />
      )}

      {profitDistOpen && (
        <ProfitDistributionModal
          partners={partners}
          accounts={accounts}
          suggestedProfit={dre?.netProfit || 0}
          competenceMonth={payrollMonth}
          currency={currency}
          onClose={() => setProfitDistOpen(false)}
          onSubmit={handleProfitDistribution}
        />
      )}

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
