<script lang="ts">
import type { PaymentMethod } from '@mercadin/core';

export interface PaymentLineDraft {
  id: string;
  method: PaymentMethod;
  amountInput: string;
  receivedInput: string;
}

export interface ConfirmedPaymentLine {
  method: PaymentMethod;
  amountCents: number;
  receivedCents: number;
}

export interface LoyaltyCheckoutPayload {
  customerId: string | null;
  rewardItems: Array<{
    productId: string;
    qtyMilli: number;
    mode: 'add_free' | 'zero_cart';
  }>;
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  calculateLineTaxCents,
  calculateLineTotalCents,
  generateUuidV7,
  type Customer,
  type MercadinService,
  type Product,
} from '@mercadin/core';
import { CheckCircle2, Gift, Plus, Trash2, X } from 'lucide-vue-next';
import { centsToInputValue, parseBRLToCents } from '../lib/money';
import {
  getPaymentIconComponent,
  useStoreSettings,
} from '../composables/useStoreSettings';
import LoyaltyCheckoutPanel, {
  type LoyaltyRewardSelection,
} from './LoyaltyCheckoutPanel.vue';

const props = defineProps<{
  totalCents: number;
  subtotalCents?: number;
  taxCents?: number;
  onConfirm: (payments: ConfirmedPaymentLine[]) => Promise<void>;
  service?: MercadinService;
  products?: Product[];
  cartItems?: Array<{ product: Product; qtyMilli: number }>;
  onConfirmWithLoyalty?: (
    payments: ConfirmedPaymentLine[],
    loyalty: LoyaltyCheckoutPayload,
  ) => Promise<void>;
}>();

const emit = defineEmits<{
  close: [];
}>();

const {
  settings,
  formatMoney,
  currencySymbol,
  enabledPaymentMethods,
  getPaymentMethodMeta,
  t,
} = useStoreSettings();

const defaultMethod = computed(() => enabledPaymentMethods.value[0]?.id ?? 'cash');

const selectedCustomer = ref<Customer | null>(null);
const rewardSelections = ref<LoyaltyRewardSelection[]>([]);

const totals = computed(() => {
  const zeroRewards = rewardSelections.value.filter((sel) => sel.mode === 'zero_cart');
  if (zeroRewards.length === 0) {
    const baseTax = props.taxCents ?? 0;
    const baseSubtotal = props.subtotalCents ?? Math.max(0, props.totalCents - baseTax);
    return {
      effectiveSubtotalCents: baseSubtotal,
      effectiveTaxCents: baseTax,
      effectiveTotalCents: props.totalCents,
      zeroCartDiscountCents: 0,
    };
  }

  if (props.cartItems && props.cartItems.length > 0) {
    const deductByProduct = new Map<string, number>();
    for (const reward of zeroRewards) {
      deductByProduct.set(
        reward.product.id,
        (deductByProduct.get(reward.product.id) ?? 0) + reward.qtyMilli,
      );
    }
    let sub = 0;
    let tax = 0;
    for (const item of props.cartItems) {
      const deductLeft = deductByProduct.get(item.product.id) ?? 0;
      let paidQty = item.qtyMilli;
      if (deductLeft > 0) {
        const deducted = Math.min(item.qtyMilli, deductLeft);
        deductByProduct.set(item.product.id, deductLeft - deducted);
        paidQty = item.qtyMilli - deducted;
      }
      if (paidQty > 0) {
        const lineSub = calculateLineTotalCents(paidQty, item.product.priceCents);
        const lineTax = calculateLineTaxCents(
          lineSub,
          Boolean(item.product.isTaxable),
          item.product.taxRateBps ?? 0,
        );
        sub += lineSub;
        tax += lineTax;
      }
    }
    const effTotal = sub + tax;
    return {
      effectiveSubtotalCents: sub,
      effectiveTaxCents: tax,
      effectiveTotalCents: effTotal,
      zeroCartDiscountCents: Math.max(0, props.totalCents - effTotal),
    };
  }

  const discount = zeroRewards.reduce(
    (sum, sel) => sum + calculateLineTotalCents(sel.qtyMilli, sel.product.priceCents),
    0,
  );
  const effTotal = Math.max(0, props.totalCents - discount);
  const baseTax = props.taxCents ?? 0;
  return {
    effectiveSubtotalCents: Math.max(0, effTotal - baseTax),
    effectiveTaxCents: baseTax,
    effectiveTotalCents: effTotal,
    zeroCartDiscountCents: discount,
  };
});

