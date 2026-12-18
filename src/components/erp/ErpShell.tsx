import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Boxes,
  Building2,
  Calculator,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Database,
  Factory,
  FileBarChart2,
  FileText,
  Globe,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  Moon,
  Package,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  ShoppingBag,
  Store,
  Sun,
  Target,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useTheme } from '../../lib/theme.tsx';
import type { Category, Company, DbUser } from '../../types.ts';
import { ErpDashboard } from './ErpDashboard.tsx';
import {
  PricingModule,
  ProductsAndKitsModule,
  RawMaterialsAndStockModule,
} from './CatalogAndStockModules.tsx';
import {
  CustomersModule,
  ProductionModule,
  PurchaseOrdersModule,
  QuotesModule,
  SalesOrdersModule,
  SuppliersModule,
} from './CommercialAndProductionModules.tsx';
import {
  BudgetPlanningModule,
  CompanySettingsModule,
  FinanceModule,
  ReportsModule,
  SecurityAndUsersModule,
  SuperAdminSaasModule,
} from './FinanceReportsAndAdminModules.tsx';
import { PWAInstallButton } from '../PWAInstall.tsx';
import { OutlookInboxModule } from './OutlookInboxModule.tsx';
import { WebsiteBuilderModule } from './WebsiteBuilderModule.tsx';
import { BackupModule } from './BackupModule.tsx';
import { SellersAndCommissionsModule } from './SellersAndCommissionsModule.tsx';
import { ErpGlobalSearchButton, ErpNotificationBell } from './ErpCommandAndNotifications.tsx';
import { apiFetch } from '../../lib/api.ts';

interface ErpShellProps {
  company: Company | null;
  tenants: Company[];
  activeTenantId: number;
  user: DbUser;
  categories: Category[];
  onSwitchTenant: (id: number) => void;
  onRefreshBootstrap: () => Promise<void>;
  onGoToStorefront: () => void;
  onSignOut: () => void;
}

interface NavItem {
  id: string;
  label: string;
  group: string;
  icon: React.FC<{ className?: string }>;
  roles: DbUser['role'][];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Principal', icon: LayoutDashboard, roles: ['super_admin', 'admin', 'financeiro', 'comercial', 'estoque', 'producao'] },
  { id: 'messages', label: 'Caixa de Mensagens', group: 'Comercial', icon: Mail, roles: ['super_admin', 'admin', 'comercial', 'producao'] },
  { id: 'orders', label: 'Pedidos de Venda', group: 'Comercial', icon: ShoppingBag, roles: ['super_admin', 'admin', 'comercial', 'financeiro', 'producao', 'estoque'] },
  { id: 'sellers', label: 'Vendedores & Comissões', group: 'Comercial', icon: Award, roles: ['super_admin', 'admin', 'comercial', 'financeiro'] },
  { id: 'quotes', label: 'Orçamentos', group: 'Comercial', icon: FileText, roles: ['super_admin', 'admin', 'comercial'] },
  { id: 'customers', label: 'Clientes', group: 'Comercial', icon: Users, roles: ['super_admin', 'admin', 'comercial', 'financeiro'] },
  { id: 'products', label: 'Produtos & Kits', group: 'Catálogo & Estoque', icon: Package, roles: ['super_admin', 'admin', 'estoque', 'comercial'] },
  { id: 'pricing', label: 'Preços & Tabelas', group: 'Catálogo & Estoque', icon: Calculator, roles: ['super_admin', 'admin', 'comercial', 'financeiro'] },
  { id: 'raw-materials', label: 'Matérias-Primas', group: 'Catálogo & Estoque', icon: Boxes, roles: ['super_admin', 'admin', 'estoque', 'producao'] },
  { id: 'suppliers', label: 'Fornecedores', group: 'Suprimentos & Prod.', icon: Truck, roles: ['super_admin', 'admin', 'estoque', 'financeiro'] },
  { id: 'purchases', label: 'Pedidos de Compra', group: 'Suprimentos & Prod.', icon: ClipboardList, roles: ['super_admin', 'admin', 'estoque', 'financeiro'] },
  { id: 'production', label: 'Produção Gráfica', group: 'Suprimentos & Prod.', icon: Factory, roles: ['super_admin', 'admin', 'producao', 'comercial'] },
  { id: 'finance', label: 'Financeiro & Caixa', group: 'Gestão Financeira', icon: Wallet, roles: ['super_admin', 'admin', 'financeiro'] },
  { id: 'budgets', label: 'Orçamento & Metas', group: 'Gestão Financeira', icon: Target, roles: ['super_admin', 'admin', 'financeiro'] },
  { id: 'reports', label: 'Relatórios & Notas', group: 'Gestão Financeira', icon: FileBarChart2, roles: ['super_admin', 'admin', 'financeiro', 'comercial', 'estoque', 'producao'] },
  { id: 'website', label: 'Web Site & Banners', group: 'Administração', icon: LayoutTemplate, roles: ['super_admin', 'admin'] },
  { id: 'company', label: 'Empresa & PIX', group: 'Administração', icon: Building2, roles: ['super_admin', 'admin'] },
  { id: 'security', label: 'Usuários & Auditoria', group: 'Administração', icon: Shield, roles: ['super_admin', 'admin'] },
  { id: 'backup', label: 'Backup & Segurança', group: 'Administração', icon: Database, roles: ['super_admin', 'admin'] },
  { id: 'superadmin', label: 'SaaS Multiempresa', group: 'Superadmin', icon: Globe, roles: ['super_admin'] },
];

