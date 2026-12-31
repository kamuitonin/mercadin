<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  calculateLineTotalCents,
  formatQtyMilli,
  type Product,
} from '@mercadin/core';
import { Delete, Scale, X } from 'lucide-vue-next';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  product: Product;
  initialQtyMilli?: number;
}>();

const emit = defineEmits<{
  confirm: [qtyMilli: number];
  close: [];
}>();

const { formatMoney, t } = useStoreSettings();

const mode = ref<'g' | 'kg'>('g');
const input = ref<string>(
  props.initialQtyMilli && props.initialQtyMilli > 0 ? String(props.initialQtyMilli) : '',
);

const handleKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') emit('close');
};

onMounted(() => {
  window.addEventListener('keydown', handleKey);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
});

const qtyMilli = computed(() => {
  if (!input.value) return 0;
  const normalized = input.value.replace(',', '.');
  const val = Number(normalized);
  if (!Number.isFinite(val) || val <= 0) return 0;
  return mode.value === 'g' ? Math.round(val) : Math.round(val * 1000);
});

const previewTotal = computed(() =>
  calculateLineTotalCents(qtyMilli.value, props.product.priceCents),
);

const keys = computed(() => [
  '7',
  '8',
  '9',
  '4',
  '5',
  '6',
  '1',
  '2',
  '3',
  mode.value === 'kg' ? ',' : '00',
  '0',
]);

const appendKey = (key: string) => {
  if (key === ',' && (mode.value === 'g' || input.value.includes(','))) return;
  if (input.value.length >= 7) return;
  input.value += key;
};

const handleModeSwitch = (nextMode: 'g' | 'kg') => {
  if (nextMode === mode.value) return;
  const currentMilli = qtyMilli.value;
  mode.value = nextMode;
  if (currentMilli <= 0) {
    input.value = '';
    return;
  }
  if (nextMode === 'g') {
    input.value = String(currentMilli);
  } else {
    input.value = (currentMilli / 1000).toFixed(3).replace(/\.?0+$/, '').replace('.', ',');
  }
};

const handlePreset = (grams: number) => {
  if (mode.value === 'g') {
    input.value = String(grams);
  } else {
    input.value = (grams / 1000).toFixed(3).replace(/\.?0+$/, '').replace('.', ',');
  }
};

const handleBackspace = () => {
  input.value = input.value.slice(0, -1);
};
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="product.name"
    data-testid="weight-keypad-modal"
  >
    <div class="w-full max-w-md overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl">
      <div class="flex items-center justify-between border-b border-border-hairline bg-surface-card px-5 py-4">
        <div class="flex items-center gap-2.5">
          <div class="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-subtle text-ink-secondary">
            <Scale class="h-5 w-5" />
          </div>
          <div>
            <h2 class="text-lg font-bold text-ink-primary">{{ product.name }}</h2>
            <p class="font-numeric text-sm text-ink-muted">
              {{ formatMoney(product.priceCents) }} / kg
            </p>
          </div>
        </div>
        <button
          type="button"
          class="rounded-lg p-2 text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
          :aria-label="t('common.close')"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="space-y-4 p-5">
        <!-- Unit mode toggle -->
        <div class="grid grid-cols-2 gap-2 rounded-lg bg-surface-subtle p-1">
          <button
            type="button"
            class="rounded-lg py-2 text-sm font-semibold transition"
            :class="mode === 'g' ? 'bg-surface-card text-ink-primary' : 'text-ink-secondary'"
            data-testid="weight-mode-g"
            @click="handleModeSwitch('g')"
          >
            {{ t('weight.grams') }}
          </button>
          <button
            type="button"
            class="rounded-lg py-2 text-sm font-semibold transition"
            :class="mode === 'kg' ? 'bg-surface-card text-ink-primary' : 'text-ink-secondary'"
            data-testid="weight-mode-kg"
            @click="handleModeSwitch('kg')"
          >
            {{ t('weight.kilograms') }}
          </button>
        </div>

        <!-- Display -->
        <div class="rounded-lg border border-border-hairline bg-surface-canvas px-4 py-3">
          <div class="flex items-baseline justify-between gap-3">
            <div
              class="font-numeric text-3xl font-bold tracking-tight text-ink-primary"
              data-testid="weight-display"
            >
              {{ input || '0' }}
              <span class="text-lg font-medium text-ink-muted">{{ mode }}</span>
            </div>
            <div class="text-right">
              <div class="text-xs font-medium uppercase tracking-wide text-ink-muted">
                {{ t('weight.subtotal') }}
              </div>
              <div
                class="font-numeric text-2xl font-bold text-[var(--brand-accent-text)]"
                data-testid="weight-subtotal"
              >
                {{ formatMoney(previewTotal) }}
              </div>
            </div>
          </div>
          <div class="mt-1 text-xs text-ink-muted">
            {{ t('weight.equivalent') }}
            <span class="font-semibold text-ink-secondary">{{ formatQtyMilli(qtyMilli, 'kg') }}</span>
          </div>
        </div>

        <!-- Quick presets -->
        <div class="grid grid-cols-4 gap-2">
          <button
            v-for="grams in [250, 350, 500, 1000]"
            :key="grams"
            type="button"
            class="rounded-lg border border-border-hairline bg-surface-card py-2 text-xs font-semibold text-ink-secondary hover:border-[var(--brand-accent-border)] hover:bg-surface-canvas active:scale-[0.98]"
            @click="handlePreset(grams)"
          >
            {{ grams === 1000 ? '1 kg' : `${grams} g` }}
          </button>
        </div>

        <!-- Numeric keypad -->
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="key in keys"
            :key="key"
            type="button"
            class="h-14 rounded-lg border border-border-hairline bg-surface-card text-xl font-semibold text-ink-primary hover:bg-surface-canvas active:bg-surface-subtle active:scale-[0.98]"
            :data-testid="`keypad-${key}`"
            @click="appendKey(key)"
          >
            {{ key }}
          </button>
          <button
            type="button"
            class="flex h-14 items-center justify-center rounded-lg border border-border-hairline bg-surface-canvas text-ink-secondary hover:bg-surface-subtle active:scale-[0.98]"
            aria-label="Backspace"
            data-testid="keypad-backspace"
            @click="handleBackspace"
          >
            <Delete class="h-6 w-6" />
          </button>
        </div>

        <!-- Actions -->
        <div class="flex gap-3 pt-1">
          <button
            type="button"
            class="rounded-lg border border-border-strong px-4 py-3 text-sm font-semibold text-ink-secondary hover:bg-surface-canvas"
            @click="input = ''"
          >
            {{ t('common.clear') }}
          </button>
          <button
            type="button"
            :disabled="qtyMilli <= 0"
            class="flex-1 rounded-lg bg-[var(--brand-accent)] px-4 py-3 text-base font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="weight-confirm-btn"
            @click="emit('confirm', qtyMilli)"
          >
            {{ t('weight.addBtn', { qty: qtyMilli > 0 ? formatQtyMilli(qtyMilli, 'kg') : '' }) }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
