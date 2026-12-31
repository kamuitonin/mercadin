<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { Delete } from 'lucide-vue-next';

export interface PinPadProps {
  value: string;
  minLength?: number;
  maxLength?: number;
  disabled?: boolean;
  error?: string | null;
  submitLabel?: string;
  clearLabel?: string;
  backspaceLabel?: string;
  pinLabel?: string;
  digitsHint?: string;
  showSubmit?: boolean;
  autoSubmit?: boolean;
}

const props = withDefaults(defineProps<PinPadProps>(), {
  minLength: 4,
  maxLength: 6,
  disabled: false,
  error: null,
  submitLabel: 'Confirm',
  clearLabel: 'Clear',
  backspaceLabel: 'Delete',
  showSubmit: true,
  autoSubmit: false,
});

const emit = defineEmits<{
  'update:value': [value: string];
  submit: [pin: string];
}>();

const KEY_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
] as const;

const canSubmit = computed(
  () =>
    !props.disabled &&
    props.value.length >= props.minLength &&
    props.value.length <= props.maxLength,
);

const dots = computed(() =>
  Array.from({ length: props.maxLength }, (_, idx) => idx < props.value.length),
);

function appendDigit(digit: string) {
  if (props.disabled || props.value.length >= props.maxLength) return;
  const next = props.value + digit;
  emit('update:value', next);
  if (props.autoSubmit && next.length === props.maxLength) {
    emit('submit', next);
  }
}

function handleBackspace() {
  if (props.disabled || props.value.length === 0) return;
  emit('update:value', props.value.slice(0, -1));
}

function handleClear() {
  if (props.disabled || props.value.length === 0) return;
  emit('update:value', '');
}

function handleSubmit() {
  if (!canSubmit.value) return;
  emit('submit', props.value);
}

function handleKeyDown(e: KeyboardEvent) {
  if (props.disabled) return;
  const target = e.target as HTMLElement | null;
  const tag = target?.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
    return;
  }
  if (/^[0-9]$/.test(e.key)) {
    e.preventDefault();
    appendDigit(e.key);
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    handleBackspace();
  } else if (e.key === 'Delete') {
    e.preventDefault();
    emit('update:value', '');
  } else if (e.key === 'Enter' && props.value.length >= props.minLength) {
    e.preventDefault();
    emit('submit', props.value);
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeyDown);
});
</script>

<template>
  <div class="w-full select-none">
    <!-- Masked dot display -->
    <div class="pb-4 border-b border-dashed border-[var(--border-receipt)]">
      <div v-if="pinLabel || digitsHint" class="flex items-center justify-between mb-3">
        <span
          v-if="pinLabel"
          class="text-xs font-medium uppercase tracking-wider text-ink-muted"
        >
          {{ pinLabel }}
        </span>
        <span v-else />
        <span
          v-if="digitsHint"
          class="text-xs font-numeric text-ink-muted"
        >
          {{ digitsHint }}
        </span>
      </div>

      <div
        class="flex items-center justify-center gap-3 h-12 rounded-md border px-4 transition-colors"
        :class="
          error
            ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]'
            : 'border-border-hairline bg-surface-subtle'
        "
        role="status"
        :aria-label="`${value.length} / ${maxLength}`"
      >
        <span
          v-for="(filled, idx) in dots"
          :key="idx"
          class="h-3 w-3 rounded-full transition-colors"
          :class="
            filled
              ? error
                ? 'bg-[var(--status-danger-fg)]'
                : 'bg-ink-primary'
              : idx < minLength
                ? 'border border-ink-muted bg-surface-card'
                : 'border border-dashed border-border-strong bg-transparent'
          "
        />
      </div>

      <p
        v-if="error"
        class="mt-2 text-xs text-[var(--status-danger-fg)] font-medium text-center"
      >
        {{ error }}
      </p>
    </div>

    <!-- Tactile keypad grid -->
    <div class="mt-4 grid grid-cols-3 gap-2">
      <button
        v-for="digit in KEY_ROWS.flat()"
        :key="digit"
        type="button"
        :disabled="disabled || value.length >= maxLength"
        class="h-14 rounded-lg border border-border-hairline bg-surface-card text-xl font-numeric font-semibold text-ink-primary hover:bg-surface-subtle hover:border-border-strong active:bg-border-hairline disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        @click="appendDigit(digit)"
      >
        {{ digit }}
      </button>

      <button
        type="button"
        :disabled="disabled || value.length === 0"
        class="h-14 rounded-lg border border-border-hairline bg-surface-subtle text-xs font-semibold uppercase tracking-wide text-ink-secondary hover:bg-border-hairline hover:text-ink-primary active:bg-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        @click="handleClear"
      >
        {{ clearLabel }}
      </button>

      <button
        type="button"
        :disabled="disabled || value.length >= maxLength"
        class="h-14 rounded-lg border border-border-hairline bg-surface-card text-xl font-numeric font-semibold text-ink-primary hover:bg-surface-subtle hover:border-border-strong active:bg-border-hairline disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        @click="appendDigit('0')"
      >
        0
      </button>

      <button
        type="button"
        :disabled="disabled || value.length === 0"
        :aria-label="backspaceLabel"
        class="h-14 rounded-lg border border-border-hairline bg-surface-subtle text-ink-secondary flex items-center justify-center hover:bg-border-hairline hover:text-ink-primary active:bg-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        @click="handleBackspace"
      >
        <Delete class="w-5 h-5" />
      </button>
    </div>

    <button
      v-if="showSubmit"
      type="button"
      :disabled="!canSubmit"
      class="mt-4 w-full h-11 rounded-lg bg-[var(--brand-accent)] text-[var(--brand-on-accent)] text-sm font-semibold hover:bg-[var(--brand-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      @click="handleSubmit"
    >
      {{ submitLabel }}
    </button>
  </div>
</template>
