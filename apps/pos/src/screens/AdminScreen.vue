<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  formatCents,
  type AppLanguage,
  type PaymentMethodConfig,
  type PaymentMethodIcon,
  type Product,
} from '@mercadin/core';
import {
  Check,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  Mail,
  MessageSquarePlus,
  Monitor,
  Moon,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Store,
  Sun,
  Trash2,
} from 'lucide-vue-next';
import { useAuth } from '../composables/useAuth';
import {
  CURRENCY_PRESETS,
  THEME_PRESETS,
  applyThemeColor,
  getPaymentIconComponent,
  useStoreSettings,
  type ColorMode,
} from '../composables/useStoreSettings';
import { resizeImageFileToDataUrl } from '../lib/image';
import {
  validateExternalHttpUrl,
  validateSafeWebhookAuthHeader,
} from '../lib/urlValidation';
import {
  checkForAppUpdate,
  getCurrentAppVersion,
  isUpdateCheckEnabled,
  setUpdateCheckEnabled,
  type ReleaseInfo,
} from '../lib/updateChecker';
import LoyaltyAdminSection from '../components/LoyaltyAdminSection.vue';

const BUILTIN_IDS = new Set(['cash', 'pix', 'card']);

const ICON_OPTIONS: Array<{ value: PaymentMethodIcon; label: string }> = [
  { value: 'banknote', label: 'Cash' },
  { value: 'qrcode', label: 'QR Code' },
  { value: 'card', label: 'Card' },
  { value: 'ticket', label: 'Voucher' },
  { value: 'wallet', label: 'Wallet' },
];

const COLOR_MODE_OPTIONS: Array<{
  mode: ColorMode;
  labelPt: string;
  labelEn: string;
  icon: typeof Sun;
}> = [
  { mode: 'light', labelPt: 'Claro', labelEn: 'Light', icon: Sun },
  { mode: 'dark', labelPt: 'Escuro', labelEn: 'Dark', icon: Moon },
  { mode: 'system', labelPt: 'Sistema', labelEn: 'System', icon: Monitor },
];

const props = withDefaults(
  defineProps<{
    products?: Product[];
    showSimulationButton?: boolean;
    showAccessControlButton?: boolean;
  }>(),
  {
    products: () => [],
    showSimulationButton: true,
    showAccessControlButton: true,
  },
);

const emit = defineEmits<{
  'open-simulation': [];
  'open-access-control': [];
  'open-feature-request': [];
  'open-update-modal': [latest: ReleaseInfo];
  notify: [message: string, tone?: 'success' | 'warning' | 'error'];
}>();

const currentVersion = getCurrentAppVersion();
const updateCheckOptIn = ref(isUpdateCheckEnabled());
const checkingUpdates = ref(false);

function handleToggleUpdateOptIn(event: Event) {
  const checked = (event.target as HTMLInputElement).checked;
  updateCheckOptIn.value = checked;
  setUpdateCheckEnabled(checked);
}

async function handleCheckUpdatesNow() {
  checkingUpdates.value = true;
  try {
    const result = await checkForAppUpdate({ force: true });
    if (result.status === 'update-available' && result.latest) {
      emit('open-update-modal', result.latest);
    } else if (result.status === 'up-to-date') {
      emit('notify', t('updates.upToDate', { version: currentVersion }), 'success');
    } else {
      emit('notify', t('updates.offline'), 'warning');
    }
  } finally {
    checkingUpdates.value = false;
  }
}

const { settings, updateSettings, t, language, colorMode, setColorMode } =
  useStoreSettings();
const { authEnabled, can } = useAuth();
const canEditSettings = computed(() => can('admin.settings'));
const shouldShowSimulation = computed(
  () => !authEnabled.value && props.showSimulationButton,
);
const shouldShowAccessControl = computed(
  () => !authEnabled.value && props.showAccessControlButton,
);

