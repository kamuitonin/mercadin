<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  calculateLineTaxCents,
  calculateLineTotalCents,
  formatQtyMilli,
  formatTaxRateBps,
  generateUuidV7,
  type Product,
  type ProductUnit,
  type SaleWithDetails,
  type UpdateSaleInput,
} from '@mercadin/core';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Info,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-vue-next';
import {
  centsToInputValue,
  milliToInputValue,
  parseBRLToCents,
  parseQtyToMilli,
} from '../lib/money';
import { isEnterKeyEvent } from '../lib/scanner';
import { useStoreSettings } from '../composables/useStoreSettings';
import CameraScannerModal from './CameraScannerModal.vue';

interface EditableSaleItem {
  key: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  unitPriceCents: number;
  taxRateBps: number;
  qtyMilli: number;
  qtyInput: string;
}

interface EditablePaymentLine {
  id: string;
  method: string;
  amountInput: string;
  receivedInput: string;
}

const props = defineProps<{
  sale: SaleWithDetails;
  products: Product[];
  onSave: (saleId: string, input: UpdateSaleInput) => Promise<void>;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { formatMoney, settings, getPaymentMethodMeta, language, t } = useStoreSettings();
const locale = computed(() => (language.value === 'en' ? 'en-US' : 'pt-BR'));
const productSearchInputRef = ref<HTMLInputElement | null>(null);

const MAX_CUSTOMER_NAME_LENGTH = 200;
const MAX_CUSTOMER_EMAIL_LENGTH = 200;
const MAX_CUSTOMER_PHONE_LENGTH = 50;
const MAX_NOTES_LENGTH = 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const productById = computed(() => {
  const map = new Map<string, Product>();
  for (const product of props.products) {
    map.set(product.id, product);
  }
  return map;
});

const items = ref<EditableSaleItem[]>(
  props.sale.items.map((item) => ({
    key: generateUuidV7(),
    productId: item.productId,
    productName: item.productName,
    unit: item.unit,
    unitPriceCents: item.unitPriceCents,
    taxRateBps: item.taxRateBps ?? 0,
    qtyMilli: item.qtyMilli,
    qtyInput: milliToInputValue(item.qtyMilli, 3),
  })),
);
const itemsDirty = ref(false);

const customerName = ref(props.sale.customerName ?? '');
const customerEmail = ref(props.sale.customerEmail ?? '');
const customerPhone = ref(props.sale.customerPhone ?? '');
const notes = ref(props.sale.notes ?? '');

const payments = ref<EditablePaymentLine[]>(
  props.sale.payments.length > 0
    ? props.sale.payments.map((payment) => ({
        id: generateUuidV7(),
        method: payment.method,
        amountInput: centsToInputValue(payment.amountCents),
        receivedInput: centsToInputValue(payment.receivedCents),
      }))
    : [
        {
          id: generateUuidV7(),
          method: settings.value.paymentMethods[0]?.id ?? 'cash',
          amountInput: centsToInputValue(props.sale.totalCents),
          receivedInput: centsToInputValue(props.sale.totalCents),
        },
      ],
);
const paymentsManuallyEdited = ref(false);

const productSearch = ref('');
const showCameraScanner = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);

const handleKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && !saving.value && !showCameraScanner.value) emit('close');
};

