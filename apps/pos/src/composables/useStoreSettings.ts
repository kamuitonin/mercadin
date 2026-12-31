import {
  computed,
  inject,
  provide,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
  type Ref,
} from 'vue';
import {
  DEFAULT_STORE_SETTINGS,
  formatCents,
  type AppLanguage,
  type MercadinService,
  type PaymentMethodConfig,
  type PaymentMethodIcon,
  type StoreSettings,
} from '@mercadin/core';
import { Banknote, CreditCard, QrCode, Ticket, Wallet } from 'lucide-vue-next';
import { translate, type TranslationKey } from '../lib/i18n';

export type ColorMode = 'light' | 'dark' | 'system';

export const COLOR_MODE_STORAGE_KEY = 'mercadin-color-mode';

function isColorMode(value: unknown): value is ColorMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function readStoredColorMode(): ColorMode {
  try {
    const raw = window.localStorage.getItem(COLOR_MODE_STORAGE_KEY);
    if (isColorMode(raw)) {
      return raw;
    }
  } catch {
    // ignore storage access errors
  }
  return 'light';
}

export function applyColorMode(mode: ColorMode): void {
  document.documentElement.dataset.theme = mode;
  try {
    window.localStorage.setItem(COLOR_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage access errors
  }
}

export const CURRENCY_PRESETS: Array<{
  code: string;
  locale: string;
  label: string;
  suggestedSymbols: string[];
}> = [
  { code: 'BRL', locale: 'pt-BR', label: 'Real (BRL)', suggestedSymbols: ['R$', 'BRL'] },
  {
    code: 'CAD',
    locale: 'en-CA',
    label: 'Canadian Dollar (CAD)',
    suggestedSymbols: ['CA$', 'C$', '$'],
  },
  { code: 'USD', locale: 'en-US', label: 'US Dollar (USD)', suggestedSymbols: ['$', 'US$'] },
  { code: 'EUR', locale: 'pt-PT', label: 'Euro (EUR)', suggestedSymbols: ['€', 'EUR'] },
  { code: 'GBP', locale: 'en-GB', label: 'British Pound (GBP)', suggestedSymbols: ['£', 'GBP'] },
  { code: 'ARS', locale: 'es-AR', label: 'Peso Arg. (ARS)', suggestedSymbols: ['$', 'AR$'] },
  { code: 'PYG', locale: 'es-PY', label: 'Guarani (PYG)', suggestedSymbols: ['₲', 'Gs'] },
];

export const THEME_PRESETS: Array<{
  id: string;
  labelPt: string;
  labelEn: string;
  swatch: string;
  palette: Record<string, string>;
}> = [
  {
    id: 'emerald',
    labelPt: 'Floresta',
    labelEn: 'Forest',
    swatch: '#0F766E',
    palette: {
      50: '240 250 248',
      100: '204 240 233',
      200: '153 221 208',
      300: '94 196 177',
      400: '45 168 148',
      500: '15 140 122',
      600: '15 118 110',
      700: '17 94 89',
      800: '19 78 74',
      900: '15 61 58',
    },
  },
  {
    id: 'blue',
    labelPt: 'Azul',
    labelEn: 'Blue',
    swatch: '#2563eb',
    palette: {
      50: '239 246 255',
      100: '219 234 254',
      200: '191 219 254',
      300: '147 197 253',
      400: '96 165 250',
      500: '59 130 246',
      600: '37 99 235',
      700: '29 78 216',
      800: '30 64 175',
      900: '30 58 138',
    },
  },
  {
    id: 'violet',
    labelPt: 'Violeta',
    labelEn: 'Violet',
    swatch: '#7c3aed',
    palette: {
      50: '245 243 255',
      100: '237 233 254',
      200: '221 214 254',
      300: '196 181 253',
      400: '167 139 250',
      500: '139 92 246',
      600: '124 58 237',
      700: '109 40 217',
      800: '91 33 182',
      900: '76 29 149',
    },
  },
  {
    id: 'amber',
    labelPt: 'Âmbar',
    labelEn: 'Amber',
    swatch: '#d97706',
    palette: {
      50: '255 251 235',
      100: '254 243 199',
      200: '253 230 138',
      300: '252 211 77',
      400: '251 191 36',
      500: '245 158 11',
      600: '217 119 6',
      700: '180 83 9',
      800: '146 64 14',
      900: '120 53 15',
    },
  },
  {
    id: 'rose',
    labelPt: 'Rosa',
    labelEn: 'Rose',
    swatch: '#e11d48',
    palette: {
      50: '255 241 242',
      100: '255 228 230',
      200: '254 205 211',
      300: '253 164 175',
      400: '251 113 133',
      500: '244 63 94',
      600: '225 29 72',
      700: '190 18 60',
      800: '159 18 57',
      900: '136 19 55',
    },
  },
  {
    id: 'slate',
    labelPt: 'Ardósia',
    labelEn: 'Slate',
    swatch: '#334155',
    palette: {
      50: '248 250 252',
      100: '241 245 249',
      200: '226 232 240',
      300: '203 213 225',
      400: '148 163 184',
      500: '100 116 139',
      600: '71 85 105',
      700: '51 65 85',
      800: '30 41 59',
      900: '15 23 42',
    },
  },
];

function hexToRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return [r, g, b];
}

