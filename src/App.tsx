import React, { useCallback, useEffect, useState } from 'react';
import { authFetch, logOut } from './lib/firebase.ts';
import type { Category, Company, DbUser, Product } from './types.ts';
import { Storefront } from './components/Storefront.tsx';
import { ErpShell } from './components/erp/ErpShell.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { OfflineIndicator } from './components/PWAInstall.tsx';
import { ThemeProvider, useTheme } from './lib/theme.tsx';
import { ThemeCustomizerDrawer } from './components/ThemeCustomizerDrawer.tsx';

const ERP_ROLES = ['super_admin', 'admin', 'financeiro', 'comercial', 'estoque', 'producao'];

function AppContent() {
  const { prefs, syncCompanyDefaultAccent } = useTheme();
  const [loading, setLoading] = useState(true);
  const [company, setCompany] = useState<Company | null>(null);
  const [tenants, setTenants] = useState<Company[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<number>(1);
  const [user, setUser] = useState<DbUser | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [mode, setMode] = useState<'store' | 'erp'>('store');
  const [authModalMode, setAuthModalMode] = useState<'admin' | 'customer' | null>(null);
  const [error, setError] = useState('');

  const fetchBootstrap = useCallback(async (tenantOverride?: number) => {
    try {
      setError('');
      const headers: Record<string, string> = {};
      if (tenantOverride) headers['x-tenant-id'] = String(tenantOverride);
      const res = await authFetch('/api/bootstrap', { headers });
      if (!res.ok) throw new Error('Falha ao conectar ao servidor.');
      const data = await res.json();
      setCompany(data.company || null);
      setTenants(data.tenants || []);
      if (data.company?.id) {
        setActiveTenantId(data.company.id);
        syncCompanyDefaultAccent(data.company.primaryColor);
        document.documentElement.style.setProperty('--brand-accent', data.company.accentColor || '#111317');
      }
      setUser(data.user || null);
      setCategories(data.categories || []);
      setProducts(data.products || []);
    } catch (err: any) {
      setError(err.message || 'Erro de conexão com o banco de dados.');
    } finally {
      setLoading(false);
    }
  }, [syncCompanyDefaultAccent]);

  useEffect(() => {
    fetchBootstrap();
  }, [fetchBootstrap]);

  const canAccessErp = Boolean(user && ERP_ROLES.includes(user.role));

  const handleOpenAdminAccess = () => {
    if (canAccessErp) {
      setMode('erp');
    } else {
      setAuthModalMode('admin');
    }
  };

  const handleOpenCustomerLogin = () => {
    setAuthModalMode('customer');
  };

  const handleAuthSuccess = async (authenticatedUser: DbUser, targetMode: 'admin' | 'customer') => {
    setAuthModalMode(null);
    setUser(authenticatedUser);
    await fetchBootstrap(authenticatedUser.tenantId || activeTenantId);
    if (targetMode === 'admin' && ERP_ROLES.includes(authenticatedUser.role)) {
      setMode('erp');
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setUser(null);
    setMode('store');
    await fetchBootstrap(activeTenantId);
  };

  const handleSwitchTenant = async (newTenantId: number) => {
    setActiveTenantId(newTenantId);
    await fetchBootstrap(newTenantId);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center erp-canvas-bg">
        <div className="text-center space-y-2">
          <div
            className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin mx-auto"
            style={{ borderColor: `${prefs.accent} transparent ${prefs.accent} ${prefs.accent}` }}
          />
          <p className="text-xs font-medium text-slate-500">Carregando GrafikaOS...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {error && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-center gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="underline font-medium hover:text-amber-700 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {mode === 'erp' && canAccessErp && user ? (
        <ErpShell
          company={company}
          tenants={tenants}
          activeTenantId={activeTenantId}
          user={user}
          categories={categories}
          onSwitchTenant={handleSwitchTenant}
          onRefreshBootstrap={() => fetchBootstrap(activeTenantId)}
          onGoToStorefront={() => setMode('store')}
          onSignOut={handleSignOut}
        />
      ) : (
        <Storefront
          company={company}
          tenantId={activeTenantId}
          user={user}
          categories={categories}
          products={products}
          onOpenCustomerLogin={handleOpenCustomerLogin}
          onOpenAdminAccess={handleOpenAdminAccess}
          onSignOut={handleSignOut}
          canAccessErp={canAccessErp}
        />
      )}

      {authModalMode && (
        <AuthModal
          mode={authModalMode}
          companyName={company?.tradeName || 'Estúdio Croma'}
          brandPrimary={prefs.accent}
          onClose={() => setAuthModalMode(null)}
          onSuccess={handleAuthSuccess}
        />
      )}

      <ThemeCustomizerDrawer />
      <OfflineIndicator />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
