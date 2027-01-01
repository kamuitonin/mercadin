<script lang="ts">
import type { Product } from '@mercadin/core';

export interface LoyaltyRewardSelection {
  id: string;
  product: Product;
  qtyMilli: number;
  mode: 'add_free' | 'zero_cart';
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  calculateLineTotalCents,
  formatQtyMilli,
  generateUuidV7,
  inferDefaultPhoneCountryCode,
  normalizePhone,
  type Customer,
  type MercadinService,
} from '@mercadin/core';
import {
  Award,
  CheckCircle2,
  Gift,
  MessageCircle,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-vue-next';
import PhoneCountryInput from './PhoneCountryInput.vue';
import { composePhoneWithCountryCode } from '../lib/phoneCountries';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  service: MercadinService;
  products: Product[];
  cartItems: Array<{ product: Product; qtyMilli: number }>;
  /** Paid total of non-reward items (already reflects any applied zero_cart rewards). */
  paidTotalCents: number;
  selectedCustomer: Customer | null;
  rewardSelections: LoyaltyRewardSelection[];
}>();

const emit = defineEmits<{
  'update:selectedCustomer': [customer: Customer | null];
  'update:rewardSelections': [next: LoyaltyRewardSelection[]];
}>();

const { settings, formatMoney, t, language } = useStoreSettings();
const loyaltyConfig = computed(() => settings.value.loyaltyConfig);
const threshold = computed(() => loyaltyConfig.value.spendThresholdCents);
const defaultCountryCode = computed(() =>
  inferDefaultPhoneCountryCode(
    settings.value.currencyCode,
    loyaltyConfig.value.defaultPhoneCountryCode,
  ),
);

const searchCountryCode = ref(defaultCountryCode.value);
const phoneQuery = ref('');
const searching = ref(false);
const lookupNotFound = ref(false);
const lookupError = ref<string | null>(null);

// Quick registration form state
const regCountryCode = ref(defaultCountryCode.value);
const regPhone = ref('');
const regName = ref('');
const regEmail = ref('');
const regBirthday = ref('');
const regOptIn = ref(false);
const regSaving = ref(false);
const regError = ref<string | null>(null);

watch(defaultCountryCode, (code) => {
  searchCountryCode.value = code;
  regCountryCode.value = code;
});

let lookupSeq = 0;
let lastAutoSearched = '';
let autoSearchTimer: number | null = null;
const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_MAX_PER_WINDOW = 10;
const lookupTimestamps: number[] = [];

function allowLookupAttempt(): boolean {
  const now = Date.now();
  while (lookupTimestamps.length > 0 && now - lookupTimestamps[0] > LOOKUP_WINDOW_MS) {
    lookupTimestamps.shift();
  }
  if (lookupTimestamps.length >= LOOKUP_MAX_PER_WINDOW) {
    return false;
  }
  lookupTimestamps.push(now);
  return true;
}

onBeforeUnmount(() => {
  if (autoSearchTimer !== null) {
    window.clearTimeout(autoSearchTimer);
  }
});

const productMap = computed(() => new Map(props.products.map((p) => [p.id, p])));

const cartQtyByProductId = computed(() => {
  const map = new Map<string, number>();
  for (const item of props.cartItems) {
    map.set(item.product.id, (map.get(item.product.id) ?? 0) + item.qtyMilli);
  }
  return map;
});

const zeroedQtyByProductId = computed(() => {
  const map = new Map<string, number>();
  for (const sel of props.rewardSelections) {
    if (sel.mode === 'zero_cart') {
      map.set(sel.product.id, (map.get(sel.product.id) ?? 0) + sel.qtyMilli);
    }
  }
  return map;
});

async function runLookup(countryCode: string, rawLocalPhone: string, isManual: boolean) {
  const localDigits = normalizePhone(rawLocalPhone);
  if (localDigits.length < 6) {
    if (isManual) {
      lookupError.value = t('loyalty.checkout.errorPhoneShort');
      lookupNotFound.value = false;
    }
    return;
  }

  if (!allowLookupAttempt()) {
    lookupError.value =
      language.value === 'en'
        ? 'Too many lookups. Wait a moment before searching again.'
        : 'Muitas consultas seguidas. Aguarde um instante antes de buscar novamente.';
    lookupNotFound.value = false;
    return;
  }

  const composed = composePhoneWithCountryCode(countryCode, rawLocalPhone);
  const seq = ++lookupSeq;
  searching.value = true;
  lookupError.value = null;
  lookupNotFound.value = false;

  try {
    const found = await props.service.getCustomerByPhone(composed);
    if (seq !== lookupSeq) return;
    if (found) {
      emit('update:selectedCustomer', found);
      lookupNotFound.value = false;
      phoneQuery.value = '';
      lastAutoSearched = '';
    } else {
      lookupNotFound.value = true;
      regCountryCode.value = countryCode;
      regPhone.value = rawLocalPhone.trim();
      regError.value = null;
    }
  } catch (err) {
    if (seq !== lookupSeq) return;
    lookupError.value = err instanceof Error ? err.message : 'Error';
  } finally {
    if (seq === lookupSeq) {
      searching.value = false;
    }
  }
}

