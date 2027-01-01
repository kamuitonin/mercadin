<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  calculateWeightedAverageCostCents,
  convertPackageToMilli,
  formatQtyMilli,
  type Product,
} from '@mercadin/core';
import { X } from 'lucide-vue-next';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { centsToInputValue, parseBRLToCents, parseQtyToMilli } from '../../lib/money';

export interface StockEntrySubmitPayload {
  usePackageMode: boolean;
  packageCount: number;
  unitsPerPackage: number;
  qtyMilli: number;
  unitCostCents: number;
  reason: string;
}

const props = defineProps<{
  product: Product;
  canViewCost: boolean;
  busy: boolean;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [payload: StockEntrySubmitPayload];
}>();

const { formatMoney, currencySymbol, t, language } = useStoreSettings();

const usePackageMode = ref(true);
const pkgCount = ref('1');
const unitsPerPkg = ref('12');
const directQty = ref('1');
const costMode = ref<'unit' | 'total'>('unit');
const costInput = ref('');
const entryReason = ref('');

watch(
  () => props.product,
  (p) => {
    usePackageMode.value = p.unit === 'un';
    pkgCount.value = '1';
    unitsPerPkg.value = '12';
    directQty.value = '1';
    costMode.value = 'unit';
    costInput.value = centsToInputValue(p.costCents);
    entryReason.value = language.value === 'en' ? 'Stock purchase' : 'Compra de mercadoria';
  },
  { immediate: true },
);

const MAX_SAFE_QTY_MILLI = 1_000_000_000; // 1,000,000 units/kg
const MAX_SAFE_COST_CENTS = 1_000_000_000; // 10,000,000.00 currency units

const entryPreview = computed(() => {
  let incomingQtyMilli = 0;
  let boundsError: string | null = null;
  const pkgC = Number(pkgCount.value.replace(',', '.'));
  const uPerPkg = Number(unitsPerPkg.value.replace(',', '.'));

  if (
    usePackageMode.value &&
    Number.isFinite(pkgC) &&
    pkgC > 0 &&
    Number.isFinite(uPerPkg) &&
    uPerPkg > 0
  ) {
    const rawQty = convertPackageToMilli(pkgC, uPerPkg);
    if (!Number.isSafeInteger(rawQty) || rawQty > MAX_SAFE_QTY_MILLI) {
      boundsError =
        language.value === 'en'
          ? 'Quantity exceeds safe maximum limit.'
          : 'Quantidade excede o limite máximo seguro.';
    } else {
      incomingQtyMilli = rawQty;
    }
  } else if (!usePackageMode.value) {
    const rawQty = parseQtyToMilli(directQty.value) ?? 0;
    if (!Number.isSafeInteger(rawQty) || rawQty > MAX_SAFE_QTY_MILLI) {
      boundsError =
        language.value === 'en'
          ? 'Quantity exceeds safe maximum limit.'
          : 'Quantidade excede o limite máximo seguro.';
    } else {
      incomingQtyMilli = rawQty;
    }
  }

  const rawCostCents = parseBRLToCents(costInput.value) ?? 0;
  if (!Number.isSafeInteger(rawCostCents) || rawCostCents < 0 || rawCostCents > MAX_SAFE_COST_CENTS) {
    boundsError =
      language.value === 'en'
        ? 'Cost exceeds safe maximum limit.'
        : 'Custo excede o limite máximo seguro.';
  }

  const unitCostCents = boundsError
    ? 0
    : costMode.value === 'unit'
      ? rawCostCents
      : incomingQtyMilli > 0
        ? Math.round((rawCostCents * 1000) / incomingQtyMilli)
        : 0;

  if (!Number.isSafeInteger(unitCostCents) || unitCostCents > MAX_SAFE_COST_CENTS) {
    boundsError =
      language.value === 'en'
        ? 'Calculated unit cost exceeds safe maximum limit.'
        : 'Custo unitário calculado excede o limite máximo seguro.';
  }

  const resultingStockMilli = props.product.stockMilli + incomingQtyMilli;
  if (!Number.isSafeInteger(resultingStockMilli) || resultingStockMilli > MAX_SAFE_QTY_MILLI) {
    boundsError =
      language.value === 'en'
        ? 'Resulting stock exceeds safe maximum limit.'
        : 'Estoque resultante excede o limite máximo seguro.';
  }

  const newWeightedCostCents =
    !boundsError && incomingQtyMilli > 0
      ? calculateWeightedAverageCostCents(
          props.product.stockMilli,
          props.product.costCents,
          incomingQtyMilli,
          unitCostCents,
        )
      : props.product.costCents;

  return {
    incomingQtyMilli: boundsError ? 0 : incomingQtyMilli,
    unitCostCents,
    newWeightedCostCents,
    resultingStockMilli: boundsError ? props.product.stockMilli : resultingStockMilli,
    boundsError,
  };
});

