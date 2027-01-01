<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type Component,
} from 'vue';
import type { GuardedMercadinService } from '@mercadin/auth';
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
  ArrowUpCircle,
  BarChart3,
  FlaskConical,
  LogOut,
  Menu,
  MessageSquarePlus,
  Monitor,
  Moon,
  Package,
  Play,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  Trash2,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-vue-next';
import type { AppContext } from '../lib/db';
import { getAuthText } from '../lib/authI18n';
import { runDaySimulation, type SimulationResult } from '../lib/simulation';
import { useAuth } from '../composables/useAuth';
import {
  provideStoreSettings,
  type ColorMode,
} from '../composables/useStoreSettings';
import {
  checkForAppUpdate,
  getCurrentAppVersion,
  getDismissedVersion,
  isUpdateCheckEnabled,
  type ReleaseInfo,
} from '../lib/updateChecker';
import PosScreen from '../screens/PosScreen.vue';

const CashSessionScreen = defineAsyncComponent(
  () => import('../screens/CashSessionScreen.vue'),
);
const ProductsStockScreen = defineAsyncComponent(
  () => import('../screens/ProductsStockScreen.vue'),
);
const DailySummaryScreen = defineAsyncComponent(
  () => import('../screens/DailySummaryScreen.vue'),
);
const AiEntryScreen = defineAsyncComponent(
  () => import('../screens/AiEntryScreen.vue'),
);
const CustomersScreen = defineAsyncComponent(
  () => import('../screens/CustomersScreen.vue'),
);
const AdminScreen = defineAsyncComponent(
  () => import('../screens/AdminScreen.vue'),
);
const AccessControlScreen = defineAsyncComponent(
  () => import('../screens/AccessControlScreen.vue'),
);
const LoginScreen = defineAsyncComponent(
  () => import('./LoginScreen.vue'),
);
const SimulationModal = defineAsyncComponent(
  () => import('./SimulationModal.vue'),
);
const FeatureRequestModal = defineAsyncComponent(
  () => import('./FeatureRequestModal.vue'),
);
const UpdateNotifierModal = defineAsyncComponent(
  () => import('./UpdateNotifierModal.vue'),
);

type TabId =
  | 'pos'
  | 'cash'
  | 'stock'
  | 'summary'
  | 'ai'
  | 'customers'
  | 'admin'
  | 'access';

type ToastTone = 'success' | 'warning' | 'error';

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
}

const props = defineProps<{
  ctx: AppContext;
  service: MercadinService | GuardedMercadinService;
  onSwitchToProduction: () => Promise<void>;
  onEnterSimulation: () => Promise<AppContext>;
  onDeleteSimulation: () => Promise<void>;
  simResult: SimulationResult | null;
  onSetSimResult: (res: SimulationResult | null) => void;
  showSimulation: boolean;
  onSetShowSimulation: (show: boolean) => void;
}>();

const { settings, t, language, setLanguage, colorMode, setColorMode } =
  provideStoreSettings(() => props.service);
const { loading: authLoading, authEnabled, currentUser, can, logout } = useAuth();

const activeTab = ref<TabId>('pos');
const stockSubTab = ref<'catalog' | 'ledger'>('catalog');
const sidebarOpen = ref(false);
const products = ref<Product[]>([]);
const openSession = ref<CashSession | null>(null);
const recentSales = ref<SaleWithDetails[]>([]);
const savedPurchases = ref<SavedPurchaseWithItems[]>([]);
const refreshTick = ref(0);
const toast = ref<Toast | null>(null);
const incomingAiDraft = ref<StockEntryDraft | null>(null);
const showFeatureRequestModal = ref(false);
const availableUpdate = ref<ReleaseInfo | null>(null);
const dismissedVersion = ref<string | null>(getDismissedVersion());
const showUpdateModal = ref(false);
const currentAppVersion = getCurrentAppVersion();

const visibleUpdate = computed(() =>
  availableUpdate.value && availableUpdate.value.version !== dismissedVersion.value
    ? availableUpdate.value
    : null,
);

onMounted(() => {
  if (!isUpdateCheckEnabled()) return;
  void checkForAppUpdate().then((result) => {
    if (result.status === 'update-available' && result.latest) {
      availableUpdate.value = result.latest;
    }
  });
});

