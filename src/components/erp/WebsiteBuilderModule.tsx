import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  LayoutTemplate,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { Company, HeroSlideConfig, StoreCoupon, WebsiteConfig } from '../../types';
import {
  DEFAULT_HERO_SLIDES,
  parseWebsiteConfig,
  StorefrontHeroSlider,
} from '../StorefrontHeroSlider';
import { BrandImagePicker } from './BrandImagePicker';

interface WebsiteBuilderModuleProps {
  company: Company | null;
  onRefreshBootstrap: () => Promise<void>;
}

const DEFAULT_CONFIG: WebsiteConfig = {
  announcementText: '',
  showcaseTitle: 'Catálogo em Destaque',
  showcaseSubtitle: 'Produtos físicos, personalizados, artes digitais e kits prontos para produção.',
  kitsBannerTitle: 'Kits Gráficos & Combos Corporativos',
  kitsBannerSubtitle: 'Economize montando a papelaria e brindes da sua marca em pacotes completos.',
  footerTagline: '',
  heroAutoplaySeconds: 6,
  heroAnimationStyle: 'kenburns',
  showHeroSlider: true,
  showBenefitsBar: false,
  heroSlides: DEFAULT_HERO_SLIDES,
  shippingRules: {
    standardFee: 28,
    freeShippingMin: 450,
    allowStorePickup: true,
    storePickupLabel: 'Retirar na Loja / Balcão (Grátis)',
    estimatedDaysNote: 'Envio pelos Correios ou Transportadora em todo o Brasil',
  },
  coupons: [
    {
      id: 'default-arte10',
      code: 'ARTE10',
      discountType: 'percent',
      value: 10,
      minSubtotal: 0,
      expiresAt: '',
      active: true,
    },
  ],
};

function createEmptySlide(index: number): HeroSlideConfig {
  return {
    id: `slide-${Date.now().toString(36)}-${index}`,
    eyebrow: 'Campanha Especial',
    headline: 'Novidade da Marca',
    subheadline: 'Destaques da coleção atual',
    description: 'Descreva aqui sua oferta, lançamento ou serviço personalizado para atrair clientes.',
    imageUrl: DEFAULT_HERO_SLIDES[0].imageUrl,
    theme: 'dark-studio',
    active: true,
    primaryCta: {
      label: 'Ver Produtos',
      actionType: 'catalog',
      actionValue: '',
    },
    secondaryCta: {
      label: 'Falar no WhatsApp',
      actionType: 'whatsapp',
      actionValue: '',
    },
  };
}

