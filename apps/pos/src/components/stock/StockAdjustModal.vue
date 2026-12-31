<script setup lang="ts">
import { ref, watch } from 'vue';
import { formatQtyMilli, type Product } from '@mercadin/core';
import { X } from 'lucide-vue-next';
import { useStoreSettings } from '../../composables/useStoreSettings';
import { parseQtyToMilli } from '../../lib/money';

const props = defineProps<{
  product: Product;
  busy: boolean;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [payload: { qtyDeltaMilli: number; reason: string }];
}>();

const { t, language } = useStoreSettings();

const adjustDelta = ref('');
const adjustReason = ref('');

watch(
  () => props.product,
  () => {
    adjustDelta.value = '';
    adjustReason.value =
      language.value === 'en' ? 'Inventory adjustment' : 'Ajuste de inventário';
  },
  { immediate: true },
);

const handleSubmit = () => {
  const deltaMilli = parseQtyToMilli(adjustDelta.value, true);
  if (deltaMilli === null || deltaMilli === 0 || !adjustReason.value.trim()) return;
  emit('confirm', {
    qtyDeltaMilli: deltaMilli,
    reason: adjustReason.value.trim(),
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
      class="w-full max-w-md rounded-lg bg-surface-card shadow-xl overflow-hidden border border-border-hairline"
      @submit.prevent="handleSubmit"
    >
      <div class="flex items-center justify-between border-b border-border-hairline px-5 py-4">
        <div>
          <h3 class="text-lg font-bold text-ink-primary">{{ t('stock.adjustTitle') }}</h3>
          <p class="text-xs text-ink-muted">
            {{ product.name }} · {{ t('stock.entryCurrent') }}
            <strong class="font-numeric text-ink-secondary">
              {{ formatQtyMilli(product.stockMilli, product.unit) }}
            </strong>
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
        <div>
          <label class="block text-xs font-bold text-ink-secondary mb-1">
            {{ t('stock.adjustDelta', { unit: product.unit }) }}
          </label>
          <input
            v-model="adjustDelta"
            type="text"
            required
            placeholder="-1"
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm font-bold text-ink-primary font-numeric placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
          />
        </div>
        <div>
          <label class="block text-xs font-bold text-ink-secondary mb-1">
            {{ t('common.reason') }}
          </label>
          <input
            v-model="adjustReason"
            type="text"
            required
            class="w-full rounded-md border border-border-strong bg-surface-card px-3 py-2.5 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
          />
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
          :disabled="busy"
          class="rounded-lg bg-[var(--brand-accent)] px-5 py-2 text-sm font-bold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
        >
          {{ t('stock.confirmAdjust') }}
        </button>
      </div>
    </form>
  </div>
</template>