function handleOpenUpdateModal(latest: ReleaseInfo) {
  availableUpdate.value = latest;
  dismissedVersion.value = null;
  showUpdateModal.value = true;
}

let toastTimer: number | null = null;
let refreshSeq = 0;

onBeforeUnmount(() => {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
});

const isSimulation = computed(() => props.ctx.profile === 'simulation');
const showSimulationFeature = computed(
  () => isSimulation.value || !authEnabled.value,
);
const requiresLogin = computed(
  () =>
    props.ctx.profile === 'production' && authEnabled.value && !currentUser.value,
);
const canAccessTab = computed(
  () =>
    !isSimulation.value &&
    (!authEnabled.value ||
      can('admin.users') ||
      can('admin.permissions') ||
      can('audit.view')),
);

const navItems = computed<Array<{ id: TabId; label: string; icon: Component }>>(
  () => {
    const items: Array<{ id: TabId; label: string; icon: Component }> = [];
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
    if (canAccessTab.value) {
      items.push({ id: 'access', label: t('nav.access'), icon: ShieldCheck });
    }
    return items;
  },
);

watch([authLoading, requiresLogin, navItems, activeTab], () => {
  if (authLoading.value || requiresLogin.value) return;
  if (
    navItems.value.length > 0 &&
    !navItems.value.some((item) => item.id === activeTab.value)
  ) {
    activeTab.value = navItems.value[0].id;
  }
});

watch(
  [showSimulationFeature, () => props.showSimulation],
  ([allowed, shown]) => {
    if (!allowed && shown) {
      props.onSetShowSimulation(false);
    }
  },
);

function notify(message: string, tone: ToastTone = 'success') {
  const id = Date.now();
  toast.value = { id, message, tone };
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    if (toast.value?.id === id) {
      toast.value = null;
    }
    toastTimer = null;
  }, 3400);
}

async function refreshAll() {
  if (authLoading.value || requiresLogin.value) {
    products.value = [];
    openSession.value = null;
    recentSales.value = [];
    savedPurchases.value = [];
    return;
  }
  const currentSeq = ++refreshSeq;
  const svc = props.service;
  const canProducts = can('products.view');
  const canCash = can('cash.open_close') || can('cash.movements');
  const canSales =
    can('pos.sell') || can('pos.void_sale') || can('summary.view_sales');
  const canDrafts = can('pos.sell');
  const [prods, session, sales, drafts] = await Promise.all([
    canProducts ? svc.listProducts() : Promise.resolve<Product[]>([]),
    canCash ? svc.getOpenCashSession() : Promise.resolve<CashSession | null>(null),
    canSales
      ? svc.listSales({ limit: 30 })
      : Promise.resolve<SaleWithDetails[]>([]),
    canDrafts
      ? svc.listSavedPurchases({ status: 'draft' })
      : Promise.resolve<SavedPurchaseWithItems[]>([]),
  ]);
  if (currentSeq !== refreshSeq) return;
  products.value = prods;
  openSession.value = session;
  recentSales.value = sales;
  savedPurchases.value = drafts;
  refreshTick.value += 1;
}

watch(
  [() => props.service, authLoading, requiresLogin, () => currentUser.value?.id],
  () => {
    void refreshAll();
  },
  { immediate: true },
);

function handleOpenSimulationModal() {
  if (!showSimulationFeature.value) return;
  sidebarOpen.value = false;
  props.onSetShowSimulation(true);
}

async function handleRunSimulation() {
  const simCtx = await props.onEnterSimulation();
  const res = await runDaySimulation(simCtx.service);
  props.onSetSimResult(res);
  notify(t('sim.switchedToSim'), 'success');
}

async function handleDeleteSimAndReturn() {
  props.onSetShowSimulation(false);
  props.onSetSimResult(null);
  await props.onDeleteSimulation();
  activeTab.value = 'pos';
  notify(t('sim.deletedToast'), 'success');
}

async function handleBackToProd() {
  props.onSetShowSimulation(false);
  await props.onSwitchToProduction();
  activeTab.value = 'pos';
  notify(t('sim.switchedToProd'), 'success');
}