const storeName = ref(settings.value.storeName);
const storeSubtitle = ref(settings.value.storeSubtitle);
const logoDataUrl = ref<string | null>(settings.value.logoDataUrl);
const themeColor = ref(settings.value.themeColor);
const currencyCode = ref(settings.value.currencyCode);
const currencyLocale = ref(settings.value.currencyLocale);
const currencySymbol = ref<string>(settings.value.currencySymbol ?? '');
const selectedLang = ref<AppLanguage>(settings.value.language);
const paymentMethods = ref<PaymentMethodConfig[]>(
  settings.value.paymentMethods.map((m) => ({ ...m })),
);
const defaultEmail = ref(settings.value.dispatchConfig?.defaultEmail ?? '');
const defaultPhone = ref(settings.value.dispatchConfig?.defaultPhone ?? '');
const webhookUrl = ref(settings.value.dispatchConfig?.webhookUrl ?? '');
// Never pre-populate stored webhook secrets into the DOM input
const webhookAuthHeader = ref('');
const hasStoredWebhookSecret = ref(
  Boolean(settings.value.dispatchConfig?.webhookAuthHeader?.trim()),
);
const clearStoredWebhookSecret = ref(false);
const autoSendOnValidate = ref(Boolean(settings.value.dispatchConfig?.autoSendOnValidate));
const showWebhookSecret = ref(false);

const newMethodLabel = ref('');
const newMethodIcon = ref<PaymentMethodIcon>('ticket');
const newMethodCashDrawer = ref(false);
const saving = ref(false);

watch(
  settings,
  (s) => {
    storeName.value = s.storeName;
    storeSubtitle.value = s.storeSubtitle;
    logoDataUrl.value = s.logoDataUrl;
    themeColor.value = s.themeColor;
    currencyCode.value = s.currencyCode;
    currencyLocale.value = s.currencyLocale;
    currencySymbol.value = s.currencySymbol ?? '';
    selectedLang.value = s.language;
    paymentMethods.value = s.paymentMethods.map((m) => ({ ...m }));
    defaultEmail.value = s.dispatchConfig?.defaultEmail ?? '';
    defaultPhone.value = s.dispatchConfig?.defaultPhone ?? '';
    webhookUrl.value = s.dispatchConfig?.webhookUrl ?? '';
    hasStoredWebhookSecret.value = Boolean(s.dispatchConfig?.webhookAuthHeader?.trim());
    clearStoredWebhookSecret.value = false;
    webhookAuthHeader.value = '';
    autoSendOnValidate.value = Boolean(s.dispatchConfig?.autoSendOnValidate);
  },
  { deep: true },
);

function handleSelectTheme(color: string) {
  themeColor.value = color;
  applyThemeColor(color);
}

async function handleLogoUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const compact = await resizeImageFileToDataUrl(file, {
      maxDimension: 180,
      quality: 0.85,
      maxBytes: 5 * 1024 * 1024,
    });
    logoDataUrl.value = compact;
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  }
  input.value = '';
}

function handleAddPaymentMethod() {
  const label = newMethodLabel.value.trim();
  if (!label) return;
  const slug = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const id = slug || `custom_${Date.now()}`;
  if (paymentMethods.value.some((m) => m.id === id)) return;
  paymentMethods.value = [
    ...paymentMethods.value,
    {
      id,
      label,
      enabled: true,
      isCashDrawer: newMethodCashDrawer.value,
      icon: newMethodIcon.value,
    },
  ];
  newMethodLabel.value = '';
  newMethodCashDrawer.value = false;
}

function updateMethod(id: string, patch: Partial<PaymentMethodConfig>) {
  paymentMethods.value = paymentMethods.value.map((m) =>
    m.id === id ? { ...m, ...patch } : m,
  );
}

function removeMethod(id: string) {
  paymentMethods.value = paymentMethods.value.filter((m) => m.id !== id);
}