const handleSubmit = () => {
  if (entryPreview.value.boundsError || entryPreview.value.incomingQtyMilli <= 0) return;
  emit('confirm', {
    usePackageMode: usePackageMode.value,
    packageCount: Number(pkgCount.value.replace(',', '.')),
    unitsPerPackage: Number(unitsPerPkg.value.replace(',', '.')),
    qtyMilli: entryPreview.value.incomingQtyMilli,
    unitCostCents: entryPreview.value.unitCostCents,
    reason: entryReason.value.trim() || 'Stock entry',
  });
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    data-testid="stock-entry-modal"
  >
    <form
      class="w-full max-w-lg rounded-lg bg-surface-card shadow-xl overflow-hidden border border-border-hairline"
      @submit.prevent="handleSubmit"
    >
      <div class="flex items-center justify-between border-b border-border-hairline px-5 py-4">
        <div>
          <h3 class="text-lg font-bold text-ink-primary">{{ t('stock.entryTitle') }}</h3>
          <p class="text-xs text-ink-muted">
            {{ product.name }} · {{ t('stock.entryCurrent') }}
            <strong class="font-numeric text-ink-secondary">
              {{ formatQtyMilli(product.stockMilli, product.unit) }}
            </strong>
            <template v-if="canViewCost">
              · {{ t('stock.entryCurrentCost') }}
              <strong class="font-numeric text-ink-secondary">
                {{ formatMoney(product.costCents) }}
              </strong>
            </template>
          </p>
        </div>
        <button
          type="button"
          class="rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="space-y-4 p-5">
        <div class="grid grid-cols-2 gap-1 rounded-md bg-surface-subtle p-1">
          <button
            type="button"
            class="rounded-[4px] py-2 text-xs font-bold transition"
            :class="
              usePackageMode
                ? 'bg-surface-card text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            "
            data-testid="entry-mode-package"
            @click="usePackageMode = true"
          >
            {{ t('stock.modePackage') }}
          </button>
          <button
            type="button"
            class="rounded-[4px] py-2 text-xs font-bold transition"
            :class="
              !usePackageMode
                ? 'bg-surface-card text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            "
            data-testid="entry-mode-direct"
            @click="usePackageMode = false"
          >
            {{ t('stock.modeDirect', { unit: product.unit }) }}
          </button>
        </div>

        <div v-if="usePackageMode" class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('stock.packageCount') }}
            </label>
            <input
              v-model="pkgCount"
              type="text"
              inputmode="decimal"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="entry-package-count"
            />
          </div>
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{
                product.unit === 'kg'
                  ? t('stock.kgPerPackage')
                  : t('stock.unitsPerPackage')
              }}
            </label>
            <input
              v-model="unitsPerPkg"
              type="text"
              inputmode="decimal"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="entry-units-per-package"
            />
          </div>
        </div>

        <div v-else>
          <label class="block text-xs font-bold text-ink-secondary mb-1">
            {{ t('common.qty') }} ({{ product.unit }})
          </label>
          <input
            v-model="directQty"
            type="text"
            inputmode="decimal"
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="entry-direct-qty"
          />
        </div>

        <div v-if="canViewCost" class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('stock.costType') }}
            </label>
            <select
              v-model="costMode"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            >
              <option value="unit">{{ t('stock.costUnit', { unit: product.unit }) }}</option>
              <option value="total">{{ t('stock.costTotal') }}</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('common.value') }} ({{ currencySymbol }})
            </label>
            <input
              v-model="costInput"
              type="text"
              inputmode="decimal"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="entry-cost-input"
            />
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-ink-secondary mb-1">
            {{ t('stock.entryReasonLabel') }}
          </label>
          <input
            v-model="entryReason"
            type="text"
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
          />
        </div>

        <p
          v-if="entryPreview.boundsError"
          class="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
        >
          {{ entryPreview.boundsError }}
        </p>

        <div class="rounded-lg border border-border-hairline bg-surface-canvas p-3.5 text-xs space-y-1.5">
          <div class="flex justify-between">
            <span class="text-ink-secondary">{{ t('stock.previewConverted') }}</span>
            <span
              class="font-bold text-ink-primary font-numeric"
              data-testid="entry-preview-qty"
            >
              +{{ formatQtyMilli(entryPreview.incomingQtyMilli, product.unit) }}
            </span>
          </div>
          <template v-if="canViewCost">
            <div class="flex justify-between">
              <span class="text-ink-secondary">{{ t('stock.previewUnitCost') }}</span>
              <span class="font-bold text-ink-primary font-numeric">
                {{ formatMoney(entryPreview.unitCostCents) }}
              </span>
            </div>
            <div class="flex justify-between border-t border-border-hairline pt-1.5">
              <span class="text-ink-secondary">{{ t('stock.previewWac') }}</span>
              <span
                class="font-extrabold text-[var(--brand-accent-text)] font-numeric"
                data-testid="entry-preview-wac"
              >
                {{ formatMoney(entryPreview.newWeightedCostCents) }}
              </span>
            </div>
          </template>
          <div class="flex justify-between">
            <span class="text-ink-secondary">{{ t('stock.previewStock') }}</span>
            <span class="font-bold text-ink-primary font-numeric">
              {{ formatQtyMilli(entryPreview.resultingStockMilli, product.unit) }}
            </span>
          </div>
        </div>
      </div>

      <div
        class="flex justify-end gap-2 border-t border-border-hairline bg-surface-card px-5 py-3.5"
      >
        <button
          type="button"
          class="rounded-lg border border-border-strong bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle"
          @click="emit('close')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="submit"
          :disabled="busy || Boolean(entryPreview.boundsError) || entryPreview.incomingQtyMilli <= 0"
          class="rounded-lg bg-[var(--brand-accent)] px-5 py-2 text-sm font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
          data-testid="confirm-stock-entry-btn"
        >
          {{ t('stock.confirmEntry') }}
        </button>
      </div>
    </form>
  </div>
</template>
