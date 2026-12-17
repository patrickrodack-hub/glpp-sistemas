export function formatCurrency(value: number, currency = 'BRL'): string {
  const num = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: currency || 'BRL',
      minimumFractionDigits: 2,
    }).format(num);
  } catch {
    return `R$ ${num.toFixed(2)}`;
  }
}

export function formatPercent(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return `${num.toFixed(1)}%`;
}

export function formatDate(value?: string | Date | null): string {
  if (!value) return '—';
  const d = typeof value === 'string' && value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('pt-BR');
}

export function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Diferenciação rigorosa entre Margem de Lucro sobre a Venda vs Markup (Acréscimo sobre o Custo)
 * - Margem sobre a Venda: Preço = Custo / (1 - (Margem% + Imposto%) / 100)
 * - Markup sobre o Custo: Preço = Custo * (1 + Markup% / 100)
 */
export function calculatePriceByMargin(totalCost: number, targetMarginPct: number, taxPct: number): number {
  const denominator = 1 - (targetMarginPct + taxPct) / 100;
  if (denominator <= 0.01) return totalCost * 10;
  return Number((totalCost / denominator).toFixed(2));
}

export function calculatePriceByMarkup(totalCost: number, markupPct: number): number {
  return Number((totalCost * (1 + markupPct / 100)).toFixed(2));
}

export function calculateRealMarginPct(salePrice: number, totalCost: number, taxPct: number): number {
  if (salePrice <= 0) return 0;
  const taxVal = salePrice * (taxPct / 100);
  const netProfit = salePrice - totalCost - taxVal;
  return Number(((netProfit / salePrice) * 100).toFixed(2));
}

export function calculateRealMarkupPct(salePrice: number, totalCost: number): number {
  if (totalCost <= 0) return 0;
  return Number((((salePrice - totalCost) / totalCost) * 100).toFixed(2));
}

export const PRODUCT_TYPE_LABELS: Record<string, string> = {
  physical: 'Produto Físico',
  digital: 'Arte Digital (Download)',
  service: 'Serviço Gráfico',
  personalized: 'Personalizado',
  kit: 'Kit Promocional',
};

export const ORDER_STATUSES = [
  'Aguardando pagamento',
  'Pagamento confirmado',
  'Aguardando arquivos',
  'Em análise',
  'Em produção',
  'Em acabamento',
  'Pronto para envio',
  'Enviado',
  'Entregue',
  'Concluído',
  'Cancelado',
];

export const PRODUCTION_STAGES = [
  'Pedido recebido',
  'Análise dos arquivos',
  'Preparação da arte',
  'Aprovação do cliente',
  'Impressão',
  'Acabamento',
  'Conferência de qualidade',
  'Embalagem',
  'Expedição',
];
