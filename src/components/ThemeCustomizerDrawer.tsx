import React, { useEffect, useState } from 'react';
import {
  Check,
  Droplets,
  Moon,
  Palette,
  PanelLeft,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  THEME_PALETTES,
  useTheme,
  type GlassLevel,
  type SidebarStyle,
} from '../lib/theme.tsx';

export const ThemeCustomizerDrawer: React.FC = () => {
  const {
    prefs,
    isDark,
    customizerOpen,
    setCustomizerOpen,
    setMode,
    setAccent,
    setGlassLevel,
    setSidebarStyle,
    resetDefaults,
  } = useTheme();

  const [hexInput, setHexInput] = useState(prefs.accent);

  useEffect(() => {
    setHexInput(prefs.accent);
  }, [prefs.accent]);

  useEffect(() => {
    if (!customizerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCustomizerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customizerOpen, setCustomizerOpen]);

  if (!customizerOpen) return null;

  const handleHexChange = (val: string) => {
    setHexInput(val);
    if (/^#[0-9A-Fa-f]{6}$/.test(val.trim())) {
      setAccent(val.trim());
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Personalização de aparência e cores"
    >
      {/* Translucent Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs transition-opacity"
        onClick={() => setCustomizerOpen(false)}
      />

      {/* Frosted Glass Drawer */}
      <aside
        className={`relative z-10 w-full max-w-[390px] h-full flex flex-col border-l shadow-2xl animate-store-drawer overflow-hidden ${
          isDark
            ? 'bg-slate-950/82 text-slate-100 border-white/12'
            : 'bg-white/82 text-slate-900 border-white/75'
        }`}
        style={{
          backdropFilter: 'blur(26px)',
          WebkitBackdropFilter: 'blur(26px)',
        }}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
            isDark ? 'border-white/10' : 'border-slate-200/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-md shrink-0"
              style={{
                background: `linear-gradient(135deg, ${prefs.accent}, rgba(15,23,42,0.85))`,
              }}
            >
              <Palette className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display font-bold text-sm leading-tight">
                Personalizar Aparência
              </h2>
              <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Tema, paleta de cores e transparência em tempo real
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCustomizerOpen(false)}
            aria-label="Fechar personalização"
            className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
              isDark
                ? 'text-slate-400 hover:text-white hover:bg-white/10'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-900/5'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* 1. Light / Dark Mode Selector */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3
                className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" style={{ color: prefs.accent }} />
                Modo do Sistema
              </h3>
              <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {isDark ? 'Escuro Translúcido' : 'Claro Translúcido'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* Light Mode Card */}
              <button
                type="button"
                onClick={() => setMode('light')}
                className={`group text-left rounded-2xl p-3 border transition-all cursor-pointer ${
                  !isDark
                    ? 'ring-2 ring-offset-1 shadow-md'
                    : 'border-white/12 bg-white/5 hover:bg-white/10'
                }`}
                style={
                  !isDark
                    ? {
                        borderColor: prefs.accent,
                        backgroundColor: 'rgba(255,255,255,0.9)',
                        boxShadow: `0 6px 20px -6px ${prefs.accent}55`,
                      }
                    : undefined
                }
              >
                {/* Mini Visual Preview */}
                <div className="h-14 rounded-xl bg-gradient-to-br from-slate-100 via-slate-50 to-indigo-50/70 border border-slate-200/80 p-1.5 flex gap-1.5 mb-2.5 overflow-hidden">
                  <div className="w-4 rounded-md bg-slate-900/85 flex flex-col gap-1 p-0.5">
                    <span
                      className="w-full h-1.5 rounded-xs"
                      style={{ backgroundColor: prefs.accent }}
                    />
                    <span className="w-full h-1 rounded-xs bg-white/25" />
                    <span className="w-full h-1 rounded-xs bg-white/20" />
                  </div>
                  <div className="flex-1 flex flex-col gap-1">
                    <div className="h-2.5 rounded-sm bg-white/80 border border-white" />
                    <div className="flex-1 grid grid-cols-2 gap-1">
                      <div className="rounded-sm bg-white/80 border border-white" />
                      <div
                        className="rounded-sm border border-white/70"
                        style={{ backgroundColor: `${prefs.accent}22` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold">
                    <Sun className="w-3.5 h-3.5 text-amber-500" />
                    Claro
                  </span>
                  {!isDark && (
                    <span
                      className="w-4 h-4 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: prefs.accent }}
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
              </button>

              {/* Dark Mode Card */}
              <button
                type="button"
                onClick={() => setMode('dark')}
                className={`group text-left rounded-2xl p-3 border transition-all cursor-pointer ${
                  isDark
                    ? 'ring-2 ring-offset-1 ring-offset-slate-950 shadow-md'
                    : 'border-slate-200/80 bg-white/60 hover:bg-white/90'
                }`}
                style={
                  isDark
                    ? {
                        borderColor: prefs.accent,
                        backgroundColor: 'rgba(15,23,42,0.85)',
                        boxShadow: `0 6px 20px -6px ${prefs.accent}66`,
                      }
                    : undefined
                }
              >
                {/* Mini Visual Preview */}
                <div className="h-14 rounded-xl bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 border border-white/10 p-1.5 flex gap-1.5 mb-2.5 overflow-hidden">
                  <div className="w-4 rounded-md bg-white/10 flex flex-col gap-1 p-0.5">
                    <span
                      className="w-full h-1.5 rounded-xs"
                      style={{ backgroundColor: prefs.accent }}
                    />
                    <span className="w-full h-1 rounded-xs bg-white/20" />
                    <span className="w-full h-1 rounded-xs bg-white/15" />
                  </div>
                  <div className="flex-1 flex flex-col gap-1">
                    <div className="h-2.5 rounded-sm bg-white/10 border border-white/10" />
                    <div className="flex-1 grid grid-cols-2 gap-1">
                      <div className="rounded-sm bg-white/10 border border-white/10" />
                      <div
                        className="rounded-sm border border-white/15"
                        style={{ backgroundColor: `${prefs.accent}44` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold">
                    <Moon className="w-3.5 h-3.5 text-indigo-400" />
                    Escuro
                  </span>
                  {isDark && (
                    <span
                      className="w-4 h-4 rounded-full flex items-center justify-center text-white"
                      style={{ backgroundColor: prefs.accent }}
                    >
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
              </button>
            </div>
          </section>

          {/* 2. Color Palette Picker */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3
                className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                <Palette className="w-3.5 h-3.5" style={{ color: prefs.accent }} />
                Paleta de Cores
              </h3>
              <span className="font-mono-num text-[11px] font-semibold opacity-75">
                {prefs.accent}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2.5">
              {THEME_PALETTES.map((preset) => {
                const selected = prefs.accent.toUpperCase() === preset.hex.toUpperCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setAccent(preset.hex)}
                    title={preset.name}
                    aria-label={preset.name}
                    className={`group relative h-11 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                      selected
                        ? 'scale-105 ring-2 ring-offset-2 shadow-lg'
                        : 'hover:scale-105 opacity-90 hover:opacity-100'
                    } ${isDark ? 'ring-offset-slate-950' : 'ring-offset-white'}`}
                    style={{
                      background: `linear-gradient(135deg, ${preset.hex}, ${preset.secondaryHex})`,
                      ...(selected ? { ['--tw-ring-color' as string]: preset.hex } : {}),
                    }}
                  >
                    {selected && (
                      <Check className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Freeform Custom Color Picker */}
            <div
              className={`rounded-2xl p-3 border flex items-center justify-between gap-3 ${
                isDark
                  ? 'bg-white/6 border-white/12'
                  : 'bg-white/70 border-slate-200/80'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <label className="relative w-9 h-9 rounded-xl overflow-hidden cursor-pointer border border-white/30 shadow-xs shrink-0">
                  <input
                    type="color"
                    value={prefs.accent}
                    onChange={(e) => setAccent(e.target.value)}
                    aria-label="Escolher cor personalizada"
                    className="absolute inset-0 w-14 h-14 -top-2 -left-2 cursor-pointer"
                  />
                </label>
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight">Cor Personalizada</p>
                  <p className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Escolha qualquer tonalidade livremente
                  </p>
                </div>
              </div>
              <input
                type="text"
                value={hexInput}
                onChange={(e) => handleHexChange(e.target.value)}
                maxLength={7}
                aria-label="Código hexadecimal da cor"
                className={`w-[84px] rounded-xl border px-2.5 py-1.5 text-xs font-mono-num uppercase text-center focus:outline-none ${
                  isDark
                    ? 'bg-slate-900/80 border-white/15 text-white'
                    : 'bg-white/90 border-slate-200 text-slate-900'
                }`}
              />
            </div>
          </section>

          {/* 3. Glass Transparency Level */}
          <section className="space-y-2.5">
            <h3
              className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              <Droplets className="w-3.5 h-3.5" style={{ color: prefs.accent }} />
              Intensidade da Transparência (Vidro)
            </h3>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'subtle', label: 'Sutil', desc: 'Mais sólido' },
                  { id: 'balanced', label: 'Equilibrada', desc: 'Recomendado' },
                  { id: 'crystal', label: 'Cristal', desc: 'Mais translúcido' },
                ] as { id: GlassLevel; label: string; desc: string }[]
              ).map((opt) => {
                const active = prefs.glassLevel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setGlassLevel(opt.id)}
                    className={`rounded-xl px-2.5 py-2.5 text-center border transition-all cursor-pointer ${
                      active
                        ? 'text-white shadow-md'
                        : isDark
                          ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                          : 'bg-white/65 border-slate-200/80 text-slate-700 hover:bg-white'
                    }`}
                    style={
                      active
                        ? {
                            backgroundColor: prefs.accent,
                            borderColor: prefs.accent,
                          }
                        : undefined
                    }
                  >
                    <p className="text-xs font-bold leading-tight">{opt.label}</p>
                    <p
                      className={`text-[10px] mt-0.5 ${
                        active ? 'text-white/85' : isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. Sidebar Translucent Style */}
          <section className="space-y-2.5">
            <h3
              className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" style={{ color: prefs.accent }} />
              Estilo do Menu Lateral (ERP)
            </h3>

            <div className="space-y-2">
              {(
                [
                  {
                    id: 'dark-glass',
                    label: 'Vidro Grafite Escuro',
                    desc: 'Contraste executivo com translucidez fumê',
                  },
                  {
                    id: 'adaptive-glass',
                    label: 'Vidro Adaptativo (Claro/Escuro)',
                    desc: 'Acompanha automaticamente o modo claro ou escuro',
                  },
                  {
                    id: 'tinted-glass',
                    label: 'Vidro Colorido pela Paleta',
                    desc: 'Menu translúcido tingido com a cor escolhida',
                  },
                ] as { id: SidebarStyle; label: string; desc: string }[]
              ).map((opt) => {
                const active = prefs.sidebarStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSidebarStyle(opt.id)}
                    className={`w-full text-left rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-3 transition-all cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-white/12 border-white/25'
                          : 'bg-white/95 border-slate-300 shadow-xs'
                        : isDark
                          ? 'bg-white/4 border-white/10 hover:bg-white/8'
                          : 'bg-white/55 border-slate-200/70 hover:bg-white/85'
                    }`}
                    style={active ? { borderColor: prefs.accent } : undefined}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">{opt.label}</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {opt.desc}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                        active
                          ? 'text-white border-transparent'
                          : isDark
                            ? 'border-white/20'
                            : 'border-slate-300'
                      }`}
                      style={active ? { backgroundColor: prefs.accent } : undefined}
                    >
                      {active && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-3.5 border-t flex items-center justify-between gap-2 ${
            isDark ? 'border-white/10 bg-white/[0.03]' : 'border-slate-200/70 bg-white/50'
          }`}
        >
          <button
            type="button"
            onClick={resetDefaults}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              isDark
                ? 'text-slate-300 hover:text-white hover:bg-white/10'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-900/5'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar padrão
          </button>

          <button
            type="button"
            onClick={() => setCustomizerOpen(false)}
            className="rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 transition-opacity cursor-pointer"
            style={{ backgroundColor: prefs.accent }}
          >
            Concluir
          </button>
        </div>
      </aside>
    </div>
  );
};