export const ErpShell: React.FC<ErpShellProps> = ({
  company,
  tenants,
  activeTenantId,
  user,
  categories,
  onSwitchTenant,
  onRefreshBootstrap,
  onGoToStorefront,
  onSignOut,
}) => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ counts?: { inboxUnread?: number } }>('/messages')
      .then((res) => {
        if (active && typeof res?.counts?.inboxUnread === 'number') {
          setUnreadMessagesCount(res.counts.inboxUnread);
        }
      })
      .catch(() => {
        // User may not have messages module permission
      });
    return () => {
      active = false;
    };
  }, [activeTenantId]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [userMenuOpen]);

  const { prefs, isDark, toggleMode, setCustomizerOpen } = useTheme();
  const brandColor = prefs.accent || company?.primaryColor || '#7C3AED';
  const isLightAdaptiveSidebar = !isDark && prefs.sidebarStyle === 'adaptive-glass';

  const customPermissions: string[] = (() => {
    try {
      const parsed = JSON.parse(user.permissionsJson || '[]');
      return Array.isArray(parsed) ? parsed.map((p) => String(p)) : [];
    } catch {
      return [];
    }
  })();

  const visibleNav = useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (user.role === 'super_admin') return true;
        if (item.id === 'superadmin') return false;
        if (customPermissions.length > 0) {
          return customPermissions.includes('*') || customPermissions.includes(item.id);
        }
        return item.roles.includes(user.role);
      }),
    [user.role, user.permissionsJson],
  );

  const groups = Array.from(new Set(visibleNav.map((i) => i.group)));
  const activeNavObj = visibleNav.find((i) => i.id === activeTab) || visibleNav[0];
  const effectiveTab = activeNavObj?.id || 'dashboard';
  const userInitial = (user.name || user.username || 'U').trim().slice(0, 1).toUpperCase();
  const userFirstName = (user.name || user.username).split(' ')[0];

  const renderContent = () => {
    switch (effectiveTab) {
      case 'dashboard':
        return <ErpDashboard company={company} tenantId={activeTenantId} onNavigate={setActiveTab} />;
      case 'messages':
        return (
          <OutlookInboxModule
            company={company}
            onUnreadCountChange={setUnreadMessagesCount}
          />
        );
      case 'products':
        return (
          <ProductsAndKitsModule
            company={company}
            tenantId={activeTenantId}
            categories={categories}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        );
      case 'raw-materials':
        return <RawMaterialsAndStockModule company={company} tenantId={activeTenantId} />;
      case 'pricing':
        return <PricingModule company={company} tenantId={activeTenantId} />;
      case 'customers':
        return <CustomersModule company={company} tenantId={activeTenantId} />;
      case 'suppliers':
        return <SuppliersModule tenantId={activeTenantId} />;
      case 'quotes':
        return <QuotesModule company={company} tenantId={activeTenantId} />;
      case 'orders':
        return <SalesOrdersModule company={company} tenantId={activeTenantId} />;
      case 'sellers':
        return <SellersAndCommissionsModule company={company} tenantId={activeTenantId} />;
      case 'purchases':
        return <PurchaseOrdersModule company={company} tenantId={activeTenantId} />;
      case 'production':
        return <ProductionModule company={company} tenantId={activeTenantId} />;
      case 'finance':
        return <FinanceModule company={company} tenantId={activeTenantId} />;
      case 'budgets':
        return <BudgetPlanningModule company={company} tenantId={activeTenantId} />;
      case 'reports':
        return <ReportsModule company={company} tenantId={activeTenantId} />;
      case 'website':
        return (
          <WebsiteBuilderModule
            company={company}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        );
      case 'company':
        return (
          <CompanySettingsModule
            company={company}
            tenantId={activeTenantId}
            onRefreshBootstrap={onRefreshBootstrap}
          />
        );
      case 'security':
        return <SecurityAndUsersModule tenantId={activeTenantId} currentUser={user} />;
      case 'backup':
        return <BackupModule company={company} tenantId={activeTenantId} />;
      case 'superadmin':
        return (
          <SuperAdminSaasModule
            activeTenantId={activeTenantId}
            onSwitchTenant={(id) => {
              onSwitchTenant(id);
              setActiveTab('dashboard');
            }}
          />
        );
      default:
        return <ErpDashboard company={company} tenantId={activeTenantId} onNavigate={setActiveTab} />;
    }
  };

  return (
    <div className="min-h-screen flex erp-canvas-bg text-slate-900">
      {/* ============================================================ */}
      {/* FLOATING GLASSMORPHIC DESKTOP SIDEBAR (STREAMLINED)          */}
      {/* ============================================================ */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 sticky top-3 h-[calc(100vh-1.5rem)] my-3 ml-3 rounded-2xl erp-glass-sidebar border shadow-[0_20px_50px_-12px_rgba(15,23,42,0.34)] transition-all duration-200 ease-out overflow-hidden ${
          isLightAdaptiveSidebar
            ? 'text-slate-700 border-white/85'
            : 'text-slate-200 border-white/12'
        } ${sidebarCollapsed ? 'w-[76px]' : 'w-[260px]'}`}
      >
        {/* Brand Header + Collapse Toggle */}
        <div
          className={`h-16 px-4 flex items-center justify-between border-b ${
            isLightAdaptiveSidebar ? 'border-slate-200/70' : 'border-white/10'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {company?.logoUrl ? (
              <div className="w-8 h-8 rounded-xl bg-white/95 border border-white/25 p-1 flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
                <img
                  src={company.logoUrl}
                  alt={company.tradeName || 'Logo'}
                  className="max-w-full max-h-full object-contain"
                />
              </div>
            ) : (
              <span
                className="w-8 h-8 rounded-xl flex items-center justify-center text-white text-xs font-extrabold shrink-0 shadow-sm"
                style={{
                  background: `linear-gradient(135deg, ${brandColor}, #1E293B)`,
                }}
              >
                {(company?.tradeName || 'E').slice(0, 1).toUpperCase()}
              </span>
            )}
            {!sidebarCollapsed && (
              <span
                className={`font-display font-bold text-sm truncate tracking-tight ${
                  isLightAdaptiveSidebar ? 'text-slate-900' : 'text-white'
                }`}
              >
                {company?.tradeName || company?.legalName || `Empresa #${activeTenantId}`}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isLightAdaptiveSidebar
                ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-900/5'
                : 'text-slate-400 hover:text-white hover:bg-white/10'
            }`}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Multi-tenant selector for SuperAdmin */}
        {!sidebarCollapsed && user.role === 'super_admin' && tenants.length > 1 && (
          <div
            className={`px-3.5 py-3 border-b ${
              isLightAdaptiveSidebar ? 'border-slate-200/70' : 'border-white/10'
            }`}
          >
            <label
              className={`block text-[11px] font-medium mb-1.5 ${
                isLightAdaptiveSidebar ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              Empresa Ativa
            </label>
            <select
              value={activeTenantId}
              onChange={(e) => onSwitchTenant(Number(e.target.value))}
              className={`w-full rounded-xl border text-xs px-2.5 py-2 focus:outline-none ${
                isLightAdaptiveSidebar
                  ? 'bg-white/70 border-slate-200 text-slate-900'
                  : 'bg-white/8 border-white/15 text-white focus:border-white/30'
              }`}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id} className="bg-slate-900 text-white">
                  {t.tradeName}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Dynamic Navigation Menu (clean, focused, zero redundant search input) */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-4">
          {groups.map((grp) => (
            <div key={grp}>
              {!sidebarCollapsed && (
                <p
                  className={`px-3 mb-1.5 text-[11px] font-medium ${
                    isLightAdaptiveSidebar ? 'text-slate-400' : 'text-slate-400/75'
                  }`}
                >
                  {grp}
                </p>
              )}
              <div className="space-y-0.5">
                {visibleNav
                  .filter((item) => item.group === grp)
                  .map((item) => {
                    const Icon = item.icon;
                    const active = effectiveTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={sidebarCollapsed ? item.label : undefined}
                        onClick={() => setActiveTab(item.id)}
                        className={`group relative w-full flex items-center ${
                          sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                        } py-2 rounded-xl text-xs font-medium transition-all duration-150 cursor-pointer whitespace-nowrap ${
                          active
                            ? isLightAdaptiveSidebar
                              ? 'bg-white/95 text-slate-900 shadow-xs ring-1 ring-slate-200/80 font-semibold'
                              : 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] font-semibold'
                            : isLightAdaptiveSidebar
                              ? 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                              : 'text-slate-300/85 hover:text-white hover:bg-white/8'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                              active
                                ? 'text-white shadow-xs'
                                : isLightAdaptiveSidebar
                                  ? 'bg-slate-900/5 text-slate-500 group-hover:text-slate-900 group-hover:bg-slate-900/10'
                                  : 'bg-white/5 text-slate-400 group-hover:text-white group-hover:bg-white/10'
                            }`}
                            style={
                              active
                                ? {
                                    backgroundColor: brandColor,
                                    boxShadow: `0 4px 12px -2px ${brandColor}66`,
                                  }
                                : undefined
                            }
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!sidebarCollapsed && item.id === 'messages' && unreadMessagesCount > 0 ? (
                          <span
                            className="ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold font-mono-num text-white shrink-0"
                            style={{ backgroundColor: brandColor }}
                          >
                            {unreadMessagesCount}
                          </span>
                        ) : !sidebarCollapsed && active ? (
                          <ChevronRight
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isLightAdaptiveSidebar ? 'text-slate-500' : 'text-white/70'
                            }`}
                          />
                        ) : null}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>

        {/* Single Purposeful Sidebar Footer: Abrir Loja Virtual */}
        <div
          className={`p-3 border-t ${
            isLightAdaptiveSidebar
              ? 'border-slate-200/70 bg-white/40'
              : 'border-white/10 bg-white/[0.03]'
          }`}
        >
          <button
            type="button"
            onClick={onGoToStorefront}
            title={sidebarCollapsed ? 'Abrir Loja Virtual' : undefined}
            className={`w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold shadow-xs transition-all duration-150 cursor-pointer active:scale-[0.98] ${
              isLightAdaptiveSidebar
                ? 'text-white hover:opacity-95'
                : 'bg-white/95 hover:bg-white text-slate-900'
            } ${sidebarCollapsed ? 'px-2' : 'px-3'}`}
            style={isLightAdaptiveSidebar ? { backgroundColor: brandColor } : undefined}
          >
            <Store className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Abrir Loja Virtual</span>}
          </button>
        </div>
      </aside>

      {/* ============================================================ */}
      {/* MAIN WORKSPACE AREA WITH EXECUTIVE CLEAN TOP BAR             */}
      {/* ============================================================ */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 erp-glass-topbar border-b border-white/70 shadow-[0_2px_16px_rgba(15,23,42,0.04)] px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          {/* Left: Mobile Drawer Button + Contextual Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/80 border border-slate-200/80 text-slate-700 cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="font-semibold text-slate-900 whitespace-nowrap">
                {company?.tradeName || 'ERP'}
              </span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-500 truncate hidden md:inline">
                {activeNavObj?.group}
              </span>
              <span className="text-slate-300 hidden md:inline">/</span>
              <span className="text-slate-900 font-semibold truncate">
                {activeNavObj?.label}
              </span>
            </div>
          </div>

          {/* Right: Strictly 3 Uncluttered Executive Controls (Search · Bell · User Menu) */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Global ERP Quick Search (Ctrl+K) */}
            <ErpGlobalSearchButton
              tenantId={activeTenantId}
              currency={company?.currency}
              modules={visibleNav.map((m) => ({ id: m.id, label: m.label, group: m.group }))}
              onNavigate={setActiveTab}
            />

            {/* Real-time ERP Notification Bell */}
            <ErpNotificationBell tenantId={activeTenantId} onNavigate={setActiveTab} />

            {/* User & Workspace Preferences Dropdown (Theme, Personalize, PWA, Storefront, Sign Out) */}
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                aria-expanded={userMenuOpen}
                aria-label="Menu do usuário e preferências"
                className="inline-flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-xl border border-slate-200/90 bg-white/85 hover:bg-white text-xs font-semibold text-slate-800 shadow-xs transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <span
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                  style={{ backgroundColor: brandColor }}
                >
                  {userInitial}
                </span>
                <span className="hidden sm:inline max-w-[100px] truncate">{userFirstName}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                    userMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white shadow-xl py-2 z-50 animate-store-modal">
                  <div className="px-4 py-2.5 border-b border-slate-100">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {user.name || user.username}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {user.username} · {user.role === 'super_admin' ? 'Desenvolvedor' : user.role}
                    </p>
                  </div>

                  <div className="py-1.5 px-1.5 space-y-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => toggleMode()}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {isDark ? (
                          <Sun className="w-4 h-4 text-amber-500" />
                        ) : (
                          <Moon className="w-4 h-4 text-slate-400" />
                        )}
                        {isDark ? 'Alternar para Modo Claro' : 'Alternar para Modo Escuro'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setCustomizerOpen(true);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <Palette className="w-4 h-4 text-slate-400" />
                        Personalizar Tema
                      </span>
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-slate-200 shrink-0"
                        style={{ backgroundColor: brandColor }}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onGoToStorefront();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer text-left"
                    >
                      <Store className="w-4 h-4 text-slate-400" />
                      Abrir Loja Virtual
                    </button>

                    <div className="px-2 pt-1">
                      <PWAInstallButton company={company} />
                    </div>
                  </div>

                  <div className="pt-1.5 px-1.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer text-left"
                    >
                      <LogOut className="w-4 h-4" />
                      Sair do Sistema
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          key={effectiveTab}
          className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto animate-store-fade-up"
        >
          {renderContent()}
        </main>
      </div>

      {/* Mobile Glass Drawer for Authorized ERP Staff */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] erp-glass-sidebar text-slate-200 flex flex-col h-full z-10 border-r border-white/10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                {company?.logoUrl && (
                  <img
                    src={company.logoUrl}
                    alt={company.tradeName || 'Logo'}
                    className="w-6 h-6 rounded-md bg-white/95 object-contain p-0.5 shrink-0"
                  />
                )}
                <span className="font-display font-bold text-sm text-white truncate">
                  {company?.tradeName || company?.legalName || `Empresa #${activeTenantId}`}
                </span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-slate-400 hover:text-white p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = effectiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium ${
                      active ? 'bg-white/15 text-white' : 'text-slate-300/80 hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onGoToStorefront();
                }}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-white/95 text-slate-900 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                Abrir Loja Virtual
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