function handleSimulationJump(
  target: 'summary' | 'cash' | 'stock-ledger' | 'ai',
  draft?: StockEntryDraft,
) {
  props.onSetShowSimulation(false);
  if (target === 'summary') {
    activeTab.value = 'summary';
  } else if (target === 'cash') {
    activeTab.value = 'cash';
  } else if (target === 'stock-ledger') {
    stockSubTab.value = 'ledger';
    activeTab.value = 'stock';
  } else if (target === 'ai') {
    if (draft) incomingAiDraft.value = draft;
    activeTab.value = 'ai';
  }
}

function handleNavClick(tabId: TabId) {
  activeTab.value = tabId;
  sidebarOpen.value = false;
}

const canOpenCashNav = computed(
  () => can('cash.open_close') || can('cash.movements'),
);
const roleLabel = computed(() =>
  currentUser.value ? getAuthText(language.value, `role.${currentUser.value.role}`) : '',
);

const themeOptions: Array<{ mode: ColorMode; icon: Component; labelPt: string; labelEn: string }> = [
  { mode: 'light', icon: Sun, labelPt: 'Tema claro', labelEn: 'Light theme' },
  { mode: 'dark', icon: Moon, labelPt: 'Tema escuro', labelEn: 'Dark theme' },
  { mode: 'system', icon: Monitor, labelPt: 'Seguir sistema', labelEn: 'System theme' },
];
</script>

