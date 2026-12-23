import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Boxes,
  FileBarChart2,
  FileSearch,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  PackageSearch,
  ReceiptIndianRupee,
  Settings,
  ShoppingCart,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DatasetMode, User } from './types/retailiq';
import { apiFetch, getStoredToken, setStoredToken } from './services/api';
import { LandingPage } from './components/LandingPage';
import { OverviewPage } from './components/OverviewPage';
import { AIPurchasePlannerPage } from './components/AIPurchasePlannerPage';
import { SalesManagementPage } from './components/SalesManagementPage';
import { LiveSalesPage } from './components/LiveSalesPage';
import { AIBusinessInsightsPage } from './components/AIBusinessInsightsPage';
import { ForecastingPage } from './components/ForecastingPage';
import { ProductAnalyticsPage } from './components/ProductAnalyticsPage';
import { InventoryPage } from './components/InventoryPage';
import { ReportsPage } from './components/ReportsPage';
import { POSIntegrationPage } from './components/POSIntegrationPage';
import { SettingsPage } from './components/SettingsPage';

type NavId =
  | 'overview'
  | 'planner'
  | 'sales'
  | 'live'
  | 'insights'
  | 'forecasting'
  | 'products'
  | 'inventory'
  | 'reports'
  | 'pos'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'planner', label: 'AI Purchase Planner', icon: ShoppingCart },
  { id: 'sales', label: 'Sales Management', icon: ReceiptIndianRupee },
  { id: 'live', label: 'Live Sales', icon: Activity },
  { id: 'insights', label: 'AI Business Insights', icon: FileSearch },
  { id: 'forecasting', label: 'Sales Forecasting', icon: TrendingUp },
  { id: 'products', label: 'Product Analytics', icon: PackageSearch },
  { id: 'inventory', label: 'Inventory Management', icon: Boxes },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'pos', label: 'POS Integration', icon: MonitorSmartphone },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeNav, setActiveNav] = useState<NavId>('planner');
  const [datasetMode, setDatasetMode] = useState<DatasetMode>('demo');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiFetch<User>('/api/auth/me')
      .then((me) => setUser(me))
      .catch(() => setStoredToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  // Subscribe to SSE live sales & inventory events when authenticated
  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    const bump = () => setRefreshTrigger((n) => n + 1);
    es.addEventListener('sale_created', bump);
    es.addEventListener('pos_sync', bump);
    es.addEventListener('data_updated', bump);
    return () => {
      es.close();
    };
  }, [user]);

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Loading RetailIQ workspace...
      </div>
    );
  }

  if (!user) {
    return (
      <LandingPage
        onAuthenticated={(u) => {
          setUser(u);
          setActiveNav('planner');
        }}
      />
    );
  }

  const bumpRefresh = () => setRefreshTrigger((n) => n + 1);

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-950 text-slate-100 lg:flex">
        <div className="flex items-center gap-2.5 border-b border-slate-800 px-5 py-4">
          <BarChart3 className="h-5 w-5 text-blue-400" />
          <span className="font-display text-lg font-bold tracking-tight text-white">RetailIQ</span>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4 text-xs">
          <p className="font-semibold text-white truncate">{user.businessName}</p>
          <p className="mt-0.5 text-slate-400 truncate">{user.name} · {user.email}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 flex w-full items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 flex-col bg-slate-950 text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
              <span className="font-display text-lg font-bold text-white">RetailIQ</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-medium ${
                      activeNav === item.id ? 'bg-blue-700 text-white' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-800 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs text-slate-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Workspace Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              <span>{user.businessName}</span>
              <span className="mx-1.5" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900">
                {NAV_ITEMS.find((n) => n.id === activeNav)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setDatasetMode('demo')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  datasetMode === 'demo' ? 'bg-amber-100 text-amber-950 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                DEMO DATA
              </button>
              <button
                type="button"
                onClick={() => setDatasetMode('real')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  datasetMode === 'real' ? 'bg-emerald-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                REAL BUSINESS DATA
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8">
          <div className="mx-auto max-w-7xl">
            {activeNav === 'overview' && (
              <OverviewPage
                datasetMode={datasetMode}
                refreshTrigger={refreshTrigger}
                onNavigate={(p) => setActiveNav(p as NavId)}
              />
            )}
            {activeNav === 'planner' && (
              <AIPurchasePlannerPage
                datasetMode={datasetMode}
                onDatasetModeChange={setDatasetMode}
                refreshTrigger={refreshTrigger}
              />
            )}
            {activeNav === 'sales' && (
              <SalesManagementPage
                datasetMode={datasetMode}
                refreshTrigger={refreshTrigger}
                onDataChanged={bumpRefresh}
              />
            )}
            {activeNav === 'live' && (
              <LiveSalesPage
                datasetMode={datasetMode}
                refreshTrigger={refreshTrigger}
                onNavigate={(p) => setActiveNav(p as NavId)}
              />
            )}
            {activeNav === 'insights' && (
              <AIBusinessInsightsPage
                onDataChanged={bumpRefresh}
                onDatasetModeChange={setDatasetMode}
                onNavigate={(p) => setActiveNav(p as NavId)}
              />
            )}
            {activeNav === 'forecasting' && (
              <ForecastingPage
                datasetMode={datasetMode}
                refreshTrigger={refreshTrigger}
                onDatasetModeChange={setDatasetMode}
                onNavigate={(p) => setActiveNav(p as NavId)}
              />
            )}
            {activeNav === 'products' && (
              <ProductAnalyticsPage datasetMode={datasetMode} refreshTrigger={refreshTrigger} />
            )}
            {activeNav === 'inventory' && (
              <InventoryPage
                datasetMode={datasetMode}
                refreshTrigger={refreshTrigger}
                onDataChanged={bumpRefresh}
              />
            )}
            {activeNav === 'reports' && <ReportsPage datasetMode={datasetMode} />}
            {activeNav === 'pos' && (
              <POSIntegrationPage
                onPosSynced={bumpRefresh}
                onNavigate={(p) => setActiveNav(p as NavId)}
              />
            )}
            {activeNav === 'settings' && (
              <SettingsPage
                user={user}
                datasetMode={datasetMode}
                onUserUpdated={(patch) => setUser((prev) => (prev ? { ...prev, ...patch } : prev))}
                onDataChanged={bumpRefresh}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
