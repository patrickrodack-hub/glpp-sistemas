import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  Landmark,
  PieChart,
  Save,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { formatCurrency } from '../../lib/format.ts';
import type { BankAccount, FinancialPerson, FinancialTransaction } from '../../types.ts';

export const CHART_OF_ACCOUNTS = {
  receivable: [
    'Vendas de Produtos',
    'Serviços Gráficos & Personalização',
    'Assinaturas / Contratos Recorrentes',
    'Receitas Financeiras / Rendimentos',
    'Outras Receitas Operacionais',
  ],
  payable: [
    'Matéria-Prima & Insumos (CMV)',
    'Fornecedores & Compras',
    'Frete sobre Vendas & Embalagens',
    'Folha de Pagamento (Salários)',
    'Benefícios & Auxílios (VT/VR/Saúde)',
    'Encargos Sociais (FGTS / INSS / IRRF)',
    'Prestadores PJ / Terceiros',
    'Pró-Labore dos Sócios',
    'Distribuição de Lucros',
    'Impostos sobre Vendas (DAS / Simples / ISS)',
    'Aluguel & Condomínio',
    'Energia, Água & Telecom',
    'Software, Sistemas & Cloud',
    'Marketing, Tráfego Pago & Comercial',
    'Contabilidade, Jurídico & Consultoria',
    'Manutenção de Máquinas & Equipamentos',
    'Tarifas Bancárias, Maquininha & Juros',
    'Investimentos & Equipamentos (CAPEX)',
    'Despesas Administrativas Gerais',
  ],
};

export const COST_CENTERS = [
  'Comercial',
  'Produção Gráfica',
  'Administrativo',
  'Diretoria',
  'Marketing',
  'Logística',
  'TI & Sistemas',
  'Tesouraria',
  'Operacional',
];

export const PAYMENT_METHODS = [
  'PIX',
  'Transferência / TED',
  'Boleto Bancário',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Dinheiro / Caixa',
  'Débito Automático',
  'Boleto / Guia DARF',
];

export function calcPersonNumbers(p: {
  baseAmount: number;
  benefitsAmount: number;
  inssPercent: number;
  irrfAmount: number;
  otherDeductions: number;
  employerChargesPercent: number;
}) {
  const base = Number(p.baseAmount || 0);
  const benefits = Number(p.benefitsAmount || 0);
  const inss = Math.round(((base * Number(p.inssPercent || 0)) / 100) * 100) / 100;
  const irrf = Number(p.irrfAmount || 0);
  const other = Number(p.otherDeductions || 0);
  const deductions = Math.round((inss + irrf + other) * 100) / 100;
  const net = Math.max(0, Math.round((base + benefits - deductions) * 100) / 100);
  const charges = Math.round(((base * Number(p.employerChargesPercent || 0)) / 100) * 100) / 100;
  const companyCost = Math.round((base + benefits + charges) * 100) / 100;
  return { base, benefits, inss, irrf, other, deductions, net, charges, companyCost };
}

const inputCls =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/30';
const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1';