const effectiveSubtotalCents = computed(() => totals.value.effectiveSubtotalCents);
const effectiveTaxCents = computed(() => totals.value.effectiveTaxCents);
const effectiveTotalCents = computed(() => totals.value.effectiveTotalCents);
const zeroCartDiscountCents = computed(() => totals.value.zeroCartDiscountCents);

const isStandaloneZeroRedemption = computed(
  () => effectiveTotalCents.value === 0 && rewardSelections.value.length > 0,
);
const showLoyaltyPanel = computed(() =>
  Boolean(settings.value.loyaltyConfig.enabled && props.service && props.products),
);

const lines = ref<PaymentLineDraft[]>([
  {
    id: generateUuidV7(),
    method: defaultMethod.value,
    amountInput: centsToInputValue(props.totalCents),
    receivedInput: centsToInputValue(props.totalCents),
  },
]);

let prevEffectiveTotal = effectiveTotalCents.value;
const submitting = ref(false);
const error = ref<string | null>(null);

watch(effectiveTotalCents, (nextTotal) => {
  if (prevEffectiveTotal === nextTotal) return;
  prevEffectiveTotal = nextTotal;
  if (lines.value.length !== 1) return;
  const formatted = centsToInputValue(nextTotal);
  lines.value = [
    { ...lines.value[0], amountInput: formatted, receivedInput: formatted },
  ];
});

const handleKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && !submitting.value) emit('close');
};