function mixRgb(
  base: [number, number, number],
  target: [number, number, number],
  weight: number,
): string {
  const r = Math.round(base[0] * (1 - weight) + target[0] * weight);
  const g = Math.round(base[1] * (1 - weight) + target[1] * weight);
  const b = Math.round(base[2] * (1 - weight) + target[2] * weight);
  return `${r} ${g} ${b}`;
}

export function applyThemeColor(themeColor: string): void {
  const root = document.documentElement;
  const preset = THEME_PRESETS.find((p) => p.id === themeColor);
  root.dataset.brand = preset ? preset.id : 'custom';
  let palette: Record<string, string>;

  if (preset) {
    palette = preset.palette;
  } else {
    const rgb = hexToRgb(themeColor);
    if (rgb) {
      const white: [number, number, number] = [255, 255, 255];
      const black: [number, number, number] = [15, 23, 42];
      palette = {
        50: mixRgb(rgb, white, 0.92),
        100: mixRgb(rgb, white, 0.84),
        200: mixRgb(rgb, white, 0.68),
        300: mixRgb(rgb, white, 0.48),
        400: mixRgb(rgb, white, 0.25),
        500: mixRgb(rgb, white, 0.08),
        600: `${rgb[0]} ${rgb[1]} ${rgb[2]}`,
        700: mixRgb(rgb, black, 0.16),
        800: mixRgb(rgb, black, 0.32),
        900: mixRgb(rgb, black, 0.48),
      };
    } else {
      palette = THEME_PRESETS[0].palette;
    }
  }

  for (const [shade, value] of Object.entries(palette)) {
    root.style.setProperty(`--brand-${shade}`, value);
  }
}

export function getPaymentIconComponent(icon: PaymentMethodIcon) {
  switch (icon) {
    case 'banknote':
      return Banknote;
    case 'qrcode':
      return QrCode;
    case 'card':
      return CreditCard;
    case 'ticket':
      return Ticket;
    case 'wallet':
    default:
      return Wallet;
  }
}

export function getPaymentMethodColorClass(id: string, isCashDrawer: boolean): string {
  if (isCashDrawer || id === 'cash') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (id === 'pix') return 'bg-sky-50 text-sky-700 border-sky-200';
  if (id === 'card') return 'bg-violet-50 text-violet-700 border-violet-200';
  if (id.includes('vale') || id.includes('vr') || id.includes('va')) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-slate-50 text-slate-700 border-slate-200';
}

export function extractCurrencySymbol(
  currencyCode: string,
  locale: string,
  override?: string | null,
): string {
  if (override && override.trim().length > 0) {
    return override.trim();
  }
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currencyCode,
    }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? currencyCode;
  } catch {
    return currencyCode;
  }
}