// Debounced auto-lookup when local digits >= 8 or full composed digits >= 10
watch([phoneQuery, searchCountryCode, () => props.selectedCustomer], () => {
  if (autoSearchTimer !== null) {
    window.clearTimeout(autoSearchTimer);
    autoSearchTimer = null;
  }
  if (props.selectedCustomer) return;

  const localDigits = normalizePhone(phoneQuery.value);
  const composedDigits = normalizePhone(
    composePhoneWithCountryCode(searchCountryCode.value, phoneQuery.value),
  );
  if (localDigits.length < 8 && composedDigits.length < 10) {
    lookupNotFound.value = false;
    lastAutoSearched = '';
    return;
  }
  const cacheKey = `${searchCountryCode.value}:${composedDigits}`;
  if (cacheKey === lastAutoSearched) return;

  const cc = searchCountryCode.value;
  const pq = phoneQuery.value;
  autoSearchTimer = window.setTimeout(() => {
    lastAutoSearched = cacheKey;
    void runLookup(cc, pq, false);
  }, 350);
});

function handleClearCustomer() {
  lookupSeq += 1;
  emit('update:selectedCustomer', null);
  emit('update:rewardSelections', []);
  phoneQuery.value = '';
  searchCountryCode.value = defaultCountryCode.value;
  regCountryCode.value = defaultCountryCode.value;
  lookupNotFound.value = false;
  lookupError.value = null;
  regError.value = null;
  lastAutoSearched = '';
}

async function handleQuickRegister() {
  const trimmedLocal = regPhone.value.trim();
  if (normalizePhone(trimmedLocal).length < 6) {
    regError.value = t('loyalty.checkout.errorPhoneShort');
    return;
  }
  const fullPhone = composePhoneWithCountryCode(regCountryCode.value, trimmedLocal);

  regSaving.value = true;
  regError.value = null;
  try {
    const created = await props.service.createCustomer({
      phone: fullPhone,
      name: regName.value.trim() || null,
      email: regEmail.value.trim() || null,
      birthday: regBirthday.value.trim() || null,
      whatsappOptIn: regOptIn.value,
    });
    emit('update:selectedCustomer', created);
    lookupNotFound.value = false;
    phoneQuery.value = '';
    regPhone.value = '';
    regCountryCode.value = defaultCountryCode.value;
    regName.value = '';
    regEmail.value = '';
    regBirthday.value = '';
    regOptIn.value = false;
    lastAutoSearched = '';
  } catch (err) {
    regError.value = err instanceof Error ? err.message : 'Error';
  } finally {
    regSaving.value = false;
  }
}

// Loyalty preview math based on current effective paidTotalCents
const preview = computed(() => {
  if (!props.selectedCustomer) return null;
  const currentProgress = props.selectedCustomer.loyaltyProgressCents;
  const currentRewards = props.selectedCustomer.loyaltyRewardsAvailable;
  const totalAfterPaid = currentProgress + Math.max(0, props.paidTotalCents);
  const thr = threshold.value;
  const unlockedNow =
    loyaltyConfig.value.enabled && thr > 0 ? Math.floor(totalAfterPaid / thr) : 0;
  const remainingAfter =
    loyaltyConfig.value.enabled && thr > 0 ? totalAfterPaid % thr : currentProgress;
  const availableAfterEarn = currentRewards + unlockedNow;
  const remainingRedeemable = availableAfterEarn - props.rewardSelections.length;
  const progressPct = thr > 0 ? Math.min(100, Math.round((remainingAfter / thr) * 100)) : 0;
  return {
    currentProgress,
    currentRewards,
    unlockedNow,
    remainingAfter,
    availableAfterEarn,
    remainingRedeemable,
    progressPct,
  };
});

