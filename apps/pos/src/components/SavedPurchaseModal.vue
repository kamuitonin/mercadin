<script lang="ts">
export interface SavedPurchaseFormValues {
  label: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  notes: string | null;
}
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { Bookmark, Info, X } from 'lucide-vue-next';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = defineProps<{
  mode: 'create' | 'edit';
  initialValues?: Partial<SavedPurchaseFormValues>;
  itemCount: number;
  totalCents: number;
  onSave: (values: SavedPurchaseFormValues) => Promise<void>;
}>();

const emit = defineEmits<{
  close: [];
}>();

const { formatMoney, t } = useStoreSettings();

const label = ref(props.initialValues?.label ?? '');
const customerName = ref(props.initialValues?.customerName ?? '');
const customerEmail = ref(props.initialValues?.customerEmail ?? '');
const customerPhone = ref(props.initialValues?.customerPhone ?? '');
const notes = ref(props.initialValues?.notes ?? '');
const saving = ref(false);
const error = ref<string | null>(null);
const labelInputRef = ref<HTMLInputElement | null>(null);

function normalizeOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const handleKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && !saving.value) {
    emit('close');
  }
};

onMounted(() => {
  window.addEventListener('keydown', handleKey);
  labelInputRef.value?.focus();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
});

const handleSubmit = async () => {
  if (props.itemCount <= 0) {
    error.value = t('savedModal.emptyCartError');
    return;
  }

  saving.value = true;
  error.value = null;
  try {
    await props.onSave({
      label: normalizeOptional(label.value),
      customerName: normalizeOptional(customerName.value),
      customerEmail: normalizeOptional(customerEmail.value),
      customerPhone: normalizeOptional(customerPhone.value),
      notes: normalizeOptional(notes.value),
    });
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('savedModal.emptyCartError');
    saving.value = false;
  }
};
</script>

<template>
  <div
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="mode === 'edit' ? t('savedModal.titleEdit') : t('savedModal.titleCreate')"
    data-testid="saved-purchase-modal"
  >
    <form
      class="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-border-hairline bg-surface-card shadow-xl"
      @submit.prevent="handleSubmit"
    >
      <div class="flex items-center justify-between border-b border-border-hairline px-5 py-4">
        <div class="flex min-w-0 items-center gap-2.5">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-hairline bg-surface-canvas text-ink-primary">
            <Bookmark class="h-4 w-4" />
          </div>
          <div class="min-w-0">
            <h2 class="truncate text-base font-bold text-ink-primary">
              {{ mode === 'edit' ? t('savedModal.titleEdit') : t('savedModal.titleCreate') }}
            </h2>
            <p class="font-numeric text-xs text-ink-muted">
              {{ itemCount }} item(s) · {{ formatMoney(totalCents) }}
            </p>
          </div>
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

      <div class="flex-1 space-y-3.5 overflow-y-auto bg-surface-canvas/50 p-5">
        <div class="flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
          <Info class="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{{ t('savedModal.stockNote') }}</span>
        </div>

        <p class="text-xs text-ink-muted">{{ t('savedModal.optionalHint') }}</p>

        <div>
          <label
            for="saved-purchase-label"
            class="mb-1 block text-xs font-semibold text-ink-secondary"
          >
            {{ t('savedModal.labelField') }}
          </label>
          <input
            id="saved-purchase-label"
            ref="labelInputRef"
            v-model="label"
            type="text"
            :placeholder="t('savedModal.labelPlaceholder')"
            class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="saved-label-input"
          />
        </div>

        <div>
          <label
            for="saved-purchase-customer-name"
            class="mb-1 block text-xs font-semibold text-ink-secondary"
          >
            {{ t('savedModal.customerName') }}
          </label>
          <input
            id="saved-purchase-customer-name"
            v-model="customerName"
            type="text"
            :placeholder="t('savedModal.customerNamePlaceholder')"
            class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="saved-customer-name-input"
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              for="saved-purchase-customer-email"
              class="mb-1 block text-xs font-semibold text-ink-secondary"
            >
              {{ t('savedModal.customerEmail') }}
            </label>
            <input
              id="saved-purchase-customer-email"
              v-model="customerEmail"
              type="email"
              :placeholder="t('savedModal.customerEmailPlaceholder')"
              class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
              data-testid="saved-customer-email-input"
            />
          </div>

          <div>
            <label
              for="saved-purchase-customer-phone"
              class="mb-1 block text-xs font-semibold text-ink-secondary"
            >
              {{ t('savedModal.customerPhone') }}
            </label>
            <input
              id="saved-purchase-customer-phone"
              v-model="customerPhone"
              type="tel"
              :placeholder="t('savedModal.customerPhonePlaceholder')"
              class="w-full rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
              data-testid="saved-customer-phone-input"
            />
          </div>
        </div>

        <div>
          <label
            for="saved-purchase-notes"
            class="mb-1 block text-xs font-semibold text-ink-secondary"
          >
            {{ t('savedModal.notes') }}
          </label>
          <textarea
            id="saved-purchase-notes"
            v-model="notes"
            rows="3"
            :placeholder="t('savedModal.notesPlaceholder')"
            class="w-full resize-none rounded-lg border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-accent)]"
            data-testid="saved-notes-input"
          />
        </div>

        <div
          v-if="error"
          class="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-fg)]"
        >
          {{ error }}
        </div>
      </div>

      <div class="flex items-center justify-end gap-2.5 border-t border-border-hairline bg-surface-card px-5 py-3.5">
        <button
          type="button"
          :disabled="saving"
          class="rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:bg-surface-canvas"
          @click="emit('close')"
        >
          {{ t('savedModal.cancelBtn') }}
        </button>
        <button
          type="submit"
          :disabled="saving"
          class="rounded-lg bg-[var(--brand-accent)] px-4 py-2 text-sm font-semibold text-[var(--brand-on-accent)] hover:bg-[var(--brand-accent-hover)] disabled:opacity-50"
          data-testid="saved-purchase-submit-btn"
        >
          {{
            saving
              ? t('common.saving')
              : mode === 'edit'
                ? t('savedModal.updateBtn')
                : t('savedModal.saveBtn')
          }}
        </button>
      </div>
    </form>
  </div>
</template>
