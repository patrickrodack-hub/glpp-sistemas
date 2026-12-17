import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Erro inesperado ao renderizar a interface.';
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[GrafikaOS ErrorBoundary]', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleClearCacheAndReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((reg) => reg.unregister()));
      }
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
      window.sessionStorage.removeItem('grafikaos_asset_recovery');
    } catch {
      // Ignore cleanup errors and proceed with reload
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6FA] p-6 text-[#111317]">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
          <div className="space-y-1">
            <span className="inline-block rounded-md bg-rose-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-rose-700">
              Recuperação do Sistema
            </span>
            <h1 className="text-lg font-bold text-slate-900">
              Ocorreu um erro ao abrir a tela
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Isso geralmente acontece após uma atualização quando o navegador mantém arquivos antigos em cache. Clique abaixo para limpar o cache e recarregar.
            </p>
          </div>

          {this.state.errorMessage && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] font-mono text-slate-700 break-words">
              {this.state.errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleClearCacheAndReload}
              className="flex-1 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
            >
              Limpar Cache e Recarregar
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Tentar Novamente
            </button>
          </div>
        </div>
      </div>
    );
  }
}