export const WebsiteBuilderModule: React.FC<WebsiteBuilderModuleProps> = ({
  company,
  onRefreshBootstrap,
}) => {
  const initialConfig = useMemo<WebsiteConfig>(() => {
    const parsed = parseWebsiteConfig(company?.websiteConfigJson);
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      shippingRules: {
        ...DEFAULT_CONFIG.shippingRules!,
        ...(parsed.shippingRules || {}),
      },
      coupons:
        Array.isArray(parsed.coupons)
          ? parsed.coupons
          : DEFAULT_CONFIG.coupons,
      heroSlides:
        Array.isArray(parsed.heroSlides) && parsed.heroSlides.length > 0
          ? parsed.heroSlides
          : DEFAULT_HERO_SLIDES,
    };
  }, [company?.websiteConfigJson]);

  const [config, setConfig] = useState<WebsiteConfig>(initialConfig);
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [newCoupon, setNewCoupon] = useState({
    code: '',
    discountType: 'percent' as 'percent' | 'fixed',
    value: 10,
    minSubtotal: 0,
    expiresAt: '',
  });

  useEffect(() => {
    setConfig(initialConfig);
    setSelectedSlideIdx(0);
  }, [initialConfig]);

  const shippingRules = config.shippingRules || DEFAULT_CONFIG.shippingRules!;
  const coupons = config.coupons || [];

  const handleAddCoupon = () => {
    const cleanCode = newCoupon.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanCode) {
      setFeedback({ type: 'err', text: 'Informe um código válido para o cupom (ex.: PROMO15).' });
      return;
    }
    if (coupons.some((c) => c.code.toUpperCase() === cleanCode)) {
      setFeedback({ type: 'err', text: `O cupom "${cleanCode}" já está cadastrado.` });
      return;
    }
    const created: StoreCoupon = {
      id: `cpn-${Date.now().toString(36)}`,
      code: cleanCode,
      discountType: newCoupon.discountType,
      value: Math.max(0.01, Number(newCoupon.value || 0)),
      minSubtotal: Math.max(0, Number(newCoupon.minSubtotal || 0)),
      expiresAt: newCoupon.expiresAt || '',
      active: true,
    };
    setConfig((prev) => ({ ...prev, coupons: [...(prev.coupons || []), created] }));
    setNewCoupon({ code: '', discountType: 'percent', value: 10, minSubtotal: 0, expiresAt: '' });
    setFeedback({ type: 'ok', text: `Cupom ${cleanCode} adicionado. Clique em "Salvar e Publicar na Loja".` });
  };

  const slides = config.heroSlides || DEFAULT_HERO_SLIDES;
  const activeSlide = slides[selectedSlideIdx] || slides[0];

  const updateSlide = (idx: number, patch: Partial<HeroSlideConfig>) => {
    setConfig((prev) => {
      const nextSlides = [...(prev.heroSlides || DEFAULT_HERO_SLIDES)];
      nextSlides[idx] = { ...nextSlides[idx], ...patch };
      return { ...prev, heroSlides: nextSlides };
    });
  };

  const handleAddSlide = () => {
    if (slides.length >= 8) {
      setFeedback({ type: 'err', text: 'Limite máximo de 8 slides no banner animado.' });
      return;
    }
    const nextSlides = [...slides, createEmptySlide(slides.length + 1)];
    setConfig((prev) => ({ ...prev, heroSlides: nextSlides }));
    setSelectedSlideIdx(nextSlides.length - 1);
  };

  const handleRemoveSlide = (idx: number) => {
    if (slides.length <= 1) {
      setFeedback({ type: 'err', text: 'Mantenha ao menos 1 slide no carrossel.' });
      return;
    }
    const nextSlides = slides.filter((_, i) => i !== idx);
    setConfig((prev) => ({ ...prev, heroSlides: nextSlides }));
    setSelectedSlideIdx(Math.max(0, idx - 1));
  };

  const handleMoveSlide = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= slides.length) return;
    const nextSlides = [...slides];
    const tmp = nextSlides[idx];
    nextSlides[idx] = nextSlides[target];
    nextSlides[target] = tmp;
    setConfig((prev) => ({ ...prev, heroSlides: nextSlides }));
    setSelectedSlideIdx(target);
  };

  const handleRestoreDefaults = () => {
    setConfig({ ...DEFAULT_CONFIG, heroSlides: DEFAULT_HERO_SLIDES });
    setSelectedSlideIdx(0);
    setFeedback({
      type: 'ok',
      text: 'Padrão restaurado no editor. Clique em "Salvar Web Site" para aplicar na loja.',
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch('/company/website', {
        method: 'PUT',
        body: JSON.stringify({ websiteConfig: config }),
      });
      await onRefreshBootstrap();
      setFeedback({
        type: 'ok',
        text: 'Web Site salvo com sucesso! As alterações já estão publicadas na Loja Virtual desta empresa.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Erro ao salvar configurações do Web Site.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="erp-glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ background: 'var(--brand-gradient)' }}
          >
            <LayoutTemplate className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Configuração do Web Site & Banners Animados
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Personalize textos, imagens, botões e animações da loja virtual exclusivamente para{' '}
              <strong className="font-semibold text-slate-700 dark:text-slate-200">
                {company?.tradeName || 'sua empresa'} (ID #{company?.id})
              </strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar Padrão
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60"
            style={{ background: 'var(--brand-gradient)' }}
          >
            <Save className="h-4 w-4" />
            {saving ? 'Salvando...' : 'Salvar Web Site'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800/60 dark:text-emerald-200'
              : 'bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800/60 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Live Preview of Animated Hero Slider */}
      <div className="erp-glass-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-[var(--brand-accent)]" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Pré-visualização em Tempo Real do Menu de Animação (Banner Principal)
            </h2>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {slides.filter((s) => s.active !== false).length} slide(s) ativo(s) · Troca a cada{' '}
            {config.heroAutoplaySeconds || 6}s
          </span>
        </div>

        {config.showHeroSlider === false ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
            O banner animado está oculto. Ative "Exibir Banner Animado" abaixo para mostrar na loja.
          </div>
        ) : (
          <StorefrontHeroSlider
            websiteConfig={config}
            brandPrimary={company?.primaryColor || '#7C3AED'}
            compactPreview
            onSlideAction={() => {}}
          />
        )}
      </div>

      {/* Main Editor Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Slides List + Animation Settings */}
        <div className="lg:col-span-4 space-y-4">
          <div className="erp-glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Slides do Carrossel ({slides.length})
              </h3>
              <button
                type="button"
                onClick={handleAddSlide}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-white"
                style={{ background: 'var(--brand-gradient)' }}
              >
                <Plus className="h-3.5 w-3.5" /> Novo Slide
              </button>
            </div>

            <div className="space-y-2">
              {slides.map((s, idx) => {
                const isSelected = idx === selectedSlideIdx;
                return (
                  <div
                    key={s.id || idx}
                    onClick={() => setSelectedSlideIdx(idx)}
                    className={`flex items-center gap-2.5 rounded-xl border p-2.5 cursor-pointer transition ${
                      isSelected
                        ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)]/8 shadow-xs'
                        : 'border-slate-200/80 bg-white/70 hover:bg-white dark:border-slate-700 dark:bg-slate-800/50'
                    }`}
                  >
                    <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                      <img
                        src={s.imageUrl || DEFAULT_HERO_SLIDES[0].imageUrl}
                        alt={s.headline}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {s.headline || `Slide ${idx + 1}`}
                        </span>
                        {s.active === false && (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
                            Oculto
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {s.subheadline || s.eyebrow}
                      </p>
                    </div>
                    <div className="flex flex-col gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveSlide(idx, -1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-30"
                        title="Mover para cima"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === slides.length - 1}
                        onClick={() => handleMoveSlide(idx, 1)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-30"
                        title="Mover para baixo"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Animation & Visibility Controls */}
          <div className="erp-glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--brand-accent)]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Animação & Exibição
              </h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Estilo de Animação dos Banners
              </label>
              <select
                value={config.heroAnimationStyle || 'kenburns'}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    heroAnimationStyle: e.target.value as WebsiteConfig['heroAnimationStyle'],
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="kenburns">Zoom Cinemático + Transição Suave (Ken Burns)</option>
                <option value="fade">Transição Suave (Fade)</option>
                <option value="none">Estático (Sem Animação)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Tempo de troca automática: {config.heroAutoplaySeconds || 6} segundos
              </label>
              <input
                type="range"
                min={3}
                max={20}
                value={config.heroAutoplaySeconds || 6}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, heroAutoplaySeconds: Number(e.target.value) }))
                }
                className="w-full accent-[var(--brand-accent)]"
              />
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.showHeroSlider !== false}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showHeroSlider: e.target.checked }))
                  }
                  className="rounded"
                />
                Exibir Banner Animado no topo da Loja
              </label>
            </div>
          </div>
        </div>

        {/* Right: Active Slide Editor + Storefront Texts */}
        <div className="lg:col-span-8 space-y-4">
          {activeSlide && (
            <div className="erp-glass-card rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3 dark:border-slate-700/70">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Editando Slide #{selectedSlideIdx + 1}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Altere imagem de fundo, textos, contraste e botões de ação deste slide.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 text-xs font-medium text-slate-700 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={activeSlide.active !== false}
                      onChange={(e) => updateSlide(selectedSlideIdx, { active: e.target.checked })}
                    />
                    Slide Ativo
                  </label>
                  <button
                    type="button"
                    onClick={() => handleRemoveSlide(selectedSlideIdx)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir
                  </button>
                </div>
              </div>

              <BrandImagePicker
                variant="banner"
                label="Imagem de Fundo do Slide (Computador ou Web)"
                helperText="Carregue uma foto do computador ou informe uma URL da web para este slide."
                value={activeSlide.imageUrl}
                onChange={(nextUrl) => updateSlide(selectedSlideIdx, { imageUrl: nextUrl })}
                companyName={company?.tradeName || 'Loja'}
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Texto Superior (Eyebrow)
                  </label>
                  <input
                    type="text"
                    value={activeSlide.eyebrow}
                    onChange={(e) => updateSlide(selectedSlideIdx, { eyebrow: e.target.value })}
                    placeholder="Ex.: Laboratório Fotográfico & Gráfica"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Contraste / Estilo do Slide
                  </label>
                  <select
                    value={activeSlide.theme}
                    onChange={(e) =>
                      updateSlide(selectedSlideIdx, {
                        theme: e.target.value as HeroSlideConfig['theme'],
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="light-editorial">Claro Editorial (Fundo claro + texto escuro)</option>
                    <option value="dark-studio">Escuro Studio (Fundo escuro + texto branco)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Título Principal (Destaque Grande)
                  </label>
                  <input
                    type="text"
                    value={activeSlide.headline}
                    onChange={(e) => updateSlide(selectedSlideIdx, { headline: e.target.value })}
                    placeholder="Ex.: OFERTAS"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Subtítulo de Impacto
                  </label>
                  <input
                    type="text"
                    value={activeSlide.subheadline}
                    onChange={(e) => updateSlide(selectedSlideIdx, { subheadline: e.target.value })}
                    placeholder="Ex.: ATÉ 30% OFF EM PERSONALIZADOS"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Descrição Curta
                </label>
                <textarea
                  rows={2}
                  value={activeSlide.description}
                  onChange={(e) => updateSlide(selectedSlideIdx, { description: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              {/* Primary & Secondary CTA buttons */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 border-t border-slate-200/70 pt-3 dark:border-slate-700/70">
                <div className="rounded-xl bg-slate-50/80 p-3 space-y-2 dark:bg-slate-900/40">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Botão Principal
                  </div>
                  <input
                    type="text"
                    value={activeSlide.primaryCta?.label || ''}
                    onChange={(e) =>
                      updateSlide(selectedSlideIdx, {
                        primaryCta: {
                          ...(activeSlide.primaryCta || { actionType: 'catalog' }),
                          label: e.target.value,
                        },
                      })
                    }
                    placeholder="Texto do botão (ex.: Comprar Agora)"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={activeSlide.primaryCta?.actionType || 'catalog'}
                      onChange={(e) =>
                        updateSlide(selectedSlideIdx, {
                          primaryCta: {
                            ...(activeSlide.primaryCta || { label: 'Ver Catálogo' }),
                            actionType: e.target.value as any,
                          },
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="catalog">Ir p/ Catálogo</option>
                      <option value="category">Filtrar Termo</option>
                      <option value="kits">Ver Kits</option>
                      <option value="whatsapp">Abrir WhatsApp</option>
                      <option value="account">Minha Conta</option>
                    </select>
                    <input
                      type="text"
                      value={activeSlide.primaryCta?.actionValue || ''}
                      onChange={(e) =>
                        updateSlide(selectedSlideIdx, {
                          primaryCta: {
                            ...(activeSlide.primaryCta || { label: 'Ver Catálogo', actionType: 'catalog' }),
                            actionValue: e.target.value,
                          },
                        })
                      }
                      placeholder="Termo/promo (opc.)"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50/80 p-3 space-y-2 dark:bg-slate-900/40">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Botão Secundário (opcional)
                  </div>
                  <input
                    type="text"
                    value={activeSlide.secondaryCta?.label || ''}
                    onChange={(e) =>
                      updateSlide(selectedSlideIdx, {
                        secondaryCta: e.target.value
                          ? {
                              ...(activeSlide.secondaryCta || { actionType: 'catalog' }),
                              label: e.target.value,
                            }
                          : undefined,
                      })
                    }
                    placeholder="Deixe vazio para ocultar"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={activeSlide.secondaryCta?.actionType || 'catalog'}
                      onChange={(e) =>
                        updateSlide(selectedSlideIdx, {
                          secondaryCta: {
                            label: activeSlide.secondaryCta?.label || 'Saiba Mais',
                            actionType: e.target.value as any,
                            actionValue: activeSlide.secondaryCta?.actionValue || '',
                          },
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="catalog">Ir p/ Catálogo</option>
                      <option value="category">Filtrar Termo</option>
                      <option value="kits">Ver Kits</option>
                      <option value="whatsapp">Abrir WhatsApp</option>
                      <option value="account">Minha Conta</option>
                    </select>
                    <input
                      type="text"
                      value={activeSlide.secondaryCta?.actionValue || ''}
                      onChange={(e) =>
                        updateSlide(selectedSlideIdx, {
                          secondaryCta: {
                            label: activeSlide.secondaryCta?.label || 'Saiba Mais',
                            actionType: activeSlide.secondaryCta?.actionType || 'catalog',
                            actionValue: e.target.value,
                          },
                        })
                      }
                      placeholder="Termo (opc.)"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* General Storefront Copy & Section Texts */}
          <div className="erp-glass-card rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Textos Institucionais da Loja Virtual
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Personalize a faixa de aviso superior, títulos das vitrines e mensagem do rodapé.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Faixa de Aviso / Promoção no Topo (deixe vazio para usar padrão)
                </label>
                <input
                  type="text"
                  value={config.announcementText || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, announcementText: e.target.value }))
                  }
                  placeholder="Ex.: Frete grátis acima de R$ 350 · Envie sua arte após o pagamento!"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Título da Vitrine Principal
                </label>
                <input
                  type="text"
                  value={config.showcaseTitle || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showcaseTitle: e.target.value }))
                  }
                  placeholder="Catálogo em Destaque"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Subtítulo da Vitrine Principal
                </label>
                <input
                  type="text"
                  value={config.showcaseSubtitle || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showcaseSubtitle: e.target.value }))
                  }
                  placeholder="Produtos físicos, personalizados e artes digitais"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Título da Seção de Kits
                </label>
                <input
                  type="text"
                  value={config.kitsBannerTitle || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, kitsBannerTitle: e.target.value }))
                  }
                  placeholder="Kits Gráficos & Combos"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Frase Institucional do Rodapé
                </label>
                <input
                  type="text"
                  value={config.footerTagline || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, footerTagline: e.target.value }))
                  }
                  placeholder="Qualidade premium em impressão, personalizados e atendimento direto."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Shipping Rules & Promotional Coupons (Per-Tenant SaaS Checkout Rules) */}
          <div className="erp-glass-card rounded-2xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3 dark:border-slate-700/70">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-emerald-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Regras de Frete & Cupons Promocionais da Loja
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Configuração exclusiva deste ID SaaS: aplicada automaticamente no checkout da loja virtual.
                  </p>
                </div>
              </div>
            </div>

            {/* Shipping rules grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Frete Padrão (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={shippingRules.standardFee}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      shippingRules: {
                        ...shippingRules,
                        standardFee: Math.max(0, Number(e.target.value)),
                      },
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Frete Grátis acima de (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={shippingRules.freeShippingMin}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      shippingRules: {
                        ...shippingRules,
                        freeShippingMin: Math.max(0, Number(e.target.value)),
                      },
                    }))
                  }
                  placeholder="0 = desativado"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={shippingRules.allowStorePickup !== false}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        shippingRules: {
                          ...shippingRules,
                          allowStorePickup: e.target.checked,
                        },
                      }))
                    }
                    className="rounded"
                  />
                  Permitir Retirada na Loja (Grátis)
                </label>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Observação de Entrega no Checkout (opcional)
                </label>
                <input
                  type="text"
                  value={shippingRules.estimatedDaysNote || ''}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      shippingRules: {
                        ...shippingRules,
                        estimatedDaysNote: e.target.value,
                      },
                    }))
                  }
                  placeholder="Ex.: Envio em até 2 dias úteis após aprovação da arte"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Coupons manager */}
            <div className="border-t border-slate-200/70 pt-4 space-y-3 dark:border-slate-700/70">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-indigo-600" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Cupons de Desconto ({coupons.length})
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <input
                  type="text"
                  placeholder="Código (ex.: VIP15)"
                  value={newCoupon.code}
                  onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs uppercase font-mono-num dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <select
                  value={newCoupon.discountType}
                  onChange={(e) =>
                    setNewCoupon({ ...newCoupon, discountType: e.target.value as 'percent' | 'fixed' })
                  }
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="percent">% Desconto</option>
                  <option value="fixed">R$ Fixo</option>
                </select>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  placeholder="Valor"
                  value={newCoupon.value}
                  onChange={(e) => setNewCoupon({ ...newCoupon, value: Number(e.target.value) })}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="number"
                  min={0}
                  step="1"
                  placeholder="Pedido mín. R$"
                  value={newCoupon.minSubtotal}
                  onChange={(e) => setNewCoupon({ ...newCoupon, minSubtotal: Number(e.target.value) })}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono-num dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="date"
                  title="Validade (opcional)"
                  value={newCoupon.expiresAt}
                  onChange={(e) => setNewCoupon({ ...newCoupon, expiresAt: e.target.value })}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddCoupon}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[var(--theme-accent)] hover:bg-[var(--theme-accent-hover)] px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar
                </button>
              </div>

              {coupons.length > 0 && (
                <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white/80 dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900/50">
                  {coupons.map((cpn) => (
                    <div
                      key={cpn.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-indigo-50 px-2 py-0.5 font-mono-num font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {cpn.code}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {cpn.discountType === 'percent'
                            ? `${cpn.value}% OFF`
                            : `R$ ${Number(cpn.value).toFixed(2)} OFF`}
                        </span>
                        {cpn.minSubtotal && cpn.minSubtotal > 0 ? (
                          <span className="text-[11px] text-slate-500">
                            · Mín. R$ {Number(cpn.minSubtotal).toFixed(2)}
                          </span>
                        ) : null}
                        {cpn.expiresAt ? (
                          <span className="text-[11px] text-slate-500">
                            · Validade: {cpn.expiresAt}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              coupons: (prev.coupons || []).map((x) =>
                                x.id === cpn.id ? { ...x, active: !x.active } : x,
                              ),
                            }))
                          }
                          className={`rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                            cpn.active
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                          }`}
                        >
                          {cpn.active ? 'Ativo' : 'Pausado'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((prev) => ({
                              ...prev,
                              coupons: (prev.coupons || []).filter((x) => x.id !== cpn.id),
                            }))
                          }
                          className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                          title="Excluir cupom"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
