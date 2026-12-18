import React, { useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  FileSpreadsheet,
  Layers,
  PackagePlus,
  Pencil,
  Plus,
  Save,
  Search,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { exportToExcel } from '../../lib/pdfExport.ts';
import {
  calculatePriceByMargin,
  calculatePriceByMarkup,
  calculateRealMarginPct,
  calculateRealMarkupPct,
  formatCurrency,
  formatDate,
  formatPercent,
  PRODUCT_TYPE_LABELS,
} from '../../lib/format.ts';
import type {
  Category,
  Company,
  KitItem,
  PriceTable,
  Product,
  ProductBom,
  RawMaterial,
  StockMovement,
  Supplier,
} from '../../types.ts';
import { ImageWithFallback } from '../ImageWithFallback.tsx';
import { BrandImagePicker } from './BrandImagePicker.tsx';

interface ModuleProps {
  company: Company | null;
  tenantId: number;
  categories: Category[];
  onRefreshBootstrap: () => Promise<void>;
}

// ============================================================
// 1. PRODUTOS & KITS (CENTRALIZADO ERP + LOJA)
// ============================================================
export const ProductsAndKitsModule: React.FC<ModuleProps> = ({
  company,
  tenantId,
  categories,
  onRefreshBootstrap,
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [kitItems, setKitItems] = useState<KitItem[]>([]);
  const [boms, setBoms] = useState<ProductBom[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const [form, setForm] = useState({
    sku: '',
    name: '',
    description: '',
    categoryId: '',
    productType: 'physical' as Product['productType'],
    imageUrl: '',
    unit: 'un',
    rawMaterialCost: 0,
    productionCost: 0,
    laborCost: 0,
    operationalCost: 0,
    additionalCost: 0,
    taxPercent: company?.defaultTaxRate ?? 6,
    salePrice: 0,
    promoPrice: '',
    stockQty: 10,
    minStock: 5,
    weightKg: 0.3,
    dimensions: '30x21x2 cm',
    productionDays: 2,
    digitalFileUrl: '',
    featured: true,
    active: true,
  });

  const [kitDraft, setKitDraft] = useState<{ componentProductId: number; quantity: number }[]>([]);
  const [bomDraft, setBomDraft] = useState<{ rawMaterialId: number; quantityRequired: number }[]>([]);

  const loadData = async () => {
    const [pRes, rmRes] = await Promise.all([
      authFetch('/api/products', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/raw-materials', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (pRes.ok) {
      const pJson = await pRes.json();
      setProducts(pJson.products || []);
      setKitItems(pJson.kitItems || []);
      setBoms(pJson.productBom || []);
    }
    if (rmRes.ok) {
      const rmJson = await rmRes.json();
      setRawMaterials(rmJson.rawMaterials || []);
    }
  };

  useEffect(() => {
    loadData();
  }, [tenantId]);

  const totalCost =
    Number(form.rawMaterialCost) +
    Number(form.productionCost) +
    Number(form.laborCost) +
    Number(form.operationalCost) +
    Number(form.additionalCost);

  const effectivePrice = form.promoPrice ? Number(form.promoPrice) : Number(form.salePrice);
  const liveMargin = calculateRealMarginPct(effectivePrice, totalCost, Number(form.taxPercent));

  const openNew = () => {
    setEditingId(null);
    setForm({
      sku: `SKU-${Date.now().toString().slice(-4)}`,
      name: '',
      description: '',
      categoryId: categories[0]?.id ? String(categories[0].id) : '',
      productType: 'physical',
      imageUrl: '/src/assets/images/prod_fineart_poster_1797516745915.jpg',
      unit: 'un',
      rawMaterialCost: 20,
      productionCost: 10,
      laborCost: 15,
      operationalCost: 5,
      additionalCost: 0,
      taxPercent: company?.defaultTaxRate ?? 6,
      salePrice: 140,
      promoPrice: '',
      stockQty: 20,
      minStock: 5,
      weightKg: 0.3,
      dimensions: '30x21x2 cm',
      productionDays: 2,
      digitalFileUrl: '',
      featured: true,
      active: true,
    });
    setKitDraft([]);
    setBomDraft([]);
    setShowForm(true);
  };

  const openEdit = (p: Product) => {
    setEditingId(p.id);
    setForm({
      sku: p.sku,
      name: p.name,
      description: p.description,
      categoryId: p.categoryId ? String(p.categoryId) : '',
      productType: p.productType,
      imageUrl: p.imageUrl,
      unit: p.unit,
      rawMaterialCost: p.rawMaterialCost,
      productionCost: p.productionCost,
      laborCost: p.laborCost,
      operationalCost: p.operationalCost,
      additionalCost: p.additionalCost,
      taxPercent: p.taxPercent,
      salePrice: p.salePrice,
      promoPrice: p.promoPrice ? String(p.promoPrice) : '',
      stockQty: p.stockQty,
      minStock: p.minStock,
      weightKg: p.weightKg,
      dimensions: p.dimensions,
      productionDays: p.productionDays,
      digitalFileUrl: p.digitalFileUrl,
      featured: p.featured,
      active: p.active,
    });
    setKitDraft(
      kitItems
        .filter((k) => k.kitProductId === p.id)
        .map((k) => ({ componentProductId: k.componentProductId, quantity: k.quantity })),
    );
    setBomDraft(
      boms
        .filter((b) => b.productId === p.id)
        .map((b) => ({ rawMaterialId: b.rawMaterialId, quantityRequired: b.quantityRequired })),
    );
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      const payload = {
        ...form,
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        promoPrice: form.promoPrice ? Number(form.promoPrice) : null,
        kitComponents: form.productType === 'kit' ? kitDraft : [],
        bomItems: bomDraft,
      };
      const url = editingId ? `/api/products/${editingId}` : '/api/products';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'x-tenant-id': String(tenantId) },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ao salvar produto (HTTP ${res.status}).`);
      setShowForm(false);
      setMsg('Produto salvo e sincronizado automaticamente com a Loja Virtual.');
      await loadData();
      await onRefreshBootstrap();
    } catch (err: any) {
      setMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const filtered = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Produtos, Serviços & Kits
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cadastro único: alterações de preço, imagem e estoque refletem automaticamente na Loja Virtual.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() =>
              exportToExcel(
                `produtos-${new Date().toISOString().slice(0, 10)}`,
                filtered.map((p) => ({
                  SKU: p.sku,
                  Nome: p.name,
                  Tipo: PRODUCT_TYPE_LABELS[p.productType] || p.productType,
                  Custo: p.cost,
                  PrecoVenda: p.salePrice,
                  PrecoPromo: p.promoPrice ?? '',
                  MargemPct: Number(p.profitMargin.toFixed(1)),
                  EstoqueDisponivel: p.stockQty - p.reservedQty,
                  PrazoProducaoDias: p.productionDays,
                  Ativo: p.active ? 'Sim' : 'Não',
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
            onClick={openNew}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <PackagePlus className="w-4 h-4" />
            Novo Produto / Kit
          </button>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-slate-200/80 bg-white/90 px-4 py-2.5 text-xs font-medium text-slate-800 shadow-xs">
          {msg}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl erp-glass-card p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-200/70 pb-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              {editingId ? 'Editar Produto' : 'Cadastrar Novo Produto / Kit'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Nome do Produto *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                placeholder="Ex.: Pôster Fine Art A3"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">SKU *</label>
              <input
                required
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Tipo de Produto</label>
              <select
                value={form.productType}
                onChange={(e) => setForm({ ...form, productType: e.target.value as Product['productType'] })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
              >
                <option value="physical">Produto Físico (Estoque + Entrega)</option>
                <option value="digital">Produto Digital (Download após pagamento)</option>
                <option value="personalized">Personalizado (Envio e aprovação de arte)</option>
                <option value="service">Serviço Gráfico (Execução sob medida)</option>
                <option value="kit">Kit de Produtos (Combo)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">Categoria</label>
              <select
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Sem categoria</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <BrandImagePicker
                variant="product"
                label="Imagem Principal do Produto (Computador ou Web)"
                helperText="Carregue a foto diretamente do computador ou informe o link da web. Aparece automaticamente na Loja Virtual e nos Orçamentos."
                value={form.imageUrl}
                onChange={(nextUrl) => setForm({ ...form, imageUrl: nextUrl })}
                companyName={company?.tradeName || 'Loja'}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 mb-1">Descrição Completa</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            />
          </div>

          {/* Cost Breakdown & Pricing */}
          <div className="border-t border-zinc-100 pt-4">
            <h3 className="text-xs font-semibold text-zinc-700 mb-3">
              Composição de Custos, Estoque & Preço de Venda
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Matéria-Prima</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.rawMaterialCost}
                  onChange={(e) => setForm({ ...form, rawMaterialCost: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Produção</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.productionCost}
                  onChange={(e) => setForm({ ...form, productionCost: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Mão de Obra</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.laborCost}
                  onChange={(e) => setForm({ ...form, laborCost: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Operacional</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.operationalCost}
                  onChange={(e) => setForm({ ...form, operationalCost: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Imposto (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={form.taxPercent}
                  onChange={(e) => setForm({ ...form, taxPercent: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Custo Total</label>
                <div className="rounded-lg bg-zinc-50 border border-zinc-200 px-2.5 py-1.5 text-sm font-semibold font-mono-num">
                  {formatCurrency(totalCost, company?.currency)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mt-3">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Preço de Venda *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={form.salePrice}
                  onChange={(e) => setForm({ ...form, salePrice: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Preço Promocional</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.promoPrice}
                  onChange={(e) => setForm({ ...form, promoPrice: e.target.value })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                  placeholder="Opcional"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Margem Real</label>
                <div className="rounded-lg bg-zinc-50 border border-zinc-200 px-2.5 py-1.5 text-sm font-semibold font-mono-num text-emerald-700">
                  {formatPercent(liveMargin)}
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Estoque Atual</label>
                <input
                  type="number"
                  value={form.stockQty}
                  onChange={(e) => setForm({ ...form, stockQty: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Estoque Mín.</label>
                <input
                  type="number"
                  value={form.minStock}
                  onChange={(e) => setForm({ ...form, minStock: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Prazo Prod. (dias)</label>
                <input
                  type="number"
                  value={form.productionDays}
                  onChange={(e) => setForm({ ...form, productionDays: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
                />
              </div>
            </div>
          </div>

          {/* Kit Components Builder */}
          {form.productType === 'kit' && (
            <div className="border-t border-zinc-100 pt-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-zinc-700">
                  Composição do Kit (atualiza estoque dos componentes automaticamente)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setKitDraft([
                      ...kitDraft,
                      { componentProductId: products[0]?.id ?? 0, quantity: 1 },
                    ])
                  }
                  className="text-xs font-medium text-zinc-700 underline cursor-pointer"
                >
                  + Adicionar Componente
                </button>
              </div>
              <div className="space-y-2">
                {kitDraft.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={row.componentProductId}
                      onChange={(e) => {
                        const copy = [...kitDraft];
                        copy[idx].componentProductId = Number(e.target.value);
                        setKitDraft(copy);
                      }}
                      className="flex-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs bg-white"
                    >
                      {products
                        .filter((p) => p.productType !== 'kit')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Custo: {formatCurrency(p.cost)})
                          </option>
                        ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={row.quantity}
                      onChange={(e) => {
                        const copy = [...kitDraft];
                        copy[idx].quantity = Number(e.target.value);
                        setKitDraft(copy);
                      }}
                      className="w-20 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-mono-num"
                    />
                    <button
                      type="button"
                      onClick={() => setKitDraft(kitDraft.filter((_, i) => i !== idx))}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* BOM / Ficha Técnica */}
          {form.productType !== 'digital' && rawMaterials.length > 0 && (
            <div className="border-t border-zinc-100 pt-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-zinc-700">
                  Ficha Técnica — Matérias-Primas Consumidas na Produção
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setBomDraft([
                      ...bomDraft,
                      { rawMaterialId: rawMaterials[0].id, quantityRequired: 1 },
                    ])
                  }
                  className="text-xs font-medium text-zinc-700 underline cursor-pointer"
                >
                  + Vincular Matéria-Prima
                </button>
              </div>
              <div className="space-y-2">
                {bomDraft.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      value={row.rawMaterialId}
                      onChange={(e) => {
                        const copy = [...bomDraft];
                        copy[idx].rawMaterialId = Number(e.target.value);
                        setBomDraft(copy);
                      }}
                      className="flex-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs bg-white"
                    >
                      {rawMaterials.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.description} ({rm.unit} · Custo Médio: {formatCurrency(rm.avgCost)})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.05"
                      min={0.01}
                      value={row.quantityRequired}
                      onChange={(e) => {
                        const copy = [...bomDraft];
                        copy[idx].quantityRequired = Number(e.target.value);
                        setBomDraft(copy);
                      }}
                      className="w-24 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-mono-num"
                    />
                    <button
                      type="button"
                      onClick={() => setBomDraft(bomDraft.filter((_, i) => i !== idx))}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {form.productType === 'digital' && (
            <div>
              <label className="block text-xs font-medium text-zinc-600 mb-1">
                URL / Identificador do Arquivo Digital para Download
              </label>
              <input
                value={form.digitalFileUrl}
                onChange={(e) => setForm({ ...form, digitalFileUrl: e.target.value })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                placeholder="/api/digital-asset/meu-pack.zip"
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-5 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.featured}
                  onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                />
                Destaque na Vitrine
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                Ativo na Loja Virtual
              </label>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Salvando...' : 'Salvar Produto'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Table */}
      <div className="rounded-2xl erp-glass-card overflow-hidden">
        <div className="p-4 border-b border-slate-200/70 flex items-center justify-between gap-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou SKU..."
              className="w-full rounded-xl border border-slate-200/90 bg-white/90 pl-9 pr-3 py-1.5 text-sm text-slate-900 focus:border-[var(--theme-accent)] focus:outline-none"
            />
          </div>
          <span className="text-xs font-medium text-slate-500 tabular-nums">{filtered.length} produtos cadastrados</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Produto / SKU</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4 text-right">Custo</th>
                <th className="py-3 px-4 text-right">Preço Venda</th>
                <th className="py-3 px-4 text-right">Margem</th>
                <th className="py-3 px-4 text-right">Estoque</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-sm">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <ImageWithFallback
                        src={p.imageUrl}
                        alt={p.name}
                        className="w-11 h-11 rounded-xl object-cover shrink-0 border border-slate-200/80"
                      />
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate max-w-xs">{p.name}</p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          {p.sku} · {p.productionDays}d prod. {p.isDemo ? '· Exemplo' : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {PRODUCT_TYPE_LABELS[p.productType] || p.productType}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-slate-600">
                    {formatCurrency(p.cost, company?.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                    {formatCurrency(p.promoPrice ?? p.salePrice, company?.currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-emerald-700 font-medium">
                    {formatPercent(p.profitMargin)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num">
                    {p.productType === 'digital' ? (
                      <span className="text-xs text-slate-500">Ilimitado</span>
                    ) : (
                      <span className={p.stockQty <= p.minStock ? 'text-amber-700 font-semibold' : 'text-slate-900'}>
                        {p.stockQty - p.reservedQty} disp.
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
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
    </div>
  );
};

// ============================================================
// 2. MATÉRIAS-PRIMAS & MOVIMENTAÇÃO DE ESTOQUE
// ============================================================
export const RawMaterialsAndStockModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [subTab, setSubTab] = useState<'materials' | 'movements'>('materials');
  const [showNewMat, setShowNewMat] = useState(false);
  const [editingMatId, setEditingMatId] = useState<number | null>(null);
  const [showMove, setShowMove] = useState(false);

  const emptyMatForm = {
    description: '',
    category: 'Papéis Especiais',
    unit: 'fl',
    quantity: 50,
    minStock: 20,
    maxStock: 200,
    acquisitionCost: 15,
    supplierId: '',
    location: 'Estante A1',
    imageUrl: '',
  };

  const [matForm, setMatForm] = useState(emptyMatForm);

  const [moveForm, setMoveForm] = useState({
    itemType: 'raw_material',
    itemId: '',
    movementType: 'in',
    quantity: 10,
    unitCost: 0,
    notes: '',
  });

  const loadAll = async () => {
    const [rmRes, supRes, pRes, mRes] = await Promise.all([
      authFetch('/api/raw-materials', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/suppliers', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/products', { headers: { 'x-tenant-id': String(tenantId) } }),
      authFetch('/api/stock/movements', { headers: { 'x-tenant-id': String(tenantId) } }),
    ]);
    if (rmRes.ok) setRawMaterials((await rmRes.json()).rawMaterials || []);
    if (supRes.ok) setSuppliers((await supRes.json()).suppliers || []);
    if (pRes.ok) setProducts((await pRes.json()).products || []);
    if (mRes.ok) setMovements((await mRes.json()).movements || []);
  };

  useEffect(() => {
    loadAll();
  }, [tenantId]);

  const openNewMaterial = () => {
    setEditingMatId(null);
    setMatForm(emptyMatForm);
    setShowNewMat(true);
  };

  const openEditMaterial = (rm: RawMaterial) => {
    setEditingMatId(rm.id);
    setMatForm({
      description: rm.description,
      category: rm.category || 'Papéis Especiais',
      unit: rm.unit || 'un',
      quantity: rm.quantity,
      minStock: rm.minStock,
      maxStock: rm.maxStock,
      acquisitionCost: rm.acquisitionCost,
      supplierId: rm.supplierId ? String(rm.supplierId) : '',
      location: rm.location || 'Estoque Principal',
      imageUrl: rm.imageUrl || '',
    });
    setShowNewMat(true);
  };

  const saveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editingMatId ? `/api/raw-materials/${editingMatId}` : '/api/raw-materials';
    const method = editingMatId ? 'PUT' : 'POST';
    const res = await authFetch(url, {
      method,
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ ...matForm, supplierId: matForm.supplierId ? Number(matForm.supplierId) : null }),
    });
    if (res.ok) {
      setShowNewMat(false);
      setEditingMatId(null);
      setMatForm(emptyMatForm);
      await loadAll();
    }
  };

  const createMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/stock/movements', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify({ ...moveForm, itemId: Number(moveForm.itemId) }),
    });
    if (res.ok) {
      setShowMove(false);
      await loadAll();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Matérias-Primas & Estoque
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Controle de insumos gráficos, custo médio ponderado, alertas de estoque mínimo e histórico de movimentações.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={rawMaterials.length === 0}
            onClick={() =>
              exportToExcel(
                `materias-primas-${new Date().toISOString().slice(0, 10)}`,
                rawMaterials.map((rm) => ({
                  Codigo: rm.code,
                  Descricao: rm.description,
                  Categoria: rm.category,
                  Local: rm.location,
                  Unidade: rm.unit,
                  SaldoAtual: rm.quantity,
                  EstoqueMinimo: rm.minStock,
                  EstoqueMaximo: rm.maxStock,
                  CustoMedio: rm.avgCost,
                  Situacao: rm.quantity <= rm.minStock ? 'Reposição' : 'Normal',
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
            onClick={() => setShowMove(!showMove)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Layers className="w-4 h-4" />
            Movimentar Estoque
          </button>
          <button
            type="button"
            onClick={openNewMaterial}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Nova Matéria-Prima
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="inline-flex items-center p-1 bg-slate-900/6 rounded-xl">
        <button
          type="button"
          onClick={() => setSubTab('materials')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
            subTab === 'materials' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Matérias-Primas ({rawMaterials.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('movements')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
            subTab === 'movements' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Histórico de Movimentações ({movements.length})
        </button>
      </div>

      {showNewMat && (
        <form onSubmit={saveMaterial} className="rounded-2xl erp-glass-card p-5 grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-4 flex items-center justify-between border-b border-slate-200/70 pb-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              {editingMatId ? 'Editar Matéria-Prima' : 'Cadastrar Nova Matéria-Prima'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowNewMat(false);
                setEditingMatId(null);
              }}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <input
            required
            placeholder="Descrição (ex: Papel Fotográfico 260g)"
            value={matForm.description}
            onChange={(e) => setMatForm({ ...matForm, description: e.target.value })}
            className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Categoria (Papéis, Tintas, Vinil...)"
            value={matForm.category}
            onChange={(e) => setMatForm({ ...matForm, category: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Unidade (fl, m2, ml, un)"
            value={matForm.unit}
            onChange={(e) => setMatForm({ ...matForm, unit: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          {!editingMatId && (
            <input
              type="number"
              placeholder="Qtd Inicial"
              value={matForm.quantity}
              onChange={(e) => setMatForm({ ...matForm, quantity: Number(e.target.value) })}
              className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
            />
          )}
          <input
            placeholder="Localização (ex: Estante A1)"
            value={matForm.location}
            onChange={(e) => setMatForm({ ...matForm, location: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <input
            type="number"
            placeholder="Estoque Mínimo"
            value={matForm.minStock}
            onChange={(e) => setMatForm({ ...matForm, minStock: Number(e.target.value) })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
          />
          <input
            type="number"
            placeholder="Estoque Máximo"
            value={matForm.maxStock}
            onChange={(e) => setMatForm({ ...matForm, maxStock: Number(e.target.value) })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Custo Aquisição"
            value={matForm.acquisitionCost}
            onChange={(e) => setMatForm({ ...matForm, acquisitionCost: Number(e.target.value) })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
          />
          <select
            value={matForm.supplierId}
            onChange={(e) => setMatForm({ ...matForm, supplierId: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Fornecedor (Opcional)</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.tradeName}
              </option>
            ))}
          </select>
          <div className="md:col-span-4">
            <BrandImagePicker
              label="Foto / Imagem da Matéria-Prima (Opcional)"
              helperText="Carregue uma foto do insumo do computador ou informe uma URL da web."
              value={matForm.imageUrl}
              onChange={(nextVal) => setMatForm({ ...matForm, imageUrl: nextVal })}
              variant="product"
              companyName={company?.tradeName || 'Estoque'}
              compact
            />
          </div>
          <div className="md:col-span-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowNewMat(false);
                setEditingMatId(null);
              }}
              className="px-4 py-2 text-xs text-zinc-600 cursor-pointer"
            >
              Cancelar
            </button>
            <button type="submit" className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer">
              {editingMatId ? 'Atualizar Matéria-Prima' : 'Salvar Matéria-Prima'}
            </button>
          </div>
        </form>
      )}

      {showMove && (
        <form onSubmit={createMovement} className="rounded-2xl erp-glass-card p-5 grid grid-cols-1 md:grid-cols-5 gap-3">
          <select
            value={moveForm.itemType}
            onChange={(e) => setMoveForm({ ...moveForm, itemType: e.target.value, itemId: '' })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
          >
            <option value="raw_material">Matéria-Prima</option>
            <option value="product">Produto Acabado</option>
          </select>
          <select
            required
            value={moveForm.itemId}
            onChange={(e) => setMoveForm({ ...moveForm, itemId: e.target.value })}
            className="md:col-span-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Selecione o item...</option>
            {moveForm.itemType === 'raw_material'
              ? rawMaterials.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.description} (Saldo: {r.quantity} {r.unit})
                  </option>
                ))
              : products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} — {p.name} (Saldo: {p.stockQty})
                  </option>
                ))}
          </select>
          <select
            value={moveForm.movementType}
            onChange={(e) => setMoveForm({ ...moveForm, movementType: e.target.value })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm bg-white"
          >
            <option value="in">Entrada (Compra/Reposição)</option>
            <option value="out">Saída (Uso/Consumo)</option>
            <option value="adjustment">Ajuste de Inventário</option>
          </select>
          <input
            type="number"
            step="0.01"
            required
            placeholder="Quantidade"
            value={moveForm.quantity}
            onChange={(e) => setMoveForm({ ...moveForm, quantity: Number(e.target.value) })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Custo Unit. (p/ custo médio)"
            value={moveForm.unitCost}
            onChange={(e) => setMoveForm({ ...moveForm, unitCost: Number(e.target.value) })}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm font-mono-num"
          />
          <input
            placeholder="Observação / Motivo"
            value={moveForm.notes}
            onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })}
            className="md:col-span-3 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer">
            Confirmar Movimentação
          </button>
        </form>
      )}

      {subTab === 'materials' ? (
        <div className="rounded-2xl erp-glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Código / Descrição</th>
                <th className="py-3 px-4">Categoria · Local</th>
                <th className="py-3 px-4 text-right">Disponível</th>
                <th className="py-3 px-4 text-right">Mín / Máx</th>
                <th className="py-3 px-4 text-right">Custo Médio</th>
                <th className="py-3 px-4 text-right">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-sm">
              {rawMaterials.map((rm) => {
                const low = rm.quantity <= rm.minStock;
                return (
                  <tr key={rm.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        {rm.imageUrl && (
                          <ImageWithFallback
                            src={rm.imageUrl}
                            alt={rm.description}
                            className="w-9 h-9 rounded-lg object-cover border border-slate-200/80 shrink-0"
                          />
                        )}
                        <div>
                          <p className="font-medium text-slate-900">{rm.description}</p>
                          <p className="text-xs text-slate-500 font-mono-num">{rm.code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {rm.category} · {rm.location}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                      {rm.quantity} {rm.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-500">
                      {rm.minStock} / {rm.maxStock}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-800">
                      {formatCurrency(rm.avgCost, company?.currency)}
                    </td>
                    <td className="py-3 px-4 text-right text-xs font-medium">
                      {low ? (
                        <span className="text-amber-700">Reposição necessária</span>
                      ) : (
                        <span className="text-emerald-700">Normal</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditMaterial(rm)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        Editar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-2xl erp-glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Movimento</th>
                <th className="py-3 px-4 text-right">Quantidade</th>
                <th className="py-3 px-4">Origem / Observação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-sm">
              {movements.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 text-xs text-slate-500 font-mono-num">{formatDate(m.createdAt)}</td>
                  <td className="py-3 px-4 font-medium text-slate-900">{m.itemName}</td>
                  <td className="py-3 px-4 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      {m.movementType === 'in' ? (
                        <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <ArrowDownCircle className="w-3.5 h-3.5 text-amber-600" />
                      )}
                      {m.movementType.toUpperCase()}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-semibold">{m.quantity}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {m.notes || m.referenceType} · {m.createdBy}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 3. FORMAÇÃO DE PREÇOS & TABELAS COMERCIAIS
// ============================================================
export const PricingModule: React.FC<{ company: Company | null; tenantId: number }> = ({
  company,
  tenantId,
}) => {
  const [tables, setTables] = useState<PriceTable[]>([]);
  const [sim, setSim] = useState({
    rawMaterial: 25,
    production: 15,
    labor: 22,
    operational: 10,
    additional: 5,
    taxPct: company?.defaultTaxRate ?? 6,
    targetMarginPct: 45,
    targetMarkupPct: 100,
    discountPct: 0,
  });

  const [newTable, setNewTable] = useState({
    name: '',
    tableType: 'atacado',
    pricingMode: 'margin' as 'margin' | 'markup',
    percentValue: 40,
    discountPercent: 10,
    minQuantity: 5,
    requiresApprovalAboveDiscount: 15,
  });

  const loadTables = async () => {
    const res = await authFetch('/api/price-tables', { headers: { 'x-tenant-id': String(tenantId) } });
    if (res.ok) setTables((await res.json()).priceTables || []);
  };

  useEffect(() => {
    loadTables();
  }, [tenantId]);

  const totalCost =
    sim.rawMaterial + sim.production + sim.labor + sim.operational + sim.additional;
  const priceByMargin = calculatePriceByMargin(totalCost, sim.targetMarginPct, sim.taxPct);
  const priceByMarkup = calculatePriceByMarkup(totalCost, sim.targetMarkupPct);
  const discountedMarginPrice = Number((priceByMargin * (1 - sim.discountPct / 100)).toFixed(2));
  const resultingMarginFromMarkup = calculateRealMarginPct(priceByMarkup, totalCost, sim.taxPct);
  const resultingMarkupFromMargin = calculateRealMarkupPct(priceByMargin, totalCost);

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/price-tables', {
      method: 'POST',
      headers: { 'x-tenant-id': String(tenantId) },
      body: JSON.stringify(newTable),
    });
    if (res.ok) {
      setNewTable({ ...newTable, name: '' });
      await loadTables();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Formação de Preços & Tabelas Comerciais
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Simulador técnico com diferenciação explícita entre Margem de Lucro sobre a Venda e Markup (acréscimo sobre o custo).
        </p>
      </div>

      {/* Interactive Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl erp-glass-card p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
            <Calculator className="w-4 h-4 text-[var(--theme-accent)]" />
            Simulador de Custos e Precificação
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              ['rawMaterial', 'Matéria-Prima (R$)'],
              ['production', 'Produção / Impressão (R$)'],
              ['labor', 'Mão de Obra (R$)'],
              ['operational', 'Custos Operacionais (R$)'],
              ['additional', 'Custos Adicionais (R$)'],
              ['taxPct', 'Impostos sobre Venda (%)'],
            ].map(([key, label]) => (
              <div key={key}>
                <label className="block text-xs text-zinc-500 mb-1">{label}</label>
                <input
                  type="number"
                  step="0.5"
                  value={(sim as any)[key]}
                  onChange={(e) => setSim({ ...sim, [key]: Number(e.target.value) })}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-mono-num"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-zinc-100 pt-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Margem sobre a Venda (%)
              </label>
              <input
                type="number"
                step="1"
                value={sim.targetMarginPct}
                onChange={(e) => setSim({ ...sim, targetMarginPct: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Markup sobre o Custo (%)
              </label>
              <input
                type="number"
                step="5"
                value={sim.targetMarkupPct}
                onChange={(e) => setSim({ ...sim, targetMarkupPct: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1">
                Simular Desconto (%)
              </label>
              <input
                type="number"
                step="1"
                value={sim.discountPct}
                onChange={(e) => setSim({ ...sim, discountPct: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-mono-num"
              />
            </div>
          </div>
        </div>

        {/* Comparison Results */}
        <div className="lg:col-span-5 rounded-2xl erp-glass-card p-6 flex flex-col justify-between space-y-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Custo Total Consolidado</p>
            <p className="text-2xl font-bold text-slate-900 font-mono-num">
              {formatCurrency(totalCost, company?.currency)}
            </p>
          </div>

          <div className="divide-y divide-slate-200/60 border-t border-slate-200/60">
            <div className="py-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Método 1: Margem sobre a Venda ({sim.targetMarginPct}%)
                </span>
                <span className="text-lg font-bold font-mono-num text-slate-900">
                  {formatCurrency(priceByMargin, company?.currency)}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                Equivale a Markup de {formatPercent(resultingMarkupFromMargin)} · Após {sim.discountPct}% desc.:{' '}
                <strong>{formatCurrency(discountedMarginPrice, company?.currency)}</strong>
              </p>
            </div>

            <div className="py-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">
                  Método 2: Markup sobre o Custo ({sim.targetMarkupPct}%)
                </span>
                <span className="text-lg font-bold font-mono-num text-slate-900">
                  {formatCurrency(priceByMarkup, company?.currency)}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                Gera Margem Líquida real de{' '}
                <strong className={resultingMarginFromMarkup < 20 ? 'text-amber-700' : 'text-emerald-700'}>
                  {formatPercent(resultingMarginFromMarkup)}
                </strong>{' '}
                (já descontando {sim.taxPct}% de impostos).
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Commercial Price Tables */}
      <div className="rounded-2xl erp-glass-card p-6 space-y-4">
        <h2 className="font-display text-sm font-bold text-slate-900">Tabelas de Preços Comerciais</h2>
        <form onSubmit={handleAddTable} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
          <input
            required
            placeholder="Nome da tabela (ex: Revenda Gold)"
            value={newTable.name}
            onChange={(e) => setNewTable({ ...newTable, name: e.target.value })}
            className="sm:col-span-2 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm"
          />
          <select
            value={newTable.tableType}
            onChange={(e) => setNewTable({ ...newTable, tableType: e.target.value })}
            className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm bg-white"
          >
            <option value="varejo">Varejo</option>
            <option value="atacado">Atacado</option>
            <option value="revendedor">Revendedor</option>
            <option value="promocional">Promocional</option>
            <option value="especial">Clientes Especiais</option>
            <option value="kit">Kits</option>
          </select>
          <select
            value={newTable.pricingMode}
            onChange={(e) => setNewTable({ ...newTable, pricingMode: e.target.value as 'margin' | 'markup' })}
            className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm bg-white"
          >
            <option value="margin">Margem (%)</option>
            <option value="markup">Markup (%)</option>
          </select>
          <input
            type="number"
            placeholder="Percentual"
            value={newTable.percentValue}
            onChange={(e) => setNewTable({ ...newTable, percentValue: Number(e.target.value) })}
            className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm font-mono-num"
          />
          <button
            type="submit"
            className="rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
          >
            + Criar Tabela
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-2.5 px-3">Tabela</th>
                <th className="py-2.5 px-3">Segmento</th>
                <th className="py-2.5 px-3">Regra</th>
                <th className="py-2.5 px-3 text-right">Qtd Mín.</th>
                <th className="py-2.5 px-3 text-right">Alçada Desc.</th>
                <th className="py-2.5 px-3 text-right">Preço Simulado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 text-sm">
              {tables.map((t) => {
                const simPrice =
                  t.pricingMode === 'margin'
                    ? calculatePriceByMargin(totalCost, t.percentValue, sim.taxPct)
                    : calculatePriceByMarkup(totalCost, t.percentValue);
                return (
                  <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-3 font-medium text-slate-900">{t.name}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 capitalize">{t.tableType}</td>
                    <td className="py-2.5 px-3 text-xs text-slate-700 font-mono-num">
                      {t.pricingMode === 'margin' ? 'Margem' : 'Markup'} {t.percentValue}% · Desc. {t.discountPercent}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">{t.minQuantity} un</td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs">
                      Até {t.requiresApprovalAboveDiscount}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-slate-900">
                      {formatCurrency(simPrice, company?.currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
