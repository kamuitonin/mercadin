import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createGuardedMercadinService,
  type AuthActor,
  type GuardedMercadinService,
} from '@mercadin/auth';
import type {
  CashSession,
  MercadinService,
  Product,
  SaleWithDetails,
  SavedPurchaseWithItems,
} from '@mercadin/core';
import type { StockEntryDraft } from '@mercadin/ai';
import {
  ArrowLeft,
  BarChart3,
  FlaskConical,
  LogOut,
  Menu,
  Package,
  Play,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  deleteSimulationProfile,
  getAppContext,
  switchAppProfile,
  type AppContext,
} from './lib/db';
import { AuthProvider, useAuth } from './lib/auth';
import { getAuthText } from './lib/authI18n';
import { StoreSettingsProvider, useStoreSettings } from './lib/settings';
import { runDaySimulation, type SimulationResult } from './lib/simulation';
import { LoginScreen } from './components/LoginScreen';
import { SimulationModal } from './components/SimulationModal';
import { PosScreen } from './screens/PosScreen';
import { CashSessionScreen } from './screens/CashSessionScreen';
import { ProductsStockScreen } from './screens/ProductsStockScreen';
import { DailySummaryScreen } from './screens/DailySummaryScreen';
import { AiEntryScreen } from './screens/AiEntryScreen';
import { CustomersScreen } from './screens/CustomersScreen';
import { AdminScreen } from './screens/AdminScreen';
import { AccessControlScreen } from './screens/AccessControlScreen';

type TabId = 'pos' | 'cash' | 'stock' | 'summary' | 'ai' | 'customers' | 'admin' | 'access';

interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'warning' | 'error';
}

