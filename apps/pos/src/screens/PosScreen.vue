<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { AuthUser, GuardedMercadinService } from '@mercadin/auth';
import {
  calculateLineTaxCents,
  calculateLineTotalCents,
  formatQtyMilli,
  formatTaxRateBps,
  type CashSession,
  type CreateSaleItemInput,
  type Customer,
  type DispatchChannel,
  type MercadinService,
  type Product,
  type SaleWithDetails,
  type SavedPurchaseWithItems,
  type UpdateSaleInput,
} from '@mercadin/core';
import {
  AlertTriangle,
  Barcode,
  Bookmark,
  Camera,
  History,
  Minus,
  Plus,
  Scale,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import {
  formatPurchaseSummaryText,
  saleToDispatchEntry,
  sendViaWebhook,
} from '../lib/dispatch';
import {
  extractPrintableChar,
  isEnterKeyEvent,
  isTouchDevice,
} from '../lib/scanner';
import WeightKeypadModal from '../components/WeightKeypadModal.vue';
import CameraScannerModal, {
  type CameraScanFeedback,
} from '../components/CameraScannerModal.vue';
import MixedPaymentModal, {
  type ConfirmedPaymentLine,
  type LoyaltyCheckoutPayload,
} from '../components/MixedPaymentModal.vue';
import PostSaleLoyaltyModal from '../components/PostSaleLoyaltyModal.vue';
import RecentSalesDrawer from '../components/RecentSalesDrawer.vue';
import SavedPurchaseModal, {
  type SavedPurchaseFormValues,
} from '../components/SavedPurchaseModal.vue';

interface CartItem {
  product: Product;
  qtyMilli: number;
}

const props = defineProps<{
  service: MercadinService | GuardedMercadinService;
  products: Product[];
  openSession: CashSession | null;
  recentSales: SaleWithDetails[];
  savedPurchases: SavedPurchaseWithItems[];
}>();

const emit = defineEmits<{
  'data-changed': [];
  'navigate-to-cash': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { settings, formatMoney, getPaymentMethodMeta, language, t } = useStoreSettings();
const { can } = useAuth();
const canSell = computed(() => can('pos.sell'));
const locale = computed(() => (language.value === 'en' ? 'en-US' : 'pt-BR'));

const search = ref('');
const cart = ref<CartItem[]>([]);
const editingDraft = ref<SavedPurchaseWithItems | null>(null);
const weightTarget = ref<{ product: Product; initialQtyMilli?: number } | null>(null);
const showPayment = ref(false);
const finalizeDraftTarget = ref<SavedPurchaseWithItems | null>(null);
const showSavedModal = ref(false);
const showRecentSales = ref(false);
const showCameraScanner = ref(false);
const cameraFeedback = ref<CameraScanFeedback | null>(null);
const postSaleLoyalty = ref<{ customer: Customer; sale: SaleWithDetails } | null>(null);

const searchInputRef = ref<HTMLInputElement | null>(null);
let scanBuffer = { text: '', lastTime: 0 };

const notify = (message: string, tone?: 'success' | 'warning' | 'error') => {
  emit('notify', message, tone);
};

const focusSearchIfDesktop = () => {
  if (!isTouchDevice()) {
    searchInputRef.value?.focus();
  }
};

const anyOverlayOpen = computed(
  () =>
    Boolean(weightTarget.value) ||
    showPayment.value ||
    Boolean(finalizeDraftTarget.value) ||
    showSavedModal.value ||
    showRecentSales.value ||
    showCameraScanner.value ||
    Boolean(postSaleLoyalty.value),
);

const favorites = computed(() => props.products.filter((p) => p.isFavorite));

const filteredProducts = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return favorites.value.length > 0 ? favorites.value : props.products;
  return props.products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.ean && p.ean.toLowerCase().includes(q)),
  );
});

const cartTotals = computed(() => {
  let subtotal = 0;
  let tax = 0;
  for (const item of cart.value) {
    const lineSubtotal = calculateLineTotalCents(item.qtyMilli, item.product.priceCents);
    const lineTax = calculateLineTaxCents(
      lineSubtotal,
      Boolean(item.product.isTaxable),
      item.product.taxRateBps ?? 0,
    );
    subtotal += lineSubtotal;
    tax += lineTax;
  }
  return {
    cartSubtotalCents: subtotal,
    cartTaxCents: tax,
    cartTotalCents: subtotal + tax,
  };
});

const cartSubtotalCents = computed(() => cartTotals.value.cartSubtotalCents);
const cartTaxCents = computed(() => cartTotals.value.cartTaxCents);
const cartTotalCents = computed(() => cartTotals.value.cartTotalCents);

const pendingReviewSalesCount = computed(
  () =>
    props.recentSales.filter(
      (s) => s.status !== 'voided' && s.reviewStatus === 'pending_review',
    ).length,
);

