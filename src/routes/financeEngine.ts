import type {
  CashFlowSeriesPoint,
  DreLine,
  DreReport,
} from '../types.ts';

export interface PayrollCalculation {
  baseAmount: number;
  benefitsAmount: number;
  inssAmount: number;
  irrfAmount: number;
  otherDeductions: number;
  totalDeductions: number;
  netAmount: number;
  employerCharges: number;
  totalCompanyCost: number;
}

export function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function addMonthsToIsoDate(isoDate: string, monthsToAdd: number): string {
  const parts = String(isoDate || '').slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const d = new Date();
    d.setMonth(d.getMonth() + monthsToAdd);
    return d.toISOString().slice(0, 10);
  }
  const [year, month, day] = parts;
  const targetMonthIndex = month - 1 + monthsToAdd;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(day, lastDayOfMonth);
  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function buildDueDateForCompetence(competenceMonth: string, paymentDay: number): string {
  const [yStr, mStr] = String(competenceMonth || '').split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || new Date().getMonth() + 1;
  const safeDay = Math.max(1, Math.min(31, Number(paymentDay || 5)));
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(safeDay, lastDay)).padStart(2, '0')}`;
}

export function computePersonPayroll(person: {
  baseAmount?: number | null;
  benefitsAmount?: number | null;
  inssPercent?: number | null;
  irrfAmount?: number | null;
  otherDeductions?: number | null;
  employerChargesPercent?: number | null;
}): PayrollCalculation {
  const baseAmount = roundMoney(Number(person.baseAmount || 0));
  const benefitsAmount = roundMoney(Number(person.benefitsAmount || 0));
  const inssAmount = roundMoney((baseAmount * Number(person.inssPercent || 0)) / 100);
  const irrfAmount = roundMoney(Number(person.irrfAmount || 0));
  const otherDeductions = roundMoney(Number(person.otherDeductions || 0));
  const totalDeductions = roundMoney(inssAmount + irrfAmount + otherDeductions);
  const netAmount = Math.max(0, roundMoney(baseAmount + benefitsAmount - totalDeductions));
  const employerCharges = roundMoney((baseAmount * Number(person.employerChargesPercent || 0)) / 100);
  const totalCompanyCost = roundMoney(baseAmount + benefitsAmount + employerCharges);

  return {
    baseAmount,
    benefitsAmount,
    inssAmount,
    irrfAmount,
    otherDeductions,
    totalDeductions,
    netAmount,
    employerCharges,
    totalCompanyCost,
  };
}

function isTransferTx(tx: any): boolean {
  return (
    tx.referenceType === 'transfer' ||
    tx.expenseNature === 'transferencia' ||
    /transfer[eê]ncia entre contas/i.test(String(tx.category || ''))
  );
}

function matchPattern(text: string, regex: RegExp): boolean {
  return regex.test(String(text || ''));
}

export function computeDreReport(
  transactions: any[],
  options: {
    regime: 'competencia' | 'caixa';
    period?: string; // 'all' | 'YYYY' | 'YYYY-MM'
  },
): DreReport {
  const regime = options.regime === 'caixa' ? 'caixa' : 'competencia';
  const period = String(options.period || 'all').trim();

  const eligible = transactions.filter((tx) => {
    if (tx.status === 'cancelled') return false;
    if (isTransferTx(tx)) return false;

    if (regime === 'caixa') {
      if (tx.status !== 'paid') return false;
      if (period && period !== 'all') {
        const refDate = String(tx.paidAt || tx.dueDate || '');
        return refDate.startsWith(period);
      }
      return true;
    }

    if (period && period !== 'all') {
      const comp = String(tx.competenceMonth || tx.dueDate || '').slice(0, period.length);
      return comp === period;
    }
    return true;
  });

  let grossRevenue = 0;
  let financialIncome = 0;
  let taxesAndDeductions = 0;
  let directCosts = 0;
  let payrollExpenses = 0;
  let proLaboreExpenses = 0;
  let operationalExpenses = 0;
  let financialExpenses = 0;
  let profitDistribution = 0;
  let variableOperational = 0;
  let fixedOperational = 0;

  for (const tx of eligible) {
    const val =
      regime === 'caixa'
        ? Number(tx.paidAmount || tx.amount || 0)
        : Number(tx.amount || 0);
    const cat = String(tx.category || '');
    const nature = String(tx.expenseNature || '');
    const refType = String(tx.referenceType || '');

    if (tx.type === 'receivable') {
      if (matchPattern(cat, /financeir|rendimento|juros|aplica[cç][aã]o/i)) {
        financialIncome += val;
      } else {
        grossRevenue += val;
      }
      continue;
    }

    // Payables classification
    if (
      refType === 'profit_distribution' ||
      nature === 'distribuicao_lucros' ||
      matchPattern(cat, /distribui[cç][aã]o de lucro|dividendo/i)
    ) {
      profitDistribution += val;
    } else if (
      refType === 'pro_labore' ||
      nature === 'pro_labore' ||
      matchPattern(cat, /pr[oó]-?labore|retirada de s[oó]cio/i)
    ) {
      proLaboreExpenses += val;
    } else if (
      refType === 'payroll' ||
      nature === 'pessoal' ||
      matchPattern(
        cat,
        /folha|sal[aá]rio|funcion[aá]rio|encargo|fgts|inss|f[eé]rias|13[oº]|benef[ií]cio|vale|prestador|freelancer|rh\b/i,
      )
    ) {
      payrollExpenses += val;
    } else if (
      nature === 'imposto' ||
      matchPattern(cat, /impost|tribut|das\b|simples nacional|iss\b|icms|pis|cofins|irpj|csll|dedu[cç]/i)
    ) {
      taxesAndDeductions += val;
    } else if (
      refType === 'purchase' ||
      matchPattern(cat, /mat[eé]ria|fornecedor|insumo|compra|cmv|cpv|produ[cç][aã]o|embalag|frete sobre venda/i)
    ) {
      directCosts += val;
    } else if (
      matchPattern(cat, /tarifa|juros|banc[aá]ri|iof|maquininha|taxa cart[aã]o|despesa financeir/i)
    ) {
      financialExpenses += val;
    } else {
      operationalExpenses += val;
      if (nature === 'variavel') {
        variableOperational += val;
      } else {
        fixedOperational += val;
      }
    }
  }

  grossRevenue = roundMoney(grossRevenue);
  financialIncome = roundMoney(financialIncome);
  taxesAndDeductions = roundMoney(taxesAndDeductions);
  const netRevenue = roundMoney(grossRevenue - taxesAndDeductions);
  directCosts = roundMoney(directCosts);
  const grossProfit = roundMoney(netRevenue - directCosts);
  payrollExpenses = roundMoney(payrollExpenses);
  proLaboreExpenses = roundMoney(proLaboreExpenses);
  operationalExpenses = roundMoney(operationalExpenses);
  const ebitda = roundMoney(grossProfit - payrollExpenses - proLaboreExpenses - operationalExpenses);
  financialExpenses = roundMoney(financialExpenses);
  const financialResult = roundMoney(financialIncome - financialExpenses);
  const netProfit = roundMoney(ebitda + financialResult);
  profitDistribution = roundMoney(profitDistribution);
  const retainedProfit = roundMoney(netProfit - profitDistribution);

  const pct = (v: number) => (grossRevenue > 0 ? roundMoney((v / grossRevenue) * 100) : 0);

  const variableCostsTotal = roundMoney(taxesAndDeductions + directCosts + variableOperational + financialExpenses);
  const fixedCostsTotal = roundMoney(payrollExpenses + proLaboreExpenses + fixedOperational);
  const contributionMarginPercent =
    grossRevenue > 0 ? roundMoney(((grossRevenue - variableCostsTotal) / grossRevenue) * 100) : 0;
  const breakEvenRevenue =
    contributionMarginPercent > 0 ? roundMoney(fixedCostsTotal / (contributionMarginPercent / 100)) : 0;

  const lines: DreLine[] = [
    { code: '1', label: '(+) Receita Bruta de Vendas & Serviços', amount: grossRevenue, verticalPercent: pct(grossRevenue), kind: 'revenue' },
    { code: '2', label: '(-) Impostos sobre Vendas & Deduções', amount: -taxesAndDeductions, verticalPercent: pct(taxesAndDeductions), kind: 'deduction' },
    { code: '3', label: '(=) Receita Operacional Líquida', amount: netRevenue, verticalPercent: pct(netRevenue), kind: 'subtotal' },
    { code: '4', label: '(-) Custos Diretos (CMV / Matéria-Prima / Fornecedores)', amount: -directCosts, verticalPercent: pct(directCosts), kind: 'expense' },
    { code: '5', label: '(=) Lucro Bruto', amount: grossProfit, verticalPercent: pct(grossProfit), kind: 'subtotal' },
    { code: '6', label: '(-) Folha de Pagamento, Benefícios & Encargos', amount: -payrollExpenses, verticalPercent: pct(payrollExpenses), kind: 'expense' },
    { code: '7', label: '(-) Pró-Labore dos Sócios', amount: -proLaboreExpenses, verticalPercent: pct(proLaboreExpenses), kind: 'expense' },
    { code: '8', label: '(-) Despesas Operacionais & Administrativas', amount: -operationalExpenses, verticalPercent: pct(operationalExpenses), kind: 'expense' },
    { code: '9', label: '(=) Resultado Operacional (EBITDA)', amount: ebitda, verticalPercent: pct(ebitda), kind: 'subtotal' },
    { code: '10', label: '(+/-) Resultado Financeiro (Rendimentos − Tarifas/Juros)', amount: financialResult, verticalPercent: pct(financialResult), kind: 'expense' },
    { code: '11', label: '(=) Lucro / Prejuízo Líquido do Exercício', amount: netProfit, verticalPercent: pct(netProfit), kind: 'result' },
    { code: '12', label: '(-) Distribuição de Lucros aos Sócios', amount: -profitDistribution, verticalPercent: pct(profitDistribution), kind: 'deduction' },
    { code: '13', label: '(=) Lucro Retido em Caixa', amount: retainedProfit, verticalPercent: pct(retainedProfit), kind: 'result' },
  ];

  const periodLabel =
    period === 'all' || !period
      ? 'Todo o Histórico'
      : period.length === 4
        ? `Exercício ${period}`
        : `Competência ${period.slice(5, 7)}/${period.slice(0, 4)}`;

  return {
    regime,
    periodLabel,
    grossRevenue,
    taxesAndDeductions,
    netRevenue,
    directCosts,
    grossProfit,
    grossMarginPercent: pct(grossProfit),
    payrollExpenses,
    proLaboreExpenses,
    operationalExpenses,
    ebitda,
    ebitdaMarginPercent: pct(ebitda),
    financialResult,
    netProfit,
    netMarginPercent: pct(netProfit),
    profitDistribution,
    retainedProfit,
    fixedCostsTotal,
    variableCostsTotal,
    contributionMarginPercent,
    breakEvenRevenue,
    lines,
  };
}

const SHORT_MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function computeCashFlowSeries(
  transactions: any[],
  initialBalance = 0,
): CashFlowSeriesPoint[] {
  const now = new Date();
  const months: string[] = [];
  // 5 past months + current month + 3 forecast months = 9 months executive horizon
  for (let offset = -5; offset <= 3; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  const firstMonth = months[0];
  let runningAccumulated = Number(initialBalance || 0);

  // Add net historical transactions prior to the window so accumulated balance reflects reality
  for (const tx of transactions) {
    if (tx.status === 'cancelled' || isTransferTx(tx)) continue;
    const refMonth = String(tx.status === 'paid' ? tx.paidAt || tx.dueDate : tx.dueDate || '').slice(0, 7);
    if (refMonth && refMonth < firstMonth) {
      const val = tx.status === 'paid' ? Number(tx.paidAmount || tx.amount || 0) : Number(tx.amount || 0);
      runningAccumulated += tx.type === 'receivable' ? val : -val;
    }
  }

  return months.map((ym) => {
    const [yStr, mStr] = ym.split('-');
    const monthIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
    const label = `${SHORT_MONTHS[monthIdx]}/${yStr.slice(-2)}`;

    let inflow = 0;
    let outflow = 0;

    for (const tx of transactions) {
      if (tx.status === 'cancelled' || isTransferTx(tx)) continue;
      const refMonth = String(tx.status === 'paid' ? tx.paidAt || tx.dueDate : tx.dueDate || '').slice(0, 7);
      if (refMonth !== ym) continue;
      const val = tx.status === 'paid' ? Number(tx.paidAmount || tx.amount || 0) : Number(tx.amount || 0);
      if (tx.type === 'receivable') inflow += val;
      else outflow += val;
    }

    inflow = roundMoney(inflow);
    outflow = roundMoney(outflow);
    const net = roundMoney(inflow - outflow);
    runningAccumulated = roundMoney(runningAccumulated + net);

    return {
      month: ym,
      label,
      inflow,
      outflow,
      net,
      accumulated: runningAccumulated,
    };
  });
}

export function computeCategoryBreakdown(transactions: any[]) {
  const byCategory = new Map<string, { category: string; payable: number; receivable: number; count: number }>();
  const byCostCenter = new Map<string, { costCenter: string; payable: number; receivable: number; count: number }>();

  for (const tx of transactions) {
    if (tx.status === 'cancelled' || isTransferTx(tx)) continue;
    const val = tx.status === 'paid' ? Number(tx.paidAmount || tx.amount || 0) : Number(tx.amount || 0);
    const cat = String(tx.category || 'Outros');
    const cc = String(tx.costCenter || 'Geral');

    const catRow = byCategory.get(cat) || { category: cat, payable: 0, receivable: 0, count: 0 };
    if (tx.type === 'payable') catRow.payable = roundMoney(catRow.payable + val);
    else catRow.receivable = roundMoney(catRow.receivable + val);
    catRow.count += 1;
    byCategory.set(cat, catRow);

    const ccRow = byCostCenter.get(cc) || { costCenter: cc, payable: 0, receivable: 0, count: 0 };
    if (tx.type === 'payable') ccRow.payable = roundMoney(ccRow.payable + val);
    else ccRow.receivable = roundMoney(ccRow.receivable + val);
    ccRow.count += 1;
    byCostCenter.set(cc, ccRow);
  }

  return {
    byCategory: Array.from(byCategory.values()).sort((a, b) => b.payable + b.receivable - (a.payable + a.receivable)),
    byCostCenter: Array.from(byCostCenter.values()).sort((a, b) => b.payable + b.receivable - (a.payable + a.receivable)),
  };
}
