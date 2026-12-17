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
    headline: 'OFERTAS',
    subheadline: 'ATÉ 30% OFF EM RESTAURAÇÃO & REVELAÇÃO',
    description:
      'Recuperação profissional de imagens antigas, fotos em alta definição e quadros fine art com aprovação digital online.',
    primaryCta: { label: 'Comprar Agora', actionType: 'catalog', actionValue: 'promo' },
    secondaryCta: { label: 'Ver Restauração', actionType: 'category', actionValue: 'Restauração' },
    theme: 'light-editorial',
    active: true,
  },
  {
    id: 'magnets-badges',
    imageUrl: '/src/assets/images/prod_photo_magnets_badges_1797518851342.jpg',
    eyebrow: 'Brindes & Materiais Fotográficos Sob Medida',
    headline: 'ÍMÃS & BROCHES',
    subheadline: 'PERSONALIZADOS PARA EMPRESAS E EVENTOS',
    description:
      'Ímãs de geladeira laminados, bottons e broches corporativos com corte preciso, brilho duradouro e entrega rápida.',
    primaryCta: { label: 'Personalizar Agora', actionType: 'category', actionValue: 'Ímã' },
    secondaryCta: { label: 'Explorar Catálogo', actionType: 'catalog', actionValue: '' },
    theme: 'dark-studio',
    active: true,
  },
  {
    id: 'corporate-kits',
    imageUrl: '/src/assets/images/prod_branding_kit_1797516752249.jpg',
    eyebrow: 'Cupom ARTE10 · 10% de Desconto + Frete Grátis acima de R$ 450',
    headline: 'KITS GRÁFICOS',
    subheadline: 'IDENTIDADE VISUAL & IMPRESSÃO PREMIUM',
    description:
      'Papelaria completa, cartões em verniz localizado, adesivos em vinil e artes digitais prontas para sua marca vender mais.',
    primaryCta: { label: 'Ver Kits Gráficos', actionType: 'kits', actionValue: '' },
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
  brandPrimary = '#E74C3C',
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
      className={`relative w-full overflow-hidden bg-[#2B323C] select-none ${
        compactPreview ? 'rounded-2xl border border-slate-200/80 shadow-md' : ''
      }`}
    >
      <div
        className={`relative w-full ${
          compactPreview ? 'h-[280px] sm:h-[320px]' : 'h-[370px] sm:h-[440px] lg:h-[490px]'
        }`}
      >
        {/* Background photography with configurable animation */}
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
                  slide.theme === 'light-editorial' ? 'grayscale-[35%] contrast-[0.92]' : ''
                } ${isActive && animationStyle === 'kenburns' ? 'animate-hero-kenburns' : ''}`}
              />
              {slide.theme === 'light-editorial' ? (
                <div className="absolute inset-0 bg-gradient-to-b from-white/75 via-white/78 to-white/72" />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-r from-[#1B2028]/88 via-[#1B2028]/72 to-[#1B2028]/55" />
              )}
            </div>
          );
        })}

        {/* Centered Campaign Content */}
        <div className="relative z-20 h-full max-w-7xl mx-auto px-6 sm:px-10 lg:px-14 flex items-center justify-center text-center">
          <div
            key={`${current.id}-${activeIndex}`}
            className={`max-w-3xl mx-auto ${compactPreview ? 'space-y-2.5' : 'space-y-4 sm:space-y-5'} ${
              animationStyle === 'none' ? '' : 'animate-store-fade-up'
            }`}
          >
            {current.eyebrow && (
              <p
                className={`text-xs sm:text-sm font-semibold tracking-wide ${
                  isLight ? 'text-[#2B323C]/80' : 'text-white/85'
                }`}
              >
                {current.eyebrow}
              </p>
            )}

            <h1
              className={`font-display font-extrabold tracking-tight leading-[0.95] [text-wrap:balance] ${
                compactPreview
                  ? 'text-3xl sm:text-5xl'
                  : 'text-5xl sm:text-7xl lg:text-[5.25rem]'
              } ${isLight ? 'text-[#2B323C]' : 'text-white'}`}
            >
              {current.headline || 'SUA MARCA AQUI'}
            </h1>

            {current.subheadline && (
              <p
                className={`font-display font-bold tracking-wide [text-wrap:balance] ${
                  compactPreview ? 'text-sm sm:text-base' : 'text-base sm:text-xl lg:text-2xl'
                } ${isLight ? 'text-[#2B323C]' : 'text-[#F5B041]'}`}
              >
                {current.subheadline}
              </p>
            )}

            {current.description && (
              <p
                className={`max-w-xl mx-auto leading-relaxed ${
                  compactPreview ? 'text-xs line-clamp-2' : 'text-sm sm:text-base'
                } ${isLight ? 'text-zinc-700' : 'text-zinc-200'}`}
              >
                {current.description}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {current.primaryCta?.label && (
                <button
                  type="button"
                  onClick={() => onSlideAction(mapCtaToAction(current.primaryCta))}
                  style={{ backgroundColor: brandPrimary }}
                  className={`inline-flex items-center gap-2 rounded-[4px] hover:brightness-95 active:scale-[0.98] font-bold tracking-wider uppercase text-white shadow-md transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    compactPreview ? 'px-4 py-2 text-[11px]' : 'px-7 py-3.5 text-xs sm:text-sm'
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
                  className={`inline-flex items-center gap-2 rounded-[4px] border font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    compactPreview ? 'px-4 py-2 text-[11px]' : 'px-6 py-3.5 text-xs sm:text-sm'
                  } ${
                    isLight
                      ? 'border-[#2B323C]/30 bg-white/80 text-[#2B323C] hover:bg-[#2B323C] hover:text-white'
                      : 'border-white/35 bg-white/10 text-white hover:bg-white hover:text-[#2B323C]'
                  }`}
                >
                  {current.secondaryCta.label}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Left / Right Carousel Arrows */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Slide anterior"
              className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-30 w-9 h-9 sm:w-11 sm:h-11 rounded-[4px] bg-[#2B323C]/70 hover:bg-[#111317] text-white flex items-center justify-center transition-colors duration-150 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Próximo slide"
              className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-30 w-9 h-9 sm:w-11 sm:h-11 rounded-[4px] bg-[#2B323C]/70 hover:bg-[#111317] text-white flex items-center justify-center transition-colors duration-150 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Retomar carrossel' : 'Pausar carrossel'}
              title={paused ? 'Retomar carrossel' : 'Pausar carrossel'}
              className="absolute top-4 right-4 z-30 w-9 h-9 rounded-full bg-[#2B323C]/65 hover:bg-[#2B323C] text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>

            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5">
              {slides.map((s, idx) => (
                <button
                  key={s.id || idx}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Ir para banner ${idx + 1}`}
                  style={idx === activeIndex ? { backgroundColor: brandPrimary } : undefined}
                  className={`h-2.5 rounded-full transition-all duration-200 cursor-pointer ${
                    idx === activeIndex
                      ? 'w-7'
                      : isLight
                        ? 'w-2.5 bg-[#2B323C]/30 hover:bg-[#2B323C]/60'
                        : 'w-2.5 bg-white/45 hover:bg-white/80'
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
