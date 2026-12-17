import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { ImageWithFallback } from './ImageWithFallback.tsx';

export interface HeroSlideAction {
  type: 'all' | 'kits' | 'promo' | 'search';
  query?: string;
}

interface HeroSlide {
  id: string;
  image: string;
  imageAlt: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  description: string;
  ctaLabel: string;
  secondaryLabel?: string;
  action: HeroSlideAction;
  secondaryAction?: HeroSlideAction;
  theme: 'light-editorial' | 'dark-studio';
}

const SLIDES: HeroSlide[] = [
  {
    id: 'photo-lab',
    image: '/src/assets/images/hero_corporate_photo_studio_1797518853723.jpg',
    imageAlt: 'Laboratório corporativo de restauração de fotos, revelação profissional e quadros fine art',
    eyebrow: 'Laboratório Fotográfico & Gráfica Corporativa',
    headline: 'OFERTAS',
    subheadline: 'ATÉ 30% OFF EM RESTAURAÇÃO & REVELAÇÃO',
    description:
      'Recuperação profissional de imagens antigas, fotos em alta definição e quadros fine art com aprovação digital online.',
    ctaLabel: 'Comprar Agora',
    secondaryLabel: 'Ver Restauração',
    action: { type: 'promo' },
    secondaryAction: { type: 'search', query: 'Restauração' },
    theme: 'light-editorial',
  },
  {
    id: 'magnets-badges',
    image: '/src/assets/images/prod_photo_magnets_badges_1797518851342.jpg',
    imageAlt: 'Ímãs fotográficos para geladeira e broches personalizados corporativos',
    eyebrow: 'Brindes & Materiais Fotográficos Sob Medida',
    headline: 'ÍMÃS & BROCHES',
    subheadline: 'PERSONALIZADOS PARA EMPRESAS E EVENTOS',
    description:
      'Ímãs de geladeira laminados, bottons e broches corporativos com corte preciso, brilho duradouro e entrega rápida.',
    ctaLabel: 'Personalizar Agora',
    secondaryLabel: 'Explorar Catálogo',
    action: { type: 'search', query: 'Ímã' },
    secondaryAction: { type: 'all' },
    theme: 'dark-studio',
  },
  {
    id: 'corporate-kits',
    image: '/src/assets/images/prod_branding_kit_1797516752249.jpg',
    imageAlt: 'Kits corporativos completos de papelaria gráfica e identidade visual',
    eyebrow: 'Cupom ARTE10 · 10% de Desconto + Frete Grátis acima de R$ 450',
    headline: 'KITS GRÁFICOS',
    subheadline: 'IDENTIDADE VISUAL & IMPRESSÃO PREMIUM',
    description:
      'Papelaria completa, cartões em verniz localizado, adesivos em vinil e artes digitais prontas para sua marca vender mais.',
    ctaLabel: 'Ver Kits Gráficos',
    secondaryLabel: 'Todos os Produtos',
    action: { type: 'kits' },
    secondaryAction: { type: 'all' },
    theme: 'dark-studio',
  },
];

interface StorefrontHeroSliderProps {
  onSlideAction: (action: HeroSlideAction) => void;
}

