import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  FileSpreadsheet,
  MessageCircle,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { buildWhatsAppDirectUrl } from '../../lib/socialLinks.ts';
import { formatCurrency, formatDate } from '../../lib/format.ts';
import { exportToExcel, generateCommissionStatementPdf } from '../../lib/pdfExport.ts';
import { TableActionMenu } from './TableActionMenu.tsx';
import type {
  BankAccount,
  CommissionStatementRow,
  CommissionStatementSummary,
  Company,
  Seller,
} from '../../types.ts';

const COMMISSION_BASE_OPTIONS: Array<{ value: string; label: string; short: string }> = [
  { value: 'net_products', label: 'Produtos Líquidos (Subtotal - Desconto)', short: 'Produtos Líquidos' },
  { value: 'order_total', label: 'Total do Pedido (com Frete)', short: 'Total do Pedido' },
  { value: 'gross_profit', label: 'Margem Bruta (Venda - Custo)', short: 'Margem Bruta' },
];

const COMMISSION_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  paid: 'Paga',
  cancelled: 'Cancelada',
};

function getMonthRange(offsetMonths = 0): { from: string; to: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offsetMonths + 1, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    from: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`,
  };
}

function getLastNDaysRange(days: number): { from: string; to: string } {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - days);
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
}

const EMPTY_SELLER_FORM = {
  code: '',
  name: '',
  document: '',
  email: '',
  phone: '',
  whatsapp: '',
  roleTitle: 'Consultor Comercial',
  team: 'Vendas Diretas',
  defaultCommissionRate: 5,
  commissionBase: 'net_products',
  monthlyGoal: 25000,
  pixKey: '',
  bankInfo: '',
  hireDate: new Date().toISOString().slice(0, 10),
  status: 'active',
  notes: '',
};

const EMPTY_SUMMARY: CommissionStatementSummary = {
  ordersCount: 0,
  totalSold: 0,
  totalCommissionBase: 0,
  totalCommission: 0,
  pendingCommission: 0,
  approvedCommission: 0,
  paidCommission: 0,
  avgTicket: 0,
  avgCommissionRate: 0,
  monthlyGoal: 0,
  goalProgressPercent: 0,
};

export const SellersAndCommissionsModule: React.FC<{
  company: Company | null;
  tenantId: number;
}> = ({ company, tenantId }) => {
  const currency = company?.currency || 'BRL';

  const [activeView, setActiveView] = useState<'team' | 'statement'>('team');
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Team filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Seller create/edit modal
  const [showSellerModal, setShowSellerModal] = useState(false);
  const [editingSellerId, setEditingSellerId] = useState<number | null>(null);
  const [sellerForm, setSellerForm] = useState(EMPTY_SELLER_FORM);
  const [savingSeller, setSavingSeller] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Seller | null>(null);

  // Statement filters & state
  const initialRange = useMemo(() => getMonthRange(0), []);
  const [stmtSellerId, setStmtSellerId] = useState<string>('all');
  const [stmtFrom, setStmtFrom] = useState<string>(initialRange.from);
  const [stmtTo, setStmtTo] = useState<string>(initialRange.to);
  const [stmtStatus, setStmtStatus] = useState<string>('all');
  const [stmtLoading, setStmtLoading] = useState(false);
  const [stmtSeller, setStmtSeller] = useState<Seller | null>(null);
  const [stmtSummary, setStmtSummary] = useState<CommissionStatementSummary>(EMPTY_SUMMARY);
  const [stmtRows, setStmtRows] = useState<CommissionStatementRow[]>([]);
  const [selectedOrderIds, setSelectedOrderIds] = useState<number[]>([]);

  // Settlement modal ("Fechar & Pagar Comissões")
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [payoutSaving, setPayoutSaving] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  const [payoutForm, setPayoutForm] = useState({
    paidAt: new Date().toISOString().slice(0, 10),
    paymentMethod: 'PIX',
    bankAccountId: '',
    generateFinancial: true,
    markFinancePaid: true,
  });

  const loadSellers = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/sellers', { headers: { 'x-tenant-id': String(tenantId) } });
      if (res.ok) {
        const data = await res.json();
        setSellers(data.sellers || []);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadBankAccountsSilently = async () => {
    try {
      const res = await authFetch('/api/finance', { headers: { 'x-tenant-id': String(tenantId) } });
      if (res.ok) {
        const data = await res.json();
        setBankAccounts((data.bankAccounts || []).filter((b: BankAccount) => b.active));
      }
    } catch {
      // Comercial role without finance module permission
    }
  };

  const loadStatement = async (opts?: { sellerId?: string; from?: string; to?: string; status?: string }) => {
    const targetSeller = opts?.sellerId ?? stmtSellerId;
    const targetFrom = opts?.from ?? stmtFrom;
    const targetTo = opts?.to ?? stmtTo;
    const targetStatus = opts?.status ?? stmtStatus;

    setStmtLoading(true);
    try {
      const qs = new URLSearchParams();
      if (targetSeller) qs.set('sellerId', targetSeller);
      if (targetFrom) qs.set('from', targetFrom);
      if (targetTo) qs.set('to', targetTo);
      if (targetStatus && targetStatus !== 'all') qs.set('status', targetStatus);

      const res = await authFetch(`/api/commissions/statement?${qs.toString()}`, {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const data = await res.json();
        setStmtSeller(data.seller || null);
        setStmtSummary(data.summary || EMPTY_SUMMARY);
        setStmtRows(data.rows || []);
        setSelectedOrderIds([]);
      }
    } finally {
      setStmtLoading(false);
    }
  };

  useEffect(() => {
    void loadSellers();
    void loadBankAccountsSilently();
  }, [tenantId]);

  useEffect(() => {
    if (activeView === 'statement') {
      void loadStatement();
    }
  }, [activeView, stmtSellerId, stmtFrom, stmtTo, stmtStatus, tenantId]);

  const openNewSeller = () => {
    setEditingSellerId(null);
    setSellerForm({ ...EMPTY_SELLER_FORM, hireDate: new Date().toISOString().slice(0, 10) });
    setShowSellerModal(true);
  };

  const openEditSeller = (s: Seller) => {
    setEditingSellerId(s.id);
    setSellerForm({
      code: s.code || '',
      name: s.name || '',
      document: s.document || '',
      email: s.email || '',
      phone: s.phone || '',
      whatsapp: s.whatsapp || s.phone || '',
      roleTitle: s.roleTitle || 'Consultor Comercial',
      team: s.team || 'Vendas Diretas',
      defaultCommissionRate: Number(s.defaultCommissionRate ?? 5),
      commissionBase: s.commissionBase || 'net_products',
      monthlyGoal: Number(s.monthlyGoal || 0),
      pixKey: s.pixKey || '',
      bankInfo: s.bankInfo || '',
      hireDate: s.hireDate ? String(s.hireDate).slice(0, 10) : '',
      status: s.status || 'active',
      notes: s.notes || '',
    });
    setShowSellerModal(true);
  };

  const openSellerStatement = (sellerId: number) => {
    const idStr = String(sellerId);
    setStmtSellerId(idStr);
    setActiveView('statement');
  };

  const handleSaveSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellerForm.name.trim()) return;
    setSavingSeller(true);
    setFeedback(null);
    try {
      const url = editingSellerId ? `/api/sellers/${editingSellerId}` : '/api/sellers';
      const method = editingSellerId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          ...sellerForm,
          defaultCommissionRate: Number(sellerForm.defaultCommissionRate || 0),
          monthlyGoal: Number(sellerForm.monthlyGoal || 0),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setShowSellerModal(false);
        setEditingSellerId(null);
        setFeedback({
          type: 'success',
          text: editingSellerId
            ? `Cadastro de ${sellerForm.name} atualizado.`
            : `Vendedor ${sellerForm.name} cadastrado com sucesso.`,
        });
        await loadSellers();
      } else {
        setFeedback({ type: 'error', text: json.error || 'Erro ao salvar vendedor.' });
      }
    } finally {
      setSavingSeller(false);
    }
  };

  const handleDeleteSeller = async () => {
    if (!deleteTarget) return;
    const res = await authFetch(`/api/sellers/${deleteTarget.id}`, {
      method: 'DELETE',
      headers: { 'x-tenant-id': String(tenantId) },
    });
    if (res.ok) {
      setFeedback({ type: 'success', text: `Vendedor ${deleteTarget.name} removido.` });
      setDeleteTarget(null);
      await loadSellers();
    } else {
      const json = await res.json().catch(() => ({}));
      setFeedback({ type: 'error', text: json.error || 'Não foi possível excluir o vendedor.' });
    }
  };

  const handleBulkCommissionStatus = async (commissionStatus: 'pending' | 'approved') => {
    if (selectedOrderIds.length === 0) return;
    const res = await authFetch('/api/commissions/bulk-status', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ orderIds: selectedOrderIds, commissionStatus }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setFeedback({
        type: 'success',
        text: `${json.updated || selectedOrderIds.length} comissão(ões) marcada(s) como "${COMMISSION_STATUS_LABEL[commissionStatus]}".`,
      });
      await Promise.all([loadStatement(), loadSellers()]);
    } else {
      setFeedback({ type: 'error', text: json.error || 'Falha ao atualizar status das comissões.' });
    }
  };

  // Eligible orders for payout (unpaid orders of the selected seller)
  const payableRows = useMemo(
    () =>
      stmtRows.filter(
        (r) =>
          r.commissionStatus !== 'paid' &&
          r.commissionStatus !== 'cancelled' &&
          Number(r.commissionAmount || 0) > 0,
      ),
    [stmtRows],
  );

  const selectedPayableRows = useMemo(() => {
    if (selectedOrderIds.length > 0) {
      return payableRows.filter((r) => selectedOrderIds.includes(r.orderId));
    }
    return payableRows;
  }, [payableRows, selectedOrderIds]);

  const payoutSellerTarget = useMemo(() => {
    if (stmtSeller) return stmtSeller;
    const uniqueSellerIds = Array.from(
      new Set(selectedPayableRows.map((r) => r.sellerId).filter(Boolean)),
    );
    if (uniqueSellerIds.length === 1) {
      return sellers.find((s) => s.id === uniqueSellerIds[0]) || null;
    }
    return null;
  }, [stmtSeller, selectedPayableRows, sellers]);

  const payoutTotalAmount = useMemo(
    () => selectedPayableRows.reduce((acc, r) => acc + Number(r.commissionAmount || 0), 0),
    [selectedPayableRows],
  );

  const handleConfirmPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutSellerTarget || selectedPayableRows.length === 0) return;
    setPayoutSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/sellers/${payoutSellerTarget.id}/pay-commissions`, {
        method: 'POST',
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify({
          orderIds: selectedPayableRows.map((r) => r.orderId),
          paidAt: payoutForm.paidAt,
          paymentMethod: payoutForm.paymentMethod,
          bankAccountId: payoutForm.bankAccountId ? Number(payoutForm.bankAccountId) : null,
          generateFinancial: payoutForm.generateFinancial,
          markFinancePaid: payoutForm.markFinancePaid,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setShowPayoutModal(false);
        setFeedback({
          type: 'success',
          text: `Fechamento concluído: ${formatCurrency(Number(json.totalPaid || payoutTotalAmount), currency)} pagos a ${payoutSellerTarget.name} (${json.paidCount} pedido(s))${json.financialTransactionId ? ' e lançado no módulo Financeiro.' : '.'}`,
        });
        await Promise.all([loadStatement(), loadSellers()]);
      } else {
        setFeedback({ type: 'error', text: json.error || 'Erro ao fechar pagamento de comissões.' });
      }
    } finally {
      setPayoutSaving(false);
    }
  };

  // Computed Team KPIs
  const teamMetrics = useMemo(() => {
    const active = sellers.filter((s) => s.status !== 'inactive');
    const monthSold = sellers.reduce((acc, s) => acc + Number(s.monthSold || 0), 0);
    const totalGoal = active.reduce((acc, s) => acc + Number(s.monthlyGoal || 0), 0);
    const openComm = sellers.reduce(
      (acc, s) => acc + Number(s.pendingCommission || 0) + Number(s.approvedCommission || 0),
      0,
    );
    const paidComm = sellers.reduce((acc, s) => acc + Number(s.paidCommission || 0), 0);
    return {
      activeCount: active.length,
      totalCount: sellers.length,
      monthSold,
      totalGoal,
      goalPct: totalGoal > 0 ? Math.min(999, (monthSold / totalGoal) * 100) : 0,
      openComm,
      paidComm,
    };
  }, [sellers]);

  const filteredSellers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sellers.filter((s) => {
      if (statusFilter !== 'all' && (s.status || 'active') !== statusFilter) return false;
      if (!q) return true;
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.code || '').toLowerCase().includes(q) ||
        (s.document || '').toLowerCase().includes(q) ||
        (s.team || '').toLowerCase().includes(q) ||
        (s.roleTitle || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q)
      );
    });
  }, [sellers, searchQuery, statusFilter]);

  const periodLabel = useMemo(() => {
    if (!stmtFrom && !stmtTo) return 'Todo o período';
    if (stmtFrom && stmtTo) return `${formatDate(stmtFrom)} a ${formatDate(stmtTo)}`;
    if (stmtFrom) return `A partir de ${formatDate(stmtFrom)}`;
    return `Até ${formatDate(stmtTo)}`;
  }, [stmtFrom, stmtTo]);

  const toggleSelectRow = (orderId: number) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId],
    );
  };

  const toggleSelectAllPayable = () => {
    if (selectedOrderIds.length === payableRows.length && payableRows.length > 0) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(payableRows.map((r) => r.orderId));
    }
  };

  const copyPixKey = async (pix: string) => {
    try {
      await navigator.clipboard.writeText(pix);
      setPixCopied(true);
      window.setTimeout(() => setPixCopied(false), 1800);
    } catch {
      // Clipboard blocked in iframe
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Segmented View Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Vendedores & Comissões
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Gerencie a equipe comercial, metas mensais, regras de comissão e feche extratos direto no Financeiro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 bg-slate-900/6 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveView('team')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                activeView === 'team'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              Equipe de Vendedores
            </button>
            <button
              type="button"
              onClick={() => setActiveView('statement')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                activeView === 'statement'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ReceiptText className="w-3.5 h-3.5" />
              Extrato de Comissões
            </button>
          </div>

          {activeView === 'team' && (
            <button
              type="button"
              onClick={openNewSeller}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Novo Vendedor
            </button>
          )}
        </div>
      </div>

      {/* Feedback Notice */}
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
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 1: EQUIPE DE VENDEDORES                                      */}
      {/* ================================================================= */}
      {activeView === 'team' && (
        <>
          {/* Executive KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Vendedores Ativos</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
                {teamMetrics.activeCount}
                <span className="text-xs font-normal text-slate-400 ml-1.5">/ {teamMetrics.totalCount}</span>
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Carteiras vinculáveis a clientes e pedidos
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Vendas no Mês vs Meta</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(teamMetrics.monthSold, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                {teamMetrics.totalGoal > 0
                  ? `${teamMetrics.goalPct.toFixed(0)}% da meta (${formatCurrency(teamMetrics.totalGoal, currency)})`
                  : 'Defina metas individuais por vendedor'}
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Comissões em Aberto</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-amber-600 dark:text-amber-400">
                {formatCurrency(teamMetrics.openComm, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Pendentes + aprovadas aguardando fechamento
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Comissões Pagas (Histórico)</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
                {formatCurrency(teamMetrics.paidComm, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Quitadas via extrato oficial
              </p>
            </div>
          </div>

          {/* Search, Status Filter & Export */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar vendedor por nome, código, CPF/CNPJ, cargo ou equipe..."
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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <option value="all">Todos ({sellers.length})</option>
              <option value="active">Ativos</option>
              <option value="inactive">Inativos</option>
            </select>
            <button
              type="button"
              disabled={sellers.length === 0}
              onClick={() =>
                exportToExcel(
                  `vendedores-${new Date().toISOString().slice(0, 10)}`,
                  filteredSellers.map((s) => ({
                    Codigo: s.code,
                    Nome: s.name,
                    Documento: s.document,
                    Cargo: s.roleTitle,
                    Equipe: s.team,
                    ComissaoPercentual: s.defaultCommissionRate,
                    BaseCalculo: s.commissionBase,
                    MetaMensal: s.monthlyGoal,
                    VendidoNoMes: s.monthSold || 0,
                    ComissaoPendente: s.pendingCommission || 0,
                    ComissaoAprovada: s.approvedCommission || 0,
                    ComissaoPaga: s.paidCommission || 0,
                    ChavePIX: s.pixKey,
                    Status: s.status,
                  })),
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/85 dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              Exportar Excel
            </button>
          </div>

          {/* Sellers Table */}
          <div className="rounded-2xl erp-glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Vendedor / Cargo</th>
                  <th className="py-3 px-4">Regra de Comissão</th>
                  <th className="py-3 px-4">Desempenho no Mês vs Meta</th>
                  <th className="py-3 px-4 text-right">Saldo Comissões</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-400">
                      Carregando equipe comercial...
                    </td>
                  </tr>
                ) : filteredSellers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      {sellers.length === 0
                        ? 'Nenhum vendedor cadastrado ainda. Clique em "Novo Vendedor" para começar a controlar comissões.'
                        : 'Nenhum vendedor corresponde aos filtros informados.'}
                    </td>
                  </tr>
                ) : (
                  filteredSellers.map((s) => {
                    const baseLabel =
                      COMMISSION_BASE_OPTIONS.find((o) => o.value === s.commissionBase)?.short ||
                      s.commissionBase;
                    const progress = Math.min(100, Math.max(0, Number(s.goalProgressPercent || 0)));
                    const openAmt = Number(s.pendingCommission || 0) + Number(s.approvedCommission || 0);
                    const waUrl = buildWhatsAppDirectUrl(
                      s.whatsapp || s.phone,
                      company?.tradeName || company?.legalName,
                      `Olá ${s.name}, tudo bem? Passando para alinharmos suas vendas e comissões na ${company?.tradeName || 'empresa'}.`,
                    );

                    return (
                      <tr
                        key={s.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                s.status === 'inactive' ? 'bg-slate-300 dark:bg-slate-600' : 'bg-emerald-500'
                              }`}
                            />
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white leading-tight">
                                {s.name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                <span className="font-mono-num">{s.code}</span>
                                {s.roleTitle ? ` · ${s.roleTitle}` : ''}
                                {s.team ? ` · ${s.team}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          <p className="font-bold font-mono-num text-slate-900 dark:text-white">
                            {Number(s.defaultCommissionRate || 0).toFixed(2)}%
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">{baseLabel}</p>
                        </td>

                        <td className="py-3.5 px-4 min-w-[200px]">
                          <div className="flex items-center justify-between text-xs font-mono-num mb-1">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {formatCurrency(Number(s.monthSold || 0), currency)}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {s.monthlyGoal > 0
                                ? `${Number(s.goalProgressPercent || 0).toFixed(0)}% de ${formatCurrency(s.monthlyGoal, currency)}`
                                : `${s.ordersCount || 0} pedido(s)`}
                            </span>
                          </div>
                          {s.monthlyGoal > 0 && (
                            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  progress >= 100
                                    ? 'bg-emerald-500'
                                    : progress >= 60
                                      ? 'bg-[var(--theme-accent)]'
                                      : 'bg-amber-500'
                                }`}
                                style={{ width: `${progress}%` }}
                              />
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono-num">
                          <p className="text-sm font-bold text-amber-600 dark:text-amber-400">
                            {formatCurrency(openAmt, currency)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Pago: {formatCurrency(Number(s.paidCommission || 0), currency)}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openSellerStatement(s.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                            >
                              <ReceiptText className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                              Extrato
                            </button>
                            <TableActionMenu
                              ariaLabel={`Mais ações para ${s.name}`}
                              items={[
                                {
                                  key: 'edit',
                                  label: 'Editar vendedor',
                                  icon: <Pencil className="w-3.5 h-3.5" />,
                                  onClick: () => openEditSeller(s),
                                },
                                {
                                  key: 'statement',
                                  label: 'Ver extrato de comissões',
                                  icon: <ReceiptText className="w-3.5 h-3.5" />,
                                  onClick: () => openSellerStatement(s.id),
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
                                  label: 'Excluir vendedor',
                                  icon: <Trash2 className="w-3.5 h-3.5" />,
                                  onClick: () => setDeleteTarget(s),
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
        </>
      )}

      {/* ================================================================= */}
      {/* VIEW 2: EXTRATO DE COMISSÕES DE VENDAS                            */}
      {/* ================================================================= */}
      {activeView === 'statement' && (
        <>
          {/* Filter Bar */}
          <div className="rounded-2xl erp-glass-card p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Vendedor
                </label>
                <select
                  value={stmtSellerId}
                  onChange={(e) => setStmtSellerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100"
                >
                  <option value="all">Todos os vendedores (Consolidado)</option>
                  {sellers.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name} ({Number(s.defaultCommissionRate || 0).toFixed(1)}%)
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  De
                </label>
                <input
                  type="date"
                  value={stmtFrom}
                  onChange={(e) => setStmtFrom(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 font-mono-num"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Até
                </label>
                <input
                  type="date"
                  value={stmtTo}
                  onChange={(e) => setStmtTo(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 font-mono-num"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Status Comissão
                </label>
                <select
                  value={stmtStatus}
                  onChange={(e) => setStmtStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100"
                >
                  <option value="all">Todos os status</option>
                  <option value="pending">Pendente</option>
                  <option value="approved">Aprovada</option>
                  <option value="paid">Paga</option>
                </select>
              </div>

              <div className="lg:col-span-2 flex items-end">
                <button
                  type="button"
                  disabled={!payoutSellerTarget || selectedPayableRows.length === 0}
                  onClick={() => setShowPayoutModal(true)}
                  title={
                    !payoutSellerTarget
                      ? 'Selecione um vendedor para realizar o fechamento e pagamento.'
                      : 'Fechar e pagar comissões em aberto'
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  Fechar & Pagar
                </button>
              </div>
            </div>

            {/* Quick Period Presets + Export Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const r = getMonthRange(0);
                    setStmtFrom(r.from);
                    setStmtTo(r.to);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Este Mês
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const r = getMonthRange(-1);
                    setStmtFrom(r.from);
                    setStmtTo(r.to);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Mês Anterior
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const r = getLastNDaysRange(90);
                    setStmtFrom(r.from);
                    setStmtTo(r.to);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Últimos 90 dias
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStmtFrom('');
                    setStmtTo('');
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Todo o período
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={stmtRows.length === 0}
                  onClick={() =>
                    void generateCommissionStatementPdf(
                      company,
                      stmtSeller,
                      periodLabel,
                      stmtSummary,
                      stmtRows,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-50 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Baixar Extrato (PDF)
                </button>
                <button
                  type="button"
                  disabled={stmtRows.length === 0}
                  onClick={() =>
                    exportToExcel(
                      `extrato-comissoes-${stmtSeller ? stmtSeller.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'equipe'}-${new Date().toISOString().slice(0, 10)}`,
                      stmtRows.map((r) => ({
                        Pedido: r.orderNumber,
                        Data: formatDate(r.createdAt),
                        Vendedor: r.sellerName,
                        Cliente: r.customerName,
                        Canal: r.salesChannel,
                        StatusPedido: r.status,
                        TotalVenda: r.total,
                        BaseComissao: r.commissionBaseAmount,
                        Percentual: r.commissionRate,
                        ValorComissao: r.commissionAmount,
                        SituacaoComissao: COMMISSION_STATUS_LABEL[r.commissionStatus] || r.commissionStatus,
                        PagoEm: r.commissionPaidAt ? formatDate(r.commissionPaidAt) : '',
                      })),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  Excel
                </button>
              </div>
            </div>
          </div>

          {/* Statement KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Vendido ({stmtSummary.ordersCount} pedido{stmtSummary.ordersCount === 1 ? '' : 's'})
              </p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(stmtSummary.totalSold, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                Ticket médio: {formatCurrency(stmtSummary.avgTicket, currency)}
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Base Comissionável</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(stmtSummary.totalCommissionBase, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                Taxa média aplicada: {stmtSummary.avgCommissionRate.toFixed(2)}%
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Saldo a Pagar (Pend. + Aprov.)</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-amber-600 dark:text-amber-400">
                {formatCurrency(stmtSummary.pendingCommission + stmtSummary.approvedCommission, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                Aprovada: {formatCurrency(stmtSummary.approvedCommission, currency)} · Pend.:{' '}
                {formatCurrency(stmtSummary.pendingCommission, currency)}
              </p>
            </div>

            <div className="rounded-2xl erp-glass-card p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Comissão Paga no Período</p>
              <p className="mt-2 font-display text-2xl font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
                {formatCurrency(stmtSummary.paidCommission, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                Total gerado: {formatCurrency(stmtSummary.totalCommission, currency)}
              </p>
            </div>
          </div>

          {/* Bulk Action Bar */}
          {selectedOrderIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {selectedOrderIds.length} lançamento(s) selecionado(s) ·{' '}
                <span className="font-mono-num text-[var(--theme-accent)]">
                  {formatCurrency(payoutTotalAmount, currency)}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleBulkCommissionStatus('approved')}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Aprovar Selecionadas
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkCommissionStatus('pending')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Voltar p/ Pendente
                </button>
                {payoutSellerTarget && (
                  <button
                    type="button"
                    onClick={() => setShowPayoutModal(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    Pagar Selecionadas
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Statement Ledger Table */}
          <div className="rounded-2xl erp-glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/70 dark:border-slate-700/70 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todas as comissões em aberto"
                      checked={payableRows.length > 0 && selectedOrderIds.length === payableRows.length}
                      onChange={toggleSelectAllPayable}
                      className="rounded border-slate-300 dark:border-slate-600 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">Pedido · Data</th>
                  <th className="py-3 px-4">Cliente · Canal</th>
                  {stmtSellerId === 'all' && <th className="py-3 px-4">Vendedor</th>}
                  <th className="py-3 px-4 text-right">Venda / Base</th>
                  <th className="py-3 px-4 text-right">Comissão</th>
                  <th className="py-3 px-4 text-right">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60 text-sm">
                {stmtLoading ? (
                  <tr>
                    <td colSpan={stmtSellerId === 'all' ? 7 : 6} className="py-10 text-center text-xs text-slate-400">
                      Calculando extrato de comissões...
                    </td>
                  </tr>
                ) : stmtRows.length === 0 ? (
                  <tr>
                    <td colSpan={stmtSellerId === 'all' ? 7 : 6} className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Nenhum pedido comissionado encontrado para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  stmtRows.map((row) => {
                    const canSelect =
                      row.commissionStatus !== 'paid' &&
                      row.commissionStatus !== 'cancelled' &&
                      Number(row.commissionAmount || 0) > 0;
                    const checked = selectedOrderIds.includes(row.orderId);
                    const statusTone =
                      row.commissionStatus === 'paid'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : row.commissionStatus === 'approved'
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-amber-700 dark:text-amber-400';

                    return (
                      <tr
                        key={row.orderId}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <input
                            type="checkbox"
                            disabled={!canSelect}
                            checked={checked}
                            onChange={() => toggleSelectRow(row.orderId)}
                            className="rounded border-slate-300 dark:border-slate-600 cursor-pointer disabled:opacity-30"
                          />
                        </td>
                        <td className="py-3 px-4 font-mono-num">
                          <p className="font-semibold text-slate-900 dark:text-white">{row.orderNumber}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDate(row.createdAt)} · {row.status}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900 dark:text-white">{row.customerName}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {row.salesChannel || 'ERP / Direto'} · Pgto:{' '}
                            {row.paymentStatus === 'confirmed' ? 'Confirmado' : 'Pendente'}
                          </p>
                        </td>
                        {stmtSellerId === 'all' && (
                          <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                            {row.sellerName || '—'}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-mono-num">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {formatCurrency(row.total, currency)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Base: {formatCurrency(row.commissionBaseAmount, currency)}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          <p className="font-bold text-slate-900 dark:text-white">
                            {formatCurrency(row.commissionAmount, currency)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {Number(row.commissionRate || 0).toFixed(2)}%
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span className={`text-xs font-semibold ${statusTone}`}>
                            {COMMISSION_STATUS_LABEL[row.commissionStatus] || row.commissionStatus}
                          </span>
                          {row.commissionPaidAt && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                              {formatDate(row.commissionPaidAt)}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ================================================================= */}
      {/* MODAL: CADASTRAR / EDITAR VENDEDOR                                */}
      {/* ================================================================= */}
      {showSellerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setShowSellerModal(false)}
        >
          <form
            onSubmit={handleSaveSeller}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {editingSellerId ? 'Editar Vendedor' : 'Cadastrar Novo Vendedor'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configure percentual de comissão, base de cálculo, meta mensal e dados para pagamento.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSellerModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Identificação */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Nome completo *
                  </label>
                  <input
                    required
                    value={sellerForm.name}
                    onChange={(e) => setSellerForm({ ...sellerForm, name: e.target.value })}
                    placeholder="Ex.: Mariana Ferreira"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Código interno
                  </label>
                  <input
                    value={sellerForm.code}
                    onChange={(e) => setSellerForm({ ...sellerForm, code: e.target.value })}
                    placeholder="Auto (VEND-001)"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    CPF / CNPJ
                  </label>
                  <input
                    value={sellerForm.document}
                    onChange={(e) => setSellerForm({ ...sellerForm, document: e.target.value })}
                    placeholder="000.000.000-00"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Cargo / Função
                  </label>
                  <input
                    value={sellerForm.roleTitle}
                    onChange={(e) => setSellerForm({ ...sellerForm, roleTitle: e.target.value })}
                    placeholder="Consultor Comercial / Representante"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Equipe / Canal
                  </label>
                  <input
                    value={sellerForm.team}
                    onChange={(e) => setSellerForm({ ...sellerForm, team: e.target.value })}
                    placeholder="Vendas Diretas / B2B / Marketplace"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Contato */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    WhatsApp
                  </label>
                  <input
                    value={sellerForm.whatsapp}
                    onChange={(e) =>
                      setSellerForm({ ...sellerForm, whatsapp: e.target.value, phone: e.target.value })
                    }
                    placeholder="(11) 99999-9999"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={sellerForm.email}
                    onChange={(e) => setSellerForm({ ...sellerForm, email: e.target.value })}
                    placeholder="vendedor@empresa.com.br"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Data de Admissão
                  </label>
                  <input
                    type="date"
                    value={sellerForm.hireDate}
                    onChange={(e) => setSellerForm({ ...sellerForm, hireDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Regras de Comissão e Meta */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Comissão Padrão (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    value={sellerForm.defaultCommissionRate}
                    onChange={(e) =>
                      setSellerForm({ ...sellerForm, defaultCommissionRate: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Base de Cálculo
                  </label>
                  <select
                    value={sellerForm.commissionBase}
                    onChange={(e) => setSellerForm({ ...sellerForm, commissionBase: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    {COMMISSION_BASE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Meta Mensal ({currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={sellerForm.monthlyGoal}
                    onChange={(e) => setSellerForm({ ...sellerForm, monthlyGoal: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Pagamento & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Chave PIX p/ Repasse
                  </label>
                  <input
                    value={sellerForm.pixKey}
                    onChange={(e) => setSellerForm({ ...sellerForm, pixKey: e.target.value })}
                    placeholder="CPF, e-mail, telefone ou aleatória"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Dados Bancários
                  </label>
                  <input
                    value={sellerForm.bankInfo}
                    onChange={(e) => setSellerForm({ ...sellerForm, bankInfo: e.target.value })}
                    placeholder="Banco · Agência · Conta"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Situação
                  </label>
                  <select
                    value={sellerForm.status}
                    onChange={(e) => setSellerForm({ ...sellerForm, status: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="active">Ativo</option>
                    <option value="inactive">Inativo</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Observações internas
                </label>
                <textarea
                  rows={2}
                  value={sellerForm.notes}
                  onChange={(e) => setSellerForm({ ...sellerForm, notes: e.target.value })}
                  placeholder="Regras especiais de bonificação, região atendida ou carteira..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowSellerModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingSeller}
                className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
              >
                {savingSeller ? 'Salvando...' : editingSellerId ? 'Atualizar Vendedor' : 'Salvar Vendedor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: FECHAR & PAGAR COMISSÕES (INTEGRAÇÃO FINANCEIRA)           */}
      {/* ================================================================= */}
      {showPayoutModal && payoutSellerTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => setShowPayoutModal(false)}
        >
          <form
            onSubmit={handleConfirmPayout}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Fechar & Pagar Comissões
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {payoutSellerTarget.name} · {selectedPayableRows.length} pedido(s) em aberto
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayoutModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    Total Líquido a Repassar
                  </p>
                  <p className="font-display text-2xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatCurrency(payoutTotalAmount, currency)}
                  </p>
                </div>
                {payoutSellerTarget.pixKey && (
                  <button
                    type="button"
                    onClick={() => void copyPixKey(payoutSellerTarget.pixKey)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                  >
                    {pixCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {pixCopied ? 'PIX copiado' : `PIX: ${payoutSellerTarget.pixKey}`}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Data do Pagamento
                  </label>
                  <input
                    type="date"
                    required
                    value={payoutForm.paidAt}
                    onChange={(e) => setPayoutForm({ ...payoutForm, paidAt: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Forma de Repasse
                  </label>
                  <select
                    value={payoutForm.paymentMethod}
                    onChange={(e) => setPayoutForm({ ...payoutForm, paymentMethod: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="PIX">PIX</option>
                    <option value="Transferência Bancária">Transferência Bancária</option>
                    <option value="Dinheiro">Dinheiro / Caixa</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>

              {bankAccounts.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Conta Bancária / Caixa de Saída
                  </label>
                  <select
                    value={payoutForm.bankAccountId}
                    onChange={(e) => setPayoutForm({ ...payoutForm, bankAccountId: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Conta padrão da empresa</option>
                    {bankAccounts.map((acc) => (
                      <option key={acc.id} value={String(acc.id)}>
                        {acc.name} ({acc.bankName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={payoutForm.generateFinancial}
                    onChange={(e) =>
                      setPayoutForm({ ...payoutForm, generateFinancial: e.target.checked })
                    }
                    className="rounded border-slate-300 dark:border-slate-600"
                  />
                  Lançar automaticamente em <strong>Contas a Pagar (Comissões de Vendas)</strong> no Financeiro
                </label>
                {payoutForm.generateFinancial && (
                  <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer pl-6">
                    <input
                      type="checkbox"
                      checked={payoutForm.markFinancePaid}
                      onChange={(e) =>
                        setPayoutForm({ ...payoutForm, markFinancePaid: e.target.checked })
                      }
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    Já marcar o título financeiro como <strong>Pago</strong> no fluxo de caixa
                  </label>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowPayoutModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={payoutSaving}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
              >
                {payoutSaving ? 'Processando...' : 'Confirmar Pagamento'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CONFIRMAR EXCLUSÃO DE VENDEDOR                             */}
      {/* ================================================================= */}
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
              Excluir vendedor?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              O cadastro de <strong>{deleteTarget.name}</strong> será removido. Os pedidos históricos continuarão
              preservados com o nome do vendedor registrado no momento da venda.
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
                onClick={() => void handleDeleteSeller()}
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
