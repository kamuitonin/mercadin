<script setup lang="ts">
import { computed } from 'vue';
import {
  getOrderedPhoneCountries,
  splitPhoneWithCountryCode,
} from '../lib/phoneCountries';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = withDefaults(
  defineProps<{
    countryCode: string;
    localNumber: string;
    defaultCountryCode: string;
    language?: 'pt' | 'en';
    disabled?: boolean;
    required?: boolean;
    placeholder?: string;
    autoFocus?: boolean;
    inputTestId?: string;
    selectTestId?: string;
    size?: 'sm' | 'md';
    className?: string;
  }>(),
  {
    language: undefined,
    disabled: false,
    required: false,
    placeholder: undefined,
    autoFocus: false,
    inputTestId: undefined,
    selectTestId: undefined,
    size: 'md',
    className: '',
  },
);

const emit = defineEmits<{
  'update:countryCode': [code: string];
  'update:localNumber': [value: string];
  keydown: [e: KeyboardEvent];
}>();

const { language: ctxLanguage, t } = useStoreSettings();
const lang = computed(() => props.language ?? ctxLanguage.value);

const options = computed(() => getOrderedPhoneCountries(props.defaultCountryCode));

const selectedOption = computed(() =>
  options.value.find((opt) => opt.code === props.countryCode),
);

const effectivePlaceholder = computed(
  () =>
    props.placeholder ??
    (props.countryCode === ''
      ? '+XX 000 000 0000'
      : (selectedOption.value?.placeholder ?? '000 000 0000')),
);

function handleSelectChange(event: Event) {
  const target = event.target as HTMLSelectElement;
  emit('update:countryCode', target.value);
}

function handleLocalInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value;
  // If user pastes/types a full international number starting with '+', parse automatically
  if (raw.trimStart().startsWith('+') && /^[\s]*\+\d+[\s\-()]/.test(raw)) {
    const parsed = splitPhoneWithCountryCode(raw, props.defaultCountryCode);
    if (parsed.countryCode) {
      emit('update:countryCode', parsed.countryCode);
      emit('update:localNumber', parsed.localNumber);
      return;
    }
    emit('update:countryCode', '');
    emit('update:localNumber', raw);
    return;
  }
  emit('update:localNumber', raw);
}

const selectPadding = computed(() =>
  props.size === 'sm' ? 'py-1.5 pl-2 pr-1 text-xs' : 'py-2 pl-2.5 pr-1 text-sm',
);

const inputPadding = computed(() =>
  props.size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm',
);
</script>

<template>
  <div class="flex items-stretch gap-1.5" :class="className">
    <select
      :value="countryCode"
      :disabled="disabled"
      :aria-label="t('loyalty.admin.countryCodeLabel')"
      :data-testid="selectTestId"
      :class="[
        'shrink-0 rounded-md border border-border-strong bg-surface-subtle font-numeric text-ink-primary focus:border-[var(--brand-accent)] focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:opacity-50',
        selectPadding,
      ]"
      @change="handleSelectChange"
    >
      <option
        v-for="opt in options"
        :key="opt.code"
        :value="opt.code"
        :title="lang === 'en' ? opt.labelEn : opt.labelPt"
      >
        {{ opt.iso === 'INT' ? `+${opt.code}` : `${opt.iso} +${opt.code}` }}
      </option>
      <option value="">{{ t('loyalty.phone.otherCountry') }}</option>
    </select>
    <input
      type="tel"
      :required="required"
      :disabled="disabled"
      :autofocus="autoFocus"
      :value="localNumber"
      :placeholder="effectivePlaceholder"
      :data-testid="inputTestId"
      :class="[
        'min-w-0 flex-1 rounded-md border border-border-strong bg-surface-card font-numeric text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:opacity-50',
        inputPadding,
      ]"
      @input="handleLocalInput"
      @keydown="emit('keydown', $event)"
    />
  </div>
</template>
