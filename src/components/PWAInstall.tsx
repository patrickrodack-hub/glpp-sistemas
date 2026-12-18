import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Laptop,
  Monitor,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import type { Company } from '../types.ts';
import { buildTenantUrl, syncTenantInBrowserUrl } from '../lib/api.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type DetectedOS =
  | 'ios-safari'
  | 'ios-other'
  | 'android'
  | 'windows'
  | 'macos'
  | 'linux';

export function detectClientOS(): {
  os: DetectedOS;
  isIOS: boolean;
  isIPad: boolean;
  isMobile: boolean;
  label: string;
} {
  if (typeof window === 'undefined') {
    return { os: 'windows', isIOS: false, isIPad: false, isMobile: false, label: 'Computador' };
  }
  const ua = window.navigator.userAgent || '';
  const uaLower = ua.toLowerCase();
  const platform = (window.navigator.platform || '').toLowerCase();
  const maxTouch = window.navigator.maxTouchPoints || 0;

  // Detect iOS including iPadOS 13+ (which reports MacIntel + touch points > 1)
  const isIPhoneOrIPod = /iphone|ipod/.test(uaLower);
  const isIPad = /ipad/.test(uaLower) || (platform === 'macintel' && maxTouch > 1);
  const isIOS = isIPhoneOrIPod || isIPad;

  if (isIOS) {
    // Check if running inside Safari (not Chrome/Firefox/Edge/Instagram/Facebook/WhatsApp WebView)
    const isOtherIOSBrowser =
      /crios|fxios|edgios|opios|fban|fbav|instagram|whatsapp|line|gsa/i.test(ua);
    const isSafari = /safari/i.test(ua) && !isOtherIOSBrowser;
    return {
      os: isSafari ? 'ios-safari' : 'ios-other',
      isIOS: true,
      isIPad,
      isMobile: true,
      label: isIPad ? 'iPad (iOS)' : 'iPhone (iOS)',
    };
  }

  if (/android/.test(uaLower)) {
    return { os: 'android', isIOS: false, isIPad: false, isMobile: true, label: 'Android' };
  }
  if (/mac os x|macintosh/.test(uaLower)) {
    return { os: 'macos', isIOS: false, isIPad: false, isMobile: false, label: 'macOS' };
  }
  if (/linux/.test(uaLower)) {
    return { os: 'linux', isIOS: false, isIPad: false, isMobile: false, label: 'Linux' };
  }
  return { os: 'windows', isIOS: false, isIPad: false, isMobile: false, label: 'Windows' };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [clientInfo] = useState(() => detectClientOS());

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    ...clientInfo,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

interface PWAInstallButtonProps {
  compact?: boolean;
  company?: Company | null;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  company = null,
  className = '',
}) => {
  const { isInstallable, isInstalled, os, isIOS, isIPad, isMobile, label, install } = usePWAInstall();
  const [modalOpen, setModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) return null;

  const brandName = (company?.tradeName || company?.legalName || 'Aplicativo').trim();
  const exclusiveTenantUrl = buildTenantUrl(company?.id);
  const previewIcon = company?.appIconUrl
    ? company.appIconUrl
    : company?.id
      ? `/api/company/icon?tenant=${company.id}`
      : '/pwa-192x192.png';

  const handleClick = async () => {
    if (company?.id) {
      syncTenantInBrowserUrl(company.id);
    }
    if (isInstallable) {
      const ok = await install();
      if (!ok) setModalOpen(true);
      return;
    }
    setModalOpen(true);
  };

  const handleCopyCurrentLink = async () => {
    const linkToCopy = buildTenantUrl(company?.id);
    try {
      await navigator.clipboard.writeText(linkToCopy);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = linkToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 2500);
      } catch {
        // Clipboard fallback ignored
      }
    }
  };

  const OsIcon = isMobile ? Smartphone : os === 'macos' ? Laptop : Monitor;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={`Instalar ${brandName} em ${label}`}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/85 hover:bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${className}`}
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <OsIcon className="w-3.5 h-3.5 text-[var(--brand-accent,#2563EB)]" />
        )}
        <span>
          {compact ? 'Instalar App' : `Instalar App (${label})`}
        </span>
      </button>

      {modalOpen && (
        <div
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-14 w-14 rounded-[14px] border border-slate-200 bg-slate-50 shadow-sm overflow-hidden flex items-center justify-center shrink-0 dark:border-slate-700 dark:bg-slate-800">
                  <img
                    src={previewIcon}
                    alt={`Ícone ${brandName}`}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <OsIcon className="w-3 h-3" /> Sistema detectado: {label}
                  </span>
                  <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white truncate">
                    Instalar {brandName}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Cria o ícone oficial na {isMobile ? 'Tela Inicial' : 'Área de Trabalho'} com acesso em tela cheia.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-800 cursor-pointer dark:hover:bg-slate-800"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* SaaS Tenant Exclusive Link Banner */}
            {company?.id && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/70 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Link exclusivo vinculado ao ID SaaS #{company.id}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCurrentLink}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer dark:text-blue-400"
                  >
                    {copiedUrl ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedUrl ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
                <p className="font-mono-num text-[11px] text-slate-800 dark:text-slate-200 break-all select-all">
                  {exclusiveTenantUrl}
                </p>
              </div>
            )}

            {/* OS-Specific Instructions */}
            {isInstallable ? (
              <div className="space-y-3 rounded-xl bg-emerald-50/80 border border-emerald-200 p-4 dark:bg-emerald-950/30 dark:border-emerald-800/60">
                <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
                  Seu navegador em <strong>{label}</strong> está pronto para instalar <strong>{brandName}</strong> instantaneamente com o ícone configurado da empresa.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setModalOpen(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-xs font-bold text-white shadow-sm cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Instalar Aplicativo Agora
                </button>
              </div>
            ) : os === 'ios-safari' ? (
              <div className="space-y-3 rounded-xl bg-slate-50 border border-slate-200 p-4 dark:bg-slate-800/60 dark:border-slate-700">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Instalação oficial no {isIPad ? 'iPad' : 'iPhone'} (Safari):
                </p>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                      1
                    </span>
                    <span>
                      Toque no botão{' '}
                      <strong className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 border border-slate-300 text-blue-600 dark:bg-slate-900">
                        <Share className="w-3 h-3" /> Compartilhar
                      </strong>{' '}
                      na {isIPad ? 'barra superior direita' : 'barra inferior'} do Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                      2
                    </span>
                    <span>
                      Role o menu para baixo e toque em{' '}
                      <strong className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 border border-slate-300 text-slate-900 dark:bg-slate-900 dark:text-white">
                        <PlusSquare className="w-3 h-3" /> Adicionar à Tela de Início
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                      3
                    </span>
                    <span>
                      Confirme tocando em <strong>Adicionar</strong> no canto superior direito. O ícone de <strong>{brandName}</strong> será criado na sua Tela Inicial!
                    </span>
                  </li>
                </ol>
              </div>
            ) : os === 'ios-other' ? (
              <div className="space-y-3 rounded-xl bg-amber-50 border border-amber-200 p-4 dark:bg-amber-950/30 dark:border-amber-800/60">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Atenção no iOS (iPhone / iPad):
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  A Apple permite instalar aplicativos na Tela de Início apenas pelo navegador <strong>Safari</strong> (você está acessando por outro navegador ou aplicativo).
                </p>
                <ol className="space-y-1.5 text-xs text-amber-900 dark:text-amber-200 list-decimal pl-4">
                  <li>Toque no botão abaixo para copiar o link exato desta empresa.</li>
                  <li>Abra o navegador <strong>Safari</strong> e cole o link na barra de endereço.</li>
                  <li>Toque em <strong>Compartilhar</strong> → <strong>Adicionar à Tela de Início</strong>.</li>
                </ol>
                <button
                  type="button"
                  onClick={handleCopyCurrentLink}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 py-2.5 text-xs font-bold text-white cursor-pointer"
                >
                  {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedUrl ? 'Link copiado! Agora cole no Safari' : 'Copiar Link para Abrir no Safari'}
                </button>
              </div>
            ) : os === 'android' ? (
              <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-4 dark:bg-slate-800/60 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                <p className="font-bold text-slate-900 dark:text-white">
                  Instalação no Android (Chrome / Edge / Samsung Internet):
                </p>
                <ol className="space-y-2 list-decimal pl-4">
                  <li>
                    Toque no menu <strong>⋮ (três pontinhos)</strong> no canto superior direito do navegador.
                  </li>
                  <li>
                    Selecione <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.
                  </li>
                  <li>
                    Confirme em <strong>Instalar</strong> para criar o ícone de <strong>{brandName}</strong> no seu celular.
                  </li>
                </ol>
              </div>
            ) : os === 'macos' ? (
              <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-4 dark:bg-slate-800/60 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                <p className="font-bold text-slate-900 dark:text-white">
                  Instalação no macOS (Chrome, Edge ou Safari):
                </p>
                <ol className="space-y-2 list-decimal pl-4">
                  <li>
                    No <strong>Chrome / Edge</strong>: clique no ícone de instalação <strong>⊕ / Computador com seta</strong> no canto direito da barra de endereço e clique em <strong>Instalar</strong>.
                  </li>
                  <li>
                    No <strong>Safari (macOS Sonoma+)</strong>: clique no menu <strong>Arquivo → Adicionar ao Dock...</strong> para fixar o ícone de <strong>{brandName}</strong> no Dock.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl bg-slate-50 border border-slate-200 p-4 dark:bg-slate-800/60 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200">
                <p className="font-bold text-slate-900 dark:text-white">
                  Instalação no {label} (Chrome / Edge):
                </p>
                <ol className="space-y-2 list-decimal pl-4">
                  <li>
                    Clique no ícone de <strong>Instalar Aplicativo</strong> localizado no lado direito da barra de endereço do navegador (ou abra o menu <strong>⋮ → Salvar e compartilhar → Instalar</strong>).
                  </li>
                  <li>
                    Confirme em <strong>Instalar</strong>. O atalho com o ícone oficial de <strong>{brandName}</strong> será criado na Área de Trabalho e no Menu Iniciar.
                  </li>
                </ol>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {!isIOS && (
                <button
                  type="button"
                  onClick={handleCopyCurrentLink}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:text-slate-300"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUrl ? 'Link copiado' : 'Copiar link'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="ml-auto rounded-xl bg-slate-900 hover:bg-slate-800 px-5 py-2 text-xs font-bold text-white cursor-pointer dark:bg-white dark:text-slate-900"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      Modo Offline — Exibindo dados em cache.
    </div>
  );
};