const headerBadgeCount = computed(
  () => props.savedPurchases.length + pendingReviewSalesCount.value,
);

const negativeStockInCart = computed(() =>
  cart.value.filter(
    (item) => item.product.stockMilli <= 0 || item.qtyMilli > item.product.stockMilli,
  ),
);

const editingDraftLabel = computed(
  () =>
    editingDraft.value?.label?.trim() ||
    (editingDraft.value ? `#${editingDraft.value.id.slice(-6)}` : ''),
);

const addProductToCart = (product: Product, qtyMilli?: number) => {
  if (product.unit === 'kg' && qtyMilli === undefined) {
    const existing = cart.value.find((c) => c.product.id === product.id);
    weightTarget.value = { product, initialQtyMilli: existing?.qtyMilli };
    return;
  }

  const delta = qtyMilli ?? 1000;
  const idx = cart.value.findIndex((item) => item.product.id === product.id);
  if (idx === -1) {
    cart.value = [...cart.value, { product, qtyMilli: delta }];
    return;
  }
  const next = [...cart.value];
  if (product.unit === 'kg' && qtyMilli !== undefined) {
    next[idx] = { product, qtyMilli: delta };
  } else {
    next[idx] = { product, qtyMilli: next[idx].qtyMilli + delta };
  }
  cart.value = next;
};

const lookupAndAddBySearch = async (rawInput: string) => {
  const raw = rawInput.trim();
  if (!raw) return;

  const byEan = await props.service.getProductByEan(raw);
  if (byEan) {
    addProductToCart(byEan);
    search.value = '';
    scanBuffer = { text: '', lastTime: 0 };
    notify(t('pos.addedToast', { name: byEan.name }), 'success');
    focusSearchIfDesktop();
    return;
  }

  if (filteredProducts.value.length === 1) {
    addProductToCart(filteredProducts.value[0]);
    search.value = '';
    scanBuffer = { text: '', lastTime: 0 };
    focusSearchIfDesktop();
    return;
  }

  notify(t('pos.eanNotFound', { ean: raw }), 'warning');
};

const handleGlobalKeyDown = (e: KeyboardEvent) => {
  if (anyOverlayOpen.value) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const active = document.activeElement as HTMLElement | null;
  if (active) {
    const tag = active.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      active.isContentEditable
    ) {
      return;
    }
  }

  const isActionElement = Boolean(
    active && (active.tagName === 'BUTTON' || active.tagName === 'A'),
  );

  if (isEnterKeyEvent(e)) {
    if (isActionElement && scanBuffer.text.length === 0) {
      return;
    }
    const currentQuery = (scanBuffer.text || search.value).trim();
    if (currentQuery.length > 0) {
      e.preventDefault();
      scanBuffer = { text: '', lastTime: 0 };
      void lookupAndAddBySearch(currentQuery);
    }
    return;
  }

  if (e.key === 'Backspace' && search.value.length > 0) {
    e.preventDefault();
    search.value = search.value.slice(0, -1);
    scanBuffer.text = scanBuffer.text.slice(0, -1);
    return;
  }

  const ch = extractPrintableChar(e);
  if (ch) {
    if (isActionElement && ch === ' ' && scanBuffer.text.length === 0) {
      return;
    }
    e.preventDefault();
    const now = Date.now();
    if (now - scanBuffer.lastTime > 1500 && search.value === '') {
      scanBuffer.text = '';
    }
    scanBuffer.text += ch;
    scanBuffer.lastTime = now;
    search.value += ch;
  }
};

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeyDown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeyDown);
});

const handleSearchInput = (e: Event) => {
  const raw = (e.target as HTMLInputElement).value;
  if (raw.includes('\r') || raw.includes('\n')) {
    const cleaned = raw.replace(/[\r\n]+/g, '');
    search.value = cleaned;
    void lookupAndAddBySearch(cleaned);
    return;
  }
  search.value = raw;
};

const handleSearchKeyDown = async (e: KeyboardEvent) => {
  if (!isEnterKeyEvent(e)) return;
  e.preventDefault();
  await lookupAndAddBySearch((e.currentTarget as HTMLInputElement).value);
};

const handleSearchSubmit = async () => {
  await lookupAndAddBySearch(searchInputRef.value?.value ?? search.value);
};

const handleCameraScan = async (rawCode: string): Promise<boolean> => {
  const code = rawCode.trim();
  if (!code) return true;

  const byEan = await props.service.getProductByEan(code);
  if (byEan) {
    addProductToCart(byEan);
    if (byEan.unit === 'kg') {
      showCameraScanner.value = false;
      cameraFeedback.value = null;
      return false;
    }
    const message = t('pos.addedToast', { name: byEan.name });
    cameraFeedback.value = { message, tone: 'success' };
    notify(message, 'success');
    return true;
  }

  cameraFeedback.value = {
    message: t('pos.eanNotFound', { ean: code }),
    tone: 'warning',
  };
  return true;
};