export const StorefrontHeroSlider: React.FC<StorefrontHeroSliderProps> = ({
  onSlideAction,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SLIDES.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused]);

  const goPrev = () => {
    setActiveIndex((prev) => (prev - 1 + SLIDES.length) % SLIDES.length);
  };

  const goNext = () => {
    setActiveIndex((prev) => (prev + 1) % SLIDES.length);
  };

  const current = SLIDES[activeIndex];
  const isLight = current.theme === 'light-editorial';

  return (
    <section
      aria-label="Campanhas em destaque"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative w-full overflow-hidden bg-[#2B323C] select-none"
    >
      <div className="relative h-[370px] sm:h-[440px] lg:h-[490px] w-full">
        {/* Background photography with smooth cross-fade + subtle Ken Burns zoom */}
        {SLIDES.map((slide, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={slide.id}
              aria-hidden={!isActive}
              className={`absolute inset-0 transition-opacity duration-500 ease-out ${
                isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
              }`}
            >
              <ImageWithFallback
                src={slide.image}
                alt={slide.imageAlt}
                className={`w-full h-full object-cover ${
                  slide.theme === 'light-editorial' ? 'grayscale-[35%] contrast-[0.92]' : ''
                } ${isActive ? 'animate-hero-kenburns' : ''}`}
              />
              {slide.theme === 'light-editorial' ? (
                <div className="absolute inset-0 bg-gradient-to-b from-white/75 via-white/78 to-white/72" />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-r from-[#1B2028]/88 via-[#1B2028]/72 to-[#1B2028]/55" />
              )}
            </div>
          );
        })}

        {/* Centered Campaign Content — Flatastic Editorial Impact */}
        <div className="relative z-20 h-full max-w-7xl mx-auto px-6 sm:px-10 lg:px-14 flex items-center justify-center text-center">
          <div
            key={current.id}
            className="max-w-3xl mx-auto space-y-4 sm:space-y-5 animate-store-fade-up"
          >
            <p
              className={`text-xs sm:text-sm font-semibold tracking-wide ${
                isLight ? 'text-[#2B323C]/80' : 'text-white/85'
              }`}
            >
              {current.eyebrow}
            </p>

            {/* Giant expressive display headline inspired by reference */}
            <h1
              className={`font-display text-5xl sm:text-7xl lg:text-[5.25rem] font-extrabold tracking-tight leading-[0.95] [text-wrap:balance] ${
                isLight ? 'text-[#2B323C]' : 'text-white'
              }`}
            >
              {current.headline}
            </h1>

            <p
              className={`font-display text-base sm:text-xl lg:text-2xl font-bold tracking-wide [text-wrap:balance] ${
                isLight ? 'text-[#2B323C]' : 'text-[#F5B041]'
              }`}
            >
              {current.subheadline}
            </p>

            <p
              className={`text-sm sm:text-base max-w-xl mx-auto leading-relaxed ${
                isLight ? 'text-zinc-700' : 'text-zinc-200'
              }`}
            >
              {current.description}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onSlideAction(current.action)}
                className="inline-flex items-center gap-2 rounded-[4px] bg-[#E74C3C] hover:bg-[#D63A2A] active:scale-[0.98] px-7 py-3.5 text-xs sm:text-sm font-bold tracking-wider uppercase text-white shadow-md transition-all duration-150 cursor-pointer whitespace-nowrap"
              >
                <span>{current.ctaLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              {current.secondaryLabel && current.secondaryAction && (
                <button
                  type="button"
                  onClick={() => onSlideAction(current.secondaryAction!)}
                  className={`inline-flex items-center gap-2 rounded-[4px] border px-6 py-3.5 text-xs sm:text-sm font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    isLight
                      ? 'border-[#2B323C]/30 bg-white/80 text-[#2B323C] hover:bg-[#2B323C] hover:text-white'
                      : 'border-white/35 bg-white/10 text-white hover:bg-white hover:text-[#2B323C]'
                  }`}
                >
                  {current.secondaryLabel}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Left / Right Carousel Arrows */}
        <button
          type="button"
          onClick={goPrev}
          aria-label="Slide anterior"
          className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-[4px] bg-[#2B323C]/70 hover:bg-[#E74C3C] text-white flex items-center justify-center transition-colors duration-150 cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={goNext}
          aria-label="Próximo slide"
          className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-30 w-10 h-10 sm:w-11 sm:h-11 rounded-[4px] bg-[#2B323C]/70 hover:bg-[#E74C3C] text-white flex items-center justify-center transition-colors duration-150 cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        {/* Top-Right Pause/Play toggle (replaces reference circular timer indicator with real control) */}
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? 'Retomar carrossel' : 'Pausar carrossel'}
          title={paused ? 'Retomar carrossel' : 'Pausar carrossel'}
          className="absolute top-4 right-4 z-30 w-9 h-9 rounded-full bg-[#2B323C]/65 hover:bg-[#2B323C] text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
        </button>

        {/* Bottom Indicator Dots */}
        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5">
          {SLIDES.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`Ir para banner ${idx + 1}`}
              className={`h-2.5 rounded-full transition-all duration-200 cursor-pointer ${
                idx === activeIndex
                  ? 'w-7 bg-[#E74C3C]'
                  : isLight
                    ? 'w-2.5 bg-[#2B323C]/30 hover:bg-[#2B323C]/60'
                    : 'w-2.5 bg-white/45 hover:bg-white/80'
              }`}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
