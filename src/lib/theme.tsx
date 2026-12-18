import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type GlassLevel = 'subtle' | 'balanced' | 'crystal';
export type SidebarStyle = 'dark-glass' | 'adaptive-glass' | 'tinted-glass';

export interface ThemePalettePreset {
  id: string;
  name: string;
  hex: string;
  secondaryHex: string;
}

export const THEME_PALETTES: ThemePalettePreset[] = [
  { id: 'violet', name: 'Violeta Estúdio', hex: '#7C3AED', secondaryHex: '#4F46E5' },
  { id: 'cobalt', name: 'Azul Cobalto', hex: '#2563EB', secondaryHex: '#0284C7' },
  { id: 'emerald', name: 'Esmeralda', hex: '#059669', secondaryHex: '#0D9488' },
  { id: 'coral', name: 'Coral Criativo', hex: '#E74C3C', secondaryHex: '#EA580C' },
  { id: 'indigo', name: 'Índigo Real', hex: '#4F46E5', secondaryHex: '#7C3AED' },
  { id: 'cyan', name: 'Ciano Tech', hex: '#0891B2', secondaryHex: '#2563EB' },
  { id: 'amber', name: 'Âmbar Dourado', hex: '#D97706', secondaryHex: '#EA580C' },
  { id: 'magenta', name: 'Rosa Magenta', hex: '#DB2777', secondaryHex: '#9333EA' },
  { id: 'teal', name: 'Turquesa Studio', hex: '#0D9488', secondaryHex: '#059669' },
  { id: 'slate', name: 'Grafite Clássico', hex: '#334155', secondaryHex: '#475569' },
];

export interface ThemePreferences {
  mode: ThemeMode;
  accent: string;
  glassLevel: GlassLevel;
  sidebarStyle: SidebarStyle;
  userCustomizedAccent: boolean;
}

const STORAGE_KEY_PREFIX = 'grafikaos_theme_prefs_v1';

const DEFAULT_PREFS: ThemePreferences = {
  mode: 'light',
  accent: '#7C3AED',
  glassLevel: 'balanced',
  sidebarStyle: 'dark-glass',
  userCustomizedAccent: false,
};

function getInitialThemeTenantId(): number {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw =
      params.get('tenant') ||
      params.get('tenantId') ||
      window.sessionStorage.getItem('grafikaos_locked_tenant_id') ||
      window.localStorage.getItem('grafikaos_locked_tenant_id');
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  } catch {
    // Ignore storage/URL issues
  }
  return 1;
}

function getStorageKeyForTenant(tenantId: number): string {
  return `${STORAGE_KEY_PREFIX}_t_${tenantId}`;
}