async function handleSaveAll() {
  if (!canEditSettings.value) return;
  if (paymentMethods.value.filter((m) => m.enabled).length === 0) return;

  const trimmedWebhookUrl = webhookUrl.value.trim();
  if (trimmedWebhookUrl) {
    const urlCheck = validateExternalHttpUrl(trimmedWebhookUrl, { allowLocalhost: false });
    if (!urlCheck.ok) {
      emit(
        'notify',
        urlCheck.error ?? 'Webhook URL is invalid or points to a blocked internal/private address.',
        'error',
      );
      return;
    }
  }

  const trimmedNewAuthHeader = webhookAuthHeader.value.trim();
  if (trimmedNewAuthHeader) {
    const headerCheck = validateSafeWebhookAuthHeader(trimmedNewAuthHeader);
    if (!headerCheck.ok) {
      emit('notify', headerCheck.error ?? 'Invalid webhook auth header.', 'error');
      return;
    }
  }

  const nextWebhookAuthHeader = clearStoredWebhookSecret.value
    ? null
    : trimmedNewAuthHeader || settings.value.dispatchConfig?.webhookAuthHeader || null;

  saving.value = true;
  try {
    await updateSettings({
      storeName: storeName.value.trim() || 'Mercadin',
      storeSubtitle: storeSubtitle.value.trim(),
      logoDataUrl: logoDataUrl.value,
      themeColor: themeColor.value,
      currencyCode: currencyCode.value.trim().toUpperCase() || 'BRL',
      currencyLocale: currencyLocale.value.trim() || 'pt-BR',
      currencySymbol: currencySymbol.value.trim() ? currencySymbol.value.trim() : null,
      language: selectedLang.value,
      paymentMethods: paymentMethods.value.map((m) => ({ ...m })),
      dispatchConfig: {
        webhookUrl: trimmedWebhookUrl || null,
        webhookAuthHeader: nextWebhookAuthHeader,
        defaultEmail: defaultEmail.value.trim() || null,
        defaultPhone: defaultPhone.value.trim() || null,
        autoSendOnValidate: autoSendOnValidate.value,
      },
    });
    webhookAuthHeader.value = '';
    clearStoredWebhookSecret.value = false;
    emit('notify', t('admin.savedToast'), 'success');
  } catch (err) {
    emit('notify', err instanceof Error ? err.message : 'Error', 'error');
  } finally {
    saving.value = false;
  }
}

const currencyPreview = computed(() =>
  formatCents(123456, {
    currency: currencyCode.value.trim().toUpperCase() || 'BRL',
    locale: currencyLocale.value.trim() || 'pt-BR',
    symbol: currencySymbol.value.trim() || null,
  }),
);

const activeCurrencyPreset = computed(() =>
  CURRENCY_PRESETS.find((p) => p.code === currencyCode.value.trim().toUpperCase()),
);

const suggestedSymbols = computed(
  () => activeCurrencyPreset.value?.suggestedSymbols ?? ['$', '€', '£', 'R$'],
);

const isPresetColor = computed(() =>
  THEME_PRESETS.some((p) => p.id === themeColor.value),
);

const hexPickerValue = computed(() =>
  isPresetColor.value
    ? (THEME_PRESETS.find((p) => p.id === themeColor.value)?.swatch ?? '#0F766E')
    : themeColor.value.startsWith('#') && themeColor.value.length === 7
      ? themeColor.value
      : '#0F766E',
);

const hasWebhookUrl = computed(() => webhookUrl.value.trim().length > 0);
</script>