export interface StoreSettingsContextValue {
  settings: Ref<StoreSettings>;
  loading: Ref<boolean>;
  language: ComputedRef<AppLanguage>;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  updateSettings: (patch: Partial<StoreSettings>) => Promise<StoreSettings>;
  refreshSettings: () => Promise<void>;
  formatMoney: (cents: number) => string;
  currencySymbol: ComputedRef<string>;
  enabledPaymentMethods: ComputedRef<PaymentMethodConfig[]>;
  getPaymentMethodMeta: (id: string) => PaymentMethodConfig;
  colorMode: Ref<ColorMode>;
  setColorMode: (mode: ColorMode) => void;
}

export const STORE_SETTINGS_KEY: InjectionKey<StoreSettingsContextValue> =
  Symbol('StoreSettings');

export function provideStoreSettings(
  serviceSource: MaybeRefOrGetter<MercadinService>,
): StoreSettingsContextValue {
  const settings = ref<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const loading = ref(true);
  const colorMode = ref<ColorMode>(readStoredColorMode());

  applyColorMode(colorMode.value);

  const setColorMode = (mode: ColorMode) => {
    colorMode.value = mode;
    applyColorMode(mode);
  };

  let requestSeq = 0;

  const refreshSettings = async () => {
    const currentSeq = ++requestSeq;
    const svc = toValue(serviceSource);
    const loaded = await svc.getStoreSettings();
    if (currentSeq !== requestSeq) return;
    settings.value = loaded;
    applyThemeColor(loaded.themeColor);
    loading.value = false;
  };

  watch(
    () => toValue(serviceSource),
    () => {
      loading.value = true;
      void refreshSettings();
    },
    { immediate: true },
  );

  const language = computed<AppLanguage>(() => (settings.value.language === 'en' ? 'en' : 'pt'));

  watch(
    [language, () => settings.value.storeName],
    ([lang, name]) => {
      document.documentElement.lang = lang === 'en' ? 'en-US' : 'pt-BR';
      document.title = translate(lang, 'app.title', { name });
    },
    { immediate: true },
  );

  const updateSettings = async (patch: Partial<StoreSettings>): Promise<StoreSettings> => {
    const svc = toValue(serviceSource);
    const next = await svc.updateStoreSettings(patch);
    settings.value = next;
    applyThemeColor(next.themeColor);
    return next;
  };

  const setLanguage = async (lang: AppLanguage) => {
    await updateSettings({ language: lang });
  };

  const t = (key: TranslationKey, params?: Record<string, string | number>) =>
    translate(language.value, key, params);

  const formatMoney = (cents: number) =>
    formatCents(cents, {
      currency: settings.value.currencyCode,
      locale: settings.value.currencyLocale,
      symbol: settings.value.currencySymbol,
    });

  const currencySymbol = computed(() =>
    extractCurrencySymbol(
      settings.value.currencyCode,
      settings.value.currencyLocale,
      settings.value.currencySymbol,
    ),
  );

  const enabledPaymentMethods = computed(() =>
    settings.value.paymentMethods.filter((m) => m.enabled),
  );

  const getPaymentMethodMeta = (id: string): PaymentMethodConfig => {
    const found = settings.value.paymentMethods.find((m) => m.id === id);
    if (found) {
      // Translate untouched default labels when switching language
      if (language.value === 'en') {
        if (found.id === 'cash' && found.label === 'Dinheiro') {
          return { ...found, label: 'Cash' };
        }
        if (found.id === 'card' && found.label === 'Cartão') {
          return { ...found, label: 'Card' };
        }
      }
      return found;
    }
    return {
      id,
      label: id,
      enabled: true,
      isCashDrawer: id === 'cash',
      icon: 'wallet',
    };
  };

  const value: StoreSettingsContextValue = {
    settings,
    loading,
    language,
    setLanguage,
    t,
    updateSettings,
    refreshSettings,
    formatMoney,
    currencySymbol,
    enabledPaymentMethods,
    getPaymentMethodMeta,
    colorMode,
    setColorMode,
  };

  provide(STORE_SETTINGS_KEY, value);
  return value;
}

export function useStoreSettings(): StoreSettingsContextValue {
  const ctx = inject(STORE_SETTINGS_KEY);
  if (!ctx) {
    throw new Error('useStoreSettings must be used inside provideStoreSettings');
  }
  return ctx;
}