onMounted(() => {
  window.addEventListener('keydown', handleKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
});

const paymentMethodOptions = computed(() => {
  const base = [...settings.value.paymentMethods];
  const knownIds = new Set(base.map((m) => m.id));
  for (const p of payments.value) {
    if (!knownIds.has(p.method)) {
      const meta = getPaymentMethodMeta(p.method);
      base.push(meta);
      knownIds.add(p.method);
    }
  }
  return base;
});

const effectiveUnitPriceCents = (item: EditableSaleItem): number => {
  if (!itemsDirty.value) return item.unitPriceCents;
  return productById.value.get(item.productId)?.priceCents ?? item.unitPriceCents;
};

const effectiveTaxRateBps = (item: EditableSaleItem): number => {
  if (!itemsDirty.value) return item.taxRateBps ?? 0;
  const prod = productById.value.get(item.productId);
  if (!prod) return item.taxRateBps ?? 0;
  return prod.isTaxable ? (prod.taxRateBps ?? 0) : 0;
};

const computedTotals = computed(() => {
  let subtotal = 0;
  let tax = 0;
  for (const item of items.value) {
    if (item.qtyMilli <= 0) continue;
    const unitPrice = effectiveUnitPriceCents(item);
    const rateBps = effectiveTaxRateBps(item);
    const lineSub = calculateLineTotalCents(item.qtyMilli, unitPrice);
    const lineTax = calculateLineTaxCents(lineSub, rateBps > 0, rateBps);
    subtotal += lineSub;
    tax += lineTax;
  }
  return {
    computedSubtotalCents: subtotal,
    computedTaxCents: tax,
    computedTotalCents: subtotal + tax,
  };
});

const computedSubtotalCents = computed(() => computedTotals.value.computedSubtotalCents);
const computedTaxCents = computed(() => computedTotals.value.computedTaxCents);
const computedTotalCents = computed(() => computedTotals.value.computedTotalCents);

watch([computedTotalCents, itemsDirty, paymentsManuallyEdited], () => {
  if (!itemsDirty.value || paymentsManuallyEdited.value || payments.value.length !== 1) {
    return;
  }
  const formatted = centsToInputValue(computedTotalCents.value);
  if (
    payments.value[0].amountInput === formatted &&
    payments.value[0].receivedInput === formatted
  ) {
    return;
  }
  payments.value = [
    { ...payments.value[0], amountInput: formatted, receivedInput: formatted },
  ];
});

const matchingProducts = computed(() => {
  const q = productSearch.value.trim().toLowerCase();
  if (!q) return [];
  return props.products
    .filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.ean && p.ean.toLowerCase().includes(q)),
    )
    .slice(0, 8);
});

const parsedPayments = computed(() =>
  payments.value.map((line) => {
    const meta = getPaymentMethodMeta(line.method);
    const amountCents = parseBRLToCents(line.amountInput);
    const isCash = meta.isCashDrawer;
    const receivedCents = isCash
      ? (parseBRLToCents(line.receivedInput) ?? amountCents)
      : amountCents;
    return {
      ...line,
      meta,
      isCash,
      amountCents,
      receivedCents,
    };
  }),
);

const allocatedCents = computed(() =>
  parsedPayments.value.reduce((sum, p) => sum + (p.amountCents ?? 0), 0),
);
const totalMismatch = computed(() => allocatedCents.value !== computedTotalCents.value);

const markItemsDirty = () => {
  itemsDirty.value = true;
  error.value = null;
};

const handleAddProduct = (product: Product) => {
  markItemsDirty();
  const idx = items.value.findIndex((i) => i.productId === product.id);
  if (idx >= 0) {
    const next = [...items.value];
    const nextQty = next[idx].qtyMilli + 1000;
    next[idx] = {
      ...next[idx],
      unitPriceCents: product.priceCents,
      taxRateBps: product.isTaxable ? (product.taxRateBps ?? 0) : 0,
      qtyMilli: nextQty,
      qtyInput: milliToInputValue(nextQty, 3),
    };
    items.value = next;
  } else {
    items.value = [
      ...items.value,
      {
        key: generateUuidV7(),
        productId: product.id,
        productName: product.name,
        unit: product.unit,
        unitPriceCents: product.priceCents,
        taxRateBps: product.isTaxable ? (product.taxRateBps ?? 0) : 0,
        qtyMilli: 1000,
        qtyInput: '1',
      },
    ];
  }
  productSearch.value = '';
};

const handleAdjustUnitQty = (key: string, deltaMilli: number) => {
  markItemsDirty();
  items.value = items.value.map((item) => {
    if (item.key !== key) return item;
    const nextQty = Math.max(1000, item.qtyMilli + deltaMilli);
    return {
      ...item,
      qtyMilli: nextQty,
      qtyInput: milliToInputValue(nextQty, 3),
    };
  });
};

const handleKgInputChange = (key: string, raw: string) => {
  markItemsDirty();
  const parsed = parseQtyToMilli(raw, false);
  items.value = items.value.map((item) =>
    item.key === key ? { ...item, qtyInput: raw, qtyMilli: parsed ?? 0 } : item,
  );
};

