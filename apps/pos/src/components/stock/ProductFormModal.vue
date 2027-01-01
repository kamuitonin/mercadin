<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  calculateLineTaxCents,
  type Product,
  type ProductUnit,
} from '@mercadin/core';
import { Camera, ImagePlus, Package, X } from 'lucide-vue-next';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { resizeImageFileToDataUrl } from '../../lib/image';
import {
  bpsToTaxInputValue,
  centsToInputValue,
  milliToInputValue,
  parseBRLToCents,
  parseQtyToMilli,
  parseTaxPercentToBps,
} from '../../lib/money';

export interface ProductFormPayload {
  name: string;
  unit: ProductUnit;
  priceCents: number;
  costCents: number;
  sku: string | null;
  ean: string | null;
  minStockMilli: number;
  isFavorite: boolean;
  imageUrl: string | null;
  isTaxable: boolean;
  taxRateBps: number;
}

const props = defineProps<{
  editing: Product | null;
  canViewCost: boolean;
  busy: boolean;
  scannedEan?: string | null;
}>();

const emit = defineEmits<{
  close: [];
  save: [payload: ProductFormPayload];
  'open-ean-camera': [];
  'scanned-ean-consumed': [];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const { formatMoney, currencySymbol, t } = useStoreSettings();

const pName = ref('');
const pUnit = ref<ProductUnit>('un');
const pPrice = ref('');
const pCost = ref('');
const pSku = ref('');
const pEan = ref('');
const pMinStock = ref('5');
const pFav = ref(true);
const pImageUrl = ref<string | null>(null);
const pIsTaxable = ref(false);
const pTaxRate = ref('');

watch(
  () => props.editing,
  (product) => {
    if (product) {
      pName.value = product.name;
      pUnit.value = product.unit;
      pPrice.value = centsToInputValue(product.priceCents);
      pCost.value = centsToInputValue(product.costCents);
      pSku.value = product.sku ?? '';
      pEan.value = product.ean ?? '';
      pMinStock.value = milliToInputValue(product.minStockMilli);
      pFav.value = product.isFavorite;
      pImageUrl.value = product.imageUrl ?? null;
      pIsTaxable.value = Boolean(product.isTaxable);
      pTaxRate.value = product.taxRateBps > 0 ? bpsToTaxInputValue(product.taxRateBps) : '';
    } else {
      pName.value = '';
      pUnit.value = 'un';
      pPrice.value = '';
      pCost.value = '';
      pSku.value = '';
      pEan.value = '';
      pMinStock.value = '5';
      pFav.value = true;
      pImageUrl.value = null;
      pIsTaxable.value = false;
      pTaxRate.value = '';
    }
  },
  { immediate: true },
);

watch(
  () => props.scannedEan,
  (code) => {
    if (code) {
      pEan.value = code.trim();
      emit('scanned-ean-consumed');
    }
  },
);

const previewFinalCents = computed(() => {
  if (!pIsTaxable.value) return null;
  const priceCents = parseBRLToCents(pPrice.value);
  const taxBps = parseTaxPercentToBps(pTaxRate.value);
  if (priceCents === null || taxBps === null || taxBps <= 0) return null;
  return priceCents + calculateLineTaxCents(priceCents, true, taxBps);
});

const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const handleImageUpload = async (e: Event) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    emit('notify', 'Imagem muito grande (máximo 10 MB).', 'error');
    input.value = '';
    return;
  }
  try {
    const compact = await resizeImageFileToDataUrl(file, {
      maxDimension: 256,
      quality: 0.78,
      maxBytes: MAX_PRODUCT_IMAGE_BYTES,
    });
    pImageUrl.value = compact;
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  }
  input.value = '';
};

