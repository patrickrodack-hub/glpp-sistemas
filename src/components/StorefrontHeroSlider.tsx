import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import type { HeroSlideConfig, WebsiteConfig } from '../types.ts';

export interface HeroSlideAction {
  type: 'all' | 'kits' | 'promo' | 'search' | 'account' | 'whatsapp';
  query?: string;
}

export const DEFAULT_HERO_SLIDES: HeroSlideConfig[] = [
  {
    id: 'photo-lab',
    imageUrl: '/src/assets/images/hero_corporate_photo_studio_1797518853723.jpg',
    eyebrow: 'Laboratório Fotográfico & Gráfica Corporativa',
    headline: 'Restauração & Revelação',
    subheadline: 'Até 30% off em fotos profissionais e quadros fine art',
    description:
      'Recuperação cuidadosa de imagens antigas, impressão em alta definição e quadros com aprovação digital online.',
    primaryCta: { label: 'Ver Ofertas', actionType: 'catalog', actionValue: 'promo' },
    secondaryCta: { label: 'Explorar Restauração', actionType: 'category', actionValue: 'Restauração' },
    theme: 'light-editorial',
    active: true,
  },
  {
    id: 'magnets-badges',
    imageUrl: '/src/assets/images/prod_photo_magnets_badges_1797518851342.jpg',
    eyebrow: 'Brindes & Materiais Fotográficos Sob Medida',
    headline: 'Ímãs & Broches',
    subheadline: 'Personalizados para marcas, eventos e lembranças',
    description:
      'Ímãs de geladeira laminados, bottons e broches corporativos com corte preciso, brilho duradouro e entrega ágil.',
    primaryCta: { label: 'Personalizar Agora', actionType: 'category', actionValue: 'Ímã' },
    secondaryCta: { label: 'Ver Catálogo', actionType: 'catalog', actionValue: '' },
    theme: 'dark-studio',
    active: true,
  },
  {
    id: 'corporate-kits',
    imageUrl: '/src/assets/images/prod_branding_kit_1797516752249.jpg',
    eyebrow: 'Cupom ARTE10 · 10% de Desconto + Frete Grátis acima de R$ 450',
    headline: 'Kits Gráficos Premium',
    subheadline: 'Identidade visual completa pronta para vender mais',
    description:
      'Papelaria sob medida, cartões em verniz localizado, adesivos em vinil e artes digitais produzidos com acabamento editorial.',
    primaryCta: { label: 'Conhecer Kits', actionType: 'kits', actionValue: '' },
    secondaryCta: { label: 'Todos os Produtos', actionType: 'catalog', actionValue: '' },
    theme: 'dark-studio',
    active: true,
  },
];

export function parseWebsiteConfig(json?: string | null): WebsiteConfig {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as WebsiteConfig) : {};
  } catch {
    return {};
  }
}

function mapCtaToAction(cta?: { actionType?: string; actionValue?: string }): HeroSlideAction {
  if (!cta) return { type: 'all' };
  switch (cta.actionType) {
    case 'kits':
      return { type: 'kits' };
    case 'category':
      return cta.actionValue ? { type: 'search', query: cta.actionValue } : { type: 'all' };
    case 'account':
      return { type: 'account' };
    case 'whatsapp':
      return { type: 'whatsapp' };
    case 'catalog':
    default:
      if (cta.actionValue === 'promo') return { type: 'promo' };
      return { type: 'all' };
  }
}

interface StorefrontHeroSliderProps {
  onSlideAction: (action: HeroSlideAction) => void;
  websiteConfig?: WebsiteConfig;
  brandPrimary?: string;
  compactPreview?: boolean;
}