const adjustCartQty = (productId: string, deltaMilli: number) => {
  cart.value = cart.value
    .map((item) =>
      item.product.id === productId
        ? { ...item, qtyMilli: item.qtyMilli + deltaMilli }
        : item,
    )
    .filter((item) => item.qtyMilli > 0);
};

const removeFromCart = (productId: string) => {
  cart.value = cart.value.filter((item) => item.product.id !== productId);
};

const handleWeightConfirm = (qtyMilli: number) => {
  if (!weightTarget.value) return;
  addProductToCart(weightTarget.value.product, qtyMilli);
  weightTarget.value = null;
};

const handleSaveDraft = async (values: SavedPurchaseFormValues) => {
  const items = cart.value.map((item) => ({
    productId: item.product.id,
    qtyMilli: item.qtyMilli,
  }));

  if (editingDraft.value) {
    await props.service.updateSavedPurchase(editingDraft.value.id, {
      ...values,
      items,
    });
    notify(t('pos.updatedDraftSuccess'), 'success');
  } else {
    await props.service.createSavedPurchase({
      ...values,
      items,
    });
    notify(t('pos.savedDraftSuccess'), 'success');
  }

  cart.value = [];
  editingDraft.value = null;
  showSavedModal.value = false;
  emit('data-changed');
  focusSearchIfDesktop();
};

const handleEditDraftInPos = (draft: SavedPurchaseWithItems) => {
  const productMap = new Map(props.products.map((p) => [p.id, p]));
  const loadedCart: CartItem[] = [];
  for (const item of draft.items) {
    const existing = productMap.get(item.productId);
    if (existing) {
      loadedCart.push({ product: existing, qtyMilli: item.qtyMilli });
    } else {
      loadedCart.push({
        product: {
          id: item.productId,
          name: item.productName,
          priceCents: item.unitPriceCents,
          costCents: 0,
          stockMilli: 0,
          unit: item.unit,
          sku: null,
          ean: null,
          minStockMilli: 0,
          isFavorite: false,
          imageUrl: null,
          isTaxable: item.taxRateBps > 0,
          taxRateBps: item.taxRateBps ?? 0,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          deletedAt: null,
        },
        qtyMilli: item.qtyMilli,
      });
    }
  }
  cart.value = loadedCart;
  editingDraft.value = draft;
  showRecentSales.value = false;
};

const handleCancelEditDraft = () => {
  editingDraft.value = null;
  cart.value = [];
  focusSearchIfDesktop();
};

const buildSaleItemsWithLoyalty = (
  cartItems: CartItem[],
  rewardItems: LoyaltyCheckoutPayload['rewardItems'],
): CreateSaleItemInput[] => {
  const zeroToDeductByProduct = new Map<string, number>();
  for (const reward of rewardItems) {
    if (reward.mode === 'zero_cart') {
      zeroToDeductByProduct.set(
        reward.productId,
        (zeroToDeductByProduct.get(reward.productId) ?? 0) + reward.qtyMilli,
      );
    }
  }

  const items: CreateSaleItemInput[] = [];
  for (const item of cartItems) {
    const deductLeft = zeroToDeductByProduct.get(item.product.id) ?? 0;
    if (deductLeft > 0) {
      const deducted = Math.min(item.qtyMilli, deductLeft);
      zeroToDeductByProduct.set(item.product.id, deductLeft - deducted);
      const paidQty = item.qtyMilli - deducted;
      if (paidQty > 0) {
        items.push({ productId: item.product.id, qtyMilli: paidQty });
      }
    } else {
      items.push({ productId: item.product.id, qtyMilli: item.qtyMilli });
    }
  }

  for (const reward of rewardItems) {
    items.push({
      productId: reward.productId,
      qtyMilli: reward.qtyMilli,
      isLoyaltyReward: true,
    });
  }

  return items;
};