const resolvedRewardProducts = computed(() =>
  loyaltyConfig.value.rewardProducts
    .map((cfg) => {
      const product = productMap.value.get(cfg.productId);
      if (!product) return null;
      return { product, qtyMilli: cfg.qtyMilli };
    })
    .filter((entry): entry is { product: Product; qtyMilli: number } => entry !== null),
);

function canZeroCartItem(product: Product, qtyMilli: number): boolean {
  if (!props.selectedCustomer || !preview.value) return false;
  const inCartQty = cartQtyByProductId.value.get(product.id) ?? 0;
  const alreadyZeroed = zeroedQtyByProductId.value.get(product.id) ?? 0;
  if (inCartQty - alreadyZeroed < qtyMilli) return false;

  // Anti-loop rule: zeroing this line MUST NOT drop availableAfterEarn below total redeemed rewards
  const lineDiscountCents = calculateLineTotalCents(qtyMilli, product.priceCents);
  const hypotheticalPaid = Math.max(0, props.paidTotalCents - lineDiscountCents);
  const thr = threshold.value;
  const hypotheticalUnlocked =
    loyaltyConfig.value.enabled && thr > 0
      ? Math.floor((props.selectedCustomer.loyaltyProgressCents + hypotheticalPaid) / thr)
      : 0;
  const hypotheticalAvailable =
    props.selectedCustomer.loyaltyRewardsAvailable + hypotheticalUnlocked;

  return hypotheticalAvailable >= props.rewardSelections.length + 1;
}

function handleAddReward(
  product: Product,
  qtyMilli: number,
  mode: 'add_free' | 'zero_cart',
) {
  if (!preview.value || preview.value.remainingRedeemable <= 0) return;
  if (mode === 'zero_cart' && !canZeroCartItem(product, qtyMilli)) return;
  emit('update:rewardSelections', [
    ...props.rewardSelections,
    {
      id: generateUuidV7(),
      product,
      qtyMilli,
      mode,
    },
  ]);
}

function handleRemoveReward(id: string) {
  emit(
    'update:rewardSelections',
    props.rewardSelections.filter((sel) => sel.id !== id),
  );
}

function handlePhoneKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    void runLookup(searchCountryCode.value, phoneQuery.value, true);
  }
}
</script>