// ============================================================
// 1. MODAL DE LANÇAMENTO FINANCEIRO (CRIAR / EDITAR / PARCELAR)
// ============================================================
export const TransactionModal: React.FC<{
  initial?: FinancialTransaction | null;
  accounts: BankAccount[];
  currency: string;
  onClose: () => void;
  onSave: (payload: Record<string, any>, id?: number) => Promise<void>;
}> = ({ initial, accounts, currency, onClose, onSave }) => {
  const isEdit = Boolean(initial);
  const defaultAccId = accounts.find((a) => a.isDefault)?.id || accounts[0]?.id || '';
  const today = new Date().toISOString().slice(0, 10);

  const [form, setForm] = useState({
    type: (initial?.type || 'payable') as 'payable' | 'receivable',
    description: initial?.description || '',
    amount: initial?.amount || 0,
    category: initial?.category || 'Despesas Administrativas Gerais',
    costCenter: initial?.costCenter || 'Administrativo',
    expenseNature: initial?.expenseNature || 'fixa',
    dueDate: initial?.dueDate || today,
    competenceMonth: initial?.competenceMonth || (initial?.dueDate || today).slice(0, 7),
    paymentMethod: initial?.paymentMethod || 'PIX',
    status: initial?.status || 'pending',
    bankAccountId: initial?.bankAccountId ?? defaultAccId,
    documentNumber: initial?.documentNumber || '',
    notes: initial?.notes || '',
    scheduleMode: 'single' as 'single' | 'installments' | 'recurrence',
    installmentsCount: 2,
    recurrenceMonths: 6,
  });
  const [saving, setSaving] = useState(false);

  const categories = CHART_OF_ACCOUNTS[form.type];
  const categoryOptions = categories.includes(form.category) ? categories : [form.category, ...categories];

  const handleTypeChange = (nextType: 'payable' | 'receivable') => {
    setForm((prev) => ({
      ...prev,
      type: nextType,
      category: CHART_OF_ACCOUNTS[nextType][0],
      expenseNature: nextType === 'receivable' ? 'variavel' : 'fixa',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(
        {
          ...form,
          bankAccountId: form.bankAccountId ? Number(form.bankAccountId) : null,
        },
        initial?.id,
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const perInstallment =
    form.scheduleMode === 'installments' && form.installmentsCount > 1
      ? Number(form.amount || 0) / form.installmentsCount
      : Number(form.amount || 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162033] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-store-modal">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {isEdit ? `Editar Lançamento #${initial?.id}` : 'Novo Lançamento Financeiro'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Classifique no plano de contas, centro de custo e conta bancária para refletir corretamente na DRE.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {/* Segmented Type Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-900/70">
            <button
              type="button"
              onClick={() => handleTypeChange('payable')}
              className={`py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                form.type === 'payable'
                  ? 'bg-white dark:bg-slate-800 text-red-700 dark:text-red-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Conta a Pagar (Saída / Despesa)
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('receivable')}
              className={`py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                form.type === 'receivable'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Conta a Receber (Entrada / Receita)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Descrição do Lançamento *</label>
              <input
                required
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Ex.: Aluguel da gráfica, Compra de papel couchê, Pedido corporativo..."
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>
                {form.scheduleMode === 'installments' ? 'Valor Total (R$) *' : 'Valor (R$) *'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amount || ''}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                className={`${inputCls} font-mono-num`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Plano de Contas (Categoria)</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className={inputCls}
              >
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Centro de Custo</label>
              <select
                value={form.costCenter}
                onChange={(e) => setForm({ ...form, costCenter: e.target.value })}
                className={inputCls}
              >
                {COST_CENTERS.map((cc) => (
                  <option key={cc} value={cc}>
                    {cc}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Natureza Contábil</label>
              <select
                value={form.expenseNature}
                onChange={(e) => setForm({ ...form, expenseNature: e.target.value })}
                className={inputCls}
              >
                <option value="fixa">Custo / Despesa Fixa</option>
                <option value="variavel">Custo / Receita Variável</option>
                <option value="pessoal">Pessoal & Folha</option>
                <option value="pro_labore">Pró-Labore</option>
                <option value="imposto">Impostos & Tributos</option>
                <option value="investimento">Investimento (CAPEX)</option>
                <option value="distribuicao_lucros">Distribuição de Lucros</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>Vencimento *</label>
              <input
                type="date"
                required
                value={form.dueDate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    dueDate: e.target.value,
                    competenceMonth: form.competenceMonth || e.target.value.slice(0, 7),
                  })
                }
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Competência (DRE)</label>
              <input
                type="month"
                value={form.competenceMonth}
                onChange={(e) => setForm({ ...form, competenceMonth: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Forma de Pagamento</label>
              <select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                className={inputCls}
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Conta Bancária / Caixa</label>
              <select
                value={form.bankAccountId}
                onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}
                className={inputCls}
              >
                <option value="">Conta padrão</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!isEdit && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Programação de Vencimentos
                </span>
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                  {(
                    [
                      ['single', 'Único'],
                      ['installments', 'Parcelado (Nx)'],
                      ['recurrence', 'Recorrente Mensal'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setForm({ ...form, scheduleMode: mode })}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        form.scheduleMode === mode
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {form.scheduleMode === 'installments' && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <label className="flex items-center gap-2">
                    <span>Parcelas:</span>
                    <input
                      type="number"
                      min={2}
                      max={24}
                      value={form.installmentsCount}
                      onChange={(e) => setForm({ ...form, installmentsCount: Math.max(2, Math.min(24, Number(e.target.value))) })}
                      className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1 font-mono-num text-xs"
                    />
                  </label>
                  <span className="font-mono-num">
                    {form.installmentsCount}x de <strong>{formatCurrency(perInstallment, currency)}</strong> (mensal a partir do 1º vencimento)
                  </span>
                </div>
              )}

              {form.scheduleMode === 'recurrence' && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <label className="flex items-center gap-2">
                    <span>Repetir por:</span>
                    <input
                      type="number"
                      min={2}
                      max={12}
                      value={form.recurrenceMonths}
                      onChange={(e) => setForm({ ...form, recurrenceMonths: Math.max(2, Math.min(12, Number(e.target.value))) })}
                      className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 py-1 font-mono-num text-xs"
                    />
                    <span>meses</span>
                  </label>
                  <span className="font-mono-num">
                    Valor mensal: <strong>{formatCurrency(form.amount, currency)}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Situação</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className={inputCls}
              >
                <option value="pending">Pendente (Em Aberto)</option>
                <option value="paid">Liquidado / Pago</option>
                {isEdit && <option value="cancelled">Cancelado</option>}
              </select>
            </div>
            <div>
              <label className={labelCls}>Nº Documento / NF / Boleto</label>
              <input
                value={form.documentNumber}
                onChange={(e) => setForm({ ...form, documentNumber: e.target.value })}
                placeholder="Ex.: NF-1042, DARF-03"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Observações Internas</label>
              <input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Detalhes adicionais..."
                className={inputCls}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Salvando...' : isEdit ? 'Salvar Alterações' : 'Registrar Lançamento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================
// 2. MODAL DE BAIXA (TOTAL OU PARCIAL + JUROS/DESCONTO + CONTA)
// ============================================================
export const SettleTransactionModal: React.FC<{
  tx: FinancialTransaction;
  accounts: BankAccount[];
  currency: string;
  onClose: () => void;
  onConfirm: (payload: Record<string, any>) => Promise<void>;
}> = ({ tx, accounts, currency, onClose, onConfirm }) => {
  const remaining = Math.max(0, Number(tx.amount || 0) - Number(tx.paidAmount || 0));
  const defaultAccId = tx.bankAccountId || accounts.find((a) => a.isDefault)?.id || accounts[0]?.id || '';

  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [bankAccountId, setBankAccountId] = useState<string | number>(defaultAccId);
  const [paymentMethod, setPaymentMethod] = useState(tx.paymentMethod || 'PIX');
  const [interestAmount, setInterestAmount] = useState(Number(tx.interestAmount || 0));
  const [discountAmount, setDiscountAmount] = useState(Number(tx.discountAmount || 0));
  const [mode, setMode] = useState<'full' | 'partial'>('full');
  const [partialAmount, setPartialAmount] = useState(remaining);
  const [reconciled, setReconciled] = useState(true);
  const [saving, setSaving] = useState(false);

  const effectiveFinal = Math.max(0, remaining + Number(interestAmount || 0) - Number(discountAmount || 0));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (mode === 'partial') {
        await onConfirm({
          partialPaymentAmount: Number(partialAmount || 0),
          paidAt,
          bankAccountId: bankAccountId ? Number(bankAccountId) : null,
          paymentMethod,
          interestAmount: Number(interestAmount || 0),
          discountAmount: Number(discountAmount || 0),
          reconciled,
        });
      } else {
        await onConfirm({
          status: 'paid',
          paidAmount: Number(tx.paidAmount || 0) + effectiveFinal,
          paidAt,
          bankAccountId: bankAccountId ? Number(bankAccountId) : null,
          paymentMethod,
          interestAmount: Number(interestAmount || 0),
          discountAmount: Number(discountAmount || 0),
          reconciled,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162033] shadow-2xl overflow-hidden animate-store-modal">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {tx.type === 'receivable' ? 'Confirmar Recebimento' : 'Confirmar Pagamento'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-sm">
              {tx.description}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3.5 flex items-center justify-between text-xs">
            <div>
              <p className="text-slate-500 dark:text-slate-400">Saldo em aberto</p>
              <p className="text-lg font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {formatCurrency(remaining, currency)}
              </p>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode('full')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  mode === 'full' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Baixa Total
              </button>
              <button
                type="button"
                onClick={() => setMode('partial')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  mode === 'partial' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Baixa Parcial
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Data da Liquidação</label>
              <input type="date" required value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Conta Bancária / Caixa</label>
              <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className={inputCls}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Juros / Multa (R$)</label>
              <input type="number" step="0.01" min="0" value={interestAmount} onChange={(e) => setInterestAmount(Number(e.target.value))} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>Desconto (R$)</label>
              <input type="number" step="0.01" min="0" value={discountAmount} onChange={(e) => setDiscountAmount(Number(e.target.value))} className={`${inputCls} font-mono-num`} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Forma de Pagamento</label>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>{pm}</option>
                ))}
              </select>
            </div>
            {mode === 'partial' ? (
              <div>
                <label className={labelCls}>Valor Pago Agora (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={effectiveFinal}
                  required
                  value={partialAmount}
                  onChange={(e) => setPartialAmount(Number(e.target.value))}
                  className={`${inputCls} font-mono-num`}
                />
              </div>
            ) : (
              <div>
                <label className={labelCls}>Valor Final a Liquidar</label>
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 text-sm font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(effectiveFinal, currency)}
                </div>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={reconciled}
              onChange={(e) => setReconciled(e.target.checked)}
              className="rounded border-slate-300"
            />
            Marcar como conciliado no extrato bancário
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Confirmando...' : 'Confirmar Baixa'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================
// 3. MODAL DE SÓCIO (PRÓ-LABORE) OU FUNCIONÁRIO / PRESTADOR
// ============================================================
export const PersonModal: React.FC<{
  mode: 'socio' | 'funcionario';
  initial?: FinancialPerson | null;
  currency: string;
  onClose: () => void;
  onSave: (payload: Record<string, any>, id?: number) => Promise<void>;
}> = ({ mode, initial, currency, onClose, onSave }) => {
  const isSocio = mode === 'socio';
  const [form, setForm] = useState({
    personType: initial?.personType || (isSocio ? 'socio' : 'funcionario'),
    name: initial?.name || '',
    document: initial?.document || '',
    roleTitle: initial?.roleTitle || (isSocio ? 'Sócio-Administrador' : ''),
    department: initial?.department || (isSocio ? 'Diretoria' : 'Produção Gráfica'),
    contractType: initial?.contractType || (isSocio ? 'PRO_LABORE' : 'CLT'),
    email: initial?.email || '',
    phone: initial?.phone || '',
    pixKey: initial?.pixKey || '',
    bankInfo: initial?.bankInfo || '',
    baseAmount: initial?.baseAmount ?? (isSocio ? 4500 : 2800),
    benefitsAmount: initial?.benefitsAmount ?? (isSocio ? 0 : 450),
    inssPercent: initial?.inssPercent ?? (isSocio ? 11 : 9),
    irrfAmount: initial?.irrfAmount ?? 0,
    otherDeductions: initial?.otherDeductions ?? 0,
    employerChargesPercent: initial?.employerChargesPercent ?? (isSocio ? 0 : 28),
    equityPercent: initial?.equityPercent ?? (isSocio ? 50 : 0),
    paymentDay: initial?.paymentDay ?? 5,
    admissionDate: initial?.admissionDate || new Date().toISOString().slice(0, 10),
    active: initial?.active !== false,
    notes: initial?.notes || '',
  });
  const [saving, setSaving] = useState(false);

  const preview = useMemo(() => calcPersonNumbers(form), [form]);

  const handleContractPreset = (ct: string) => {
    setForm((prev) => ({
      ...prev,
      contractType: ct as any,
      personType: isSocio ? 'socio' : ct === 'PJ' || ct === 'FREELANCER' ? 'prestador' : 'funcionario',
      inssPercent: ct === 'CLT' ? 9 : ct === 'PRO_LABORE' ? 11 : 0,
      employerChargesPercent: ct === 'CLT' ? 28 : 0,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form, initial?.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162033] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-store-modal">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200">
              <UserCheck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {initial
                  ? `Editar ${isSocio ? 'Sócio' : 'Colaborador'}`
                  : isSocio
                    ? 'Cadastrar Sócio (Pró-Labore & Cotas)'
                    : 'Cadastrar Funcionário / Prestador'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isSocio
                  ? 'Defina retirada mensal de pró-labore, retenções (INSS/IRRF) e percentual societário.'
                  : 'Configure salário, benefícios, descontos e encargos patronais para fechamento de folha.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className={labelCls}>Nome Completo *</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nome do titular" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>CPF / CNPJ</label>
              <input value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} placeholder="000.000.000-00" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Cargo / Função</label>
              <input value={form.roleTitle} onChange={(e) => setForm({ ...form, roleTitle: e.target.value })} placeholder={isSocio ? 'Sócio-Diretor' : 'Designer Gráfico'} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Centro de Custo</label>
              <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className={inputCls}>
                {COST_CENTERS.map((cc) => (
                  <option key={cc} value={cc}>{cc}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Regime / Vínculo</label>
              {isSocio ? (
                <input disabled value="Pró-Labore (Sócio)" className={`${inputCls} opacity-75`} />
              ) : (
                <select value={form.contractType} onChange={(e) => handleContractPreset(e.target.value)} className={inputCls}>
                  <option value="CLT">CLT (Carteira Assinada)</option>
                  <option value="PJ">PJ / MEI (Prestador)</option>
                  <option value="ESTAGIO">Estágio</option>
                  <option value="FREELANCER">Freelancer / Autônomo</option>
                </select>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>{isSocio ? 'Pró-Labore Bruto (R$)' : 'Salário / Base (R$)'}</label>
              <input type="number" step="0.01" min="0" value={form.baseAmount} onChange={(e) => setForm({ ...form, baseAmount: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
            {isSocio ? (
              <div>
                <label className={labelCls}>Participação Cotas (%)</label>
                <input type="number" step="0.1" min="0" max="100" value={form.equityPercent} onChange={(e) => setForm({ ...form, equityPercent: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
              </div>
            ) : (
              <div>
                <label className={labelCls}>Benefícios VT/VR (R$)</label>
                <input type="number" step="0.01" min="0" value={form.benefitsAmount} onChange={(e) => setForm({ ...form, benefitsAmount: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
              </div>
            )}
            <div>
              <label className={labelCls}>INSS Retido (%)</label>
              <input type="number" step="0.1" min="0" max="25" value={form.inssPercent} onChange={(e) => setForm({ ...form, inssPercent: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>IRRF Mensal (R$)</label>
              <input type="number" step="0.01" min="0" value={form.irrfAmount} onChange={(e) => setForm({ ...form, irrfAmount: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>Outros Descontos (R$)</label>
              <input type="number" step="0.01" min="0" value={form.otherDeductions} onChange={(e) => setForm({ ...form, otherDeductions: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>Encargos Patronais (%)</label>
              <input type="number" step="0.5" min="0" max="80" value={form.employerChargesPercent} onChange={(e) => setForm({ ...form, employerChargesPercent: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>Dia de Pagamento</label>
              <input type="number" min="1" max="31" value={form.paymentDay} onChange={(e) => setForm({ ...form, paymentDay: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>Data Admissão / Entrada</label>
              <input type="date" value={form.admissionDate} onChange={(e) => setForm({ ...form, admissionDate: e.target.value })} className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Chave PIX para Pagamento</label>
              <input value={form.pixKey} onChange={(e) => setForm({ ...form, pixKey: e.target.value })} placeholder="CPF, e-mail, celular ou chave aleatória" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Dados Bancários (Banco / Ag / Conta)</label>
              <input value={form.bankInfo} onChange={(e) => setForm({ ...form, bankInfo: e.target.value })} placeholder="Ex.: Nubank · Ag 0001 · CC 12345-6" className={inputCls} />
            </div>
          </div>

          {/* Live Financial Simulation Summary */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/60 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <p className="text-slate-500 dark:text-slate-400">INSS + Descontos</p>
              <p className="font-mono-num font-bold text-red-700 dark:text-red-400 mt-0.5">
                - {formatCurrency(preview.deductions, currency)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Líquido a Receber</p>
              <p className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {formatCurrency(preview.net, currency)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Encargos Empresa</p>
              <p className="font-mono-num font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                {formatCurrency(preview.charges, currency)}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-slate-400">Custo Total Empresa</p>
              <p className="font-mono-num font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatCurrency(preview.companyCost, currency)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="rounded border-slate-300" />
              Cadastro ativo na folha mensal
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Salvando...' : 'Salvar Cadastro'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================
// 4. MODAL DE CONTA BANCÁRIA / CAIXA
// ============================================================
export const BankAccountModal: React.FC<{
  initial?: BankAccount | null;
  onClose: () => void;
  onSave: (payload: Record<string, any>, id?: number) => Promise<void>;
}> = ({ initial, onClose, onSave }) => {
  const [form, setForm] = useState({
    name: initial?.name || '',
    bankName: initial?.bankName || '',
    accountType: initial?.accountType || 'corrente',
    agency: initial?.agency || '',
    accountNumber: initial?.accountNumber || '',
    pixKey: initial?.pixKey || '',
    initialBalance: initial?.initialBalance ?? 0,
    isDefault: Boolean(initial?.isDefault),
    active: initial?.active !== false,
    notes: initial?.notes || '',
  });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form, initial?.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162033] shadow-2xl overflow-hidden animate-store-modal">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Landmark className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {initial ? 'Editar Conta Bancária / Caixa' : 'Nova Conta Bancária / Caixa'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Nome da Conta *</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Itaú PJ, Caixa Balcão, Reserva" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Instituição / Banco</label>
              <input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="Ex.: Itaú, Nubank, Bradesco" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Tipo</label>
              <select value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value as any })} className={inputCls}>
                <option value="corrente">Conta Corrente PJ</option>
                <option value="caixa">Caixa Interno / Espécie</option>
                <option value="poupanca">Poupança / Reserva</option>
                <option value="investimento">Aplicação / CDB</option>
                <option value="cartao">Cartão Corporativo</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Agência</label>
              <input value={form.agency} onChange={(e) => setForm({ ...form, agency: e.target.value })} placeholder="0001" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Conta</label>
              <input value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} placeholder="12345-6" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Saldo Inicial de Abertura (R$)</label>
              <input type="number" step="0.01" value={form.initialBalance} onChange={(e) => setForm({ ...form, initialBalance: Number(e.target.value) })} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>Chave PIX Vinculada</label>
              <input value={form.pixKey} onChange={(e) => setForm({ ...form, pixKey: e.target.value })} placeholder="CNPJ ou e-mail" className={inputCls} />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} className="rounded border-slate-300" />
            Definir como conta bancária padrão para baixas e recebimentos
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] text-xs font-semibold text-white cursor-pointer disabled:opacity-60">
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Salvando...' : 'Salvar Conta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================
// 5. MODAL DE TRANSFERÊNCIA ENTRE CONTAS
// ============================================================
export const TransferModal: React.FC<{
  accounts: BankAccount[];
  currency: string;
  onClose: () => void;
  onTransfer: (payload: Record<string, any>) => Promise<void>;
}> = ({ accounts, currency, onClose, onTransfer }) => {
  const [fromAccountId, setFromAccountId] = useState(accounts[0]?.id || 0);
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id || accounts[0]?.id || 0);
  const [amount, setAmount] = useState(0);
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('Transferência interna de tesouraria');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onTransfer({ fromAccountId, toAccountId, amount, transferDate, description });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162033] shadow-2xl overflow-hidden animate-store-modal">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Transferência entre Contas
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Movimenta saldo entre contas sem distorcer receita ou despesas na DRE Gerencial.
          </p>
          <div>
            <label className={labelCls}>Conta de Origem (Saída)</label>
            <select value={fromAccountId} onChange={(e) => setFromAccountId(Number(e.target.value))} className={inputCls}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCurrency(a.currentBalance || 0, currency)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Conta de Destino (Entrada)</label>
            <select value={toAccountId} onChange={(e) => setToAccountId(Number(e.target.value))} className={inputCls}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCurrency(a.currentBalance || 0, currency)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Valor (R$) *</label>
              <input type="number" step="0.01" min="0.01" required value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} className={`${inputCls} font-mono-num`} />
            </div>
            <div>
              <label className={labelCls}>Data</label>
              <input type="date" required value={transferDate} onChange={(e) => setTransferDate(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Histórico / Motivo</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || fromAccountId === toAccountId || amount <= 0}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              <Wallet className="w-3.5 h-3.5" />
              {saving ? 'Transferindo...' : 'Efetivar Transferência'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================
// 6. MODAL DE DISTRIBUIÇÃO DE LUCROS PROPORCIONAL ÀS COTAS
// ============================================================
export const ProfitDistributionModal: React.FC<{
  partners: FinancialPerson[];
  accounts: BankAccount[];
  suggestedProfit: number;
  competenceMonth: string;
  currency: string;
  onClose: () => void;
  onSubmit: (payload: Record<string, any>) => Promise<void>;
}> = ({ partners, accounts, suggestedProfit, competenceMonth, currency, onClose, onSubmit }) => {
  const activePartners = partners.filter((p) => p.active);
  const totalEquity = activePartners.reduce((s, p) => s + Number(p.equityPercent || 0), 0);

  const [totalAmount, setTotalAmount] = useState(Math.max(0, Math.round(suggestedProfit * 0.5 * 100) / 100));
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [bankAccountId, setBankAccountId] = useState(accounts.find((a) => a.isDefault)?.id || accounts[0]?.id || '');
  const [notes, setNotes] = useState('Distribuição de lucros apurados conforme DRE.');
  const [saving, setSaving] = useState(false);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSubmit({
        totalAmount,
        competenceMonth,
        dueDate,
        bankAccountId: bankAccountId ? Number(bankAccountId) : null,
        notes,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#162033] shadow-2xl overflow-hidden animate-store-modal">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PieChart className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Distribuição de Lucros aos Sócios
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-6 space-y-4">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3 text-xs flex items-center justify-between">
            <span className="text-slate-600 dark:text-slate-400">Lucro Líquido apurado na DRE:</span>
            <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
              {formatCurrency(Math.max(0, suggestedProfit), currency)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Valor Total a Distribuir (R$) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={totalAmount || ''}
                onChange={(e) => setTotalAmount(Number(e.target.value))}
                className={`${inputCls} font-mono-num`}
              />
            </div>
            <div>
              <label className={labelCls}>Data de Pagamento</label>
              <input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Conta Bancária</label>
              <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className={inputCls}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Observação</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
            </div>
          </div>

          {/* Per-partner proportional breakdown */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-3.5 py-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex justify-between">
              <span>Rateio Automático por Cotas</span>
              <span>Previsão</span>
            </div>
            {activePartners.map((p) => {
              const ratio = totalEquity > 0 ? Number(p.equityPercent || 0) / totalEquity : 1 / Math.max(1, activePartners.length);
              return (
                <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {(ratio * 100).toFixed(1)}% de participação {p.pixKey ? `· PIX: ${p.pixKey}` : ''}
                    </p>
                  </div>
                  <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(totalAmount * ratio, currency)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || activePartners.length === 0 || totalAmount <= 0}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              <Building2 className="w-3.5 h-3.5" />
              {saving ? 'Lançando...' : 'Gerar Distribuição em Contas a Pagar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