const handleConfirmSale = async (
  payments: ConfirmedPaymentLine[],
  loyalty?: LoyaltyCheckoutPayload,
) => {
  if (!props.openSession) {
    throw new Error(t('pay.openCashFirst'));
  }

  const mappedPayments = payments.map((p) => ({
    method: p.method,
    amountCents: p.amountCents,
    receivedCents: p.receivedCents,
  }));

  const hasLoyalty = Boolean(
    loyalty?.customerId || (loyalty?.rewardItems?.length ?? 0) > 0,
  );

  let result;
  if (editingDraft.value && !hasLoyalty) {
    await props.service.updateSavedPurchase(editingDraft.value.id, {
      items: cart.value.map((item) => ({
        productId: item.product.id,
        qtyMilli: item.qtyMilli,
      })),
    });
    result = await props.service.finalizeSavedPurchase(editingDraft.value.id, {
      cashSessionId: props.openSession.id,
      payments: mappedPayments,
    });
  } else {
    const draftToDiscardId = editingDraft.value?.id ?? null;
    const saleItems = buildSaleItemsWithLoyalty(cart.value, loyalty?.rewardItems ?? []);
    result = await props.service.createSale({
      cashSessionId: props.openSession.id,
      customerId: loyalty?.customerId ?? null,
      items: saleItems,
      payments: mappedPayments,
      customerName: editingDraft.value?.customerName ?? undefined,
      customerEmail: editingDraft.value?.customerEmail ?? undefined,
      customerPhone: editingDraft.value?.customerPhone ?? undefined,
      notes: editingDraft.value?.notes ?? undefined,
    });
    if (draftToDiscardId) {
      await props.service.discardSavedPurchase(draftToDiscardId);
    }
  }

  cart.value = [];
  editingDraft.value = null;
  showPayment.value = false;
  emit('data-changed');

  let openedPostSale = false;
  if (loyalty?.customerId) {
    const refreshedCustomer = await props.service.getCustomerById(loyalty.customerId);
    if (refreshedCustomer) {
      postSaleLoyalty.value = { customer: refreshedCustomer, sale: result.sale };
      openedPostSale = true;
    }
  }
  if (!openedPostSale) {
    focusSearchIfDesktop();
  }

  if (result.negativeStockWarnings.length > 0) {
    const names = result.negativeStockWarnings.map((w) => w.productName).join(', ');
    notify(t('pos.saleSuccessWarning', { names }), 'warning');
  } else {
    notify(t('pos.saleSuccess'), 'success');
  }
};

const handleConfirmFinalizeDraft = async (payments: ConfirmedPaymentLine[]) => {
  if (!finalizeDraftTarget.value) return;
  if (!props.openSession) {
    throw new Error(t('pay.openCashFirst'));
  }

  const draftId = finalizeDraftTarget.value.id;
  const result = await props.service.finalizeSavedPurchase(draftId, {
    cashSessionId: props.openSession.id,
    payments: payments.map((p) => ({
      method: p.method,
      amountCents: p.amountCents,
      receivedCents: p.receivedCents,
    })),
  });

  if (editingDraft.value?.id === draftId) {
    editingDraft.value = null;
    cart.value = [];
  }
  finalizeDraftTarget.value = null;
  emit('data-changed');
  focusSearchIfDesktop();

  if (result.negativeStockWarnings.length > 0) {
    const names = result.negativeStockWarnings.map((w) => w.productName).join(', ');
    notify(t('pos.saleSuccessWarning', { names }), 'warning');
  } else {
    notify(t('pos.saleSuccess'), 'success');
  }
};

const handleDiscardDraft = async (draftId: string) => {
  await props.service.discardSavedPurchase(draftId);
  if (editingDraft.value?.id === draftId) {
    editingDraft.value = null;
    cart.value = [];
  }
  emit('data-changed');
  notify(t('pos.discardDraftSuccess'), 'success');
};

const handleUpdateSale = async (saleId: string, input: UpdateSaleInput) => {
  await props.service.updateSale(saleId, input);
  emit('data-changed');
  notify(t('sales.editSaleSuccess'), 'success');
};

const handleValidateSale = async (sale: SaleWithDetails) => {
  const validatedSale = await props.service.markSaleReviewStatus(sale.id, 'validated');

  const dispatchConfig = settings.value.dispatchConfig;
  const webhookUrl = dispatchConfig?.webhookUrl?.trim();
  if (dispatchConfig?.autoSendOnValidate && webhookUrl) {
    const entry = saleToDispatchEntry(validatedSale);
    const summaryText = formatPurchaseSummaryText(entry, {
      storeName: settings.value.storeName,
      formatMoney,
      formatPaymentLabel: (method) => getPaymentMethodMeta(method).label,
      locale: locale.value,
      language: language.value,
    });
    const recipient =
      validatedSale.customerEmail ||
      dispatchConfig.defaultEmail ||
      validatedSale.customerPhone ||
      dispatchConfig.defaultPhone ||
      null;

    const res = await sendViaWebhook({
      config: dispatchConfig,
      getCurrentConfig: () => settings.value.dispatchConfig,
      channel: 'webhook',
      recipient,
      subject: `${settings.value.storeName} — #${validatedSale.id.slice(0, 8).toUpperCase()}`,
      summaryText,
      entries: [entry],
      storeName: settings.value.storeName,
    });

    if (res.ok) {
      await props.service.markSaleReviewStatus(validatedSale.id, 'sent', 'webhook');
      emit('data-changed');
      notify(t('sendModal.webhookSuccess'), 'success');
      return;
    }

    emit('data-changed');
    notify(
      t('sendModal.webhookError', { error: res.error ?? 'Unknown error' }),
      'warning',
    );
    return;
  }

  emit('data-changed');
  notify(t('sales.validatedToast'), 'success');
};

const handleMarkSalesSent = async (saleIds: string[], channel: DispatchChannel) => {
  await Promise.all(
    saleIds.map((id) => props.service.markSaleReviewStatus(id, 'sent', channel)),
  );
  emit('data-changed');
};

