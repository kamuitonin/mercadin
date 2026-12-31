<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AuthUser } from '@mercadin/auth';
import {
  formatQtyMilli,
  type CashSession,
  type DispatchChannel,
  type Product,
  type SaleReviewStatus,
  type SaleWithDetails,
  type SavedPurchaseWithItems,
  type UpdateSaleInput,
} from '@mercadin/core';
import {
  Ban,
  Bookmark,
  CheckCircle2,
  CheckSquare,
  Copy,
  CreditCard,
  History,
  Pencil,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-vue-next';
import {
  copySummaryToClipboard,
  draftToDispatchEntry,
  formatBatchSummaryText,
  saleToDispatchEntry,
  type DispatchEntry,
} from '../lib/dispatch';
import { formatDateTimeBR } from '../lib/money';
import { useAuth } from '../composables/useAuth';
import { useStoreSettings } from '../composables/useStoreSettings';
import EditSaleModal from './EditSaleModal.vue';
import SendSaleModal from './SendSaleModal.vue';
import SupervisorOverrideModal from './SupervisorOverrideModal.vue';

type DrawerTab = 'pending' | 'completed';
type ReviewFilter = 'all' | SaleReviewStatus;

interface SendTarget {
  entries: DispatchEntry[];
  saleIds: string[];
  draftIds: string[];
}

const props = defineProps<{
  sales: SaleWithDetails[];
  savedPurchases: SavedPurchaseWithItems[];
  products: Product[];
  openSession: CashSession | null;
  initialTab?: DrawerTab;
  onVoidSale: (saleId: string, reason: string) => Promise<void>;
  onVoidSaleWithOverride?: (
    saleId: string,
    reason: string,
    authorizer: AuthUser,
  ) => Promise<void>;
  onUpdateSale: (saleId: string, input: UpdateSaleInput) => Promise<void>;
  onValidateSale: (sale: SaleWithDetails) => Promise<void>;
  onMarkSalesSent: (saleIds: string[], channel: DispatchChannel) => Promise<void>;
  onMarkDraftsSent: (draftIds: string[], channel: DispatchChannel) => Promise<void>;
  onEditDraftInPos: (draft: SavedPurchaseWithItems) => void;
  onFinalizeDraft: (draft: SavedPurchaseWithItems) => void;
  onDiscardDraft: (draftId: string) => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { settings, formatMoney, getPaymentMethodMeta, t, language } = useStoreSettings();
const { can } = useAuth();
const canVoidSale = computed(() => can('pos.void_sale'));
const locale = computed(() => (language.value === 'en' ? 'en-US' : 'pt-BR'));

const activeTab = ref<DrawerTab>(
  props.initialTab ?? (props.savedPurchases.length > 0 ? 'pending' : 'completed'),
);
const reviewFilter = ref<ReviewFilter>('all');

const selectMode = ref(false);
const selectedSaleIds = ref<Set<string>>(new Set());
const selectedDraftIds = ref<Set<string>>(new Set());

const voidingId = ref<string | null>(null);
const reason = ref('');
const busy = ref(false);
const error = ref<string | null>(null);
const overridePending = ref<{ saleId: string; reason: string } | null>(null);

const confirmDiscardId = ref<string | null>(null);
const discardingId = ref<string | null>(null);
const validatingId = ref<string | null>(null);

const editingSale = ref<SaleWithDetails | null>(null);
const sendTarget = ref<SendTarget | null>(null);

const filteredSales = computed(() => {
  if (reviewFilter.value === 'all') return props.sales;
  return props.sales.filter((sale) => sale.reviewStatus === reviewFilter.value);
});

const selectedEntries = computed(() => {
  const draftEntries = props.savedPurchases
    .filter((d) => selectedDraftIds.value.has(d.id))
    .map((d) => draftToDispatchEntry(d));
  const saleEntries = props.sales
    .filter((s) => selectedSaleIds.value.has(s.id))
    .map((s) => saleToDispatchEntry(s));
  return [...draftEntries, ...saleEntries];
});

const selectedCount = computed(
  () => selectedSaleIds.value.size + selectedDraftIds.value.size,
);

const reviewFilterPills = computed(
  () =>
    [
      { id: 'all', label: t('sales.filterAll') },
      { id: 'pending_review', label: t('sales.filterPendingReview') },
      { id: 'validated', label: t('sales.filterValidated') },
      { id: 'sent', label: t('sales.filterSent') },
    ] as const,
);

const toggleSaleSelection = (id: string) => {
  const next = new Set(selectedSaleIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedSaleIds.value = next;
};

const toggleDraftSelection = (id: string) => {
  const next = new Set(selectedDraftIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedDraftIds.value = next;
};

const handleSelectPending = () => {
  selectMode.value = true;
  selectedDraftIds.value = new Set(props.savedPurchases.map((d) => d.id));
  selectedSaleIds.value = new Set(
    props.sales
      .filter((s) => s.status !== 'voided' && s.reviewStatus === 'pending_review')
      .map((s) => s.id),
  );
};

const handleClearSelection = () => {
  selectedSaleIds.value = new Set();
  selectedDraftIds.value = new Set();
};

const toggleSelectMode = () => {
  const next = !selectMode.value;
  selectMode.value = next;
  if (!next) handleClearSelection();
};

const handleCopyBatchForAi = async () => {
  if (selectedEntries.value.length === 0) return;
  const text = formatBatchSummaryText(selectedEntries.value, {
    storeName: settings.value.storeName,
    formatMoney,
    formatPaymentLabel: (method) => getPaymentMethodMeta(method).label,
    locale: locale.value,
    language: language.value,
  });
  const ok = await copySummaryToClipboard(text);
  if (ok) {
    props.onNotify(t('sales.copiedToast'), 'success');
  } else {
    props.onNotify('Failed to copy text', 'error');
  }
};

const handleOpenBatchSend = () => {
  if (selectedEntries.value.length === 0) return;
  sendTarget.value = {
    entries: selectedEntries.value,
    saleIds: Array.from(selectedSaleIds.value),
    draftIds: Array.from(selectedDraftIds.value),
  };
};

const handleOpenSingleSaleSend = (sale: SaleWithDetails) => {
  sendTarget.value = {
    entries: [saleToDispatchEntry(sale)],
    saleIds: [sale.id],
    draftIds: [],
  };
};

const handleOpenSingleDraftSend = (draft: SavedPurchaseWithItems) => {
  sendTarget.value = {
    entries: [draftToDispatchEntry(draft)],
    saleIds: [],
    draftIds: [draft.id],
  };
};

const handleDispatched = async (channel: DispatchChannel) => {
  if (!sendTarget.value) return;
  const tasks: Promise<void>[] = [];
  if (sendTarget.value.saleIds.length > 0) {
    tasks.push(props.onMarkSalesSent(sendTarget.value.saleIds, channel));
  }
  if (sendTarget.value.draftIds.length > 0) {
    tasks.push(props.onMarkDraftsSent(sendTarget.value.draftIds, channel));
  }
  await Promise.all(tasks);
};

const handleConfirmVoid = async (saleId: string) => {
  const trimmed = reason.value.trim();
  if (!trimmed) {
    error.value = t('sales.voidError');
    return;
  }
  if (!canVoidSale.value) {
    if (props.onVoidSaleWithOverride) {
      error.value = null;
      overridePending.value = { saleId, reason: trimmed };
    } else {
      error.value = t('auth.noPermissionHint');
    }
    return;
  }
  busy.value = true;
  error.value = null;
  try {
    await props.onVoidSale(saleId, trimmed);
    voidingId.value = null;
    reason.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('sales.voidError');
  } finally {
    busy.value = false;
  }
};

const handleOverrideAuthorized = async (authorizer: AuthUser) => {
  if (!overridePending.value || !props.onVoidSaleWithOverride) return;
  const { saleId, reason: pendingReason } = overridePending.value;
  overridePending.value = null;
  busy.value = true;
  error.value = null;
  try {
    await props.onVoidSaleWithOverride(saleId, pendingReason, authorizer);
    voidingId.value = null;
    reason.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('sales.voidError');
  } finally {
    busy.value = false;
  }
};

const handleValidate = async (sale: SaleWithDetails) => {
  validatingId.value = sale.id;
  try {
    await props.onValidateSale(sale);
  } finally {
    validatingId.value = null;
  }
};

const handleDiscard = async (draftId: string) => {
  discardingId.value = draftId;
  try {
    await props.onDiscardDraft(draftId);
    confirmDiscardId.value = null;
    if (selectedDraftIds.value.has(draftId)) {
      const next = new Set(selectedDraftIds.value);
      next.delete(draftId);
      selectedDraftIds.value = next;
    }
  } finally {
    discardingId.value = null;
  }
};

const handleSaveEditedSale = async (saleId: string, input: UpdateSaleInput) => {
  await props.onUpdateSale(saleId, input);
  editingSale.value = null;
};

const reviewBadgeMeta = (status: SaleReviewStatus) => {
  switch (status) {
    case 'validated':
      return {
        label: t('sales.reviewValidated'),
        className:
          'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border border-[var(--status-info-border)]',
      };
    case 'sent':
      return {
        label: t('sales.reviewSent'),
        className:
          'bg-[var(--brand-accent-soft)] text-[var(--brand-accent-text)] border border-[var(--brand-accent-border)]',
      };
    case 'pending_review':
    default:
      return {
        label: t('sales.reviewPending'),
        className:
          'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border border-[var(--status-warning-border)]',
      };
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="t('sales.title')"
    data-testid="recent-sales-drawer"
  >
    <div class="flex h-full w-full max-w-lg flex-col bg-surface-card shadow-xl">
      <!-- Header -->
      <div class="flex shrink-0 items-center justify-between border-b border-border-hairline px-5 py-4">
        <div class="flex items-center gap-2">
          <History class="h-5 w-5 text-ink-muted" />
          <h2 class="text-lg font-bold text-ink-primary">{{ t('sales.title') }}</h2>
        </div>
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="rounded-md border px-2.5 py-1.5 text-xs font-semibold transition"
            :class="
              selectMode
                ? 'border-[#161614] bg-[#161614] text-white'
                : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
            "
            data-testid="drawer-select-mode-btn"
            @click="toggleSelectMode"
          >
            {{ t('sales.selectMode') }}
          </button>
          <button
            type="button"
            class="rounded-lg p-2 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
            :aria-label="t('common.close')"
            @click="emit('close')"
          >
            <X class="h-5 w-5" />
          </button>
        </div>
      </div>

      <!-- Tabs -->
      <div class="grid shrink-0 grid-cols-2 border-b border-border-hairline bg-surface-card px-4 pt-2">
        <button
          type="button"
          class="relative pb-2.5 text-xs font-semibold uppercase tracking-[0.06em] transition"
          :class="
            activeTab === 'pending'
              ? 'text-ink-primary'
              : 'text-ink-muted hover:text-ink-secondary'
          "
          data-testid="drawer-tab-pending"
          @click="activeTab = 'pending'"
        >
          {{ t('sales.tabPending', { count: savedPurchases.length }) }}
          <span
            v-if="activeTab === 'pending'"
            class="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--brand-accent)]"
          />
        </button>
        <button
          type="button"
          class="relative pb-2.5 text-xs font-semibold uppercase tracking-[0.06em] transition"
          :class="
            activeTab === 'completed'
              ? 'text-ink-primary'
              : 'text-ink-muted hover:text-ink-secondary'
          "
          data-testid="drawer-tab-completed"
          @click="activeTab = 'completed'"
        >
          {{ t('sales.tabCompleted', { count: sales.length }) }}
          <span
            v-if="activeTab === 'completed'"
            class="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--brand-accent)]"
          />
        </button>
      </div>

      <!-- Batch selection helper bar -->
      <div
        v-if="selectMode"
        class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-hairline bg-[var(--status-warning-bg)] px-4 py-2 text-xs"
      >
        <span class="font-semibold text-[var(--status-warning-fg)]">
          {{ t('sales.selectedCount', { count: selectedCount }) }}
        </span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="font-semibold text-[var(--brand-accent-text)] hover:underline"
            @click="handleSelectPending"
          >
            {{ t('sales.selectPending') }}
          </button>
          <button
            v-if="selectedCount > 0"
            type="button"
            class="font-medium text-ink-secondary hover:text-ink-primary"
            @click="handleClearSelection"
          >
            {{ t('sales.clearSelection') }}
          </button>
        </div>
      </div>

      <!-- Filter pills for completed sales -->
      <div
        v-if="activeTab === 'completed'"
        class="flex shrink-0 flex-wrap gap-1.5 border-b border-border-hairline bg-surface-card px-4 py-2.5"
      >
        <button
          v-for="pill in reviewFilterPills"
          :key="pill.id"
          type="button"
          class="rounded-full px-2.5 py-1 text-[11px] font-semibold transition"
          :class="
            reviewFilter === pill.id
              ? 'bg-[#161614] text-white'
              : 'border border-border-hairline bg-surface-canvas text-ink-secondary hover:border-border-strong'
          "
          @click="reviewFilter = pill.id"
        >
          {{ pill.label }}
        </button>
      </div>

      <!-- Content List -->
      <div class="flex-1 space-y-3 overflow-y-auto bg-surface-canvas/60 p-4">
        <template v-if="activeTab === 'pending'">
          <div
            v-if="savedPurchases.length === 0"
            class="rounded-lg border border-dashed border-border-strong bg-surface-card p-8 text-center text-sm text-ink-muted"
          >
            <Bookmark class="mx-auto mb-2 h-6 w-6 opacity-40" />
            {{ t('sales.emptyPending') }}
          </div>
          <template v-else>
            <div
              v-for="draft in savedPurchases"
              :key="draft.id"
              class="rounded-lg border bg-surface-card p-4 transition"
              :class="
                selectedDraftIds.has(draft.id)
                  ? 'border-[var(--brand-accent)] ring-1 ring-[var(--brand-accent-border)]'
                  : 'border-border-hairline'
              "
              :data-testid="`draft-card-${draft.id}`"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-w-0 items-start gap-2.5">
                  <button
                    v-if="selectMode"
                    type="button"
                    class="mt-0.5 shrink-0 text-[var(--brand-accent-text)]"
                    :aria-label="draft.label?.trim() || `#${draft.id.slice(-6)}`"
                    @click="toggleDraftSelection(draft.id)"
                  >
                    <CheckSquare v-if="selectedDraftIds.has(draft.id)" class="h-4 w-4" />
                    <Square v-else class="h-4 w-4 text-ink-muted" />
                  </button>
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="font-numeric text-base font-bold text-ink-primary">
                        {{ formatMoney(draft.totalCents) }}
                      </span>
                      <span class="rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--status-warning-fg)]">
                        {{ t('pos.pendingBadge') }}
                      </span>
                      <span
                        v-if="draft.sentAt"
                        class="rounded-full border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-accent-text)]"
                      >
                        {{
                          draft.sentVia
                            ? t('sales.sentViaLabel', { channel: draft.sentVia })
                            : t('sales.reviewSent')
                        }}
                      </span>
                    </div>
                    <p class="mt-0.5 truncate text-xs font-semibold text-ink-primary">
                      {{ draft.label?.trim() || `#${draft.id.slice(-6)}` }}
                    </p>
                    <p class="text-[11px] text-ink-muted">
                      {{ formatDateTimeBR(draft.createdAt, locale) }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Customer / Contact / Notes -->
              <div
                v-if="
                  draft.customerName ||
                  draft.customerEmail ||
                  draft.customerPhone ||
                  draft.notes
                "
                class="mt-2 space-y-0.5 rounded-md border border-border-hairline bg-surface-canvas/70 px-2.5 py-2 text-[11px] text-ink-secondary"
              >
                <p v-if="draft.customerName || draft.customerEmail || draft.customerPhone">
                  <span class="font-semibold text-ink-primary">
                    {{ t('sales.customerLabel') }}:
                  </span>
                  {{
                    [draft.customerName, draft.customerEmail, draft.customerPhone]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </p>
                <p v-if="draft.notes">
                  <span class="font-semibold text-ink-primary">
                    {{ t('sales.notesLabel') }}:
                  </span>
                  {{ draft.notes }}
                </p>
              </div>

              <!-- Items -->
              <ul class="mt-2.5 space-y-1 border-t border-border-hairline pt-2 text-xs text-ink-secondary">
                <li
                  v-for="item in draft.items"
                  :key="item.id"
                  class="flex justify-between gap-2"
                >
                  <span class="truncate">
                    {{ formatQtyMilli(item.qtyMilli, item.unit) }} × {{ item.productName }}
                  </span>
                  <span class="shrink-0 font-numeric font-medium">
                    {{ formatMoney(item.lineTotalCents) }}
                  </span>
                </li>
              </ul>
              <p v-if="draft.taxCents > 0" class="mt-1.5 font-numeric text-[11px] text-ink-muted">
                {{ t('sales.subtotal') }}: {{ formatMoney(draft.subtotalCents) }} ·
                <span class="font-semibold text-[var(--status-warning-fg)]">
                  {{ t('sales.taxes') }}: +{{ formatMoney(draft.taxCents) }}
                </span>
              </p>

              <p
                v-if="!openSession"
                class="mt-2 text-[11px] font-medium text-[var(--status-warning-fg)]"
              >
                {{ t('sales.openCashToFinalize') }}
              </p>

              <div v-if="confirmDiscardId !== draft.id" class="mt-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong"
                  data-testid="draft-edit-in-pos-btn"
                  @click="props.onEditDraftInPos(draft)"
                >
                  <Pencil class="h-3.5 w-3.5 text-ink-muted" />
                  {{ t('sales.editInPosBtn') }}
                </button>
                <button
                  type="button"
                  :disabled="!openSession"
                  class="inline-flex items-center gap-1 rounded-md bg-[var(--brand-accent)] px-2.5 py-1.5 text-xs font-semibold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  :title="!openSession ? t('sales.openCashToFinalize') : undefined"
                  data-testid="draft-finalize-btn"
                  @click="props.onFinalizeDraft(draft)"
                >
                  <CreditCard class="h-3.5 w-3.5" />
                  {{ t('sales.finalizeBtn') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong"
                  data-testid="draft-send-btn"
                  @click="handleOpenSingleDraftSend(draft)"
                >
                  <Send class="h-3.5 w-3.5 text-ink-muted" />
                  {{ t('sales.sendBtn') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-[var(--status-danger-fg)] hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)]"
                  data-testid="draft-discard-btn"
                  @click="confirmDiscardId = draft.id"
                >
                  <Trash2 class="h-3.5 w-3.5" />
                  {{ t('sales.discardBtn') }}
                </button>
              </div>
              <div
                v-else
                class="mt-3 space-y-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3"
              >
                <p class="text-xs font-semibold text-[var(--status-danger-fg)]">
                  {{
                    t('sales.discardConfirm', {
                      label: draft.label?.trim() || `#${draft.id.slice(-6)}`,
                    })
                  }}
                </p>
                <div class="flex gap-2">
                  <button
                    type="button"
                    :disabled="discardingId === draft.id"
                    class="rounded-md border border-border-strong bg-surface-card px-2.5 py-1 text-xs font-semibold text-ink-secondary"
                    @click="confirmDiscardId = null"
                  >
                    {{ t('common.cancel') }}
                  </button>
                  <button
                    type="button"
                    :disabled="discardingId === draft.id"
                    class="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    data-testid="draft-confirm-discard-btn"
                    @click="handleDiscard(draft.id)"
                  >
                    {{ t('sales.discardBtn') }}
                  </button>
                </div>
              </div>
            </div>
          </template>
        </template>

        <template v-else>
          <div
            v-if="filteredSales.length === 0"
            class="rounded-lg border border-dashed border-border-strong bg-surface-card p-8 text-center text-sm text-ink-muted"
          >
            {{ t('sales.empty') }}
          </div>
          <template v-else>
            <div
              v-for="sale in filteredSales"
              :key="sale.id"
              class="rounded-lg border bg-surface-card p-4 transition"
              :class="
                selectedSaleIds.has(sale.id)
                  ? 'border-[var(--brand-accent)] ring-1 ring-[var(--brand-accent-border)]'
                  : sale.status === 'voided'
                    ? 'border-[var(--status-danger-border)]'
                    : 'border-border-hairline'
              "
              :data-testid="`sale-card-${sale.id}`"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-w-0 items-start gap-2.5">
                  <button
                    v-if="selectMode"
                    type="button"
                    class="mt-0.5 shrink-0 text-[var(--brand-accent-text)]"
                    :aria-label="`#${sale.id.slice(-6)}`"
                    @click="toggleSaleSelection(sale.id)"
                  >
                    <CheckSquare v-if="selectedSaleIds.has(sale.id)" class="h-4 w-4" />
                    <Square v-else class="h-4 w-4 text-ink-muted" />
                  </button>
                  <div>
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="font-numeric text-base font-bold text-ink-primary">
                        {{ formatMoney(sale.totalCents) }}
                      </span>
                      <span
                        class="rounded-full border px-2 py-0.5 text-[10px] font-bold"
                        :class="
                          sale.status === 'voided'
                            ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
                            : 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                        "
                      >
                        {{ sale.status === 'voided' ? t('sales.voided') : t('sales.completed') }}
                      </span>
                      <span
                        v-if="sale.status !== 'voided'"
                        class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        :class="reviewBadgeMeta(sale.reviewStatus).className"
                      >
                        {{
                          sale.reviewStatus === 'sent' && sale.sentVia
                            ? t('sales.sentViaLabel', { channel: sale.sentVia })
                            : reviewBadgeMeta(sale.reviewStatus).label
                        }}
                      </span>
                    </div>
                    <p class="mt-0.5 text-xs text-ink-muted">
                      {{ formatDateTimeBR(sale.createdAt, locale) }} · #{{ sale.id.slice(-6) }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Customer / Contact / Notes -->
              <div
                v-if="
                  sale.customerName ||
                  sale.customerEmail ||
                  sale.customerPhone ||
                  sale.notes
                "
                class="mt-2 space-y-0.5 rounded-md border border-border-hairline bg-surface-canvas/70 px-2.5 py-2 text-[11px] text-ink-secondary"
              >
                <p v-if="sale.customerName || sale.customerEmail || sale.customerPhone">
                  <span class="font-semibold text-ink-primary">
                    {{ t('sales.customerLabel') }}:
                  </span>
                  {{
                    [sale.customerName, sale.customerEmail, sale.customerPhone]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </p>
                <p v-if="sale.notes">
                  <span class="font-semibold text-ink-primary">
                    {{ t('sales.notesLabel') }}:
                  </span>
                  {{ sale.notes }}
                </p>
              </div>

              <!-- Items -->
              <ul class="mt-2.5 space-y-1 border-t border-border-hairline pt-2 text-xs text-ink-secondary">
                <li
                  v-for="item in sale.items"
                  :key="item.id"
                  class="flex justify-between gap-2"
                >
                  <span class="truncate">
                    {{ formatQtyMilli(item.qtyMilli, item.unit) }} × {{ item.productName }}
                  </span>
                  <span class="shrink-0 font-numeric font-medium">
                    {{ formatMoney(item.lineTotalCents) }}
                  </span>
                </li>
              </ul>
              <p v-if="sale.taxCents > 0" class="mt-1.5 font-numeric text-[11px] text-ink-muted">
                {{ t('sales.subtotal') }}: {{ formatMoney(sale.subtotalCents) }} ·
                <span class="font-semibold text-[var(--status-warning-fg)]">
                  {{ t('sales.taxes') }}: +{{ formatMoney(sale.taxCents) }}
                </span>
              </p>

              <!-- Payments -->
              <div class="mt-2 flex flex-wrap gap-1.5">
                <span
                  v-for="p in sale.payments"
                  :key="p.id"
                  class="rounded-md bg-surface-subtle px-2 py-0.5 font-numeric text-[11px] font-medium text-ink-secondary"
                >
                  {{ getPaymentMethodMeta(p.method).label }}: {{ formatMoney(p.amountCents) }}{{
                    p.changeCents > 0
                      ? ` (${t('sales.changeInline', { amount: formatMoney(p.changeCents) })})`
                      : ''
                  }}
                </span>
              </div>

              <p
                v-if="sale.status === 'voided' && sale.voidReason"
                class="mt-2 text-xs font-medium text-[var(--status-danger-fg)]"
              >
                {{ t('sales.voidReasonLabel') }} {{ sale.voidReason }}
              </p>

              <div
                v-if="sale.status !== 'voided' && voidingId !== sale.id"
                class="mt-3 flex flex-wrap gap-1.5"
              >
                <button
                  v-if="sale.reviewStatus === 'pending_review'"
                  type="button"
                  :disabled="validatingId === sale.id"
                  class="inline-flex items-center gap-1 rounded-md border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--status-info-fg)] hover:opacity-90 disabled:opacity-50"
                  data-testid="validate-sale-btn"
                  @click="handleValidate(sale)"
                >
                  <CheckCircle2 class="h-3.5 w-3.5" />
                  {{ t('sales.validateBtn') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong"
                  data-testid="edit-sale-btn"
                  @click="editingSale = sale"
                >
                  <Pencil class="h-3.5 w-3.5 text-ink-muted" />
                  {{ t('sales.editBtn') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong"
                  data-testid="send-sale-btn"
                  @click="handleOpenSingleSaleSend(sale)"
                >
                  <Send class="h-3.5 w-3.5 text-ink-muted" />
                  {{ t('sales.sendBtn') }}
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-[var(--status-danger-fg)] hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)]"
                  data-testid="void-sale-btn"
                  @click="
                    voidingId = sale.id;
                    reason = '';
                    error = null;
                  "
                >
                  <Ban class="h-3.5 w-3.5" />
                  {{ t('sales.voidBtn') }}
                </button>
              </div>

              <div
                v-if="sale.status !== 'voided' && voidingId === sale.id"
                class="mt-3 space-y-2 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3"
              >
                <label class="block text-xs font-semibold text-[var(--status-danger-fg)]">
                  {{ t('sales.voidRequired') }}
                </label>
                <input
                  v-model="reason"
                  type="text"
                  :placeholder="t('sales.voidPlaceholder')"
                  class="w-full rounded-lg border border-[var(--status-danger-border)] bg-surface-card px-3 py-1.5 text-sm text-ink-primary focus:border-red-500 focus:outline-none"
                  data-testid="void-reason-input"
                />
                <p v-if="error" class="text-xs font-medium text-[var(--status-danger-fg)]">
                  {{ error }}
                </p>
                <div class="flex gap-2">
                  <button
                    type="button"
                    :disabled="busy"
                    class="rounded-lg border border-border-strong bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary"
                    @click="voidingId = null"
                  >
                    {{ t('common.cancel') }}
                  </button>
                  <button
                    type="button"
                    :disabled="busy"
                    class="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                    data-testid="confirm-void-sale-btn"
                    @click="handleConfirmVoid(sale.id)"
                  >
                    {{ busy ? t('sales.voiding') : t('sales.confirmVoid') }}
                  </button>
                </div>
              </div>
            </div>
          </template>
        </template>
      </div>

      <!-- Sticky Batch Action Bar -->
      <div
        v-if="selectedCount > 0"
        class="flex shrink-0 items-center justify-between gap-2 border-t border-border-hairline bg-[#161614] px-4 py-3 text-white"
      >
        <span class="text-xs font-semibold">
          {{ t('sales.selectedCount', { count: selectedCount }) }}
        </span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            data-testid="batch-copy-ai-btn"
            @click="handleCopyBatchForAi"
          >
            <Sparkles class="h-3.5 w-3.5 text-amber-300" />
            {{ t('sales.copyForAi') }}
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)]"
            data-testid="batch-send-btn"
            @click="handleOpenBatchSend"
          >
            <Copy class="h-3.5 w-3.5" />
            {{ t('sales.sendBatch') }}
          </button>
        </div>
      </div>
    </div>

    <EditSaleModal
      v-if="editingSale"
      :sale="editingSale"
      :products="products"
      :on-save="handleSaveEditedSale"
      @close="editingSale = null"
    />

    <SendSaleModal
      v-if="sendTarget"
      :entries="sendTarget.entries"
      :on-dispatched="handleDispatched"
      :on-notify="onNotify"
      @close="sendTarget = null"
    />

    <SupervisorOverrideModal
      v-if="overridePending"
      required-permission="pos.void_sale"
      :title="t('auth.overrideVoidTitle')"
      :description="t('auth.overrideVoidDesc')"
      @authorized="handleOverrideAuthorized"
      @cancel="overridePending = null"
    />
  </div>
</template>
