<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  DEFAULT_LOYALTY_CONFIG,
  formatQtyMilli,
  type LoyaltyConfig,
  type LoyaltyRewardProductConfig,
  type Product,
} from '@mercadin/core';
import { Gift, Plus, Save, Search, Trash2 } from 'lucide-vue-next';
import {
  centsToInputValue,
  milliToInputValue,
  parseBRLToCents,
  parseQtyToMilli,
} from '../lib/money';
import {
  formatLoyaltyWhatsAppMessage,
  inferCountryCode,
  LOYALTY_MESSAGE_PLACEHOLDERS,
} from '../lib/loyaltyDispatch';
import { PHONE_COUNTRY_OPTIONS } from '../lib/phoneCountries';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  products: Product[];
}>();

const emit = defineEmits<{
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { settings, updateSettings, t, currencySymbol, language, formatMoney } =
  useStoreSettings();

const baseConfig = computed<LoyaltyConfig>(
  () => settings.value.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG,
);

const enabled = ref(baseConfig.value.enabled);
const thresholdInput = ref(centsToInputValue(baseConfig.value.spendThresholdCents));
const expirationInput = ref(
  baseConfig.value.expirationDays != null ? String(baseConfig.value.expirationDays) : '',
);
const countryCodeInput = ref(baseConfig.value.defaultPhoneCountryCode ?? '');
const messageTemplate = ref(baseConfig.value.messageTemplate ?? '');
const rewardProducts = ref<LoyaltyRewardProductConfig[]>([
  ...(baseConfig.value.rewardProducts ?? []),
]);
const qtyInputs = ref<Record<string, string>>({});
const productSearch = ref('');
const saving = ref(false);

const customCountryMode = ref(
  baseConfig.value.defaultPhoneCountryCode != null &&
    baseConfig.value.defaultPhoneCountryCode.trim().length > 0 &&
    !PHONE_COUNTRY_OPTIONS.some(
      (opt) => opt.code === baseConfig.value.defaultPhoneCountryCode?.replace(/\D/g, ''),
    ),
);

watch(
  () => settings.value.loyaltyConfig,
  (raw) => {
    const cfg = raw ?? DEFAULT_LOYALTY_CONFIG;
    enabled.value = cfg.enabled;
    thresholdInput.value = centsToInputValue(cfg.spendThresholdCents);
    expirationInput.value = cfg.expirationDays != null ? String(cfg.expirationDays) : '';
    countryCodeInput.value = cfg.defaultPhoneCountryCode ?? '';
    messageTemplate.value = cfg.messageTemplate ?? '';
    rewardProducts.value = [...(cfg.rewardProducts ?? [])];
    const nextQty: Record<string, string> = {};
    for (const item of cfg.rewardProducts ?? []) {
      nextQty[item.productId] = milliToInputValue(item.qtyMilli);
    }
    qtyInputs.value = nextQty;
    const clean = (cfg.defaultPhoneCountryCode ?? '').replace(/\D/g, '');
    customCountryMode.value =
      clean.length > 0 && !PHONE_COUNTRY_OPTIONS.some((opt) => opt.code === clean);
  },
  { immediate: true },
);

const productMap = computed(() => {
  const map = new Map<string, Product>();
  for (const product of props.products) {
    map.set(product.id, product);
  }
  return map;
});

const addedProductIds = computed(
  () => new Set(rewardProducts.value.map((r) => r.productId)),
);

const searchMatches = computed(() => {
  const term = productSearch.value.trim().toLowerCase();
  if (!term) return [];
  return props.products
    .filter((p) => {
      if (addedProductIds.value.has(p.id)) return false;
      const nameMatch = p.name.toLowerCase().includes(term);
      const skuMatch = p.sku?.toLowerCase().includes(term) ?? false;
      const eanMatch = p.ean?.toLowerCase().includes(term) ?? false;
      return nameMatch || skuMatch || eanMatch;
    })
    .slice(0, 8);
});

const inferredCode = computed(() => inferCountryCode(settings.value.currencyCode));

const isPresetCountryCode = computed(
  () =>
    countryCodeInput.value.trim().length > 0 &&
    PHONE_COUNTRY_OPTIONS.some(
      (opt) => opt.code === countryCodeInput.value.replace(/\D/g, ''),
    ),
);

const selectValue = computed(() => {
  if (customCountryMode.value) return '__custom__';
  if (countryCodeInput.value.trim().length === 0) return '__auto__';
  return isPresetCountryCode.value
    ? countryCodeInput.value.replace(/\D/g, '')
    : '__custom__';
});

function handleCountrySelectChange(event: Event) {
  const val = (event.target as HTMLSelectElement).value;
  if (val === '__auto__') {
    customCountryMode.value = false;
    countryCodeInput.value = '';
  } else if (val === '__custom__') {
    customCountryMode.value = true;
    if (isPresetCountryCode.value) countryCodeInput.value = '';
  } else {
    customCountryMode.value = false;
    countryCodeInput.value = val;
  }
}

function handleAddReward(product: Product) {
  if (addedProductIds.value.has(product.id)) return;
  rewardProducts.value = [
    ...rewardProducts.value,
    { productId: product.id, qtyMilli: 1000 },
  ];
  qtyInputs.value = { ...qtyInputs.value, [product.id]: '1' };
  productSearch.value = '';
}

function handleRemoveReward(productId: string) {
  rewardProducts.value = rewardProducts.value.filter((r) => r.productId !== productId);
  const next = { ...qtyInputs.value };
  delete next[productId];
  qtyInputs.value = next;
}

function handleQtyChange(productId: string, raw: string) {
  qtyInputs.value = { ...qtyInputs.value, [productId]: raw };
  const parsed = parseQtyToMilli(raw, false);
  if (parsed !== null && parsed > 0) {
    rewardProducts.value = rewardProducts.value.map((item) =>
      item.productId === productId ? { ...item, qtyMilli: parsed } : item,
    );
  }
}

function appendPlaceholder(token: string) {
  const prev = messageTemplate.value;
  messageTemplate.value =
    prev.length === 0 || /\s$/.test(prev) ? `${prev}${token}` : `${prev} ${token}`;
}

const previewMessage = computed(() => {
  const parsedThreshold = parseBRLToCents(thresholdInput.value, false);
  const previewThreshold =
    parsedThreshold && parsedThreshold > 0
      ? parsedThreshold
      : baseConfig.value.spendThresholdCents;
  const previewProgress = Math.round(previewThreshold * 0.65);
  return formatLoyaltyWhatsAppMessage({
    storeName: settings.value.storeName,
    customer: {
      id: 'preview',
      phone: '+1 416 555-0199',
      phoneNormalized: '14165550199',
      name: 'Maria',
      email: null,
      birthday: null,
      notes: null,
      whatsappOptIn: true,
      whatsappOptInAt: null,
      loyaltyProgressCents: previewProgress,
      loyaltyRewardsAvailable: 1,
      lastPurchaseAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
    },
    loyaltyConfig: {
      ...baseConfig.value,
      spendThresholdCents: previewThreshold,
      messageTemplate:
        messageTemplate.value.trim().length > 0 ? messageTemplate.value.trim() : null,
    },
    formatMoney,
    language: language.value,
    unlockedNow: 1,
    redeemedNow: 0,
  });
});

async function handleSave() {
  const thresholdCents = parseBRLToCents(thresholdInput.value, false);
  if (thresholdCents === null || thresholdCents <= 0) {
    emit('notify', t('loyalty.admin.invalidThreshold'), 'error');
    return;
  }

  const expTrimmed = expirationInput.value.trim();
  let expirationDays: number | null = null;
  if (expTrimmed.length > 0) {
    const parsed = Number(expTrimmed);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      emit('notify', t('loyalty.admin.invalidExpiration'), 'error');
      return;
    }
    expirationDays = parsed;
  }

  const cleanedCountryCode = countryCodeInput.value.replace(/\D/g, '');
  const normalizedRewards: LoyaltyRewardProductConfig[] = rewardProducts.value.map(
    (item) => {
      const rawQty = qtyInputs.value[item.productId];
      const parsedQty =
        rawQty !== undefined ? parseQtyToMilli(rawQty, false) : item.qtyMilli;
      return {
        productId: item.productId,
        qtyMilli: parsedQty && parsedQty > 0 ? parsedQty : 1000,
      };
    },
  );

  const nextConfig: LoyaltyConfig = {
    enabled: enabled.value,
    spendThresholdCents: thresholdCents,
    expirationDays,
    defaultPhoneCountryCode: cleanedCountryCode.length > 0 ? cleanedCountryCode : null,
    messageTemplate:
      messageTemplate.value.trim().length > 0 ? messageTemplate.value.trim() : null,
    rewardProducts: normalizedRewards,
  };

  saving.value = true;
  try {
    await updateSettings({ loyaltyConfig: nextConfig });
    emit('notify', t('loyalty.admin.savedToast'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section
    class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
    data-testid="admin-loyalty-section"
  >
    <div>
      <div class="flex items-center gap-2">
        <Gift class="h-4 w-4 text-ink-muted shrink-0" />
        <h2 class="text-sm font-semibold text-ink-primary">
          {{ t('loyalty.admin.title') }}
        </h2>
      </div>
      <p class="mt-1 text-xs leading-relaxed text-ink-muted">
        {{ t('loyalty.admin.subtitle') }}
      </p>
      <div class="mt-3">
        <span
          class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-semibold"
          :class="
            enabled
              ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
              : 'border-border-hairline bg-surface-subtle text-ink-secondary'
          "
          data-testid="admin-loyalty-status-badge"
        >
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="enabled ? 'bg-[var(--status-success-fg)]' : 'bg-ink-muted'"
          />
          {{ enabled ? t('loyalty.admin.statusActive') : t('loyalty.admin.statusInactive') }}
        </span>
      </div>
    </div>

    <div class="lg:col-span-2 space-y-4">
      <!-- Enable/disable toggle -->
      <label class="flex items-start gap-3 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 cursor-pointer hover:border-border-strong transition">
        <input
          v-model="enabled"
          type="checkbox"
          class="mt-0.5 h-4 w-4 rounded border-border-strong accent-[var(--brand-accent)]"
          data-testid="admin-loyalty-enabled-checkbox"
        />
        <div class="min-w-0">
          <span class="block text-sm font-medium text-ink-primary">
            {{ t('loyalty.admin.enabled') }}
          </span>
          <span class="mt-0.5 block text-xs leading-relaxed text-ink-muted">
            {{ t('loyalty.admin.enabledHint') }}
          </span>
        </div>
      </label>

      <!-- Parameters -->
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
            {{ t('loyalty.admin.thresholdLabel', { symbol: currencySymbol }) }}
          </label>
          <input
            v-model="thresholdInput"
            type="text"
            inputmode="decimal"
            placeholder="100,00"
            class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="admin-loyalty-threshold-input"
          />
          <p class="mt-1 text-xs text-ink-muted">{{ t('loyalty.admin.thresholdHint') }}</p>
        </div>

        <div>
          <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
            {{ t('loyalty.admin.expirationLabel') }}
          </label>
          <input
            v-model="expirationInput"
            type="number"
            min="1"
            step="1"
            :placeholder="t('loyalty.admin.expirationPlaceholder')"
            class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="admin-loyalty-expiration-input"
          />
          <p class="mt-1 text-xs text-ink-muted">{{ t('loyalty.admin.expirationHint') }}</p>
        </div>

        <div>
          <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
            {{ t('loyalty.admin.countryCodeLabel') }}
          </label>
          <select
            :value="selectValue"
            class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="admin-loyalty-country-code-select"
            @change="handleCountrySelectChange"
          >
            <option value="__auto__">
              {{ t('loyalty.admin.countryCodeAuto', { code: inferredCode || '55' }) }}
            </option>
            <option
              v-for="opt in PHONE_COUNTRY_OPTIONS"
              :key="opt.code"
              :value="opt.code"
            >
              {{ opt.iso }} (+{{ opt.code }}) — {{ language === 'en' ? opt.labelEn : opt.labelPt }}
            </option>
            <option value="__custom__">{{ t('loyalty.admin.countryCodeCustom') }}</option>
          </select>
          <input
            v-if="customCountryMode"
            :value="countryCodeInput"
            type="text"
            inputmode="numeric"
            :placeholder="t('loyalty.admin.countryCodePlaceholder', { code: inferredCode || '55' })"
            class="mt-2 w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="admin-loyalty-country-code-input"
            @input="countryCodeInput = ($event.target as HTMLInputElement).value.replace(/[^\d+]/g, '')"
          />
          <p class="mt-1 text-xs text-ink-muted">{{ t('loyalty.admin.countryCodeHint') }}</p>
        </div>
      </div>

      <!-- Eligible reward products picker -->
      <div class="border-t border-border-hairline pt-4 space-y-3">
        <div>
          <h3 class="text-sm font-semibold text-ink-primary">
            {{ t('loyalty.admin.rewardsTitle') }}
          </h3>
          <p class="mt-0.5 text-xs text-ink-muted">
            {{ t('loyalty.admin.rewardsSubtitle') }}
          </p>
        </div>

        <div class="relative">
          <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            v-model="productSearch"
            type="text"
            :placeholder="t('loyalty.admin.searchProductsPlaceholder')"
            class="w-full rounded-md border border-border-hairline bg-surface-card pl-9 pr-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="admin-loyalty-product-search"
          />
          <div
            v-if="searchMatches.length > 0"
            class="absolute left-0 right-0 top-full z-20 mt-1 divide-y divide-[var(--border-hairline)] rounded-lg border border-border-hairline bg-surface-card shadow-lg max-h-60 overflow-y-auto"
          >
            <button
              v-for="product in searchMatches"
              :key="product.id"
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-subtle transition"
              :data-testid="`admin-loyalty-add-product-${product.id}`"
              @click="handleAddReward(product)"
            >
              <div class="min-w-0">
                <span class="block truncate font-medium text-ink-primary">
                  {{ product.name }}
                </span>
                <span class="block text-[11px] font-numeric text-ink-muted">
                  {{ product.unit }}{{ product.sku ? ` · ${product.sku}` : '' }}
                </span>
              </div>
              <span class="inline-flex items-center gap-1 rounded-md bg-charcoal px-2.5 py-1 text-[11px] font-semibold text-white shrink-0">
                <Plus class="h-3 w-3" />
                {{ t('loyalty.admin.addRewardBtn') }}
              </span>
            </button>
          </div>
        </div>

        <p
          v-if="rewardProducts.length === 0"
          class="rounded-md border border-dashed border-border-strong px-3 py-4 text-center text-xs text-ink-muted"
        >
          {{ t('loyalty.admin.noRewardsSelected') }}
        </p>
        <div
          v-else
          class="divide-y divide-[var(--border-hairline)] rounded-md border border-border-hairline bg-surface-card"
        >
          <div
            v-for="reward in rewardProducts"
            :key="reward.productId"
            class="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
            :data-testid="`admin-loyalty-reward-${reward.productId}`"
          >
            <div class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium text-ink-primary">
                {{
                  productMap.get(reward.productId)?.name ?? t('loyalty.admin.productMissing')
                }}
              </span>
              <span class="block text-[11px] font-numeric text-ink-muted">
                <template v-if="productMap.get(reward.productId)">
                  {{
                    formatQtyMilli(
                      reward.qtyMilli,
                      productMap.get(reward.productId)!.unit,
                    )
                  }}{{
                    productMap.get(reward.productId)!.sku
                      ? ` · ${productMap.get(reward.productId)!.sku}`
                      : ''
                  }}
                </template>
                <template v-else>{{ reward.productId }}</template>
              </span>
            </div>

            <div class="flex items-center gap-2">
              <label class="inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                <span>
                  {{
                    t('loyalty.admin.rewardQtyLabel', {
                      unit: productMap.get(reward.productId)?.unit ?? 'un',
                    })
                  }}
                </span>
                <input
                  type="text"
                  inputmode="decimal"
                  :value="qtyInputs[reward.productId] ?? milliToInputValue(reward.qtyMilli)"
                  class="w-20 rounded-md border border-border-hairline bg-surface-card px-2 py-1 text-right text-xs font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  :data-testid="`admin-loyalty-reward-qty-${reward.productId}`"
                  @input="
                    handleQtyChange(
                      reward.productId,
                      ($event.target as HTMLInputElement).value,
                    )
                  "
                />
              </label>
              <button
                type="button"
                class="rounded-md p-1.5 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] transition"
                :aria-label="t('common.remove')"
                :data-testid="`admin-loyalty-remove-reward-${reward.productId}`"
                @click="handleRemoveReward(reward.productId)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Custom balance message template -->
      <div class="border-t border-border-hairline pt-4 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="text-sm font-semibold text-ink-primary">
              {{ t('loyalty.admin.messageTemplateLabel') }}
            </h3>
            <p class="mt-0.5 text-xs text-ink-muted">
              {{ t('loyalty.admin.messageTemplateHint') }}
            </p>
          </div>
          <button
            v-if="messageTemplate.trim().length > 0"
            type="button"
            class="rounded-md border border-border-hairline bg-surface-subtle px-2.5 py-1 text-xs font-semibold text-ink-secondary hover:text-ink-primary"
            data-testid="admin-loyalty-template-reset"
            @click="messageTemplate = ''"
          >
            {{ t('loyalty.admin.messageTemplateReset') }}
          </button>
        </div>

        <textarea
          v-model="messageTemplate"
          rows="4"
          :placeholder="t('loyalty.admin.messageTemplatePlaceholder')"
          class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
          data-testid="admin-loyalty-template-input"
        />

        <div class="space-y-1.5">
          <p class="text-[11px] font-medium text-ink-muted">
            {{ t('loyalty.admin.messageTemplateVarsLabel') }}
          </p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="token in LOYALTY_MESSAGE_PLACEHOLDERS"
              :key="token"
              type="button"
              class="rounded border border-border-hairline bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-secondary hover:border-[var(--brand-accent-border)] hover:bg-[var(--brand-accent-soft)] hover:text-[var(--brand-accent-text)] transition"
              :data-testid="`admin-loyalty-template-var-${token.slice(1, -1)}`"
              @click="appendPlaceholder(token)"
            >
              {{ token }}
            </button>
          </div>
        </div>

        <div class="rounded-md border border-dashed border-border-strong bg-surface-subtle/60 p-3">
          <p class="mb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
            {{ t('loyalty.admin.messageTemplatePreview') }}
          </p>
          <pre
            class="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-ink-primary"
            data-testid="admin-loyalty-template-preview"
          >{{ previewMessage }}</pre>
        </div>
      </div>

      <div class="flex justify-end">
        <button
          type="button"
          :disabled="saving"
          class="inline-flex items-center gap-2 rounded-lg bg-charcoal px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 transition"
          data-testid="admin-loyalty-save-btn"
          @click="void handleSave()"
        >
          <Save class="h-3.5 w-3.5" />
          {{ saving ? t('common.saving') : t('loyalty.admin.saveBtn') }}
        </button>
      </div>
    </div>
  </section>
</template>