const handleMarkDraftsSent = async (draftIds: string[], channel: DispatchChannel) => {
  await Promise.all(
    draftIds.map((id) => props.service.markSavedPurchaseSent(id, channel)),
  );
  emit('data-changed');
};

const handleVoidSale = async (saleId: string, reason: string) => {
  await props.service.voidSale(saleId, reason);
  emit('data-changed');
  notify(t('pos.voidSuccess'), 'success');
};

const handleVoidSaleWithOverride = computed(() => {
  const svc = props.service;
  if ('voidSaleWithOverride' in svc) {
    return async (saleId: string, reason: string, authorizer: AuthUser) => {
      await svc.voidSaleWithOverride(saleId, reason, authorizer);
      emit('data-changed');
      notify(t('pos.voidSuccess'), 'success');
    };
  }
  return undefined;
});

const savedModalInitialValues = computed(() =>
  editingDraft.value
    ? {
        label: editingDraft.value.label,
        customerName: editingDraft.value.customerName,
        customerEmail: editingDraft.value.customerEmail,
        customerPhone: editingDraft.value.customerPhone,
        notes: editingDraft.value.notes,
      }
    : undefined,
);

const handleClosePostSaleLoyalty = () => {
  postSaleLoyalty.value = null;
  focusSearchIfDesktop();
};

const handleFinalizeDraftTrigger = (draft: SavedPurchaseWithItems) => {
  showRecentSales.value = false;
  finalizeDraftTarget.value = draft;
};
</script>