function normalizeHex(input: string): string {
  const clean = (input || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(clean)) {
    const r = clean[1];
    const g = clean[2];
    const b = clean[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return DEFAULT_PREFS.accent;
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const h = normalizeHex(hex).slice(1);
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function darkenHex(hex: string, factor = 0.85): string {
  const [r, g, b] = hexToRgbTuple(hex);
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n * factor)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function readStoredPrefs(tenantId: number, fallbackAccent?: string | null): ThemePreferences {
  try {
    const raw =
      window.localStorage.getItem(getStorageKeyForTenant(tenantId)) ||
      (tenantId === 1 ? window.localStorage.getItem(STORAGE_KEY_PREFIX) : null);
    if (!raw) {
      return {
        ...DEFAULT_PREFS,
        accent: fallbackAccent ? normalizeHex(fallbackAccent) : DEFAULT_PREFS.accent,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      mode: parsed.mode === 'dark' ? 'dark' : 'light',
      accent: parsed.userCustomizedAccent
        ? normalizeHex(parsed.accent || DEFAULT_PREFS.accent)
        : fallbackAccent
          ? normalizeHex(fallbackAccent)
          : normalizeHex(parsed.accent || DEFAULT_PREFS.accent),
      glassLevel:
        parsed.glassLevel === 'subtle' || parsed.glassLevel === 'crystal'
          ? parsed.glassLevel
          : 'balanced',
      sidebarStyle:
        parsed.sidebarStyle === 'adaptive-glass' || parsed.sidebarStyle === 'tinted-glass'
          ? parsed.sidebarStyle
          : 'dark-glass',
      userCustomizedAccent: Boolean(parsed.userCustomizedAccent),
    };
  } catch {
    return {
      ...DEFAULT_PREFS,
      accent: fallbackAccent ? normalizeHex(fallbackAccent) : DEFAULT_PREFS.accent,
    };
  }
}

interface ThemeContextValue {
  prefs: ThemePreferences;
  isDark: boolean;
  customizerOpen: boolean;
  setCustomizerOpen: (open: boolean) => void;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  setAccent: (hex: string) => void;
  setGlassLevel: (level: GlassLevel) => void;
  setSidebarStyle: (style: SidebarStyle) => void;
  syncCompanyDefaultAccent: (hex?: string | null) => void;
  syncTenantTheme: (tenantId: number, defaultAccent?: string | null) => void;
  resetDefaults: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeTenantId, setThemeTenantId] = useState<number>(() => getInitialThemeTenantId());
  const [prefs, setPrefs] = useState<ThemePreferences>(() =>
    readStoredPrefs(getInitialThemeTenantId()),
  );
  const [customizerOpen, setCustomizerOpen] = useState(false);

  // Apply CSS variables and root attributes immediately on every theme change
  useEffect(() => {
    const root = document.documentElement;
    const accent = normalizeHex(prefs.accent);
    const accentHover = darkenHex(accent, 0.86);
    const [r, g, b] = hexToRgbTuple(accent);

    root.setAttribute('data-theme', prefs.mode);
    root.setAttribute('data-glass', prefs.glassLevel);
    root.setAttribute('data-sidebar-style', prefs.sidebarStyle);
    root.classList.toggle('dark', prefs.mode === 'dark');

    root.style.setProperty('--theme-accent', accent);
    root.style.setProperty('--theme-accent-hover', accentHover);
    root.style.setProperty('--theme-accent-rgb', `${r}, ${g}, ${b}`);
    root.style.setProperty('--brand-primary', accent);
    root.style.setProperty(
      '--brand-gradient',
      `linear-gradient(135deg, ${accent} 0%, ${accentHover} 100%)`,
    );
    root.style.setProperty('--store-coral', accent);
    root.style.setProperty('--store-coral-hover', accentHover);

    // Glass transparency & frosted blur tokens (always translucent)
    const glassMap: Record<
      GlassLevel,
      {
        blur: string;
        lightCardAlpha: string;
        darkCardAlpha: string;
        lightTopbarAlpha: string;
        darkTopbarAlpha: string;
        sidebarDarkAlpha: string;
        sidebarLightAlpha: string;
      }
    > = {
      subtle: {
        blur: '12px',
        lightCardAlpha: '0.88',
        darkCardAlpha: '0.82',
        lightTopbarAlpha: '0.84',
        darkTopbarAlpha: '0.82',
        sidebarDarkAlpha: '0.94',
        sidebarLightAlpha: '0.88',
      },
      balanced: {
        blur: '18px',
        lightCardAlpha: '0.74',
        darkCardAlpha: '0.68',
        lightTopbarAlpha: '0.72',
        darkTopbarAlpha: '0.70',
        sidebarDarkAlpha: '0.86',
        sidebarLightAlpha: '0.76',
      },
      crystal: {
        blur: '26px',
        lightCardAlpha: '0.58',
        darkCardAlpha: '0.52',
        lightTopbarAlpha: '0.56',
        darkTopbarAlpha: '0.54',
        sidebarDarkAlpha: '0.74',
        sidebarLightAlpha: '0.60',
      },
    };

    const gTokens = glassMap[prefs.glassLevel];
    root.style.setProperty('--glass-blur', gTokens.blur);
    root.style.setProperty('--glass-light-card-alpha', gTokens.lightCardAlpha);
    root.style.setProperty('--glass-dark-card-alpha', gTokens.darkCardAlpha);
    root.style.setProperty('--glass-light-topbar-alpha', gTokens.lightTopbarAlpha);
    root.style.setProperty('--glass-dark-topbar-alpha', gTokens.darkTopbarAlpha);
    root.style.setProperty('--glass-sidebar-dark-alpha', gTokens.sidebarDarkAlpha);
    root.style.setProperty('--glass-sidebar-light-alpha', gTokens.sidebarLightAlpha);

    try {
      window.localStorage.setItem(getStorageKeyForTenant(themeTenantId), JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs, themeTenantId]);

  const setMode = useCallback((mode: ThemeMode) => {
    setPrefs((prev) => ({ ...prev, mode }));
  }, []);

  const toggleMode = useCallback(() => {
    setPrefs((prev) => ({ ...prev, mode: prev.mode === 'dark' ? 'light' : 'dark' }));
  }, []);

  const setAccent = useCallback((hex: string) => {
    setPrefs((prev) => ({
      ...prev,
      accent: normalizeHex(hex),
      userCustomizedAccent: true,
    }));
  }, []);

  const setGlassLevel = useCallback((glassLevel: GlassLevel) => {
    setPrefs((prev) => ({ ...prev, glassLevel }));
  }, []);

  const setSidebarStyle = useCallback((sidebarStyle: SidebarStyle) => {
    setPrefs((prev) => ({ ...prev, sidebarStyle }));
  }, []);

  const syncCompanyDefaultAccent = useCallback((hex?: string | null) => {
    if (!hex) return;
    setPrefs((prev) => {
      if (prev.userCustomizedAccent) return prev;
      return { ...prev, accent: normalizeHex(hex) };
    });
  }, []);

  const syncTenantTheme = useCallback((tenantId: number, defaultAccent?: string | null) => {
    if (!Number.isInteger(tenantId) || tenantId <= 0) return;
    setThemeTenantId(tenantId);
    setPrefs(readStoredPrefs(tenantId, defaultAccent));
  }, []);

  const resetDefaults = useCallback(() => {
    setPrefs({ ...DEFAULT_PREFS });
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        prefs,
        isDark: prefs.mode === 'dark',
        customizerOpen,
        setCustomizerOpen,
        setMode,
        toggleMode,
        setAccent,
        setGlassLevel,
        setSidebarStyle,
        syncCompanyDefaultAccent,
        syncTenantTheme,
        resetDefaults,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