<template>
  <!-- Auth loading state -->
  <div
    v-if="authLoading"
    class="flex h-full flex-col items-center justify-center bg-surface-canvas gap-3"
  >
    <div
      class="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-sidebar text-white"
    >
      <Store class="h-5 w-5 animate-pulse" />
    </div>
    <p class="text-sm font-medium text-ink-muted">{{ t('app.booting') }}</p>
  </div>

  <!-- Login gate when auth is enabled in production -->
  <LoginScreen
    v-else-if="requiresLogin"
    :store-name="settings.storeName"
    :store-subtitle="settings.storeSubtitle"
    :logo-data-url="settings.logoDataUrl"
  />

  <!-- Authenticated / Open Shell -->
  <div v-else class="flex h-full bg-surface-canvas text-ink-primary">
    <!-- Desktop Sidebar -->
    <aside
      class="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-[var(--border-sidebar)] bg-surface-sidebar text-stone-200 select-none"
    >
      <!-- Store Identity -->
      <div class="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-4">
        <div class="flex items-center gap-2.5 min-w-0">
          <img
            v-if="settings.logoDataUrl"
            :src="settings.logoDataUrl"
            :alt="settings.storeName"
            class="h-8 w-8 shrink-0 rounded-md object-contain bg-white p-0.5"
            data-testid="header-store-logo"
          />
          <div
            v-else
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/10"
            aria-hidden="true"
          >
            <svg viewBox="0 0 256 256" class="h-5 w-5" fill="none">
              <path fill="rgb(var(--brand-400))" d="M48 16 H208 L240 48 V64 H16 V48 Z" />
              <path
                fill="#F6F5F1"
                d="M32 80 H72 L128 136 L184 80 H224 V236 H192 V112 L128 176 L64 112 V236 H32 Z"
              />
              <rect fill="rgb(var(--brand-400))" x="80" y="190" width="96" height="18" />
              <rect fill="#F59E0B" x="80" y="218" width="96" height="18" />
            </svg>
          </div>
          <div class="leading-tight min-w-0">
            <span
              class="block truncate text-[14px] font-semibold tracking-tight text-white"
              data-testid="header-store-name"
            >
              {{ settings.storeName }}
            </span>
            <span
              v-if="settings.storeSubtitle"
              class="block truncate text-[10px] font-medium uppercase tracking-[0.08em] text-stone-400 mt-0.5"
            >
              {{ settings.storeSubtitle }}
            </span>
          </div>
        </div>
      </div>

      <!-- Simulation indicator -->
      <div
        v-if="isSimulation"
        class="mx-3 mt-3 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300"
      >
        <FlaskConical class="h-3.5 w-3.5 shrink-0" />
        <span class="truncate">{{ t('sim.activeBadge') }}</span>
      </div>

      <!-- Vertical Navigation -->
      <nav
        class="flex-1 space-y-0.5 overflow-y-auto px-2 py-4"
        :aria-label="t('nav.label')"
      >
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          :data-testid="`nav-${item.id}`"
          class="group relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition"
          :class="
            activeTab === item.id
              ? 'bg-white/[0.08] text-white'
              : 'text-stone-400 hover:bg-white/[0.04] hover:text-stone-100'
          "
          @click="handleNavClick(item.id)"
        >
          <span
            v-if="activeTab === item.id"
            class="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-brand-400"
            aria-hidden="true"
          />
          <component
            :is="item.icon"
            class="h-4 w-4 shrink-0"
            :class="
              activeTab === item.id
                ? 'text-brand-400'
                : 'text-stone-500 group-hover:text-stone-300'
            "
          />
          <span class="truncate">{{ item.label }}</span>
        </button>
      </nav>

      <!-- Architectural Footer -->
      <div class="space-y-2 border-t border-white/[0.08] p-3">
        <button
          type="button"
          :disabled="!canOpenCashNav"
          class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[12px] font-medium text-stone-300 hover:bg-white/[0.06] disabled:cursor-default disabled:hover:bg-transparent transition"
          data-testid="cash-status-badge"
          @click="canOpenCashNav && handleNavClick('cash')"
        >
          <span class="inline-flex items-center gap-2">
            <span
              class="h-2 w-2 rounded-full"
              :class="openSession ? 'bg-emerald-400' : 'bg-amber-400'"
            />
            {{ openSession ? t('cash.open') : t('cash.closed') }}
          </span>
          <span class="font-mono text-[10px] uppercase text-stone-500">
            {{ openSession ? 'ON' : 'OFF' }}
          </span>
        </button>

        <button
          v-if="showSimulationFeature"
          type="button"
          class="flex w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-white/[0.03] px-3 py-2 text-[12px] font-medium text-stone-200 hover:bg-white/[0.08] transition"
          data-testid="header-simulate-btn"
          @click="handleOpenSimulationModal"
        >
          <Play class="h-3.5 w-3.5 text-stone-400" />
          {{ isSimulation ? t('sim.tourBtn') : t('sim.button') }}
        </button>

        <div
          v-if="authEnabled && currentUser"
          class="space-y-1.5 rounded-md border border-white/10 bg-white/[0.04] p-2"
          data-testid="sidebar-active-user"
        >
          <div class="flex items-center gap-2 min-w-0">
            <div
              class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-stone-200"
            >
              <User class="h-3.5 w-3.5" />
            </div>
            <div class="min-w-0 flex-1 leading-tight">
              <span class="block truncate text-[12px] font-semibold text-white">
                {{ currentUser.displayName }}
              </span>
              <span
                class="inline-block text-[10px] font-mono uppercase tracking-[0.06em] text-brand-400"
              >
                {{ roleLabel }}
              </span>
            </div>
          </div>
          <button
            type="button"
            class="flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[11px] font-semibold text-stone-200 hover:bg-white/[0.1] transition"
            data-testid="sidebar-lock-switch-btn"
            @click="logout()"
          >
            <LogOut class="h-3 w-3 text-stone-400" />
            {{ t('auth.lockSwitch') }}
          </button>
        </div>

        <button
          v-if="visibleUpdate"
          type="button"
          class="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
          data-testid="sidebar-update-badge"
          @click="showUpdateModal = true"
        >
          <ArrowUpCircle class="h-3.5 w-3.5 shrink-0" />
          {{ t('updates.badgeAvailable', { version: visibleUpdate.version }) }}
        </button>

        <button
          type="button"
          class="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-stone-300 hover:bg-white/[0.08] hover:text-white transition"
          data-testid="sidebar-feature-request-btn"
          @click="showFeatureRequestModal = true"
        >
          <MessageSquarePlus class="h-3.5 w-3.5 text-stone-400" />
          {{ t('featureReq.sidebarBtn') }}
        </button>

        <!-- Light / Dark / System Theme Toggle -->
        <div
          class="grid grid-cols-3 gap-0.5 rounded-md bg-white/[0.06] p-0.5"
          role="group"
          :aria-label="language === 'en' ? 'Color theme' : 'Tema de cores'"
        >
          <button
            v-for="opt in themeOptions"
            :key="opt.mode"
            type="button"
            :data-testid="`sidebar-theme-${opt.mode}`"
            :title="language === 'en' ? opt.labelEn : opt.labelPt"
            :aria-label="language === 'en' ? opt.labelEn : opt.labelPt"
            :aria-pressed="colorMode === opt.mode"
            class="flex items-center justify-center rounded-[4px] py-1 transition"
            :class="
              colorMode === opt.mode
                ? 'bg-stone-100 text-[#161614]'
                : 'text-stone-400 hover:text-white'
            "
            @click="setColorMode(opt.mode)"
          >
            <component :is="opt.icon" class="h-3.5 w-3.5" />
          </button>
        </div>

        <!-- Compact PT | EN Switcher -->
        <div
          class="grid grid-cols-2 gap-0.5 rounded-md bg-white/[0.06] p-0.5"
          role="group"
          aria-label="Language"
        >
          <button
            type="button"
            class="rounded-[4px] py-1 text-[11px] font-mono font-semibold transition"
            :class="
              language === 'pt'
                ? 'bg-stone-100 text-[#161614]'
                : 'text-stone-400 hover:text-white'
            "
            data-testid="sidebar-lang-pt"
            @click="void setLanguage('pt')"
          >
            PT
          </button>
          <button
            type="button"
            class="rounded-[4px] py-1 text-[11px] font-mono font-semibold transition"
            :class="
              language === 'en'
                ? 'bg-stone-100 text-[#161614]'
                : 'text-stone-400 hover:text-white'
            "
            data-testid="sidebar-lang-en"
            @click="void setLanguage('en')"
          >
            EN
          </button>
        </div>
      </div>
    </aside>

    <!-- Mobile Slide-Over Drawer -->
    <div v-if="sidebarOpen" class="fixed inset-0 z-50 flex lg:hidden">
      <div
        class="fixed inset-0 bg-[#161614]/60 backdrop-blur-[2px]"
        @click="sidebarOpen = false"
      />
      <aside
        class="relative z-10 flex w-60 max-w-[82vw] flex-col bg-surface-sidebar text-stone-200 select-none"
      >
        <div
          class="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-4"
        >
          <div class="flex items-center gap-2.5 min-w-0">
            <img
              v-if="settings.logoDataUrl"
              :src="settings.logoDataUrl"
              :alt="settings.storeName"
              class="h-8 w-8 shrink-0 rounded-md object-contain bg-white p-0.5"
            />
            <div
              v-else
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white/10"
              aria-hidden="true"
            >
              <svg viewBox="0 0 256 256" class="h-5 w-5" fill="none">
                <path fill="rgb(var(--brand-400))" d="M48 16 H208 L240 48 V64 H16 V48 Z" />
                <path
                  fill="#F6F5F1"
                  d="M32 80 H72 L128 136 L184 80 H224 V236 H192 V112 L128 176 L64 112 V236 H32 Z"
                />
                <rect fill="rgb(var(--brand-400))" x="80" y="190" width="96" height="18" />
                <rect fill="#F59E0B" x="80" y="218" width="96" height="18" />
              </svg>
            </div>
            <div class="leading-tight min-w-0">
              <span class="block truncate text-[14px] font-semibold tracking-tight text-white">
                {{ settings.storeName }}
              </span>
              <span
                v-if="settings.storeSubtitle"
                class="block truncate text-[10px] font-medium uppercase tracking-[0.08em] text-stone-400 mt-0.5"
              >
                {{ settings.storeSubtitle }}
              </span>
            </div>
          </div>
          <button
            type="button"
            class="rounded-md p-1.5 text-stone-400 hover:bg-white/10 hover:text-white"
            :aria-label="t('app.closeMenu')"
            @click="sidebarOpen = false"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <div
          v-if="isSimulation"
          class="mx-3 mt-3 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300"
        >
          <FlaskConical class="h-3.5 w-3.5 shrink-0" />
          <span class="truncate">{{ t('sim.activeBadge') }}</span>
        </div>

        <nav class="flex-1 space-y-0.5 overflow-y-auto px-2 py-4" :aria-label="t('nav.label')">
          <button
            v-for="item in navItems"
            :key="item.id"
            type="button"
            class="group relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-[13px] font-medium transition"
            :class="
              activeTab === item.id
                ? 'bg-white/[0.08] text-white'
                : 'text-stone-400 hover:bg-white/[0.04] hover:text-stone-100'
            "
            @click="handleNavClick(item.id)"
          >
            <span
              v-if="activeTab === item.id"
              class="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-brand-400"
              aria-hidden="true"
            />
            <component
              :is="item.icon"
              class="h-4 w-4 shrink-0"
              :class="
                activeTab === item.id
                  ? 'text-brand-400'
                  : 'text-stone-500 group-hover:text-stone-300'
              "
            />
            <span class="truncate">{{ item.label }}</span>
          </button>
        </nav>

        <div class="space-y-2 border-t border-white/[0.08] p-3">
          <button
            type="button"
            :disabled="!canOpenCashNav"
            class="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[12px] font-medium text-stone-300 hover:bg-white/[0.06] disabled:cursor-default transition"
            @click="canOpenCashNav && handleNavClick('cash')"
          >
            <span class="inline-flex items-center gap-2">
              <span
                class="h-2 w-2 rounded-full"
                :class="openSession ? 'bg-emerald-400' : 'bg-amber-400'"
              />
              {{ openSession ? t('cash.open') : t('cash.closed') }}
            </span>
            <span class="font-mono text-[10px] uppercase text-stone-500">
              {{ openSession ? 'ON' : 'OFF' }}
            </span>
          </button>

          <button
            v-if="showSimulationFeature"
            type="button"
            class="flex w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-white/[0.03] px-3 py-2 text-[12px] font-medium text-stone-200 hover:bg-white/[0.08] transition"
            @click="handleOpenSimulationModal"
          >
            <Play class="h-3.5 w-3.5 text-stone-400" />
            {{ isSimulation ? t('sim.tourBtn') : t('sim.button') }}
          </button>

          <div
            v-if="authEnabled && currentUser"
            class="space-y-1.5 rounded-md border border-white/10 bg-white/[0.04] p-2"
          >
            <div class="flex items-center gap-2 min-w-0">
              <div
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-stone-200"
              >
                <User class="h-3.5 w-3.5" />
              </div>
              <div class="min-w-0 flex-1 leading-tight">
                <span class="block truncate text-[12px] font-semibold text-white">
                  {{ currentUser.displayName }}
                </span>
                <span
                  class="inline-block text-[10px] font-mono uppercase tracking-[0.06em] text-brand-400"
                >
                  {{ roleLabel }}
                </span>
              </div>
            </div>
            <button
              type="button"
              class="flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[11px] font-semibold text-stone-200 hover:bg-white/[0.1] transition"
              @click="logout()"
            >
              <LogOut class="h-3 w-3 text-stone-400" />
              {{ t('auth.lockSwitch') }}
            </button>
          </div>

          <button
            v-if="visibleUpdate"
            type="button"
            class="flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
            data-testid="sidebar-update-badge"
            @click="showUpdateModal = true"
          >
            <ArrowUpCircle class="h-3.5 w-3.5 shrink-0" />
            {{ t('updates.badgeAvailable', { version: visibleUpdate.version }) }}
          </button>

          <button
            type="button"
            class="flex w-full items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-stone-300 hover:bg-white/[0.08] hover:text-white transition"
            data-testid="sidebar-feature-request-btn"
            @click="
              sidebarOpen = false;
              showFeatureRequestModal = true;
            "
          >
            <MessageSquarePlus class="h-3.5 w-3.5 text-stone-400" />
            {{ t('featureReq.sidebarBtn') }}
          </button>

          <div
            class="grid grid-cols-3 gap-0.5 rounded-md bg-white/[0.06] p-0.5"
            role="group"
            :aria-label="language === 'en' ? 'Color theme' : 'Tema de cores'"
          >
            <button
              v-for="opt in themeOptions"
              :key="opt.mode"
              type="button"
              :title="language === 'en' ? opt.labelEn : opt.labelPt"
              :aria-label="language === 'en' ? opt.labelEn : opt.labelPt"
              :aria-pressed="colorMode === opt.mode"
              class="flex items-center justify-center rounded-[4px] py-1 transition"
              :class="
                colorMode === opt.mode
                  ? 'bg-stone-100 text-[#161614]'
                  : 'text-stone-400 hover:text-white'
              "
              @click="setColorMode(opt.mode)"
            >
              <component :is="opt.icon" class="h-3.5 w-3.5" />
            </button>
          </div>

          <div
            class="grid grid-cols-2 gap-0.5 rounded-md bg-white/[0.06] p-0.5"
            role="group"
            aria-label="Language"
          >
            <button
              type="button"
              class="rounded-[4px] py-1 text-[11px] font-mono font-semibold transition"
              :class="
                language === 'pt'
                  ? 'bg-stone-100 text-[#161614]'
                  : 'text-stone-400 hover:text-white'
              "
              @click="void setLanguage('pt')"
            >
              PT
            </button>
            <button
              type="button"
              class="rounded-[4px] py-1 text-[11px] font-mono font-semibold transition"
              :class="
                language === 'en'
                  ? 'bg-stone-100 text-[#161614]'
                  : 'text-stone-400 hover:text-white'
              "
              @click="void setLanguage('en')"
            >
              EN
            </button>
          </div>
        </div>
      </aside>
    </div>

    <!-- Main Content Area -->
    <div class="flex flex-1 flex-col min-w-0 h-full">
      <!-- Mobile top bar (< lg only) -->
      <div
        class="flex items-center justify-between border-b border-border-hairline bg-surface-card px-4 py-2.5 lg:hidden shrink-0"
      >
        <button
          type="button"
          class="rounded-md p-1.5 text-ink-secondary hover:bg-surface-subtle"
          :aria-label="t('app.openMenu')"
          data-testid="mobile-menu-btn"
          @click="sidebarOpen = true"
        >
          <Menu class="h-5 w-5" />
        </button>
        <span class="text-sm font-semibold text-ink-primary truncate">
          {{ settings.storeName }}
        </span>
        <span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary">
          <span
            class="h-2 w-2 rounded-full"
            :class="openSession ? 'bg-emerald-500' : 'bg-amber-500'"
          />
          {{ openSession ? t('cash.open') : t('cash.closed') }}
        </span>
      </div>

      <!-- Isolated Simulation Mode Banner -->
      <div
        v-if="isSimulation"
        class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-5 py-2 text-xs text-[var(--status-warning-fg)] shrink-0"
        data-testid="simulation-active-banner"
      >
        <div class="flex items-center gap-2 font-medium">
          <FlaskConical class="h-3.5 w-3.5 shrink-0" />
          <span>{{ t('sim.bannerTitle') }}</span>
          <span class="hidden sm:inline opacity-80">
            — {{ t('sim.bannerSubtitle') }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-[var(--status-warning-border)] bg-surface-card px-2.5 py-1 font-semibold text-[var(--status-warning-fg)] hover:opacity-90"
            @click="onSetShowSimulation(true)"
          >
            <Play class="h-3 w-3" />
            {{ t('sim.tourBtn') }}
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1 font-semibold text-ink-secondary hover:bg-surface-subtle"
            data-testid="banner-back-to-prod-btn"
            @click="void handleBackToProd()"
          >
            <ArrowLeft class="h-3 w-3" />
            {{ t('sim.backBtn') }}
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-[var(--status-danger-border)] bg-surface-card px-2.5 py-1 font-semibold text-[var(--status-danger-fg)] hover:opacity-90"
            data-testid="banner-delete-sim-btn"
            @click="void handleDeleteSimAndReturn()"
          >
            <Trash2 class="h-3 w-3" />
            {{ t('sim.deleteBtn') }}
          </button>
        </div>
      </div>

      <!-- Active Screen -->
      <main
        class="flex-1 min-h-0 w-full"
        :class="
          activeTab === 'pos'
            ? 'p-0 overflow-hidden'
            : 'overflow-y-auto px-5 py-6 md:px-8 md:py-7'
        "
      >
        <div
          v-if="navItems.length === 0"
          class="mx-auto max-w-md rounded-lg border border-border-hairline bg-surface-card p-8 text-center space-y-3"
        >
          <ShieldAlert class="mx-auto h-7 w-7 text-ink-muted" />
          <h2 class="text-base font-semibold text-ink-primary">
            {{ t('auth.noPermissionTitle') }}
          </h2>
          <p class="text-sm text-ink-muted">{{ t('auth.noPermissionHint') }}</p>
        </div>

        <PosScreen
          v-if="activeTab === 'pos' && can('pos.sell')"
          :service="service"
          :products="products"
          :open-session="openSession"
          :recent-sales="recentSales"
          :saved-purchases="savedPurchases"
          @data-changed="void refreshAll()"
          @navigate-to-cash="activeTab = 'cash'"
          @notify="notify"
        />

        <CashSessionScreen
          v-if="activeTab === 'cash' && (can('cash.open_close') || can('cash.movements'))"
          :service="service"
          :open-session="openSession"
          @data-changed="void refreshAll()"
          @notify="notify"
        />

        <ProductsStockScreen
          v-if="activeTab === 'stock' && can('products.view')"
          :service="service"
          :products="products"
          :refresh-tick="refreshTick"
          :initial-sub-tab="stockSubTab"
          @data-changed="void refreshAll()"
          @notify="notify"
        />

        <DailySummaryScreen
          v-if="activeTab === 'summary' && (can('summary.view_sales') || can('summary.view_profit'))"
          :service="service"
          :refresh-tick="refreshTick"
        />

        <AiEntryScreen
          v-if="activeTab === 'ai' && can('ai.entry')"
          :service="service"
          :products="products"
          :incoming-draft="incomingAiDraft"
          @incoming-draft-consumed="incomingAiDraft = null"
          @data-changed="void refreshAll()"
          @notify="notify"
        />

        <CustomersScreen
          v-if="activeTab === 'customers' && can('customers.view')"
          :service="service"
          :products="products"
          :open-session="openSession"
          @data-changed="void refreshAll()"
          @notify="notify"
        />

        <AdminScreen
          v-if="activeTab === 'admin' && can('admin.settings')"
          :products="products"
          :show-simulation-button="showSimulationFeature"
          :show-access-control-button="canAccessTab && !authEnabled"
          @open-simulation="handleOpenSimulationModal"
          @open-access-control="activeTab = 'access'"
          @open-feature-request="showFeatureRequestModal = true"
          @open-update-modal="handleOpenUpdateModal"
          @notify="notify"
        />

        <AccessControlScreen
          v-if="activeTab === 'access' && canAccessTab"
          @notify="notify"
        />
      </main>
    </div>

    <!-- Simulation Modal -->
    <SimulationModal
      v-if="showSimulation && showSimulationFeature"
      :result="simResult"
      :is-in-simulation="isSimulation"
      :on-run-simulation="handleRunSimulation"
      :on-delete-simulation="handleDeleteSimAndReturn"
      @jump-to="handleSimulationJump"
      @close="onSetShowSimulation(false)"
    />

    <!-- Feature Request Modal -->
    <FeatureRequestModal
      v-if="showFeatureRequestModal"
      @close="showFeatureRequestModal = false"
      @notify="notify"
    />

    <!-- Update Notifier Modal -->
    <UpdateNotifierModal
      v-if="showUpdateModal && availableUpdate"
      :current-version="currentAppVersion"
      :latest="availableUpdate"
      @dismissed="(v) => (dismissedVersion = v)"
      @close="showUpdateModal = false"
    />

    <!-- Bottom-Center Charcoal Toast -->
    <div
      v-if="toast"
      class="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex max-w-md items-center gap-2.5 rounded-lg border border-stone-700 bg-surface-toast px-4 py-2.5 text-[13px] font-medium text-white shadow-lg"
      role="status"
      data-testid="toast-notification"
    >
      <span
        class="h-2 w-2 shrink-0 rounded-full"
        :class="
          toast.tone === 'success'
            ? 'bg-emerald-400'
            : toast.tone === 'warning'
              ? 'bg-amber-400'
              : 'bg-red-400'
        "
      />
      <span>{{ toast.message }}</span>
    </div>
  </div>
</template>
