import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Boxes,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Package,
  Palette,
  RefreshCw,
  Search,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency } from '../../lib/format.ts';

interface NotificationItem {
  id: string;
  type: 'stock' | 'finance_overdue' | 'finance_soon' | 'art' | 'inbox';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  subtitle: string;
  targetTab: string;
  count: number;
}

interface SearchResults {
  orders: Array<{ id: number; orderNumber: string; customerName: string; status: string; total: number }>;
  customers: Array<{ id: number; code: string; name: string; email: string; phone: string }>;
  products: Array<{ id: number; sku: string; name: string; salePrice: number }>;
  rawMaterials: Array<{ id: number; code: string; description: string; quantity: number; unit: string }>;
}

interface QuickModuleLink {
  id: string;
  label: string;
  group: string;
}

export const ErpNotificationBell: React.FC<{
  tenantId: number;
  onNavigate: (tabId: string) => void;
}> = ({ tenantId, onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/notifications/summary', {
        headers: { 'x-tenant-id': String(tenantId) },
      });
      if (res.ok) {
        const data = await res.json();
        setTotalCount(Number(data.totalCount || 0));
        setItems(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadNotifications();
  }, [tenantId]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const mapTab = (tab: string) => (tab === 'inbox' ? 'messages' : tab);

  const renderIcon = (type: NotificationItem['type']) => {
    switch (type) {
      case 'stock':
        return <Boxes className="w-4 h-4 text-red-600" />;
      case 'finance_overdue':
        return <AlertTriangle className="w-4 h-4 text-red-600" />;
      case 'finance_soon':
        return <Clock className="w-4 h-4 text-amber-600" />;
      case 'art':
        return <Palette className="w-4 h-4 text-amber-600" />;
      case 'inbox':
      default:
        return <Mail className="w-4 h-4 text-blue-600" />;
    }
  };

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        title="Central de Notificações"
        aria-label="Central de Notificações"
        className="relative w-9 h-9 rounded-xl border border-slate-200/90 bg-white/80 hover:bg-white dark:border-slate-700/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 shadow-xs transition-all cursor-pointer shrink-0"
      >
        <Bell className="w-4 h-4" />
        {totalCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
            {totalCount > 99 ? '99+' : totalCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/70">
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">Central de Alertas</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {totalCount > 0
                  ? `${totalCount} pendência(s) encontrada(s) nesta empresa`
                  : 'Tudo em dia na operação'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadNotifications()}
              disabled={loading}
              title="Atualizar alertas"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {items.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Nenhum alerta pendente</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Estoque, financeiro, artes e caixa de entrada estão em dia.
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(mapTab(item.targetTab));
                    setOpen(false);
                  }}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors flex items-start gap-3 cursor-pointer"
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      item.severity === 'critical'
                        ? 'bg-red-50 dark:bg-red-950/60'
                        : item.severity === 'warning'
                          ? 'bg-amber-50 dark:bg-amber-950/60'
                          : 'bg-blue-50 dark:bg-blue-950/60'
                    }`}
                  >
                    {renderIcon(item.type)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">{item.title}</p>
                    {item.subtitle && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{item.subtitle}</p>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      item.severity === 'critical'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950/80 dark:text-red-300'
                        : item.severity === 'warning'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300'
                    }`}
                  >
                    {item.count}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ErpGlobalSearchButton: React.FC<{
  tenantId: number;
  currency?: string;
  modules: QuickModuleLink[];
  onNavigate: (tabId: string) => void;
}> = ({ tenantId, currency = 'BRL', modules, onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResults>({
    orders: [],
    customers: [],
    products: [],
    rawMaterials: [],
  });
  const inputRef = useRef<HTMLInputElement>(null);

  // Ctrl+K / Cmd+K global shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults({ orders: [], customers: [], products: [], rawMaterials: [] });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults({ orders: [], customers: [], products: [], rawMaterials: [] });
      setSearching(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await authFetch(`/api/erp/search?q=${encodeURIComponent(trimmed)}`, {
          headers: { 'x-tenant-id': String(tenantId) },
        });
        if (res.ok) {
          const data = await res.json();
          setResults({
            orders: Array.isArray(data.orders) ? data.orders : [],
            customers: Array.isArray(data.customers) ? data.customers : [],
            products: Array.isArray(data.products) ? data.products : [],
            rawMaterials: Array.isArray(data.rawMaterials) ? data.rawMaterials : [],
          });
        }
      } catch {
        // Ignore transient search error
      } finally {
        setSearching(false);
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [query, open, tenantId]);

  const matchingModules = modules
    .filter((m) => {
      if (!query.trim()) return true;
      const q = query.trim().toLowerCase();
      return m.label.toLowerCase().includes(q) || m.group.toLowerCase().includes(q);
    })
    .slice(0, 6);

  const hasRecordResults =
    results.orders.length > 0 ||
    results.customers.length > 0 ||
    results.products.length > 0 ||
    results.rawMaterials.length > 0;

  const jumpTo = (tabId: string) => {
    onNavigate(tabId);
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Busca Rápida no ERP (Ctrl+K)"
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/80 hover:bg-white dark:border-slate-700/80 dark:bg-slate-800/80 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-200 shadow-xs transition-all cursor-pointer"
      >
        <Search className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
        <span className="hidden md:inline">Busca rápida...</span>
        <kbd className="hidden lg:inline-block rounded bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-300">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start justify-center p-4 pt-16 sm:pt-24"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar pedidos, clientes, produtos, insumos ou módulos..."
                className="flex-1 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none bg-transparent"
              />
              {searching && <Loader2 className="w-4 h-4 text-slate-400 animate-spin shrink-0" />}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-3 space-y-4">
              {results.orders.length > 0 && (
                <div>
                  <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Pedidos de Venda
                  </p>
                  <div className="space-y-1">
                    {results.orders.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => jumpTo('orders')}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <ShoppingBag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">{o.orderNumber}</span>
                          <span className="text-xs text-slate-600 dark:text-slate-300 truncate">{o.customerName}</span>
                        </span>
                        <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                          {formatCurrency(o.total, currency)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.customers.length > 0 && (
                <div>
                  <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Clientes
                  </p>
                  <div className="space-y-1">
                    {results.customers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => jumpTo('customers')}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">{c.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{c.email || c.phone || c.code}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.products.length > 0 && (
                <div>
                  <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Produtos & Kits
                  </p>
                  <div className="space-y-1">
                    {results.products.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => jumpTo('products')}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Package className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">{p.name}</span>
                          <span className="text-[10px] font-mono text-slate-400">{p.sku}</span>
                        </span>
                        <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 shrink-0">
                          {formatCurrency(p.salePrice, currency)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.rawMaterials.length > 0 && (
                <div>
                  <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Matérias-Primas
                  </p>
                  <div className="space-y-1">
                    {results.rawMaterials.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => jumpTo('raw-materials')}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Boxes className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">{m.description}</span>
                        </span>
                        <span className="text-xs font-mono text-slate-600 dark:text-slate-300 shrink-0">
                          {m.quantity} {m.unit}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchingModules.length > 0 && (
                <div>
                  <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Módulos do Sistema
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {matchingModules.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => jumpTo(m.id)}
                        className="flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
                      >
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{m.label}</span>
                        <span className="text-[10px] text-slate-400">{m.group}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {query.trim().length >= 2 && !searching && !hasRecordResults && matchingModules.length === 0 && (
                <p className="text-center py-6 text-xs text-slate-500 dark:text-slate-400">
                  Nenhum resultado encontrado para &ldquo;{query}&rdquo;.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