<template>
  <div class="flex h-full flex-col lg:flex-row">
    <!-- Left: Warm Paper / Charcoal Workspace -->
    <section class="flex min-w-0 flex-1 flex-col gap-4 overflow-hidden bg-surface-canvas p-4 lg:p-5">
      <!-- Search & Barcode bar -->
      <div class="flex shrink-0 gap-2">
        <form class="relative flex-1" @submit.prevent="handleSearchSubmit">
          <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            ref="searchInputRef"
            type="text"
            :value="search"
            enterkeyhint="search"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="t('pos.searchPlaceholder')"
            class="w-full rounded-lg border border-border-hairline bg-surface-card py-2.5 pl-10 pr-28 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="pos-search-input"
            @input="handleSearchInput"
            @keydown="handleSearchKeyDown"
          />
          <button type="submit" tabindex="-1" aria-hidden="true" class="sr-only" />
          <div class="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 text-ink-muted">
            <span class="hidden text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--status-success-fg)] sm:inline">
              {{ t('pos.scannerReady') }}
            </span>
            <Barcode class="h-4 w-4" />
          </div>
        </form>
        <button
          type="button"
          :aria-label="t('scanner.openCamera')"
          :title="t('scanner.openCamera')"
          class="inline-flex shrink-0 items-center justify-center rounded-lg border border-border-hairline bg-surface-card px-3 py-2.5 text-ink-secondary transition hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent-text)]"
          data-testid="pos-camera-scan-btn"
          @click="
            cameraFeedback = null;
            showCameraScanner = true;
          "
        >
          <Camera class="h-4 w-4" />
        </button>
        <button
          type="button"
          class="inline-flex shrink-0 items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-3.5 py-2.5 text-[13px] font-semibold text-ink-secondary transition hover:border-border-strong"
          data-testid="open-recent-sales-btn"
          @click="showRecentSales = true"
        >
          <History class="h-4 w-4 text-ink-muted" />
          <span class="hidden sm:inline">{{ t('pos.recentSales') }}</span>
          <span
            v-if="headerBadgeCount > 0"
            class="rounded-full px-1.5 py-0.5 font-numeric text-[10px] font-bold leading-none"
            :class="
              savedPurchases.length > 0
                ? 'border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
                : 'bg-surface-subtle text-ink-secondary'
            "
            data-testid="pos-drawer-badge"
          >
            {{ headerBadgeCount }}
          </span>
        </button>
      </div>

      <!-- Quiet uppercase kicker -->
      <div class="flex shrink-0 items-center justify-between">
        <h2 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
          {{
            search.trim()
              ? t('pos.results', { count: filteredProducts.length })
              : t('pos.favoritesTitle')
          }}
        </h2>
        <button
          v-if="search.trim()"
          type="button"
          class="text-xs font-medium text-[var(--brand-accent-text)] hover:underline"
          @click="search = ''"
        >
          {{ t('pos.clearSearch') }}
        </button>
      </div>

      <!-- Tactile flat product tiles -->
      <div class="grid flex-1 content-start grid-cols-2 gap-2.5 overflow-y-auto pb-2 md:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4">
        <div
          v-if="filteredProducts.length === 0"
          class="col-span-full rounded-lg border border-dashed border-border-strong bg-surface-card p-10 text-center text-sm text-ink-muted"
        >
          {{ t('pos.noProducts') }}
        </div>
        <button
          v-for="product in filteredProducts"
          :key="product.id"
          type="button"
          class="group flex min-h-[116px] flex-col justify-between rounded-lg border border-border-hairline bg-surface-card p-3.5 text-left transition hover:border-border-strong active:scale-[0.99]"
          :data-testid="`product-card-${product.name}`"
          @click="addProductToCart(product)"
        >
          <div class="flex items-start gap-2.5">
            <img
              v-if="product.imageUrl"
              :src="product.imageUrl"
              :alt="product.name"
              class="h-10 w-10 shrink-0 rounded-md border border-border-hairline bg-surface-subtle object-cover"
            />
            <div class="flex min-w-0 flex-1 items-start justify-between gap-1.5">
              <span class="line-clamp-2 text-[13.5px] font-semibold leading-snug text-ink-primary group-hover:text-[var(--brand-accent-text)]">
                {{ product.name }}
              </span>
              <Scale
                v-if="product.unit === 'kg'"
                class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted"
                :aria-label="t('pos.weighedTooltip')"
              />
            </div>
          </div>

          <div class="mt-3 flex items-end justify-between gap-2 border-t border-border-hairline pt-2">
            <div class="flex items-baseline gap-1 whitespace-nowrap">
              <span class="font-numeric whitespace-nowrap text-[15px] font-bold text-ink-primary">
                {{ formatMoney(product.priceCents) }}
              </span>
              <span class="font-mono text-[10px] text-ink-muted">
                /{{ product.unit }}
              </span>
              <span
                v-if="product.isTaxable && product.taxRateBps > 0"
                class="rounded border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1 py-0.5 font-mono text-[9px] font-semibold text-[var(--status-warning-fg)]"
              >
                +{{ formatTaxRateBps(product.taxRateBps, locale) }}
              </span>
            </div>

            <span
              class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-numeric text-[11px] font-medium"
              :class="
                product.stockMilli <= 0
                  ? 'text-[var(--status-danger-fg)]'
                  : product.stockMilli <= product.minStockMilli
                    ? 'text-[var(--status-warning-fg)]'
                    : 'text-ink-muted'
              "
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                :class="
                  product.stockMilli <= 0
                    ? 'bg-red-500'
                    : product.stockMilli <= product.minStockMilli
                      ? 'bg-amber-500'
                      : 'bg-border-strong'
                "
              />
              {{ formatQtyMilli(product.stockMilli, product.unit) }}
            </span>
          </div>
        </button>
      </div>
    </section>

    <!-- Right: Docked Register / Receipt Rail -->
    <aside class="flex w-full shrink-0 flex-col border-t border-border-hairline bg-surface-card lg:h-full lg:w-[400px] lg:border-l lg:border-t-0">
      <!-- Register Header -->
      <div class="flex shrink-0 items-center justify-between border-b border-border-hairline px-5 py-3.5">
        <div class="flex items-center gap-2">
          <ShoppingCart class="h-4 w-4 text-ink-muted" />
          <h2 class="text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-secondary">
            {{ t('pos.cartTitle') }}
          </h2>
          <span class="font-numeric text-[11px] font-semibold text-ink-muted">
            ({{ cart.length }})
          </span>
        </div>
        <button
          v-if="cart.length > 0"
          type="button"
          class="text-xs font-medium text-ink-muted transition hover:text-[var(--status-danger-fg)]"
          @click="cart = []"
        >
          {{ t('common.clear') }}
        </button>
      </div>

      <!-- Editing Draft Banner -->
      <div
        v-if="editingDraft"
        class="mx-5 mt-3 flex shrink-0 items-center justify-between gap-2 rounded-md border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] px-3 py-2 text-xs text-[var(--brand-accent-text)]"
        data-testid="editing-draft-banner"
      >
        <div class="flex min-w-0 items-center gap-1.5">
          <Bookmark class="h-3.5 w-3.5 shrink-0" />
          <span class="truncate font-semibold">
            {{ t('pos.editingDraftBanner', { label: editingDraftLabel }) }}
          </span>
        </div>
        <button
          type="button"
          class="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-semibold hover:bg-black/5"
          data-testid="cancel-edit-draft-btn"
          @click="handleCancelEditDraft"
        >
          <X class="h-3 w-3" />
          {{ t('pos.cancelEditDraft') }}
        </button>
      </div>

      <!-- Non-blocking negative stock notice -->
      <div
        v-if="negativeStockInCart.length > 0"
        class="mx-5 mt-3 flex shrink-0 items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-[12px] text-[var(--status-warning-fg)]"
        data-testid="negative-stock-warning"
      >
        <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div>
          <span class="font-semibold">{{ t('pos.negativeStockTitle') }}</span>
          {{
            negativeStockInCart.length === 1
              ? t('pos.negativeStockSingle', { name: negativeStockInCart[0].product.name })
              : t('pos.negativeStockMulti', { count: negativeStockInCart.length })
          }}
          {{ t('pos.negativeStockNote') }}
        </div>
      </div>

      <!-- Cart Receipt Lines -->
      <div class="min-h-[160px] flex-1 divide-y divide-border-hairline overflow-y-auto px-5 py-2">
        <div
          v-if="cart.length === 0"
          class="flex h-full min-h-[160px] flex-col items-center justify-center text-center text-sm text-ink-muted"
        >
          <p class="max-w-[220px] leading-relaxed">{{ t('pos.cartEmpty') }}</p>
        </div>

        <div
          v-for="item in cart"
          :key="item.product.id"
          class="py-3"
          :data-testid="`cart-item-${item.product.name}`"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 items-start gap-2.5">
              <img
                v-if="item.product.imageUrl"
                :src="item.product.imageUrl"
                :alt="item.product.name"
                class="h-9 w-9 shrink-0 rounded-md border border-border-hairline object-cover"
              />
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="truncate text-[13.5px] font-semibold text-ink-primary">
                    {{ item.product.name }}
                  </span>
                  <span
                    v-if="
                      item.product.stockMilli <= 0 ||
                      item.qtyMilli > item.product.stockMilli
                    "
                    class="shrink-0 text-[10px] font-semibold text-[var(--status-warning-fg)]"
                  >
                    • {{ t('pos.lowStockBadge') }}
                  </span>
                </div>
                <p class="mt-0.5 font-numeric text-[11px] text-ink-muted">
                  {{ formatMoney(item.product.priceCents) }} / {{ item.product.unit }}
                  <span
                    v-if="
                      calculateLineTaxCents(
                        calculateLineTotalCents(item.qtyMilli, item.product.priceCents),
                        Boolean(item.product.isTaxable),
                        item.product.taxRateBps ?? 0,
                      ) > 0
                    "
                    class="ml-1.5 font-semibold text-[var(--status-warning-fg)]"
                  >
                    +{{
                      formatMoney(
                        calculateLineTaxCents(
                          calculateLineTotalCents(item.qtyMilli, item.product.priceCents),
                          Boolean(item.product.isTaxable),
                          item.product.taxRateBps ?? 0,
                        ),
                      )
                    }}
                    ({{ formatTaxRateBps(item.product.taxRateBps, locale) }})
                  </span>
                </p>
              </div>
            </div>
            <span class="shrink-0 font-numeric text-[14px] font-bold text-ink-primary">
              {{ formatMoney(calculateLineTotalCents(item.qtyMilli, item.product.priceCents)) }}
            </span>
          </div>

          <div class="mt-2.5 flex items-center justify-between">
            <button
              v-if="item.product.unit === 'kg'"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-surface-canvas px-2.5 py-1 font-numeric text-[12px] font-semibold text-ink-secondary hover:border-border-strong"
              @click="
                weightTarget = {
                  product: item.product,
                  initialQtyMilli: item.qtyMilli,
                }
              "
            >
              <Scale class="h-3 w-3 text-ink-muted" />
              {{ formatQtyMilli(item.qtyMilli, 'kg') }}
              <span class="font-sans font-normal text-ink-muted">
                ({{ t('pos.editWeight') }})
              </span>
            </button>
            <div
              v-else
              class="inline-flex items-center rounded-md border border-border-hairline bg-surface-canvas"
            >
              <button
                type="button"
                class="flex h-7 w-7 items-center justify-center rounded-l-md text-ink-secondary hover:bg-surface-subtle"
                aria-label="-"
                @click="adjustCartQty(item.product.id, -1000)"
              >
                <Minus class="h-3.5 w-3.5" />
              </button>
              <span class="min-w-[40px] text-center font-numeric text-[12px] font-semibold text-ink-primary">
                {{ formatQtyMilli(item.qtyMilli, 'un') }}
              </span>
              <button
                type="button"
                class="flex h-7 w-7 items-center justify-center rounded-r-md text-ink-secondary hover:bg-surface-subtle"
                aria-label="+"
                @click="adjustCartQty(item.product.id, 1000)"
              >
                <Plus class="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              class="rounded-md p-1.5 text-ink-muted transition hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
              :aria-label="t('common.remove')"
              @click="removeFromCart(item.product.id)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <!-- Receipt Footer with dashed hairline -->
      <div class="shrink-0 space-y-2.5 border-t border-dashed border-[var(--border-receipt)] bg-surface-card px-5 py-4">
        <div
          v-if="cartTaxCents > 0"
          class="space-y-1 border-b border-border-hairline pb-2 text-xs text-ink-secondary"
        >
          <div class="flex items-center justify-between">
            <span>{{ t('pos.subtotal') }}</span>
            <span class="font-numeric" data-testid="cart-subtotal">
              {{ formatMoney(cartSubtotalCents) }}
            </span>
          </div>
          <div class="flex items-center justify-between font-medium text-[var(--status-warning-fg)]">
            <span>{{ t('pos.taxes') }}</span>
            <span class="font-numeric" data-testid="cart-taxes">
              +{{ formatMoney(cartTaxCents) }}
            </span>
          </div>
        </div>
        <div class="flex items-baseline justify-between">
          <span class="text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
            {{ t('pos.total') }}
          </span>
          <span
            class="font-numeric text-2xl font-bold tracking-tight text-ink-primary"
            data-testid="cart-total"
          >
            {{ formatMoney(cartTotalCents) }}
          </span>
        </div>

        <div
          v-if="!canSell"
          class="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-center text-xs font-medium text-[var(--status-warning-fg)]"
        >
          {{ t('auth.noPermissionHint') }}
        </div>
        <div v-else class="space-y-2">
          <button
            v-if="!openSession"
            type="button"
            class="w-full rounded-lg bg-amber-600 px-4 py-3 text-[14px] font-semibold text-white transition hover:bg-amber-700"
            data-testid="prompt-open-cash-btn"
            @click="emit('navigate-to-cash')"
          >
            {{ t('pos.openCashPrompt') }}
          </button>
          <button
            v-else
            type="button"
            :disabled="cart.length === 0"
            class="w-full rounded-lg bg-[var(--brand-accent)] px-4 py-3 text-[14px] font-semibold text-[var(--brand-on-accent)] transition hover:bg-[var(--brand-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            data-testid="checkout-btn"
            @click="showPayment = true"
          >
            {{ t('pos.checkout', { total: formatMoney(cartTotalCents) }) }}
          </button>

          <button
            type="button"
            :disabled="cart.length === 0"
            class="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-hairline bg-surface-canvas px-4 py-2 text-[13px] font-semibold text-ink-secondary transition hover:border-border-strong hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
            data-testid="save-pending-btn"
            @click="showSavedModal = true"
          >
            <Bookmark class="h-3.5 w-3.5 text-ink-muted" />
            {{ editingDraft ? t('pos.updateSaved') : t('pos.savePending') }}
          </button>
        </div>
      </div>
    </aside>

    <!-- Modals -->
    <WeightKeypadModal
      v-if="weightTarget"
      :product="weightTarget.product"
      :initial-qty-milli="weightTarget.initialQtyMilli"
      @confirm="handleWeightConfirm"
      @close="weightTarget = null"
    />

    <SavedPurchaseModal
      v-if="showSavedModal"
      :mode="editingDraft ? 'edit' : 'create'"
      :initial-values="savedModalInitialValues"
      :item-count="cart.length"
      :total-cents="cartTotalCents"
      :on-save="handleSaveDraft"
      @close="showSavedModal = false"
    />

    <MixedPaymentModal
      v-if="showPayment"
      :subtotal-cents="cartSubtotalCents"
      :tax-cents="cartTaxCents"
      :total-cents="cartTotalCents"
      :service="service"
      :products="products"
      :cart-items="cart"
      :on-confirm="handleConfirmSale"
      :on-confirm-with-loyalty="handleConfirmSale"
      @close="showPayment = false"
    />

    <PostSaleLoyaltyModal
      v-if="postSaleLoyalty"
      :customer="postSaleLoyalty.customer"
      :sale="postSaleLoyalty.sale"
      @close="handleClosePostSaleLoyalty"
    />

    <MixedPaymentModal
      v-if="finalizeDraftTarget"
      :subtotal-cents="finalizeDraftTarget.subtotalCents"
      :tax-cents="finalizeDraftTarget.taxCents"
      :total-cents="finalizeDraftTarget.totalCents"
      :on-confirm="handleConfirmFinalizeDraft"
      @close="finalizeDraftTarget = null"
    />

    <CameraScannerModal
      v-if="showCameraScanner"
      :continuous="true"
      :last-feedback="cameraFeedback"
      :on-scan="handleCameraScan"
      @close="
        showCameraScanner = false;
        cameraFeedback = null;
      "
    />

    <RecentSalesDrawer
      v-if="showRecentSales"
      :sales="recentSales"
      :saved-purchases="savedPurchases"
      :products="products"
      :open-session="openSession"
      :initial-tab="savedPurchases.length > 0 ? 'pending' : 'completed'"
      :on-void-sale="handleVoidSale"
      :on-void-sale-with-override="handleVoidSaleWithOverride"
      :on-update-sale="handleUpdateSale"
      :on-validate-sale="handleValidateSale"
      :on-mark-sales-sent="handleMarkSalesSent"
      :on-mark-drafts-sent="handleMarkDraftsSent"
      :on-edit-draft-in-pos="handleEditDraftInPos"
      :on-finalize-draft="handleFinalizeDraftTrigger"
      :on-discard-draft="handleDiscardDraft"
      :on-notify="notify"
      @close="showRecentSales = false"
    />
  </div>
</template>