onMounted(() => {
  window.addEventListener('keydown', handleKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
});

const parsedLines = computed(() =>
  lines.value.map((line) => {
    const meta = getPaymentMethodMeta(line.method);
    const amountCents = parseBRLToCents(line.amountInput) ?? 0;
    const isCash = meta.isCashDrawer;
    const receivedCents = isCash
      ? (parseBRLToCents(line.receivedInput) ?? amountCents)
      : amountCents;
    const changeCents =
      isCash && receivedCents > amountCents ? receivedCents - amountCents : 0;
    return { ...line, meta, isCash, amountCents, receivedCents, changeCents };
  }),
);

const allocatedCents = computed(() =>
  parsedLines.value.reduce((sum, l) => sum + l.amountCents, 0),
);
const remainingCents = computed(() => effectiveTotalCents.value - allocatedCents.value);
const totalChangeCents = computed(() =>
  parsedLines.value.reduce((sum, l) => sum + l.changeCents, 0),
);

const hasInvalidCash = computed(() =>
  parsedLines.value.some((l) => l.isCash && l.receivedCents < l.amountCents),
);

const canConfirm = computed(() =>
  isStandaloneZeroRedemption.value
    ? !submitting.value
    : remainingCents.value === 0 &&
      parsedLines.value.every((l) => l.amountCents > 0) &&
      !hasInvalidCash.value &&
      !submitting.value,
);

const updateLine = (id: string, patch: Partial<PaymentLineDraft>) => {
  error.value = null;
  lines.value = lines.value.map((line) => {
    if (line.id !== id) return line;
    const next = { ...line, ...patch };
    const meta = getPaymentMethodMeta(next.method);
    if (patch.amountInput !== undefined && meta.isCashDrawer) {
      const prevAmt = parseBRLToCents(line.amountInput);
      const prevRec = parseBRLToCents(line.receivedInput);
      if (prevRec === null || prevRec === prevAmt) {
        next.receivedInput = patch.amountInput;
      }
    }
    return next;
  });
};

const addLine = (method: PaymentMethod) => {
  error.value = null;
  const rem = Math.max(0, remainingCents.value);
  lines.value = [
    ...lines.value,
    {
      id: generateUuidV7(),
      method,
      amountInput: centsToInputValue(rem),
      receivedInput: centsToInputValue(rem),
    },
  ];
};

const removeLine = (id: string) => {
  if (lines.value.length <= 1) return;
  error.value = null;
  lines.value = lines.value.filter((l) => l.id !== id);
};

const fillRemaining = (id: string) => {
  const line = parsedLines.value.find((l) => l.id === id);
  if (!line) return;
  const target = Math.max(0, line.amountCents + remainingCents.value);
  const formatted = centsToInputValue(target);
  updateLine(id, {
    amountInput: formatted,
    receivedInput: formatted,
  });
};

const handleConfirm = async () => {
  if (!canConfirm.value) return;
  submitting.value = true;
  error.value = null;
  try {
    const mappedPayments: ConfirmedPaymentLine[] = isStandaloneZeroRedemption.value
      ? []
      : parsedLines.value.map((l) => ({
          method: l.method,
          amountCents: l.amountCents,
          receivedCents: l.isCash ? l.receivedCents : l.amountCents,
        }));

    if (props.onConfirmWithLoyalty) {
      await props.onConfirmWithLoyalty(mappedPayments, {
        customerId: selectedCustomer.value?.id ?? null,
        rewardItems: rewardSelections.value.map((sel) => ({
          productId: sel.product.id,
          qtyMilli: sel.qtyMilli,
          mode: sel.mode,
        })),
      });
    } else {
      await props.onConfirm(mappedPayments);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Error';
    submitting.value = false;
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="t('pay.title')"
    data-testid="payment-modal"
  >
    <div class="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl">
      <!-- Header -->
      <div class="flex items-center justify-between border-b border-border-hairline bg-surface-card px-5 py-4">
        <div>
          <h2 class="text-lg font-bold text-ink-primary">{{ t('pay.title') }}</h2>
          <p class="text-sm text-ink-muted">
            {{ t('pay.saleTotal') }}
            <span class="font-numeric font-bold text-ink-primary">
              {{ formatMoney(effectiveTotalCents) }}
            </span>
            <span
              v-if="zeroCartDiscountCents > 0"
              class="ml-2 font-numeric text-xs text-ink-muted line-through"
            >
              {{ formatMoney(totalCents) }}
            </span>
          </p>
          <p
            v-if="effectiveTaxCents > 0"
            class="mt-0.5 font-numeric text-xs text-ink-muted"
            data-testid="payment-modal-tax"
          >
            {{ t('pay.subtotal') }}: {{ formatMoney(effectiveSubtotalCents) }} ·
            <span class="font-semibold text-[var(--status-warning-fg)]">
              {{ t('pay.taxes') }}: +{{ formatMoney(effectiveTaxCents) }}
            </span>
          </p>
        </div>
        <button
          type="button"
          :disabled="submitting"
          class="rounded-lg p-2 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <!-- Content -->
      <div class="flex-1 space-y-4 overflow-y-auto bg-surface-canvas/50 p-5">
        <LoyaltyCheckoutPanel
          v-if="showLoyaltyPanel && service && products"
          :service="service"
          :products="products"
          :cart-items="cartItems ?? []"
          :paid-total-cents="effectiveTotalCents"
          :selected-customer="selectedCustomer"
          :reward-selections="rewardSelections"
          @update:selected-customer="selectedCustomer = $event"
          @update:reward-selections="rewardSelections = $event"
        />

        <div
          v-if="isStandaloneZeroRedemption"
          class="flex items-start gap-2.5 rounded-lg border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3.5 text-sm text-[var(--status-success-fg)]"
          data-testid="loyalty-standalone-zero-notice"
        >
          <Gift class="mt-0.5 h-5 w-5 shrink-0" />
          <p class="font-medium leading-snug">
            {{ t('loyalty.checkout.standaloneZeroNotice') }}
          </p>
        </div>

        <template v-else>
          <!-- Quick add buttons -->
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {{ t('pay.addMethod') }}
            </span>
            <button
              v-for="method in enabledPaymentMethods"
              :key="method.id"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-lg border border-border-hairline bg-surface-card px-3 py-1.5 text-sm font-semibold text-ink-secondary transition hover:border-[var(--brand-accent-border)] hover:text-ink-primary"
              :data-testid="`add-payment-${method.id}`"
              @click="addLine(method.id)"
            >
              <Plus class="h-3.5 w-3.5 text-ink-muted" />
              <component :is="getPaymentIconComponent(method.icon)" class="h-4 w-4 text-ink-muted" />
              {{ method.label }}
            </button>
          </div>

          <!-- Payment lines -->
          <div class="space-y-3">
            <div
              v-for="(line, idx) in parsedLines"
              :key="line.id"
              class="rounded-lg border border-border-hairline bg-surface-card p-3.5"
              :data-testid="`payment-line-${idx}`"
            >
              <div class="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="m in enabledPaymentMethods"
                    :key="m.id"
                    type="button"
                    class="rounded-lg px-2.5 py-1 text-xs font-semibold transition"
                    :class="
                      line.method === m.id
                        ? 'bg-[#161614] text-white'
                        : 'border border-border-hairline bg-surface-canvas text-ink-secondary hover:bg-surface-subtle'
                    "
                    @click="
                      updateLine(line.id, {
                        method: m.id,
                        receivedInput: line.amountInput,
                      })
                    "
                  >
                    {{ m.label }}
                  </button>
                </div>
                <div class="flex items-center gap-1">
                  <button
                    v-if="remainingCents !== 0"
                    type="button"
                    class="rounded-md px-2 py-1 text-xs font-semibold text-[var(--brand-accent-text)] hover:bg-surface-subtle"
                    @click="fillRemaining(line.id)"
                  >
                    {{ t('pay.remaining') }}
                  </button>
                  <button
                    v-if="lines.length > 1"
                    type="button"
                    class="rounded-lg p-1.5 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
                    :aria-label="t('common.remove')"
                    @click="removeLine(line.id)"
                  >
                    <Trash2 class="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label class="mb-1 block text-xs font-medium text-ink-secondary">
                    {{ t('pay.amountToPay', { symbol: currencySymbol }) }}
                  </label>
                  <input
                    type="text"
                    inputmode="decimal"
                    :value="line.amountInput"
                    class="w-full rounded-lg border border-border-strong bg-surface-card px-3 py-2 font-numeric text-base font-bold text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent-soft)]"
                    :data-testid="`payment-amount-${idx}`"
                    @input="updateLine(line.id, { amountInput: ($event.target as HTMLInputElement).value })"
                  />
                </div>
                <div v-if="line.isCash">
                  <label class="mb-1 block text-xs font-medium text-ink-secondary">
                    {{ t('pay.amountReceived', { symbol: currencySymbol }) }}
                  </label>
                  <input
                    type="text"
                    inputmode="decimal"
                    :value="line.receivedInput"
                    class="w-full rounded-lg border border-border-strong bg-surface-card px-3 py-2 font-numeric text-base font-bold text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent-soft)]"
                    :data-testid="`payment-received-${idx}`"
                    @input="updateLine(line.id, { receivedInput: ($event.target as HTMLInputElement).value })"
                  />
                </div>
              </div>

              <div
                v-if="line.isCash && line.changeCents > 0"
                class="mt-2 flex items-center justify-between rounded-lg border border-border-hairline bg-surface-canvas px-3 py-1.5 text-sm text-ink-secondary"
              >
                <span>{{ t('pay.lineChange') }}</span>
                <span class="font-numeric font-bold text-[var(--status-success-fg)]">
                  {{ formatMoney(line.changeCents) }}
                </span>
              </div>
              <p
                v-if="line.isCash && line.receivedCents < line.amountCents"
                class="mt-1.5 text-xs font-medium text-[var(--status-danger-fg)]"
              >
                {{ t('pay.receivedLessError') }}
              </p>
            </div>
          </div>

          <!-- Summary -->
          <div class="space-y-2 rounded-lg border border-border-hairline bg-surface-card p-4">
            <div class="flex justify-between text-sm text-ink-secondary">
              <span>{{ t('pay.allocated') }}</span>
              <span class="font-numeric font-semibold text-ink-primary">
                {{ formatMoney(allocatedCents) }}
              </span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-ink-secondary">
                {{ remainingCents >= 0 ? t('pay.due') : t('pay.overpaid') }}
              </span>
              <span
                class="font-numeric font-bold"
                :class="
                  remainingCents === 0
                    ? 'text-[var(--status-success-fg)]'
                    : remainingCents > 0
                      ? 'text-[var(--status-warning-fg)]'
                      : 'text-[var(--status-danger-fg)]'
                "
                data-testid="payment-remaining"
              >
                {{ formatMoney(Math.abs(remainingCents)) }}
              </span>
            </div>
            <div
              v-if="totalChangeCents > 0"
              class="flex justify-between border-t border-border-hairline pt-2 text-lg"
            >
              <span class="font-bold text-ink-primary">{{ t('pay.change') }}</span>
              <span
                class="font-numeric font-extrabold text-[var(--brand-accent-text)]"
                data-testid="payment-change"
              >
                {{ formatMoney(totalChangeCents) }}
              </span>
            </div>
          </div>
        </template>

        <div
          v-if="error"
          class="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm font-medium text-[var(--status-danger-fg)]"
        >
          {{ error }}
        </div>
      </div>

      <!-- Footer -->
      <div class="flex gap-3 border-t border-border-hairline bg-surface-card px-5 py-4">
        <button
          type="button"
          :disabled="submitting"
          class="rounded-lg border border-border-strong bg-surface-card px-4 py-3 text-sm font-semibold text-ink-secondary hover:bg-surface-canvas"
          @click="emit('close')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="button"
          :disabled="!canConfirm"
          class="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--brand-accent)] px-5 py-3 text-base font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="confirm-sale-btn"
          @click="handleConfirm"
        >
          <CheckCircle2 class="h-5 w-5" />
          {{ submitting ? t('pay.confirming') : t('pay.confirmBtn') }}
        </button>
      </div>
    </div>
  </div>
</template>