const handleSubmit = () => {
  const priceCents = parseBRLToCents(pPrice.value);
  const costCents = parseBRLToCents(pCost.value) ?? 0;
  const minStockMilli = parseQtyToMilli(pMinStock.value) ?? 0;
  if (!pName.value.trim() || priceCents === null) return;

  let taxRateBps = 0;
  if (pIsTaxable.value) {
    const parsedTax = parseTaxPercentToBps(pTaxRate.value);
    if (parsedTax === null || parsedTax <= 0) {
      emit('notify', t('stock.taxRateInvalidError'), 'warning');
      return;
    }
    taxRateBps = parsedTax;
  }

  emit('save', {
    name: pName.value.trim(),
    unit: pUnit.value,
    priceCents,
    costCents,
    sku: pSku.value.trim() || null,
    ean: pEan.value.trim() || null,
    minStockMilli,
    isFavorite: pFav.value,
    imageUrl: pImageUrl.value,
    isTaxable: pIsTaxable.value,
    taxRateBps,
  });
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-[#161614]/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
  >
    <form
      class="w-full max-w-lg rounded-lg bg-surface-card shadow-xl overflow-hidden border border-border-hairline"
      @submit.prevent="handleSubmit"
    >
      <div class="flex items-center justify-between border-b border-border-hairline px-5 py-4">
        <h3 class="text-lg font-bold text-ink-primary">
          {{ editing ? t('stock.editProduct') : t('stock.newProduct') }}
        </h3>
        <button
          type="button"
          class="rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="space-y-4 p-5 max-h-[75vh] overflow-y-auto">
        <div
          class="flex items-center gap-4 rounded-lg border border-border-hairline bg-surface-canvas p-3"
        >
          <img
            v-if="pImageUrl"
            :src="pImageUrl"
            alt=""
            class="h-16 w-16 rounded-md object-cover border border-border-hairline bg-surface-card shrink-0"
          />
          <div
            v-else
            class="flex h-16 w-16 items-center justify-center rounded-md bg-surface-subtle text-ink-muted shrink-0"
          >
            <Package class="h-7 w-7" />
          </div>
          <div class="space-y-1.5">
            <p class="text-xs font-bold text-ink-secondary">{{ t('stock.productPhoto') }}</p>
            <div class="flex gap-2">
              <label
                class="cursor-pointer inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:bg-surface-subtle"
              >
                <ImagePlus class="h-3.5 w-3.5" />
                {{ t('stock.chooseImage') }}
                <input
                  type="file"
                  accept="image/*"
                  class="hidden"
                  data-testid="product-form-image-input"
                  @change="handleImageUpload"
                />
              </label>
              <button
                v-if="pImageUrl"
                type="button"
                class="rounded-md border border-[var(--status-danger-border)] bg-surface-card px-2.5 py-1.5 text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
                @click="pImageUrl = null"
              >
                {{ t('common.remove') }}
              </button>
            </div>
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-ink-secondary mb-1">
            {{ t('stock.nameLabel') }}
          </label>
          <input
            v-model="pName"
            type="text"
            required
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            data-testid="product-form-name"
          />
        </div>

        <div class="grid gap-3" :class="canViewCost ? 'grid-cols-3' : 'grid-cols-2'">
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('common.unit') }}
            </label>
            <select
              v-model="pUnit"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            >
              <option value="un">{{ t('stock.unitUn') }}</option>
              <option value="kg">{{ t('stock.unitKg') }}</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('common.price') }} ({{ currencySymbol }})
            </label>
            <input
              v-model="pPrice"
              type="text"
              required
              inputmode="decimal"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="product-form-price"
            />
          </div>
          <div v-if="canViewCost">
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('common.cost') }} ({{ currencySymbol }})
            </label>
            <input
              v-model="pCost"
              type="text"
              inputmode="decimal"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="product-form-cost"
            />
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('stock.skuLabel') }}
            </label>
            <input
              v-model="pSku"
              type="text"
              :placeholder="t('stock.skuPlaceholder')"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary font-numeric placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="product-form-sku"
            />
          </div>
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('stock.eanLabel') }}
            </label>
            <div class="flex gap-2">
              <input
                v-model="pEan"
                type="text"
                class="w-full min-w-0 flex-1 rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="product-form-ean"
              />
              <button
                type="button"
                :aria-label="t('scanner.openCamera')"
                :title="t('scanner.openCamera')"
                class="inline-flex items-center justify-center rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-ink-secondary hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent-text)] shrink-0 transition"
                data-testid="product-form-ean-camera-btn"
                @click="emit('open-ean-camera')"
              >
                <Camera class="h-4 w-4" />
              </button>
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-ink-secondary mb-1">
              {{ t('stock.minStockLabel', { unit: pUnit }) }}
            </label>
            <input
              v-model="pMinStock"
              type="text"
              inputmode="decimal"
              class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
            />
          </div>
        </div>

        <div class="rounded-lg border border-border-hairline bg-surface-canvas p-3 space-y-2.5">
          <label
            class="inline-flex items-center gap-2 text-sm font-semibold text-ink-secondary cursor-pointer"
          >
            <input
              v-model="pIsTaxable"
              type="checkbox"
              class="h-4 w-4 rounded border-border-strong text-[var(--brand-accent)] focus:ring-[var(--brand-accent)]"
              data-testid="product-form-taxable"
            />
            {{ t('stock.taxableLabel') }}
          </label>

          <div
            v-if="pIsTaxable"
            class="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3"
          >
            <div class="sm:w-44">
              <label class="block text-xs font-bold text-ink-secondary mb-1">
                {{ t('stock.taxRateLabel') }}
              </label>
              <div class="relative">
                <input
                  v-model="pTaxRate"
                  type="text"
                  required
                  inputmode="decimal"
                  :placeholder="t('stock.taxRatePlaceholder')"
                  class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2 pr-8 text-sm text-ink-primary font-numeric focus:border-[var(--brand-accent)] focus:outline-none"
                  data-testid="product-form-tax-rate"
                />
                <span
                  class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-muted"
                >
                  %
                </span>
              </div>
            </div>
            <div
              v-if="previewFinalCents !== null"
              class="pb-2 text-xs font-semibold text-ink-secondary font-numeric"
              data-testid="product-form-tax-preview"
            >
              {{ t('stock.taxFinalPricePreview', { price: formatMoney(previewFinalCents) }) }}
            </div>
          </div>
        </div>

        <label
          class="inline-flex items-center gap-2 text-sm font-semibold text-ink-secondary cursor-pointer"
        >
          <input
            v-model="pFav"
            type="checkbox"
            class="h-4 w-4 rounded border-border-strong text-[var(--brand-accent)] focus:ring-[var(--brand-accent)]"
          />
          {{ t('stock.favoriteLabel') }}
        </label>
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
          :disabled="busy"
          class="rounded-lg bg-[var(--brand-accent)] px-5 py-2 text-sm font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
          data-testid="product-form-save"
        >
          {{ t('stock.saveProduct') }}
        </button>
      </div>
    </form>
  </div>
</template>