export const StorefrontHeroSlider: React.FC<StorefrontHeroSliderProps> = ({
  onSlideAction,
  websiteConfig,
  brandPrimary = '#7C3AED',
  compactPreview = false,
}) => {
  const slides = useMemo(() => {
    const configured = websiteConfig?.heroSlides?.filter((s) => s.active !== false);
    if (configured && configured.length > 0) return configured;
    return DEFAULT_HERO_SLIDES;
  }, [websiteConfig]);

  const animationStyle = websiteConfig?.heroAnimationStyle || 'kenburns';
  const autoplayMs = Math.max(3, Math.min(20, Number(websiteConfig?.heroAutoplaySeconds || 6))) * 1000;

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [slides.length, activeIndex]);

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, autoplayMs);
    return () => window.clearInterval(timer);
  }, [paused, slides.length, autoplayMs]);

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  };

  const current = slides[activeIndex] || slides[0];
  const isLight = current.theme === 'light-editorial';

  return (
    <section
      aria-label="Campanhas em destaque"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`relative w-full overflow-hidden bg-slate-900 select-none ${
        compactPreview ? 'rounded-2xl border border-slate-200/80 shadow-md' : ''
      }`}
    >
      <div
        className={`relative w-full ${
          compactPreview ? 'h-[260px] sm:h-[300px]' : 'h-[340px] sm:h-[385px] lg:h-[420px]'
        }`}
      >
        {/* Vibrant background photography with balanced scrims (no grayscale washout) */}
        {slides.map((slide, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={slide.id || idx}
              aria-hidden={!isActive}
              className={`absolute inset-0 ${
                animationStyle === 'none' ? '' : 'transition-opacity duration-500 ease-out'
              } ${isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}
            >
              <ImageWithFallback
                src={slide.imageUrl || DEFAULT_HERO_SLIDES[0].imageUrl}
                alt={slide.headline || 'Banner'}
                className={`w-full h-full object-cover ${
                  isActive && animationStyle === 'kenburns' ? 'animate-hero-kenburns' : ''
                }`}
              />
              {slide.theme === 'light-editorial' ? (
                <div className="absolute inset-0 bg-gradient-to-r from-white/92 via-white/80 to-white/45" />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/88 via-slate-950/68 to-slate-950/35" />
              )}
            </div>
          );
        })}

        {/* Editorial Left-Aligned Content (reveals vibrant imagery on the right) */}
        <div className="relative z-20 h-full max-w-7xl mx-auto px-6 sm:px-10 lg:px-14 flex items-center">
          <div
            key={`${current.id}-${activeIndex}`}
            className={`max-w-2xl ${compactPreview ? 'space-y-2' : 'space-y-3.5 sm:space-y-4'} ${
              animationStyle === 'none' ? '' : 'animate-store-fade-up'
            }`}
          >
            {current.eyebrow && (
              <p
                className={`text-xs sm:text-sm font-medium ${
                  isLight ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                {current.eyebrow}
              </p>
            )}

            <h1
              className={`font-display font-bold tracking-tight leading-[1.06] [text-wrap:balance] ${
                compactPreview
                  ? 'text-2xl sm:text-4xl'
                  : 'text-3xl sm:text-5xl lg:text-[3.5rem]'
              } ${isLight ? 'text-slate-950' : 'text-white'}`}
            >
              {current.headline || 'Sua Marca em Destaque'}
            </h1>

            {current.subheadline && (
              <p
                className={`font-display font-semibold [text-wrap:balance] ${
                  compactPreview ? 'text-sm sm:text-base' : 'text-base sm:text-xl'
                }`}
                style={{ color: isLight ? brandPrimary : '#E2E8F0' }}
              >
                {current.subheadline}
              </p>
            )}

            {current.description && (
              <p
                className={`max-w-xl leading-relaxed ${
                  compactPreview ? 'text-xs line-clamp-2' : 'text-sm sm:text-[15px]'
                } ${isLight ? 'text-slate-700' : 'text-slate-200/90'}`}
              >
                {current.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {current.primaryCta?.label && (
                <button
                  type="button"
                  onClick={() => onSlideAction(mapCtaToAction(current.primaryCta))}
                  style={{ backgroundColor: brandPrimary }}
                  className={`inline-flex items-center gap-2 rounded-xl hover:brightness-95 active:scale-[0.98] font-semibold text-white shadow-md transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    compactPreview ? 'px-4 py-2 text-xs' : 'px-6 py-3 text-xs sm:text-sm'
                  }`}
                >
                  <span>{current.primaryCta.label}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              {current.secondaryCta?.label && (
                <button
                  type="button"
                  onClick={() => onSlideAction(mapCtaToAction(current.secondaryCta))}
                  className={`inline-flex items-center gap-2 rounded-xl border font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    compactPreview ? 'px-4 py-2 text-xs' : 'px-5 py-3 text-xs sm:text-sm'
                  } ${
                    isLight
                      ? 'border-slate-300 bg-white/85 text-slate-800 hover:bg-slate-900 hover:border-slate-900 hover:text-white'
                      : 'border-white/30 bg-white/10 backdrop-blur-xs text-white hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {current.secondaryCta.label}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Subtle Carousel Controls */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Slide anterior"
              className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-slate-950/45 hover:bg-slate-950/75 backdrop-blur-xs text-white items-center justify-center transition-colors duration-150 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Próximo slide"
              className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-slate-950/45 hover:bg-slate-950/75 backdrop-blur-xs text-white items-center justify-center transition-colors duration-150 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Retomar carrossel' : 'Pausar carrossel'}
              title={paused ? 'Retomar carrossel' : 'Pausar carrossel'}
              className="absolute top-4 right-4 z-30 w-9 h-9 rounded-full bg-slate-950/45 hover:bg-slate-950/75 backdrop-blur-xs text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>

            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
              {slides.map((s, idx) => (
                <button
                  key={s.id || idx}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Ir para banner ${idx + 1}`}
                  style={idx === activeIndex ? { backgroundColor: brandPrimary } : undefined}
                  className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                    idx === activeIndex
                      ? 'w-7'
                      : isLight
                        ? 'w-2 bg-slate-900/25 hover:bg-slate-900/55'
                        : 'w-2 bg-white/45 hover:bg-white/80'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
};