function AppShell({
  ctx,
  service,
  onSwitchToProduction,
  onEnterSimulation,
  onDeleteSimulation,
  simResult,
  onSetSimResult,
  showSimulation,
  onSetShowSimulation,
}: {
  ctx: AppContext;
  service: MercadinService | GuardedMercadinService;
  onSwitchToProduction: () => Promise<void>;
  onEnterSimulation: () => Promise<AppContext>;
  onDeleteSimulation: () => Promise<void>;
  simResult: SimulationResult | null;
  onSetSimResult: (res: SimulationResult | null) => void;
  showSimulation: boolean;
  onSetShowSimulation: (show: boolean) => void;
}) {
  const { settings, t, language, setLanguage } = useStoreSettings();
  const { loading: authLoading, authEnabled, currentUser, can, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>('pos');
  const [stockSubTab, setStockSubTab] = useState<'catalog' | 'ledger'>('catalog');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [openSession, setOpenSession] = useState<CashSession | null>(null);
  const [recentSales, setRecentSales] = useState<SaleWithDetails[]>([]);
  const [savedPurchases, setSavedPurchases] = useState<SavedPurchaseWithItems[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [incomingAiDraft, setIncomingAiDraft] = useState<StockEntryDraft | null>(null);

  const isSimulation = ctx.profile === 'simulation';
  const showSimulationFeature = isSimulation || !authEnabled;
  const requiresLogin = ctx.profile === 'production' && authEnabled && !currentUser;

  const canAccessTab = !isSimulation && (!authEnabled || can('admin.users') || can('admin.permissions') || can('audit.view'));

  const navItems = useMemo<Array<{ id: TabId; label: string; icon: typeof ShoppingBag }>>(() => {
    const items: Array<{ id: TabId; label: string; icon: typeof ShoppingBag }> = [];
    if (can('pos.sell')) {
      items.push({ id: 'pos', label: t('nav.pos'), icon: ShoppingBag });
    }
    if (can('cash.open_close') || can('cash.movements')) {
      items.push({ id: 'cash', label: t('nav.cash'), icon: Wallet });
    }
    if (can('products.view')) {
      items.push({ id: 'stock', label: t('nav.stock'), icon: Package });
    }
    if (can('summary.view_sales') || can('summary.view_profit')) {
      items.push({ id: 'summary', label: t('nav.summary'), icon: BarChart3 });
    }
    if (can('ai.entry')) {
      items.push({ id: 'ai', label: t('nav.ai'), icon: Sparkles });
    }
    if (can('customers.view')) {
      items.push({ id: 'customers', label: t('nav.customers'), icon: Users });
    }
    if (can('admin.settings')) {
      items.push({ id: 'admin', label: t('nav.admin'), icon: Settings });
    }
    if (canAccessTab) {
      items.push({ id: 'access', label: t('nav.access'), icon: ShieldCheck });
    }
    return items;
  }, [can, canAccessTab, t]);

  useEffect(() => {
    if (authLoading || requiresLogin) return;
    if (navItems.length > 0 && !navItems.some((item) => item.id === activeTab)) {
      setActiveTab(navItems[0].id);
    }
  }, [authLoading, requiresLogin, navItems, activeTab]);

  const notify = useCallback(
    (message: string, tone: 'success' | 'warning' | 'error' = 'success') => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, 3400);
    },
    [],
  );

  const refreshAll = useCallback(async () => {
    const [prods, session, sales, drafts] = await Promise.all([
      service.listProducts(),
      service.getOpenCashSession(),
      service.listSales({ limit: 30 }),
      service.listSavedPurchases({ status: 'draft' }),
    ]);
    setProducts(prods);
    setOpenSession(session);
    setRecentSales(sales);
    setSavedPurchases(drafts);
    setRefreshTick((tick) => tick + 1);
  }, [service]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const setShowSimulation = onSetShowSimulation;

  useEffect(() => {
    if (!showSimulationFeature && showSimulation) {
      setShowSimulation(false);
    }
  }, [showSimulationFeature, showSimulation, setShowSimulation]);

  const handleOpenSimulationModal = () => {
    if (!showSimulationFeature) return;
    setSidebarOpen(false);
    setShowSimulation(true);
  };

  const handleRunSimulation = async () => {
    const simCtx = await onEnterSimulation();
    const res = await runDaySimulation(simCtx.service);
    onSetSimResult(res);
    notify(t('sim.switchedToSim'), 'success');
  };

  const handleDeleteSimAndReturn = async () => {
    setShowSimulation(false);
    onSetSimResult(null);
    await onDeleteSimulation();
    setActiveTab('pos');
    notify(t('sim.deletedToast'), 'success');
  };

  const handleBackToProd = async () => {
    setShowSimulation(false);
    await onSwitchToProduction();
    setActiveTab('pos');
    notify(t('sim.switchedToProd'), 'success');
  };

  const handleSimulationJump = (
    target: 'summary' | 'cash' | 'stock-ledger' | 'ai',
    draft?: StockEntryDraft,
  ) => {
    setShowSimulation(false);
    if (target === 'summary') {
      setActiveTab('summary');
    } else if (target === 'cash') {
      setActiveTab('cash');
    } else if (target === 'stock-ledger') {
      setStockSubTab('ledger');
      setActiveTab('stock');
    } else if (target === 'ai') {
      if (draft) setIncomingAiDraft(draft);
      setActiveTab('ai');
    }
  };

  const handleNavClick = (tabId: TabId) => {
    setActiveTab(tabId);
    setSidebarOpen(false);
  };

  if (authLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#F6F5F1] gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#161614] text-white">
          <Store className="h-5 w-5 animate-pulse" />
        </div>
        <p className="text-sm font-medium text-stone-500">{t('app.booting')}</p>
      </div>
    );
  }

  if (requiresLogin) {
    return (
      <LoginScreen
        storeName={settings.storeName}
        storeSubtitle={settings.storeSubtitle}
        logoDataUrl={settings.logoDataUrl}
      />
    );
  }

  const canOpenCashNav = can('cash.open_close') || can('cash.movements');
  const roleLabel = currentUser
    ? getAuthText(language, `role.${currentUser.role}`)
    : '';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#161614] text-stone-200 select-none">
      {/* Store Identity */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {settings.logoDataUrl ? (
            <img
              src={settings.logoDataUrl}
              alt={settings.storeName}
              className="h-8 w-8 shrink-0 rounded-md object-contain bg-white p-0.5"
              data-testid="header-store-logo"
            />
          ) : (
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/10"
              aria-hidden="true"
            >
              <svg viewBox="0 0 256 256" className="h-5 w-5" fill="none">
                <path fill="rgb(var(--brand-400))" d="M48 16 H208 L240 48 V64 H16 V48 Z" />
                <path
                  fill="#F6F5F1"
                  d="M32 80 H72 L128 136 L184 80 H224 V236 H192 V112 L128 176 L64 112 V236 H32 Z"
                />
                <rect fill="rgb(var(--brand-400))" x="80" y="190" width="96" height="18" />
                <rect fill="#F59E0B" x="80" y="218" width="96" height="18" />
              </svg>
            </div>
          )}
          <div className="leading-tight min-w-0">
            <span
              className="block truncate text-[14px] font-semibold tracking-tight text-white"
              data-testid="header-store-name"
            >
              {settings.storeName}
            </span>
            {settings.storeSubtitle && (
              <span className="block truncate text-[10px] font-medium uppercase tracking-[0.08em] text-stone-400 mt-0.5">
                {settings.storeSubtitle}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-md p-1.5 text-stone-400 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label={t('app.closeMenu')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Simulation indicator in sidebar */}
      {isSimulation && (
        <div className="mx-3 mt-3 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300">
          <FlaskConical className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t('sim.activeBadge')}</span>
        </div>
      )}

      {/* Vertical Navigation — editorial left accent bar */}
      <nav
        className="flex-1 space-y-0.5 overflow-y-auto px-2 py-4"
        aria-label={t('nav.label')}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`group relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition ${
                active
                  ? 'bg-white/[0.08] text-white'
                  : 'text-stone-400 hover:bg-white/[0.04] hover:text-stone-100'
              }`}
              data-testid={`nav-${item.id}`}
            >
              {active && (
                <span
                  className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-brand-400"
                  aria-hidden="true"
                />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  active ? 'text-brand-400' : 'text-stone-500 group-hover:text-stone-300'
                }`}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Architectural Footer */}
      <div className="space-y-2 border-t border-white/[0.08] p-3">
        <button
          type="button"
          onClick={() => {
            if (canOpenCashNav) handleNavClick('cash');
          }}
          disabled={!canOpenCashNav}
          className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[12px] font-medium text-stone-300 hover:bg-white/[0.06] disabled:cursor-default disabled:hover:bg-transparent transition"
          data-testid="cash-status-badge"
        >
          <span className="inline-flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                openSession ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            {openSession ? t('cash.open') : t('cash.closed')}
          </span>
          <span className="font-mono text-[10px] uppercase text-stone-500">
            {openSession ? 'ON' : 'OFF'}
          </span>
        </button>

        {showSimulationFeature && (
          <button
            type="button"
            onClick={handleOpenSimulationModal}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-white/[0.03] px-3 py-2 text-[12px] font-medium text-stone-200 hover:bg-white/[0.08] transition"
            data-testid="header-simulate-btn"
          >
            <Play className="h-3.5 w-3.5 text-stone-400" />
            {isSimulation ? t('sim.tourBtn') : t('sim.button')}
          </button>
        )}

        {authEnabled && currentUser && (
          <div
            className="space-y-1.5 rounded-md border border-white/10 bg-white/[0.04] p-2"
            data-testid="sidebar-active-user"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-stone-200">
                <User className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[12px] font-semibold text-white">
                  {currentUser.displayName}
                </span>
                <span className="inline-block text-[10px] font-mono uppercase tracking-[0.06em] text-brand-400">
                  {roleLabel}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[11px] font-semibold text-stone-200 hover:bg-white/[0.1] transition"
              data-testid="sidebar-lock-switch-btn"
            >
              <LogOut className="h-3 w-3 text-stone-400" />
              {t('auth.lockSwitch')}
            </button>
          </div>
        )}

        {/* Compact PT | EN Switcher */}
        <div
          className="grid grid-cols-2 gap-0.5 rounded-md bg-white/[0.06] p-0.5"
          role="group"
          aria-label="Language"
        >
          <button
            type="button"
            onClick={() => void setLanguage('pt')}
            className={`rounded-[4px] py-1 text-[11px] font-mono font-semibold transition ${
              language === 'pt'
                ? 'bg-stone-100 text-[#161614]'
                : 'text-stone-400 hover:text-white'
            }`}
            data-testid="sidebar-lang-pt"
          >
            PT
          </button>
          <button
            type="button"
            onClick={() => void setLanguage('en')}
            className={`rounded-[4px] py-1 text-[11px] font-mono font-semibold transition ${
              language === 'en'
                ? 'bg-stone-100 text-[#161614]'
                : 'text-stone-400 hover:text-white'
            }`}
            data-testid="sidebar-lang-en"
          >
            EN
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full bg-[#F6F5F1] text-[#181816]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-stone-800/60">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#161614]/60 backdrop-blur-[2px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 flex w-60 max-w-[82vw] flex-col">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 h-full">
        {/* Mobile top bar (< lg only) */}
        <div className="flex items-center justify-between border-b border-[#E5E3DC] bg-white px-4 py-2.5 lg:hidden shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-md p-1.5 text-stone-700 hover:bg-stone-100"
            aria-label={t('app.openMenu')}
            data-testid="mobile-menu-btn"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-[#181816] truncate">
            {settings.storeName}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-600">
            <span
              className={`h-2 w-2 rounded-full ${
                openSession ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {openSession ? t('cash.open') : t('cash.closed')}
          </span>
        </div>

        {/* Isolated Simulation Mode Banner */}
        {isSimulation && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 bg-[#FBF6E8] px-5 py-2 text-xs text-amber-950 shrink-0"
            data-testid="simulation-active-banner"
          >
            <div className="flex items-center gap-2 font-medium">
              <FlaskConical className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              <span>{t('sim.bannerTitle')}</span>
              <span className="hidden sm:inline text-amber-800/80">
                — {t('sim.bannerSubtitle')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSimulation(true)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-50"
              >
                <Play className="h-3 w-3" />
                {t('sim.tourBtn')}
              </button>
              <button
                type="button"
                onClick={() => void handleBackToProd()}
                className="inline-flex items-center gap-1 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1 font-semibold text-stone-700 hover:bg-stone-50"
                data-testid="banner-back-to-prod-btn"
              >
                <ArrowLeft className="h-3 w-3" />
                {t('sim.backBtn')}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteSimAndReturn()}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50"
                data-testid="banner-delete-sim-btn"
              >
                <Trash2 className="h-3 w-3" />
                {t('sim.deleteBtn')}
              </button>
            </div>
          </div>
        )}

        {/* Active Screen — flush edge-to-edge for docked POS register */}
        <main
          className={`flex-1 min-h-0 w-full ${
            activeTab === 'pos'
              ? 'p-0 overflow-hidden'
              : 'overflow-y-auto px-5 py-6 md:px-8 md:py-7'
          }`}
        >
          {navItems.length === 0 ? (
            <div className="mx-auto max-w-md rounded-lg border border-[#E5E3DC] bg-white p-8 text-center space-y-3">
              <ShieldAlert className="mx-auto h-7 w-7 text-stone-400" />
              <h2 className="text-base font-semibold text-[#181816]">
                {t('auth.noPermissionTitle')}
              </h2>
              <p className="text-sm text-stone-500">{t('auth.noPermissionHint')}</p>
            </div>
          ) : null}

          {activeTab === 'pos' && can('pos.sell') && (
            <PosScreen
              service={service}
              products={products}
              openSession={openSession}
              recentSales={recentSales}
              savedPurchases={savedPurchases}
              onDataChanged={refreshAll}
              onNavigateToCash={() => setActiveTab('cash')}
              onNotify={notify}
            />
          )}

          {activeTab === 'cash' && (can('cash.open_close') || can('cash.movements')) && (
            <CashSessionScreen
              service={service}
              openSession={openSession}
              onDataChanged={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'stock' && can('products.view') && (
            <ProductsStockScreen
              service={service}
              products={products}
              refreshTick={refreshTick}
              initialSubTab={stockSubTab}
              onDataChanged={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'summary' &&
            (can('summary.view_sales') || can('summary.view_profit')) && (
              <DailySummaryScreen service={service} refreshTick={refreshTick} />
            )}

          {activeTab === 'ai' && can('ai.entry') && (
            <AiEntryScreen
              service={service}
              products={products}
              incomingDraft={incomingAiDraft}
              onIncomingDraftConsumed={() => setIncomingAiDraft(null)}
              onDataChanged={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'customers' && can('customers.view') && (
            <CustomersScreen
              service={service}
              products={products}
              openSession={openSession}
              onDataChanged={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'admin' && can('admin.settings') && (
            <AdminScreen
              products={products}
              onOpenSimulation={showSimulationFeature ? handleOpenSimulationModal : undefined}
              showSimulationButton={showSimulationFeature}
              onOpenAccessControl={canAccessTab && !authEnabled ? () => setActiveTab('access') : undefined}
              onNotify={notify}
            />
          )}

          {activeTab === 'access' && canAccessTab && (
            <AccessControlScreen onNotify={notify} />
          )}
        </main>
      </div>

      {/* Simulation Modal */}
      {showSimulation && showSimulationFeature && (
        <SimulationModal
          result={simResult}
          isInSimulation={isSimulation}
          onRunSimulation={handleRunSimulation}
          onDeleteSimulation={handleDeleteSimAndReturn}
          onJumpTo={handleSimulationJump}
          onClose={() => setShowSimulation(false)}
        />
      )}

      {/* Sleek Bottom-Center Charcoal Toast (never overlaps checkout or sidebar/header controls) */}
      {toast && (
        <div
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex max-w-md items-center gap-2.5 rounded-lg border border-stone-700 bg-[#161614] px-4 py-2.5 text-[13px] font-medium text-white shadow-lg"
          role="status"
          data-testid="toast-notification"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              toast.tone === 'success'
                ? 'bg-emerald-400'
                : toast.tone === 'warning'
                  ? 'bg-amber-400'
                  : 'bg-red-400'
            }`}
          />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

function AuthenticatedAppBoundary({
  ctx,
  onEnterSimulation,
  onSwitchToProduction,
  onDeleteSimulation,
  simResult,
  onSetSimResult,
  showSimulation,
  onSetShowSimulation,
}: {
  ctx: AppContext;
  onEnterSimulation: () => Promise<AppContext>;
  onSwitchToProduction: () => Promise<void>;
  onDeleteSimulation: () => Promise<void>;
  simResult: SimulationResult | null;
  onSetSimResult: (res: SimulationResult | null) => void;
  showSimulation: boolean;
  onSetShowSimulation: (show: boolean) => void;
}) {
  const { currentUser } = useAuth();
  const currentUserRef = useRef<AuthActor | null>(null);
  currentUserRef.current = currentUser
    ? {
        id: currentUser.id,
        username: currentUser.username,
        displayName: currentUser.displayName,
        role: currentUser.role,
      }
    : null;

  const service = useMemo<MercadinService | GuardedMercadinService>(() => {
    if (!ctx.authService) {
      return ctx.rawService;
    }
    return createGuardedMercadinService(
      ctx.rawService,
      ctx.authService,
      () => currentUserRef.current,
    );
  }, [ctx]);

  return (
    <StoreSettingsProvider key={ctx.dbName} service={service}>
      <AppShell
        ctx={ctx}
        service={service}
        onEnterSimulation={onEnterSimulation}
        onSwitchToProduction={onSwitchToProduction}
        onDeleteSimulation={onDeleteSimulation}
        simResult={simResult}
        onSetSimResult={onSetSimResult}
        showSimulation={showSimulation}
        onSetShowSimulation={onSetShowSimulation}
      />
    </StoreSettingsProvider>
  );
}

export default function App() {
  const [ctx, setCtx] = useState<AppContext | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [showSimulation, setShowSimulation] = useState(false);

  useEffect(() => {
    let active = true;
    getAppContext('production')
      .then((context) => {
        if (active) setCtx(context);
      })
      .catch((err) => {
        if (active) {
          setBootError(err instanceof Error ? err.message : 'Failed to start SQLite.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleEnterSimulation = useCallback(async () => {
    const simCtx = await switchAppProfile('simulation');
    setCtx(simCtx);
    return simCtx;
  }, []);

  const handleSwitchToProduction = useCallback(async () => {
    const prodCtx = await switchAppProfile('production');
    setCtx(prodCtx);
  }, []);

  const handleDeleteSimulation = useCallback(async () => {
    const prodCtx = await deleteSimulationProfile();
    setCtx(prodCtx);
  }, []);

  if (bootError) {
    return (
      <div className="flex h-full items-center justify-center bg-[#F6F5F1] p-6">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-center space-y-3">
          <h1 className="text-lg font-semibold text-red-700">Failed to start Mercadin</h1>
          <p className="text-sm text-stone-600">{bootError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!ctx) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#F6F5F1] gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#161614] text-white">
          <Store className="h-5 w-5 animate-pulse" />
        </div>
        <p className="text-sm font-medium text-stone-500">
          Starting local SQLite database...
        </p>
      </div>
    );
  }

  return (
    <AuthProvider key={ctx.dbName} authService={ctx.authService}>
      <AuthenticatedAppBoundary
        ctx={ctx}
        onEnterSimulation={handleEnterSimulation}
        onSwitchToProduction={handleSwitchToProduction}
        onDeleteSimulation={handleDeleteSimulation}
        simResult={simResult}
        onSetSimResult={setSimResult}
        showSimulation={showSimulation}
        onSetShowSimulation={setShowSimulation}
      />
    </AuthProvider>
  );
}
