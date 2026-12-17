import React, { useState } from 'react';
import {
  Check,
  Eye,
  Heart,
  Minus,
  Plus,
  ShoppingCart,
  Star,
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
  const hasPromo = product.promoPrice != null && Number(product.promoPrice) < Number(product.salePrice);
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
    <article className="group relative bg-white rounded-[6px] border border-zinc-200/90 overflow-hidden flex flex-col transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-lg hover:border-zinc-300">
      {/* Flatastic-style Diagonal Corner Ribbon (max 1 ribbon per card) */}
      {hasPromo ? (
        <div
          aria-label={`Oferta ${discountPct}% off`}
          className="pointer-events-none absolute top-3 -right-8 z-20 w-28 rotate-45 bg-[#F39C12] py-1 text-center text-[10px] font-bold tracking-wider uppercase text-white shadow-xs"
        >
          OFERTA -{discountPct}%
        </div>
      ) : product.featured ? (
        <div
          aria-label="Produto em destaque"
          className="pointer-events-none absolute top-3 -right-8 z-20 w-28 rotate-45 bg-[#E74C3C] py-1 text-center text-[10px] font-bold tracking-wider uppercase text-white shadow-xs"
        >
          DESTAQUE
        </div>
      ) : null}

      {/* Product Image Area with Quick-Action Hover Overlay */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F1F2F4]">
        <button
          type="button"
          onClick={() => onOpenProduct(product)}
          className="block w-full h-full cursor-pointer text-left"
          aria-label={`Abrir detalhes de ${product.name}`}
        >
          <ImageWithFallback
            src={product.imageUrl}
            alt={product.name}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
          />
        </button>

        {/* Wishlist button top-left */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product.id);
          }}
          aria-label={isWishlisted ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
          className={`absolute top-2.5 left-2.5 z-20 w-9 h-9 rounded-[4px] flex items-center justify-center transition-all duration-150 cursor-pointer shadow-xs ${
            isWishlisted
              ? 'bg-[#E74C3C] text-white'
              : 'bg-white/90 text-zinc-600 hover:bg-[#E74C3C] hover:text-white'
          }`}
        >
          <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
        </button>

        {/* Smooth slide-up Quick View bar on hover */}
        <div className="absolute inset-x-0 bottom-0 z-20 p-2.5 flex items-center justify-center gap-2 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 bg-gradient-to-t from-[#1F242D]/75 via-[#1F242D]/35 to-transparent">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickView(product);
            }}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-white hover:bg-[#2B323C] hover:text-white text-[#2B323C] px-3 py-1.5 text-[11px] font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            Espiar Produto
          </button>
        </div>
      </div>

      {/* Card Body — Uniform vertical rhythm & aligned price baselines */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3.5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
            <span className="truncate">
              {PRODUCT_TYPE_LABELS[product.productType] || product.productType} ·{' '}
              {product.productType === 'digital'
                ? 'Download imediato'
                : `${product.productionDays}d úteis`}
            </span>
            <span className="inline-flex items-center gap-0.5 text-[#F39C12] shrink-0" aria-label="Avaliação 5 de 5">
              <Star className="w-3 h-3 fill-current" />
              <span className="font-mono-num text-[11px] font-semibold text-zinc-600 ml-0.5">
                {product.featured ? '5.0' : '4.9'}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={() => onOpenProduct(product)}
            className="text-left font-display text-[15px] font-semibold text-[#1F242D] hover:text-[#E74C3C] transition-colors cursor-pointer line-clamp-2 leading-snug min-h-[2.6rem]"
          >
            {product.name}
          </button>
        </div>

        <div className="pt-3 border-t border-zinc-100 flex items-end justify-between gap-2">
          <div className="min-w-0">
            {hasPromo ? (
              <p className="text-[11px] text-zinc-400 line-through font-mono-num leading-none mb-1">
                {formatCurrency(product.salePrice, currency)}
              </p>
            ) : (
              <p className="text-[11px] text-zinc-400 leading-none mb-1">À vista no PIX</p>
            )}
            <p className="text-lg font-bold font-mono-num text-[#E74C3C] leading-none">
              {formatCurrency(effectivePrice, currency)}
            </p>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            className={`inline-flex items-center gap-1.5 rounded-[4px] px-3.5 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97] ${
              justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-[#2B323C] text-white hover:bg-[#E74C3C]'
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
  const hasPromo = product.promoPrice != null && Number(product.promoPrice) < Number(product.salePrice);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-[#1B2028]/60 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-3xl rounded-lg bg-white border border-zinc-200 shadow-2xl overflow-hidden animate-store-modal">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar visualização rápida"
          className="absolute top-3.5 right-3.5 z-20 w-9 h-9 rounded-[4px] bg-white/90 hover:bg-[#2B323C] hover:text-white text-zinc-600 flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-6 bg-[#F1F2F4]">
            <ImageWithFallback
              src={product.imageUrl}
              alt={product.name}
              className="w-full h-full min-h-[260px] object-cover"
            />
          </div>

          <div className="md:col-span-6 p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <p className="text-xs text-zinc-500">
                {PRODUCT_TYPE_LABELS[product.productType] || product.productType} · SKU {product.sku}
              </p>
              <h3 className="font-display text-xl font-bold text-[#1F242D] leading-tight pr-6">
                {product.name}
              </h3>

              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-bold font-mono-num text-[#E74C3C]">
                  {formatCurrency(effectivePrice, currency)}
                </span>
                {hasPromo && (
                  <span className="text-sm text-zinc-400 line-through font-mono-num">
                    {formatCurrency(product.salePrice, currency)}
                  </span>
                )}
              </div>

              <p className="text-xs text-zinc-600 leading-relaxed line-clamp-4">
                {product.description}
              </p>

              {variations.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-semibold text-zinc-700">Acabamento / Opção</p>
                  <div className="flex flex-wrap gap-1.5">
                    {variations.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setSelectedVariation(v)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-[4px] border transition-colors cursor-pointer ${
                          selectedVariation === v
                            ? 'border-[#2B323C] bg-[#2B323C] text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 pt-3 border-t border-zinc-100">
              <div className="flex items-center gap-2.5">
                <div className="inline-flex items-center border border-zinc-300 rounded-[4px]">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="px-2.5 py-2 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    aria-label="Diminuir quantidade"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-3 text-xs font-mono-num font-bold">{qty}</span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => q + 1)}
                    className="px-2.5 py-2 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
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
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] py-2.5 px-4 text-xs font-bold uppercase tracking-wide text-white transition-colors cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" />
                  Adicionar ao Carrinho
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  aria-label="Favoritar"
                  className={`p-2.5 rounded-[4px] border transition-colors cursor-pointer ${
                    isWishlisted
                      ? 'border-[#E74C3C] bg-[#E74C3C] text-white'
                      : 'border-zinc-300 text-zinc-600 hover:border-[#E74C3C] hover:text-[#E74C3C]'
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
                className="w-full text-center text-xs font-semibold text-[#2B323C] hover:text-[#E74C3C] underline underline-offset-4 cursor-pointer"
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