<template>
  <div
    class="rounded-lg border border-border-hairline bg-surface-card p-3.5 space-y-3"
    data-testid="loyalty-checkout-panel"
  >
    <!-- Header -->
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <Award class="h-4 w-4 text-[var(--brand-accent-text)] shrink-0" />
        <span class="text-xs font-bold uppercase tracking-wide text-ink-primary">
          {{ t('loyalty.checkout.title') }}
        </span>
        <span
          v-if="!selectedCustomer"
          class="rounded bg-surface-subtle border border-border-hairline px-1.5 py-0.5 text-[10px] font-medium text-ink-muted"
        >
          {{ t('loyalty.checkout.optional') }}
        </span>
      </div>
      <button
        v-if="selectedCustomer"
        type="button"
        class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
        data-testid="loyalty-clear-customer-btn"
        @click="handleClearCustomer"
      >
        <X class="h-3.5 w-3.5" />
        {{ t('loyalty.checkout.clear') }}
      </button>
    </div>

    <!-- Unselected: Lookup & Quick Register -->
    <div v-if="!selectedCustomer" class="space-y-2.5">
      <div class="flex gap-2">
        <PhoneCountryInput
          v-model:country-code="searchCountryCode"
          :local-number="phoneQuery"
          :default-country-code="defaultCountryCode"
          :language="language"
          size="sm"
          class-name="flex-1 min-w-0"
          select-test-id="loyalty-phone-country-select"
          input-test-id="loyalty-phone-input"
          @update:local-number="
            (val) => {
              phoneQuery = val;
              lookupError = null;
            }
          "
          @keydown="handlePhoneKeydown"
        />
        <button
          type="button"
          :disabled="searching"
          class="shrink-0 rounded-md border border-border-hairline bg-surface-subtle px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary disabled:opacity-50"
          data-testid="loyalty-search-btn"
          @click="void runLookup(searchCountryCode, phoneQuery, true)"
        >
          {{ searching ? t('loyalty.checkout.searching') : t('loyalty.checkout.search') }}
        </button>
      </div>

      <p v-if="lookupError" class="text-xs font-medium text-[var(--status-danger-fg)]">
        {{ lookupError }}
      </p>

      <div
        v-if="lookupNotFound"
        class="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 space-y-2.5"
        data-testid="loyalty-quick-register"
      >
        <div class="flex items-center gap-1.5 text-xs font-semibold text-[var(--status-warning-fg)]">
          <UserPlus class="h-3.5 w-3.5 shrink-0" />
          <span>{{ t('loyalty.checkout.notFound') }}</span>
        </div>
        <p class="text-[11px] font-semibold uppercase tracking-wide text-ink-secondary">
          {{ t('loyalty.checkout.quickRegister') }}
        </p>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div class="sm:col-span-2">
            <PhoneCountryInput
              v-model:country-code="regCountryCode"
              :local-number="regPhone"
              :default-country-code="defaultCountryCode"
              :language="language"
              size="sm"
              select-test-id="loyalty-reg-phone-country-select"
              input-test-id="loyalty-reg-phone"
              @update:local-number="
                (val) => {
                  regPhone = val;
                  regError = null;
                }
              "
            />
          </div>
          <input
            v-model="regName"
            type="text"
            :placeholder="t('loyalty.checkout.nameOptional')"
            class="rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="loyalty-reg-name"
          />
          <input
            v-model="regEmail"
            type="email"
            :placeholder="t('loyalty.checkout.emailOptional')"
            class="rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="loyalty-reg-email"
          />
          <input
            v-model="regBirthday"
            type="date"
            :title="t('loyalty.checkout.birthdayOptional')"
            :aria-label="t('loyalty.checkout.birthdayOptional')"
            class="rounded-md border border-border-strong bg-surface-card px-2.5 py-1.5 text-xs text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="loyalty-reg-birthday"
          />
        </div>

        <label class="flex items-start gap-2 cursor-pointer select-none">
          <input
            v-model="regOptIn"
            type="checkbox"
            class="mt-0.5 h-3.5 w-3.5 rounded border-border-strong accent-[var(--brand-accent)]"
            data-testid="loyalty-reg-optin"
          />
          <span class="text-[11px] leading-snug text-ink-secondary">
            {{ t('loyalty.checkout.whatsappOptIn') }}
          </span>
        </label>

        <p v-if="regError" class="text-xs font-medium text-[var(--status-danger-fg)]">
          {{ regError }}
        </p>

        <div class="flex justify-end">
          <button
            type="button"
            :disabled="regSaving"
            class="inline-flex items-center gap-1.5 rounded-md bg-charcoal px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            data-testid="loyalty-reg-save-btn"
            @click="void handleQuickRegister()"
          >
            <CheckCircle2 class="h-3.5 w-3.5" />
            {{ regSaving ? t('common.saving') : t('loyalty.checkout.saveCustomer') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Selected customer summary & reward prompt -->
    <div v-if="selectedCustomer && preview" class="space-y-3" data-testid="loyalty-selected-customer">
      <!-- Customer identity + opt-in status -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="truncate text-sm font-bold text-ink-primary">
            {{ selectedCustomer.name || selectedCustomer.phone }}
          </p>
          <p v-if="selectedCustomer.name" class="font-numeric text-[11px] text-ink-muted">
            {{ selectedCustomer.phone }}
          </p>
        </div>
        <span
          class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold"
          :class="
            selectedCustomer.whatsappOptIn
              ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
              : 'border-border-hairline bg-surface-subtle text-ink-muted'
          "
        >
          <MessageCircle class="h-3 w-3" />
          {{
            selectedCustomer.whatsappOptIn
              ? t('loyalty.checkout.optInActive')
              : t('loyalty.checkout.optInMissing')
          }}
        </span>
      </div>

      <!-- Progress bar + numbers -->
      <div class="space-y-1.5 border-t border-b border-border-hairline py-2.5">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="font-medium text-ink-secondary">
            {{ t('loyalty.checkout.progressLabel') }}
          </span>
          <span class="font-numeric font-bold text-ink-primary">
            {{ formatMoney(preview.remainingAfter) }} / {{ formatMoney(threshold) }}
          </span>
        </div>
        <div class="h-2 w-full overflow-hidden rounded bg-surface-subtle">
          <div
            class="h-full rounded bg-[var(--brand-accent)] transition-all duration-300"
            :style="{ width: `${preview.progressPct}%` }"
          />
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-secondary">
          <span class="font-medium text-ink-primary">
            {{
              t('loyalty.checkout.rewardsAvailable', {
                count: preview.availableAfterEarn,
              })
            }}
          </span>
          <span
            v-if="preview.unlockedNow > 0"
            class="inline-flex items-center gap-1 rounded bg-[var(--status-success-bg)] border border-[var(--status-success-border)] px-1.5 py-0.5 font-semibold text-[var(--status-success-fg)]"
          >
            <Sparkles class="h-3 w-3" />
            {{ t('loyalty.checkout.willUnlock', { count: preview.unlockedNow }) }}
          </span>
          <span v-if="threshold > 0" class="font-numeric text-ink-muted">
            {{
              t('loyalty.checkout.remainingAfter', {
                amount: formatMoney(Math.max(0, threshold - preview.remainingAfter)),
              })
            }}
          </span>
        </div>
      </div>

      <!-- Reward prompt banner -->
      <div
        v-if="preview.availableAfterEarn > 0"
        class="rounded-md border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] p-3 space-y-2.5"
        data-testid="loyalty-reward-prompt"
      >
        <div class="flex items-start gap-2">
          <Gift class="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-accent-text)]" />
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center justify-between gap-1.5">
              <p class="text-xs font-bold text-ink-primary">
                {{ t('loyalty.checkout.rewardPromptTitle') }}
              </p>
              <span class="rounded bg-surface-card border border-[var(--brand-accent-border)] px-2 py-0.5 font-numeric text-[10px] font-bold text-[var(--brand-accent-text)]">
                {{
                  t('loyalty.checkout.rewardsAvailable', {
                    count: Math.max(0, preview.remainingRedeemable),
                  })
                }}
              </span>
            </div>
            <p class="text-[11px] text-ink-secondary">
              {{ t('loyalty.checkout.rewardPromptBody') }}
            </p>
          </div>
        </div>

        <p v-if="resolvedRewardProducts.length === 0" class="text-[11px] text-ink-secondary">
          {{ t('loyalty.checkout.noRewardProducts') }}
        </p>
        <div v-else class="divide-y divide-[var(--brand-accent-border)]">
          <div
            v-for="{ product, qtyMilli } in resolvedRewardProducts"
            :key="product.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <div class="min-w-0">
              <p class="truncate text-xs font-semibold text-ink-primary">
                {{ product.name }}
                <span class="font-numeric text-[11px] font-normal text-ink-muted">
                  × {{ formatQtyMilli(qtyMilli, product.unit) }}
                </span>
              </p>
              <p class="font-numeric text-[10px] text-ink-muted">
                {{ formatMoney(calculateLineTotalCents(qtyMilli, product.priceCents)) }}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button
                v-if="preview.remainingRedeemable > 0 && canZeroCartItem(product, qtyMilli)"
                type="button"
                class="rounded-md bg-[var(--brand-accent)] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[var(--brand-accent-hover)]"
                :data-testid="`loyalty-zero-cart-${product.id}`"
                @click="handleAddReward(product, qtyMilli, 'zero_cart')"
              >
                {{ t('loyalty.checkout.zeroCartItem') }}
              </button>
              <button
                type="button"
                :disabled="preview.remainingRedeemable <= 0"
                class="rounded-md border border-border-hairline bg-surface-card px-2 py-1 text-[11px] font-semibold text-ink-secondary hover:border-[var(--brand-accent)] hover:text-ink-primary disabled:cursor-not-allowed disabled:opacity-40"
                :data-testid="`loyalty-add-free-${product.id}`"
                @click="handleAddReward(product, qtyMilli, 'add_free')"
              >
                {{ t('loyalty.checkout.addRewardFree') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Applied rewards list -->
      <div
        v-if="rewardSelections.length > 0"
        class="space-y-1.5"
        data-testid="loyalty-applied-rewards"
      >
        <div
          v-for="sel in rewardSelections"
          :key="sel.id"
          class="flex items-center justify-between gap-2 rounded-md border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2.5 py-1.5 text-xs"
        >
          <div class="flex items-center gap-1.5 min-w-0">
            <Gift class="h-3.5 w-3.5 shrink-0 text-[var(--status-success-fg)]" />
            <span class="truncate font-semibold text-ink-primary">
              {{ sel.product.name }} ({{ formatQtyMilli(sel.qtyMilli, sel.product.unit) }})
            </span>
            <span class="shrink-0 rounded bg-surface-card border border-[var(--status-success-border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-success-fg)]">
              {{ t('loyalty.checkout.rewardApplied') }}
            </span>
          </div>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] shrink-0"
            :aria-label="t('loyalty.checkout.removeReward')"
            :data-testid="`loyalty-remove-reward-${sel.id}`"
            @click="handleRemoveReward(sel.id)"
          >
            <Trash2 class="h-3 w-3" />
            <span class="hidden sm:inline">
              {{ t('loyalty.checkout.removeReward') }}
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
