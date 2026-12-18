import React, { useState } from 'react';
import {
  Check,
  Eye,
  Heart,
  Minus,
  Plus,
  ShoppingCart,
  X,
} from 'lucide-react';
import type { Product } from '../types.ts';
import { formatCurrency, parseJsonSafe, PRODUCT_TYPE_LABELS } from '../lib/format.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface StorefrontProductCardProps {
  product: Product;
  currency: string;
  isWishlisted: boolean;
  onToggleWishlist: (productId: number) => void;
  onOpenProduct: (product: Product) => void;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product, qty?: number, variation?: string) => void;
}

export const StorefrontProductCard: React.FC<StorefrontProductCardProps> = ({
  product,
  currency,
  isWishlisted,
  onToggleWishlist,
  onOpenProduct,
  onQuickView,
  onAddToCart,
}) => {
  const [justAdded, setJustAdded] = useState(false);
  const hasPromo =
    product.promoPrice != null && Number(product.promoPrice) < Number(product.salePrice);
  const effectivePrice = Number(product.promoPrice ?? product.salePrice);
  const discountPct = hasPromo
    ? Math.round(((Number(product.salePrice) - effectivePrice) / Number(product.salePrice)) * 100)
    : 0;

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const vars = parseJsonSafe<string[]>(product.variationsJson, []);
    onAddToCart(product, 1, vars[0] || undefined);
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1400);
  };

  return (
    <article className="group relative bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden flex flex-col transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-lg dark:hover:shadow-black/40 hover:border-slate-300/90 dark:hover:border-slate-700">
      {/* Clean, unobstructed editorial photography area */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => onOpenProduct(product)}
          className="block w-full h-full cursor-pointer text-left focus-visible:outline-none"
          aria-label={`Abrir detalhes de ${product.name}`}
        >
          <ImageWithFallback
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        </button>

        {/* Single discreet top-left label only when real discount or featured */}
        {hasPromo && discountPct > 0 ? (
          <span
            aria-label={`Oferta ${discountPct}% de desconto`}
            className="pointer-events-none absolute top-3 left-3 z-20 rounded-lg bg-[var(--theme-accent)] px-2.5 py-1 text-[11px] font-semibold font-mono-num text-white shadow-xs"
          >
            -{discountPct}%
          </span>
        ) : product.featured ? (
          <span
            aria-label="Produto em destaque"
            className="pointer-events-none absolute top-3 left-3 z-20 rounded-lg bg-slate-900/80 backdrop-blur-xs px-2.5 py-1 text-[11px] font-medium text-white"
          >
            Destaque
          </span>
        ) : null}

        {/* Minimal floating icon actions on top-right (never cutting across the photo) */}
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(product.id);
            }}
            aria-label={isWishlisted ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
            title={isWishlisted ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-all duration-150 cursor-pointer shadow-xs backdrop-blur-xs ${
              isWishlisted
                ? 'bg-[var(--theme-accent)] text-white'
                : 'bg-white/90 dark:bg-slate-900/85 text-slate-600 dark:text-slate-200 hover:bg-[var(--theme-accent)] hover:text-white'
            }`}
          >
            <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickView(product);
            }}
            aria-label={`Visualização rápida de ${product.name}`}
            title="Visualização rápida"
            className="w-9 h-9 rounded-full bg-white/90 dark:bg-slate-900/85 backdrop-blur-xs text-slate-600 dark:text-slate-200 hover:bg-slate-900 dark:hover:bg-[var(--theme-accent)] hover:text-white flex items-center justify-center shadow-xs transition-all duration-150 cursor-pointer opacity-100 md:opacity-0 md:translate-y-1 md:group-hover:opacity-100 md:group-hover:translate-y-0"
          >
            <Eye className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Editorial Card Body — Breathable typography & aligned price baselines */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] text-slate-500 truncate">
            {PRODUCT_TYPE_LABELS[product.productType] || product.productType} ·{' '}
            {product.productType === 'digital'
              ? 'Download imediato'
              : `${product.productionDays}d úteis`}
          </p>

          <button
            type="button"
            onClick={() => onOpenProduct(product)}
            className="text-left font-display text-[15px] font-semibold text-slate-900 hover:text-[var(--theme-accent)] transition-colors cursor-pointer line-clamp-2 leading-snug min-h-[2.6rem]"
          >
            {product.name}
          </button>
        </div>

        <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between gap-3">
          <div className="min-w-0">
            {hasPromo ? (
              <p className="text-[11px] text-slate-400 line-through font-mono-num leading-none mb-1">
                {formatCurrency(product.salePrice, currency)}
              </p>
            ) : (
              <p className="text-[11px] text-slate-400 leading-none mb-1">À vista no PIX</p>
            )}
            <p className="text-lg font-bold font-mono-num text-[var(--theme-accent)] leading-none">
              {formatCurrency(effectivePrice, currency)}
            </p>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97] ${
              justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 dark:bg-[var(--theme-accent)] text-white hover:bg-[var(--theme-accent)] dark:hover:bg-[var(--theme-accent-hover)]'
            }`}
          >
            {justAdded ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Adicionado
              </>
            ) : (
              <>
                <ShoppingCart className="w-3.5 h-3.5" />
                Comprar
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};

interface ProductQuickViewModalProps {
  product: Product;
  currency: string;
  isWishlisted: boolean;
  onToggleWishlist: (productId: number) => void;
  onClose: () => void;
  onAddToCart: (product: Product, qty: number, variation?: string) => void;
  onOpenFullPage: (product: Product) => void;
}

export const ProductQuickViewModal: React.FC<ProductQuickViewModalProps> = ({
  product,
  currency,
  isWishlisted,
  onToggleWishlist,
  onClose,
  onAddToCart,
  onOpenFullPage,
}) => {
  const variations = parseJsonSafe<string[]>(product.variationsJson, []);
  const [selectedVariation, setSelectedVariation] = useState(variations[0] || '');
  const [qty, setQty] = useState(1);

  const effectivePrice = Number(product.promoPrice ?? product.salePrice);
  const hasPromo =
    product.promoPrice != null && Number(product.promoPrice) < Number(product.salePrice);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 w-full max-w-3xl rounded-2xl bg-white dark:bg-[#162033] border border-slate-200 dark:border-slate-700/90 shadow-2xl overflow-hidden animate-store-modal">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar visualização rápida"
          className="absolute top-3.5 right-3.5 z-20 w-9 h-9 rounded-full bg-white/90 dark:bg-slate-900/90 hover:bg-slate-900 dark:hover:bg-[var(--theme-accent)] hover:text-white text-slate-600 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer shadow-xs"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-6 bg-slate-100 dark:bg-slate-900">
            <ImageWithFallback
              src={product.imageUrl}
              alt={product.name}
              className="w-full h-full min-h-[260px] object-cover"
            />
          </div>

          <div className="md:col-span-6 p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                {PRODUCT_TYPE_LABELS[product.productType] || product.productType} · SKU {product.sku}
              </p>
              <h3 className="font-display text-xl font-bold text-slate-900 leading-tight pr-6">
                {product.name}
              </h3>

              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-bold font-mono-num text-[var(--theme-accent)]">
                  {formatCurrency(effectivePrice, currency)}
                </span>
                {hasPromo && (
                  <span className="text-sm text-slate-400 line-through font-mono-num">
                    {formatCurrency(product.salePrice, currency)}
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-600 leading-relaxed line-clamp-4">
                {product.description}
              </p>

              {variations.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-semibold text-slate-700">Acabamento / Opção</p>
                  <div className="flex flex-wrap gap-1.5">
                    {variations.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setSelectedVariation(v)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          selectedVariation === v
                            ? 'border-[var(--theme-accent)] bg-[var(--theme-accent)] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="inline-flex items-center border border-slate-200 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="px-2.5 py-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    aria-label="Diminuir quantidade"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-3 text-xs font-mono-num font-bold">{qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => q + 1)}
                    className="px-2.5 py-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    aria-label="Aumentar quantidade"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onAddToCart(product, qty, selectedVariation || undefined);
                    onClose();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] py-2.5 px-4 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ShoppingCart className="w-4 h-4" />
                  Adicionar ao Carrinho
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  aria-label="Favoritar"
                  className={`p-2.5 rounded-xl border transition-colors cursor-pointer ${
                    isWishlisted
                      ? 'border-[var(--theme-accent)] bg-[var(--theme-accent)] text-white'
                      : 'border-slate-200 text-slate-600 hover:border-[var(--theme-accent)] hover:text-[var(--theme-accent)]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullPage(product);
                }}
                className="w-full text-center text-xs font-semibold text-slate-700 hover:text-[var(--theme-accent)] underline underline-offset-4 cursor-pointer transition-colors"
              >
                Ver detalhes completos e personalizar arte
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