<template>
  <div
    v-if="!canEditSettings"
    class="mx-auto max-w-lg rounded-lg border border-border-hairline bg-surface-card p-8 text-center space-y-2"
  >
    <ShieldAlert class="mx-auto h-7 w-7 text-ink-muted" />
    <h2 class="text-base font-semibold text-ink-primary">
      {{ t('auth.noPermissionTitle') }}
    </h2>
    <p class="text-sm text-ink-muted">{{ t('auth.noPermissionHint') }}</p>
  </div>

  <div v-else class="mx-auto max-w-5xl pb-12">
    <!-- Editorial Header -->
    <div class="flex flex-wrap items-end justify-between gap-4 border-b border-border-hairline pb-5">
      <div>
        <h1 class="text-2xl font-bold tracking-tight text-ink-primary">
          {{ t('admin.title') }}
        </h1>
        <p class="mt-1 text-sm text-ink-muted">{{ t('admin.subtitle') }}</p>
      </div>

      <div class="flex items-center gap-2">
        <button
          v-if="shouldShowSimulation"
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-sm font-medium text-ink-secondary hover:border-border-strong hover:text-ink-primary transition"
          @click="emit('open-simulation')"
        >
          <Play class="h-3.5 w-3.5 text-ink-muted" />
          {{ t('sim.button') }}
        </button>
        <button
          type="button"
          :disabled="saving"
          class="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-accent)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-accent-hover)] disabled:opacity-50 transition"
          data-testid="admin-save-btn"
          @click="void handleSaveAll()"
        >
          <Save class="h-4 w-4" />
          {{ saving ? t('common.saving') : t('admin.saveBtn') }}
        </button>
      </div>
    </div>

    <!-- Two-column editorial settings rows separated by clean hairlines -->
    <div class="divide-y divide-[var(--border-hairline)]">
      <!-- Identidade & Logo -->
      <section class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.identityTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{
              language === 'en'
                ? 'Displayed in the sidebar and browser tab title.'
                : 'Exibido na barra lateral e no título do navegador.'
            }}
          </p>
        </div>
        <div class="lg:col-span-2 space-y-4">
          <div class="flex items-center gap-4">
            <img
              v-if="logoDataUrl"
              :src="logoDataUrl"
              alt="Logo"
              class="h-14 w-14 rounded-lg object-contain bg-surface-card border border-border-hairline p-1 shrink-0"
            />
            <div
              v-else
              class="flex h-14 w-14 items-center justify-center rounded-lg bg-charcoal text-white shrink-0"
            >
              <Store class="h-6 w-6" />
            </div>
            <div class="flex items-center gap-2">
              <label class="cursor-pointer inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary">
                <ImagePlus class="h-3.5 w-3.5" />
                {{ t('common.upload') }}
                <input
                  type="file"
                  accept="image/*"
                  class="hidden"
                  @change="void handleLogoUpload($event)"
                />
              </label>
              <button
                v-if="logoDataUrl"
                type="button"
                class="rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
                @click="logoDataUrl = null"
              >
                {{ t('common.remove') }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
                {{ t('admin.storeName') }}
              </label>
              <input
                v-model="storeName"
                type="text"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-medium text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="admin-store-name-input"
              />
            </div>
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
                {{ t('admin.storeSubtitle') }}
              </label>
              <input
                v-model="storeSubtitle"
                type="text"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- Aparência / Modo de Cor (Light / Dark / System) -->
      <section class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ language === 'en' ? 'Appearance' : 'Aparência' }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{
              language === 'en'
                ? 'Choose Warm Paper (light), Warm Charcoal (dark), or follow your device.'
                : 'Escolha Papel Quente (claro), Carvão Quente (escuro) ou siga o sistema.'
            }}
          </p>
        </div>
        <div class="lg:col-span-2 flex items-center">
          <div
            class="inline-flex rounded-md border border-border-hairline bg-surface-subtle p-1 gap-1"
            role="group"
            :aria-label="language === 'en' ? 'Color mode' : 'Modo de cor'"
            data-testid="admin-color-mode-group"
          >
            <button
              v-for="opt in COLOR_MODE_OPTIONS"
              :key="opt.mode"
              type="button"
              :aria-pressed="colorMode === opt.mode"
              :data-testid="`admin-color-mode-${opt.mode}`"
              class="inline-flex items-center gap-2 rounded-[4px] px-3.5 py-2 text-xs font-semibold transition"
              :class="
                colorMode === opt.mode
                  ? 'bg-charcoal text-white'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-card/60'
              "
              @click="setColorMode(opt.mode)"
            >
              <component :is="opt.icon" class="h-3.5 w-3.5" />
              {{ language === 'en' ? opt.labelEn : opt.labelPt }}
            </button>
          </div>
        </div>
      </section>

      <!-- Idioma -->
      <section class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.languageTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{
              language === 'en'
                ? 'Switch all screens, modals, and default labels.'
                : 'Altera todas as telas, modais e rótulos padrão.'
            }}
          </p>
        </div>
        <div class="lg:col-span-2 flex flex-wrap gap-2">
          <button
            type="button"
            class="rounded-md border px-4 py-2 text-sm font-medium transition"
            :class="
              selectedLang === 'pt'
                ? 'border-charcoal bg-charcoal text-white'
                : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
            "
            data-testid="admin-lang-pt"
            @click="selectedLang = 'pt'"
          >
            Português (BR)
          </button>
          <button
            type="button"
            class="rounded-md border px-4 py-2 text-sm font-medium transition"
            :class="
              selectedLang === 'en'
                ? 'border-charcoal bg-charcoal text-white'
                : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
            "
            data-testid="admin-lang-en"
            @click="selectedLang = 'en'"
          >
            English (EN)
          </button>
        </div>
      </section>

      <!-- Cores do Tema -->
      <section class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.themeTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{
              language === 'en'
                ? '10% accent color used for active nav bar and primary actions.'
                : 'Cor de destaque (10%) aplicada ao item ativo e ações principais.'
            }}
          </p>
        </div>
        <div class="lg:col-span-2 flex flex-wrap items-center gap-2">
          <button
            v-for="preset in THEME_PRESETS"
            :key="preset.id"
            type="button"
            class="inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition"
            :class="
              themeColor === preset.id
                ? 'border-charcoal bg-charcoal text-white'
                : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
            "
            :data-testid="`theme-preset-${preset.id}`"
            @click="handleSelectTheme(preset.id)"
          >
            <span
              class="h-3.5 w-3.5 rounded-sm border border-white/30 flex items-center justify-center"
              :style="{ backgroundColor: preset.swatch }"
            >
              <Check v-if="themeColor === preset.id" class="h-2.5 w-2.5 text-white" />
            </span>
            {{ language === 'en' ? preset.labelEn : preset.labelPt }}
          </button>

          <label class="inline-flex items-center gap-2 rounded-md border border-border-hairline bg-surface-card px-2.5 py-1 text-xs font-mono text-ink-secondary cursor-pointer hover:border-border-strong">
            <input
              type="color"
              :value="hexPickerValue"
              class="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
              :aria-label="t('admin.customColor')"
              @input="handleSelectTheme(($event.target as HTMLInputElement).value)"
            />
            <span>{{ hexPickerValue }}</span>
          </label>
        </div>
      </section>

      <!-- Moeda & Símbolo -->
      <section class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.currencyTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{
              language === 'en'
                ? 'Choose a currency and override its displayed symbol.'
                : 'Escolha a moeda e personalize o símbolo exibido.'
            }}
          </p>
          <div
            class="mt-3 inline-flex rounded-md border border-border-hairline bg-surface-card px-3 py-1.5 font-numeric text-sm font-bold text-[var(--brand-accent-text)]"
            data-testid="admin-currency-preview"
          >
            {{ t('admin.preview', { value: currencyPreview }) }}
          </div>
        </div>

        <div class="lg:col-span-2 space-y-4">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="c in CURRENCY_PRESETS"
              :key="c.code"
              type="button"
              class="rounded-md border px-2.5 py-1.5 text-xs font-semibold transition"
              :class="
                currencyCode.toUpperCase() === c.code
                  ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)] text-white'
                  : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
              "
              :data-testid="`currency-preset-${c.code}`"
              @click="
                currencyCode = c.code;
                currencyLocale = c.locale;
                currencySymbol = c.code === 'CAD' ? 'CA$' : '';
              "
            >
              {{ c.label }}
            </button>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                {{ t('admin.currencyCode') }}
              </label>
              <input
                :value="currencyCode"
                type="text"
                placeholder="CAD"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-mono uppercase text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                @input="
                  currencyCode = ($event.target as HTMLInputElement).value.toUpperCase()
                "
              />
            </div>
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                {{ t('admin.currencyLocale') }}
              </label>
              <input
                v-model="currencyLocale"
                type="text"
                placeholder="en-CA"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
              />
            </div>
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1">
                {{ t('admin.currencySymbolTitle') }}
              </label>
              <input
                v-model="currencySymbol"
                type="text"
                :placeholder="t('admin.currencySymbolPlaceholder')"
                class="w-full rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-mono font-semibold text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="admin-currency-symbol-input"
              />
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="rounded-md border px-2.5 py-1 text-xs font-medium"
              :class="
                currencySymbol.trim() === ''
                  ? 'border-charcoal bg-charcoal text-white'
                  : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
              "
              @click="currencySymbol = ''"
            >
              {{ t('admin.currencySymbolDefault') }}
            </button>
            <button
              v-for="sym in suggestedSymbols"
              :key="sym"
              type="button"
              class="rounded-md border px-2.5 py-1 font-mono text-xs font-semibold"
              :class="
                currencySymbol.trim() === sym
                  ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)] text-white'
                  : 'border-border-hairline bg-surface-card text-ink-secondary hover:border-border-strong'
              "
              :data-testid="`symbol-chip-${sym}`"
              @click="currencySymbol = sym"
            >
              {{ sym }}
            </button>
          </div>
        </div>
      </section>

      <!-- Formas de Pagamento -->
      <section class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.paymentsTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{
              language === 'en'
                ? 'Enable, rename, or add custom methods. Physical drawer methods calculate change.'
                : 'Ative, renomeie ou adicione formas personalizadas. Métodos de caixa físico calculam troco.'
            }}
          </p>
        </div>

        <div class="lg:col-span-2 space-y-4">
          <div class="divide-y divide-[var(--border-hairline)] rounded-lg border border-border-hairline bg-surface-card">
            <div
              v-for="m in paymentMethods"
              :key="m.id"
              class="flex flex-wrap items-center gap-3 px-4 py-3"
              :data-testid="`admin-pm-${m.id}`"
            >
              <input
                type="checkbox"
                :checked="m.enabled"
                class="h-4 w-4 rounded border-border-strong accent-[var(--brand-accent)]"
                @change="
                  updateMethod(m.id, {
                    enabled: ($event.target as HTMLInputElement).checked,
                  })
                "
              />
              <component
                :is="getPaymentIconComponent(m.icon)"
                class="h-4 w-4 text-ink-muted shrink-0"
              />
              <input
                type="text"
                :value="m.label"
                class="flex-1 min-w-[140px] rounded-md border border-border-hairline bg-surface-subtle px-2.5 py-1.5 text-sm font-medium text-ink-primary focus:border-[var(--brand-accent)] focus:bg-surface-card focus:outline-none"
                @input="
                  updateMethod(m.id, {
                    label: ($event.target as HTMLInputElement).value,
                  })
                "
              />
              <label class="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  :checked="m.isCashDrawer"
                  class="h-3.5 w-3.5 rounded border-border-strong accent-[var(--brand-accent)]"
                  @change="
                    updateMethod(m.id, {
                      isCashDrawer: ($event.target as HTMLInputElement).checked,
                    })
                  "
                />
                {{ t('admin.cashDrawerToggle') }}
              </label>
              <button
                v-if="!BUILTIN_IDS.has(m.id)"
                type="button"
                class="rounded-md p-1.5 text-ink-muted hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
                @click="removeMethod(m.id)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-1">
            <input
              v-model="newMethodLabel"
              type="text"
              :placeholder="t('admin.newPaymentPlaceholder')"
              class="flex-1 min-w-[180px] rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
              data-testid="admin-new-pm-label"
            />
            <select
              v-model="newMethodIcon"
              class="rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm text-ink-primary focus:border-[var(--brand-accent)] focus:outline-none"
            >
              <option v-for="opt in ICON_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <label class="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary cursor-pointer whitespace-nowrap px-1">
              <input
                v-model="newMethodCashDrawer"
                type="checkbox"
                class="h-3.5 w-3.5 rounded border-border-strong accent-[var(--brand-accent)]"
              />
              {{ t('admin.cashDrawerToggle') }}
            </label>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 rounded-md bg-charcoal px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
              data-testid="admin-add-pm-btn"
              @click="handleAddPaymentMethod"
            >
              <Plus class="h-3.5 w-3.5" />
              {{ t('admin.addBtn') }}
            </button>
          </div>
        </div>
      </section>

      <!-- Envio & Webhook -->
      <section
        class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
        data-testid="admin-dispatch-section"
      >
        <div>
          <div class="flex items-center gap-2">
            <Send class="h-4 w-4 text-ink-muted shrink-0" />
            <h2 class="text-sm font-semibold text-ink-primary">
              {{ t('admin.dispatchTitle') }}
            </h2>
          </div>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{ t('admin.dispatchSubtitle') }}
          </p>
          <div class="mt-3">
            <span
              class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-semibold"
              :class="
                hasWebhookUrl
                  ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                  : 'border-border-hairline bg-surface-subtle text-ink-secondary'
              "
              data-testid="admin-dispatch-status-badge"
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                :class="hasWebhookUrl ? 'bg-[var(--status-success-fg)]' : 'bg-ink-muted'"
              />
              {{
                hasWebhookUrl
                  ? t('admin.dispatchConfiguredBadge')
                  : t('admin.dispatchLocalOnlyBadge')
              }}
            </span>
          </div>
        </div>

        <div class="lg:col-span-2 space-y-4">
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
                {{ t('admin.dispatchDefaultEmail') }}
              </label>
              <div class="relative">
                <Mail class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  v-model="defaultEmail"
                  type="email"
                  placeholder="ops@store.com"
                  class="w-full rounded-md border border-border-hairline bg-surface-card pl-9 pr-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                  data-testid="admin-dispatch-email-input"
                />
              </div>
            </div>
            <div>
              <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
                {{ t('admin.dispatchDefaultPhone') }}
              </label>
              <div class="relative">
                <Phone class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  v-model="defaultPhone"
                  type="tel"
                  placeholder="+55 11 99999-9999"
                  class="w-full rounded-md border border-border-hairline bg-surface-card pl-9 pr-3 py-2 text-sm text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                  data-testid="admin-dispatch-phone-input"
                />
              </div>
            </div>
          </div>

          <div>
            <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
              {{ t('admin.dispatchWebhookUrl') }}
            </label>
            <div class="relative">
              <Globe class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                v-model="webhookUrl"
                type="url"
                placeholder="https://hooks.example.com/mercadin"
                class="w-full rounded-md border border-border-hairline bg-surface-card pl-9 pr-3 py-2 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="admin-dispatch-webhook-url-input"
              />
            </div>
            <p class="mt-1 text-xs text-ink-muted">{{ t('admin.dispatchWebhookUrlHint') }}</p>
          </div>

          <div>
            <label class="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted mb-1.5">
              {{ t('admin.dispatchWebhookAuth') }}
            </label>
            <div class="flex gap-2">
              <input
                v-model="webhookAuthHeader"
                :type="showWebhookSecret ? 'text' : 'password'"
                autocomplete="new-password"
                :placeholder="
                  hasStoredWebhookSecret && !clearStoredWebhookSecret
                    ? language === 'en'
                      ? '•••••••• (configured — enter to replace)'
                      : '•••••••• (configurado — digite para substituir)'
                    : 'Bearer ••••••••'
                "
                class="flex-1 min-w-0 rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-sm font-mono text-ink-primary placeholder:text-ink-muted focus:border-[var(--brand-accent)] focus:outline-none"
                data-testid="admin-dispatch-webhook-auth-input"
                @input="clearStoredWebhookSecret = false"
              />
              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-md border border-border-hairline bg-surface-card px-3 py-2 text-xs font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary transition shrink-0"
                :aria-label="
                  showWebhookSecret
                    ? t('admin.dispatchHideSecret')
                    : t('admin.dispatchShowSecret')
                "
                data-testid="admin-dispatch-toggle-secret-btn"
                @click="showWebhookSecret = !showWebhookSecret"
              >
                <EyeOff v-if="showWebhookSecret" class="h-3.5 w-3.5" />
                <Eye v-else class="h-3.5 w-3.5" />
                {{
                  showWebhookSecret
                    ? t('admin.dispatchHideSecret')
                    : t('admin.dispatchShowSecret')
                }}
              </button>
              <button
                v-if="hasStoredWebhookSecret && !clearStoredWebhookSecret"
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-[var(--status-danger-border)] bg-surface-card px-3 py-2 text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] transition shrink-0"
                @click="
                  clearStoredWebhookSecret = true;
                  webhookAuthHeader = '';
                "
              >
                {{ t('common.remove') }}
              </button>
            </div>
            <p class="mt-1 text-xs text-ink-muted">
              <template v-if="clearStoredWebhookSecret">
                {{
                  language === 'en'
                    ? 'Stored auth header will be removed on save.'
                    : 'O cabeçalho salvo será removido ao salvar.'
                }}
              </template>
              <template v-else>{{ t('admin.dispatchWebhookAuthHint') }}</template>
            </p>
          </div>

          <label
            class="flex items-start gap-3 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 transition"
            :class="
              hasWebhookUrl
                ? 'cursor-pointer hover:border-border-strong'
                : 'cursor-not-allowed opacity-60'
            "
          >
            <input
              v-model="autoSendOnValidate"
              type="checkbox"
              :disabled="!hasWebhookUrl"
              class="mt-0.5 h-4 w-4 rounded border-border-strong accent-[var(--brand-accent)] disabled:cursor-not-allowed"
              data-testid="admin-dispatch-autosend-checkbox"
            />
            <div class="min-w-0">
              <span class="block text-sm font-medium text-ink-primary">
                {{ t('admin.dispatchAutoSendOnValidate') }}
              </span>
              <span class="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                {{ t('admin.dispatchAutoSendHint') }}
              </span>
            </div>
          </label>
        </div>
      </section>

      <!-- Loyalty Card Program -->
      <LoyaltyAdminSection
        :products="products"
        @notify="(msg, tone) => emit('notify', msg, tone)"
      />

      <!-- Opt-in Access Control discovery card (shown when auth is disabled) -->
      <section
        v-if="shouldShowAccessControl"
        class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
      >
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.accessControlTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{ t('admin.accessControlDesc') }}
          </p>
        </div>
        <div class="lg:col-span-2 flex items-center">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-2.5 text-sm font-semibold text-ink-primary hover:border-[var(--brand-accent)] hover:text-[var(--brand-accent-text)] transition"
            data-testid="admin-open-access-btn"
            @click="emit('open-access-control')"
          >
            <ShieldCheck class="h-4 w-4 text-[var(--brand-accent-text)]" />
            {{ t('admin.accessControlBtn') }}
          </button>
        </div>
      </section>

      <!-- Simulation card (completely hidden in production when authEnabled is true) -->
      <section
        v-if="shouldShowSimulation"
        class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
        data-testid="admin-simulation-section"
      >
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('admin.simulationTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{ t('admin.simulationDesc') }}
          </p>
        </div>
        <div class="lg:col-span-2 flex items-center">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-2.5 text-sm font-semibold text-ink-secondary hover:border-border-strong hover:text-ink-primary transition"
            data-testid="admin-simulation-btn"
            @click="emit('open-simulation')"
          >
            <Play class="h-4 w-4 text-ink-muted" />
            {{ t('sim.button') }}
          </button>
        </div>
      </section>

      <!-- Updates & Community -->
      <section
        class="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
        data-testid="admin-updates-section"
      >
        <div>
          <h2 class="text-sm font-semibold text-ink-primary">
            {{ t('updates.sectionTitle') }}
          </h2>
          <p class="mt-1 text-xs leading-relaxed text-ink-muted">
            {{ t('updates.sectionDesc') }}
          </p>
          <p class="mt-2 font-mono text-[11px] text-ink-muted">
            {{ t('updates.currentVersion') }}: v{{ currentVersion }}
          </p>
        </div>
        <div class="lg:col-span-2 space-y-3">
          <label
            class="flex items-start gap-3 rounded-lg border border-border-hairline bg-surface-card px-4 py-3 cursor-pointer hover:border-border-strong transition"
          >
            <input
              type="checkbox"
              :checked="updateCheckOptIn"
              class="mt-0.5 h-4 w-4 rounded border-border-strong accent-[var(--brand-accent)]"
              data-testid="admin-update-optin-checkbox"
              @change="handleToggleUpdateOptIn"
            />
            <span class="text-sm font-medium text-ink-primary">
              {{ t('updates.optInLabel') }}
            </span>
          </label>
          <div class="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              :disabled="checkingUpdates"
              class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:border-[var(--brand-accent)] hover:text-ink-primary disabled:opacity-50 transition"
              data-testid="admin-check-updates-btn"
              @click="void handleCheckUpdatesNow()"
            >
              <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': checkingUpdates }" />
              {{ checkingUpdates ? t('updates.checking') : t('updates.checkNowBtn') }}
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-2 rounded-lg border border-border-hairline bg-surface-card px-4 py-2 text-sm font-semibold text-ink-secondary hover:border-[var(--brand-accent)] hover:text-ink-primary transition"
              data-testid="admin-feature-request-btn"
              @click="emit('open-feature-request')"
            >
              <MessageSquarePlus class="h-4 w-4 text-[var(--brand-accent-text)]" />
              {{ t('featureReq.sidebarBtn') }}
            </button>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