const handleRemoveItem = (key: string) => {
  markItemsDirty();
  items.value = items.value.filter((item) => item.key !== key);
};

const handleUpdatePayment = (id: string, patch: Partial<EditablePaymentLine>) => {
  error.value = null;
  if (patch.amountInput !== undefined || patch.receivedInput !== undefined) {
    paymentsManuallyEdited.value = true;
  }
  payments.value = payments.value.map((line) => {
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

const handleAddPayment = () => {
  error.value = null;
  paymentsManuallyEdited.value = true;
  const rem = Math.max(0, computedTotalCents.value - allocatedCents.value);
  const formatted = centsToInputValue(rem);
  const fallbackMethod =
    settings.value.paymentMethods.find((m) => m.enabled)?.id ??
    settings.value.paymentMethods[0]?.id ??
    'cash';
  payments.value = [
    ...payments.value,
    {
      id: generateUuidV7(),
      method: fallbackMethod,
      amountInput: formatted,
      receivedInput: formatted,
    },
  ];
};

const handleRemovePayment = (id: string) => {
  if (payments.value.length <= 1) return;
  error.value = null;
  paymentsManuallyEdited.value = true;
  payments.value = payments.value.filter((p) => p.id !== id);
};

const handleAutoMatchTotal = () => {
  error.value = null;
  if (payments.value.length === 0) return;
  const otherSum = parsedPayments.value
    .slice(0, -1)
    .reduce((sum, line) => sum + (line.amountCents ?? 0), 0);
  const lastIndex = payments.value.length - 1;
  const target = Math.max(0, computedTotalCents.value - otherSum);
  const formatted = centsToInputValue(target);
  payments.value = payments.value.map((line, idx) =>
    idx === lastIndex
      ? { ...line, amountInput: formatted, receivedInput: formatted }
      : line,
  );
  if (payments.value.length === 1) {
    paymentsManuallyEdited.value = false;
  }
};

const submitProductSearch = (rawInput?: string): boolean => {
  const query = (rawInput ?? productSearch.value).trim().toLowerCase();
  if (!query) return false;
  const exact = props.products.find((p) => p.ean && p.ean.toLowerCase() === query);
  if (exact) {
    handleAddProduct(exact);
    return true;
  }
  const matches = props.products.filter(
    (p) =>
      p.name.toLowerCase().includes(query) ||
      (p.sku && p.sku.toLowerCase().includes(query)) ||
      (p.ean && p.ean.toLowerCase().includes(query)),
  );
  if (matches.length === 1) {
    handleAddProduct(matches[0]);
    return true;
  }
  return false;
};

const handleSearchInput = (e: Event) => {
  const raw = (e.target as HTMLInputElement).value;
  if (raw.includes('\r') || raw.includes('\n')) {
    const cleaned = raw.replace(/[\r\n]+/g, '');
    productSearch.value = cleaned;
    submitProductSearch(cleaned);
    return;
  }
  productSearch.value = raw;
};

const handleSearchKeyDown = (e: KeyboardEvent) => {
  if (isEnterKeyEvent(e)) {
    e.preventDefault();
    submitProductSearch((e.currentTarget as HTMLInputElement).value);
  }
};

const handleCameraScan = (code: string) => {
  const matched = submitProductSearch(code);
  if (!matched) {
    productSearch.value = code.trim();
  }
  showCameraScanner.value = false;
};

const handleSubmit = async () => {
  if (document.activeElement === productSearchInputRef.value) {
    submitProductSearch(productSearchInputRef.value?.value);
    return;
  }
  if (items.value.length === 0) {
    error.value = t('editSale.emptyItemsError');
    return;
  }

  for (const item of items.value) {
    if (!Number.isInteger(item.qtyMilli) || item.qtyMilli <= 0) {
      error.value = t('editSale.invalidQtyError');
      return;
    }
  }

  const validatedPayments: Array<{
    method: string;
    amountCents: number;
    receivedCents: number;
  }> = [];

  for (const line of parsedPayments.value) {
    if (line.amountCents === null || line.amountCents <= 0) {
      error.value = t('editSale.totalMismatch', {
        allocated: formatMoney(allocatedCents.value),
        total: formatMoney(computedTotalCents.value),
      });
      return;
    }
    const receivedCents = line.isCash
      ? (line.receivedCents ?? line.amountCents)
      : line.amountCents;
    if (line.isCash && receivedCents < line.amountCents) {
      error.value = t('pay.receivedLessError');
      return;
    }
    validatedPayments.push({
      method: line.method,
      amountCents: line.amountCents,
      receivedCents,
    });
  }

  const sumPayments = validatedPayments.reduce((sum, p) => sum + p.amountCents, 0);
  if (sumPayments !== computedTotalCents.value) {
    error.value = t('editSale.totalMismatch', {
      allocated: formatMoney(sumPayments),
      total: formatMoney(computedTotalCents.value),
    });
    return;
  }

  const normalizedName = normalizeOptional(customerName.value);
  const normalizedEmail = normalizeOptional(customerEmail.value);
  const normalizedPhone = normalizeOptional(customerPhone.value);
  const normalizedNotes = normalizeOptional(notes.value);

  if (normalizedName && normalizedName.length > MAX_CUSTOMER_NAME_LENGTH) {
    error.value =
      language.value === 'en'
        ? `Customer name must be at most ${MAX_CUSTOMER_NAME_LENGTH} characters.`
        : `Nome do cliente deve ter no máximo ${MAX_CUSTOMER_NAME_LENGTH} caracteres.`;
    return;
  }
  if (
    normalizedEmail &&
    (normalizedEmail.length > MAX_CUSTOMER_EMAIL_LENGTH || !EMAIL_PATTERN.test(normalizedEmail))
  ) {
    error.value =
      language.value === 'en'
        ? 'Enter a valid customer email address.'
        : 'Informe um e-mail de cliente válido.';
    return;
  }
  if (normalizedPhone && normalizedPhone.length > MAX_CUSTOMER_PHONE_LENGTH) {
    error.value =
      language.value === 'en'
        ? `Customer phone must be at most ${MAX_CUSTOMER_PHONE_LENGTH} characters.`
        : `Telefone do cliente deve ter no máximo ${MAX_CUSTOMER_PHONE_LENGTH} caracteres.`;
    return;
  }
  if (normalizedNotes && normalizedNotes.length > MAX_NOTES_LENGTH) {
    error.value =
      language.value === 'en'
        ? `Notes must be at most ${MAX_NOTES_LENGTH} characters.`
        : `Observações devem ter no máximo ${MAX_NOTES_LENGTH} caracteres.`;
    return;
  }

  const input: UpdateSaleInput = {
    customerName: normalizedName,
    customerEmail: normalizedEmail,
    customerPhone: normalizedPhone,
    notes: normalizedNotes,
    payments: validatedPayments,
  };

  if (itemsDirty.value) {
    input.items = items.value.map((item) => ({
      productId: item.productId,
      qtyMilli: item.qtyMilli,
    }));
  }

  saving.value = true;
  error.value = null;
  try {
    await props.onSave(props.sale.id, input);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Error';
    saving.value = false;
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="t('editSale.title')"
    data-testid="edit-sale-modal"
  >
    <form
      class="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl"
      @submit.prevent="handleSubmit"
    >
      <!-- Header -->
      <div class="flex shrink-0 items-center justify-between border-b border-border-hairline px-5 py-4">
        <div>
          <h2 class="text-base font-bold text-ink-primary">{{ t('editSale.title') }}</h2>
          <p class="mt-0.5 font-numeric text-xs text-ink-muted">
            #{{ sale.id.slice(-6) }} · {{ formatMoney(computedTotalCents) }}
          </p>
        </div>
        <button
          type="button"
          :disabled="saving"
          class="rounded-lg p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 space-y-5 overflow-y-auto bg-surface-canvas/50 p-5">
        <!-- ADR 003 Stock Ledger Notice -->
        <div class="flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
          <Info class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{{ t('editSale.stockLedgerNote') }}</span>
        </div>

        <!-- Items Section -->
        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              {{ t('editSale.itemsSection') }} ({{ items.length }})
            </h3>
            <span class="font-numeric text-sm font-bold text-ink-primary">
              {{ formatMoney(computedTotalCents) }}
            </span>
          </div>

          <!-- Search / Add Product -->
          <div class="relative">
            <div class="flex gap-2">
              <div class="relative flex-1">
                <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  ref="productSearchInputRef"
                  type="text"
                  :value="productSearch"
                  enterkeyhint="search"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  spellcheck="false"
                  :placeholder="t('editSale.addProductPlaceholder')"
                  class="w-full rounded-lg border border-border-hairline bg-surface-card py-2 pl-9 pr-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
                  data-testid="edit-sale-product-search"
                  @input="handleSearchInput"
                  @keydown="handleSearchKeyDown"
                />
              </div>
              <button
                type="button"
                :aria-label="t('scanner.openCamera')"
                :title="t('scanner.openCamera')"
                class="inline-flex shrink-0 items-center justify-center rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-ink-secondary transition hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent-text)]"
                data-testid="edit-sale-camera-scan-btn"
                @click="showCameraScanner = true"
              >
                <Camera class="h-4 w-4" />
              </button>
            </div>
            <div
              v-if="matchingProducts.length > 0"
              class="absolute left-0 right-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border-hairline bg-surface-card shadow-lg"
            >
              <button
                v-for="product in matchingProducts"
                :key="product.id"
                type="button"
                class="flex w-full items-center justify-between gap-2 border-b border-border-hairline px-3 py-2 text-left text-sm last:border-b-0 hover:bg-surface-canvas"
                @click="handleAddProduct(product)"
              >
                <span class="truncate font-medium text-ink-primary">
                  {{ product.name }}
                </span>
                <span class="shrink-0 font-numeric text-xs font-semibold text-ink-secondary">
                  {{ formatMoney(product.priceCents) }}/{{ product.unit }}
                </span>
              </button>
            </div>
          </div>

          <!-- Item Rows -->
          <div class="divide-y divide-border-hairline rounded-lg border border-border-hairline bg-surface-card">
            <p
              v-if="items.length === 0"
              class="p-4 text-center text-xs text-ink-muted"
            >
              {{ t('editSale.emptyItemsError') }}
            </p>
            <div
              v-for="item in items"
              :key="item.key"
              class="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
            >
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-semibold text-ink-primary">
                  {{ item.productName }}
                </p>
                <p class="font-numeric text-[11px] text-ink-muted">
                  {{ formatMoney(effectiveUnitPriceCents(item)) }} / {{ item.unit }}
                  <span
                    v-if="
                      calculateLineTaxCents(
                        item.qtyMilli > 0
                          ? calculateLineTotalCents(item.qtyMilli, effectiveUnitPriceCents(item))
                          : 0,
                        effectiveTaxRateBps(item) > 0,
                        effectiveTaxRateBps(item),
                      ) > 0
                    "
                    class="ml-1.5 font-semibold text-[var(--status-warning-fg)]"
                  >
                    +{{
                      formatMoney(
                        calculateLineTaxCents(
                          item.qtyMilli > 0
                            ? calculateLineTotalCents(item.qtyMilli, effectiveUnitPriceCents(item))
                            : 0,
                          effectiveTaxRateBps(item) > 0,
                          effectiveTaxRateBps(item),
                        ),
                      )
                    }}
                    ({{ formatTaxRateBps(effectiveTaxRateBps(item), locale) }})
                  </span>
                </p>
              </div>

              <div class="flex items-center gap-2">
                <div v-if="item.unit === 'kg'" class="flex items-center gap-1">
                  <input
                    type="text"
                    inputmode="decimal"
                    :value="item.qtyInput"
                    class="w-20 rounded-md border border-border-hairline bg-surface-canvas px-2 py-1 text-right font-numeric text-xs font-semibold text-ink-primary focus:border-[var(--brand-accent)] focus:bg-surface-card focus:outline-none"
                    :aria-label="item.productName"
                    @input="handleKgInputChange(item.key, ($event.target as HTMLInputElement).value)"
                  />
                  <span class="font-mono text-[11px] text-ink-muted">kg</span>
                </div>
                <div
                  v-else
                  class="inline-flex items-center rounded-md border border-border-hairline bg-surface-canvas"
                >
                  <button
                    type="button"
                    class="flex h-7 w-7 items-center justify-center rounded-l-md text-ink-secondary hover:bg-surface-subtle"
                    aria-label="-"
                    @click="handleAdjustUnitQty(item.key, -1000)"
                  >
                    <Minus class="h-3.5 w-3.5" />
                  </button>
                  <span class="min-w-[38px] text-center font-numeric text-xs font-semibold text-ink-primary">
                    {{ formatQtyMilli(item.qtyMilli, 'un') }}
                  </span>
                  <button
                    type="button"
                    class="flex h-7 w-7 items-center justify-center rounded-r-md text-ink-secondary hover:bg-surface-subtle"
                    aria-label="+"
                    @click="handleAdjustUnitQty(item.key, 1000)"
                  >
                    <Plus class="h-3.5 w-3.5" />
                  </button>
                </div>

                <span class="min-w-[74px] text-right font-numeric text-xs font-bold text-ink-primary">
                  {{
                    formatMoney(
                      item.qtyMilli > 0
                        ? calculateLineTotalCents(item.qtyMilli, effectiveUnitPriceCents(item))
                        : 0,
                    )
                  }}
                </span>

                <button
                  type="button"
                  class="rounded-md p-1.5 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
                  :aria-label="t('common.remove')"
                  @click="handleRemoveItem(item.key)"
                >
                  <Trash2 class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div
              v-if="items.length > 0 && computedTaxCents > 0"
              class="flex flex-wrap items-center justify-between gap-2 bg-surface-canvas/60 px-3.5 py-2 font-numeric text-xs text-ink-secondary"
            >
              <span>{{ t('pos.subtotal') }}: {{ formatMoney(computedSubtotalCents) }}</span>
              <span class="font-semibold text-[var(--status-warning-fg)]">
                {{ t('pos.taxes') }}: +{{ formatMoney(computedTaxCents) }}
              </span>
              <span class="font-bold text-ink-primary">
                {{ t('pos.total') }}: {{ formatMoney(computedTotalCents) }}
              </span>
            </div>
          </div>
        </section>

        <!-- Customer & Notes -->
        <section class="space-y-3">
          <h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
            {{ t('editSale.customerSection') }}
          </h3>
          <div class="space-y-3 rounded-lg border border-border-hairline bg-surface-card p-3.5">
            <div>
              <label class="mb-1 block text-xs font-semibold text-ink-secondary">
                {{ t('savedModal.customerName') }}
              </label>
              <input
                v-model="customerName"
                type="text"
                :maxlength="MAX_CUSTOMER_NAME_LENGTH"
                :placeholder="t('savedModal.customerNamePlaceholder')"
                class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-1.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
              />
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-secondary">
                  {{ t('savedModal.customerEmail') }}
                </label>
                <input
                  v-model="customerEmail"
                  type="email"
                  :maxlength="MAX_CUSTOMER_EMAIL_LENGTH"
                  :placeholder="t('savedModal.customerEmailPlaceholder')"
                  class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-1.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-secondary">
                  {{ t('savedModal.customerPhone') }}
                </label>
                <input
                  v-model="customerPhone"
                  type="tel"
                  :maxlength="MAX_CUSTOMER_PHONE_LENGTH"
                  :placeholder="t('savedModal.customerPhonePlaceholder')"
                  class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-1.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
                />
              </div>
            </div>

            <div>
              <label class="mb-1 block text-xs font-semibold text-ink-secondary">
                {{ t('savedModal.notes') }}
              </label>
              <textarea
                v-model="notes"
                rows="2"
                :maxlength="MAX_NOTES_LENGTH"
                :placeholder="t('savedModal.notesPlaceholder')"
                class="w-full resize-none rounded-lg border border-border-hairline bg-surface-card px-3 py-1.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
              />
            </div>
          </div>
        </section>

        <!-- Payments Section -->
        <section class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              {{ t('editSale.paymentsSection') }}
            </h3>
            <div class="flex items-center gap-2">
              <button
                v-if="totalMismatch"
                type="button"
                class="rounded-md border border-[var(--brand-accent-border)] bg-[var(--brand-accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-accent-text)] hover:opacity-90"
                data-testid="edit-sale-auto-match-btn"
                @click="handleAutoMatchTotal"
              >
                {{ t('editSale.autoMatchTotal') }}
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1 text-xs font-semibold text-ink-secondary hover:bg-surface-canvas"
                @click="handleAddPayment"
              >
                <Plus class="h-3.5 w-3.5" />
                {{ t('editSale.addPayment') }}
              </button>
            </div>
          </div>

          <div class="space-y-2.5">
            <div
              v-for="(line, idx) in parsedPayments"
              :key="line.id"
              class="grid grid-cols-1 gap-2.5 rounded-lg border border-border-hairline bg-surface-card p-3 sm:grid-cols-12 sm:items-end"
            >
              <div :class="line.isCash ? 'sm:col-span-4' : 'sm:col-span-7'">
                <label class="mb-1 block text-[11px] font-semibold text-ink-secondary">
                  {{ t('editSale.method') }}
                </label>
                <select
                  :value="line.method"
                  class="w-full rounded-lg border border-border-hairline bg-surface-card px-2.5 py-1.5 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  @change="
                    handleUpdatePayment(line.id, {
                      method: ($event.target as HTMLSelectElement).value,
                      receivedInput: line.amountInput,
                    })
                  "
                >
                  <option
                    v-for="method in paymentMethodOptions"
                    :key="method.id"
                    :value="method.id"
                  >
                    {{ method.label }}
                  </option>
                </select>
              </div>

              <div :class="line.isCash ? 'sm:col-span-3' : 'sm:col-span-4'">
                <label class="mb-1 block text-[11px] font-semibold text-ink-secondary">
                  {{ t('editSale.amount') }}
                </label>
                <input
                  type="text"
                  inputmode="decimal"
                  :value="line.amountInput"
                  class="w-full rounded-lg border border-border-hairline bg-surface-card px-2.5 py-1.5 font-numeric text-sm font-semibold text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  :data-testid="`edit-sale-payment-amount-${idx}`"
                  @input="
                    handleUpdatePayment(line.id, {
                      amountInput: ($event.target as HTMLInputElement).value,
                    })
                  "
                />
              </div>

              <div v-if="line.isCash" class="sm:col-span-4">
                <label class="mb-1 block text-[11px] font-semibold text-ink-secondary">
                  {{ t('editSale.received') }}
                </label>
                <input
                  type="text"
                  inputmode="decimal"
                  :value="line.receivedInput"
                  class="w-full rounded-lg border border-border-hairline bg-surface-card px-2.5 py-1.5 font-numeric text-sm font-semibold text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                  @input="
                    handleUpdatePayment(line.id, {
                      receivedInput: ($event.target as HTMLInputElement).value,
                    })
                  "
                />
              </div>

              <div class="flex justify-end sm:col-span-1">
                <button
                  v-if="payments.length > 1"
                  type="button"
                  class="rounded-md p-1.5 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
                  :title="t('editSale.removePayment')"
                  :aria-label="t('editSale.removePayment')"
                  @click="handleRemovePayment(line.id)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div
            v-if="totalMismatch"
            class="flex items-center justify-between gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]"
          >
            <div class="flex items-center gap-2">
              <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
              <span>
                {{
                  t('editSale.totalMismatch', {
                    allocated: formatMoney(allocatedCents),
                    total: formatMoney(computedTotalCents),
                  })
                }}
              </span>
            </div>
            <button
              type="button"
              class="shrink-0 font-semibold text-[var(--brand-accent-text)] hover:underline"
              @click="handleAutoMatchTotal"
            >
              {{ t('editSale.autoMatchTotal') }}
            </button>
          </div>
        </section>

        <div
          v-if="error"
          class="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
        >
          {{ error }}
        </div>
      </div>

      <!-- Footer -->
      <div class="flex shrink-0 items-center justify-end gap-2.5 border-t border-border-hairline bg-surface-card px-5 py-3.5">
        <button
          type="button"
          :disabled="saving"
          class="rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-canvas"
          @click="emit('close')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="submit"
          :disabled="saving || totalMismatch || items.length === 0"
          class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-4 py-2 text-sm font-semibold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="edit-sale-save-btn"
        >
          <CheckCircle2 class="h-4 w-4" />
          {{ saving ? t('editSale.saving') : t('editSale.saveChanges') }}
        </button>
      </div>
    </form>

    <CameraScannerModal
      v-if="showCameraScanner"
      :continuous="false"
      @scan="handleCameraScan"
      @close="showCameraScanner = false"
    />
  </div>
</template>
