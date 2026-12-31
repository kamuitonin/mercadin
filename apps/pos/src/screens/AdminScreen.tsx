import { useState, useEffect } from 'react';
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
  Phone,
  Play,
  Plus,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  CURRENCY_PRESETS,
  THEME_PRESETS,
  applyThemeColor,
  getPaymentIconComponent,
  useStoreSettings,
} from '../lib/settings';
import { resizeImageFileToDataUrl } from '../lib/image';
import { LoyaltyAdminSection } from '../components/LoyaltyAdminSection';

const BUILTIN_IDS = new Set(['cash', 'pix', 'card']);

const ICON_OPTIONS: Array<{ value: PaymentMethodIcon; label: string }> = [
  { value: 'banknote', label: 'Cash' },
  { value: 'qrcode', label: 'QR Code' },
  { value: 'card', label: 'Card' },
  { value: 'ticket', label: 'Voucher' },
  { value: 'wallet', label: 'Wallet' },
];

interface AdminScreenProps {
  products?: Product[];
  onOpenSimulation?: () => void;
  showSimulationButton?: boolean;
  onOpenAccessControl?: () => void;
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function AdminScreen({
  products = [],
  onOpenSimulation,
  showSimulationButton = true,
  onOpenAccessControl,
  onNotify,
}: AdminScreenProps) {
  const { settings, updateSettings, t, language } = useStoreSettings();
  const { authEnabled, can } = useAuth();
  const canEditSettings = can('admin.settings');
  const shouldShowSimulation = !authEnabled && showSimulationButton && Boolean(onOpenSimulation);

  const [storeName, setStoreName] = useState(settings.storeName);
  const [storeSubtitle, setStoreSubtitle] = useState(settings.storeSubtitle);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(settings.logoDataUrl);
  const [themeColor, setThemeColor] = useState(settings.themeColor);
  const [currencyCode, setCurrencyCode] = useState(settings.currencyCode);
  const [currencyLocale, setCurrencyLocale] = useState(settings.currencyLocale);
  const [currencySymbol, setCurrencySymbol] = useState<string>(settings.currencySymbol ?? '');
  const [selectedLang, setSelectedLang] = useState<AppLanguage>(settings.language);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>(
    settings.paymentMethods,
  );
  const [defaultEmail, setDefaultEmail] = useState(settings.dispatchConfig?.defaultEmail ?? '');
  const [defaultPhone, setDefaultPhone] = useState(settings.dispatchConfig?.defaultPhone ?? '');
  const [webhookUrl, setWebhookUrl] = useState(settings.dispatchConfig?.webhookUrl ?? '');
  const [webhookAuthHeader, setWebhookAuthHeader] = useState(
    settings.dispatchConfig?.webhookAuthHeader ?? '',
  );
  const [autoSendOnValidate, setAutoSendOnValidate] = useState(
    Boolean(settings.dispatchConfig?.autoSendOnValidate),
  );
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);

  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [newMethodIcon, setNewMethodIcon] = useState<PaymentMethodIcon>('ticket');
  const [newMethodCashDrawer, setNewMethodCashDrawer] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setStoreName(settings.storeName);
    setStoreSubtitle(settings.storeSubtitle);
    setLogoDataUrl(settings.logoDataUrl);
    setThemeColor(settings.themeColor);
    setCurrencyCode(settings.currencyCode);
    setCurrencyLocale(settings.currencyLocale);
    setCurrencySymbol(settings.currencySymbol ?? '');
    setSelectedLang(settings.language);
    setPaymentMethods(settings.paymentMethods);
    setDefaultEmail(settings.dispatchConfig?.defaultEmail ?? '');
    setDefaultPhone(settings.dispatchConfig?.defaultPhone ?? '');
    setWebhookUrl(settings.dispatchConfig?.webhookUrl ?? '');
    setWebhookAuthHeader(settings.dispatchConfig?.webhookAuthHeader ?? '');
    setAutoSendOnValidate(Boolean(settings.dispatchConfig?.autoSendOnValidate));
  }, [settings]);

  const handleSelectTheme = (color: string) => {
    setThemeColor(color);
    applyThemeColor(color);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compact = await resizeImageFileToDataUrl(file, { maxDimension: 180, quality: 0.85 });
      setLogoDataUrl(compact);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    }
    e.target.value = '';
  };

  const handleAddPaymentMethod = () => {
    const label = newMethodLabel.trim();
    if (!label) return;
    const slug = label
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const id = slug || `custom_${Date.now()}`;
    if (paymentMethods.some((m) => m.id === id)) return;
    setPaymentMethods((prev) => [
      ...prev,
      {
        id,
        label,
        enabled: true,
        isCashDrawer: newMethodCashDrawer,
        icon: newMethodIcon,
      },
    ]);
    setNewMethodLabel('');
    setNewMethodCashDrawer(false);
  };

  const updateMethod = (id: string, patch: Partial<PaymentMethodConfig>) => {
    setPaymentMethods((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const removeMethod = (id: string) => {
    setPaymentMethods((prev) => prev.filter((m) => m.id !== id));
  };

  const handleSaveAll = async () => {
    if (!canEditSettings) return;
    if (paymentMethods.filter((m) => m.enabled).length === 0) return;
    setSaving(true);
    try {
      await updateSettings({
        storeName: storeName.trim() || 'Mercadin',
        storeSubtitle: storeSubtitle.trim(),
        logoDataUrl,
        themeColor,
        currencyCode: currencyCode.trim().toUpperCase() || 'BRL',
        currencyLocale: currencyLocale.trim() || 'pt-BR',
        currencySymbol: currencySymbol.trim() ? currencySymbol.trim() : null,
        language: selectedLang,
        paymentMethods,
        dispatchConfig: {
          webhookUrl: webhookUrl.trim() || null,
          webhookAuthHeader: webhookAuthHeader.trim() || null,
          defaultEmail: defaultEmail.trim() || null,
          defaultPhone: defaultPhone.trim() || null,
          autoSendOnValidate,
        },
      });
      onNotify(t('admin.savedToast'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const currencyPreview = formatCents(123456, {
    currency: currencyCode.trim().toUpperCase() || 'BRL',
    locale: currencyLocale.trim() || 'pt-BR',
    symbol: currencySymbol.trim() || null,
  });

  const activeCurrencyPreset = CURRENCY_PRESETS.find(
    (p) => p.code === currencyCode.trim().toUpperCase(),
  );
  const suggestedSymbols = activeCurrencyPreset?.suggestedSymbols ?? ['$', '€', '£', 'R$'];

  const isPresetColor = THEME_PRESETS.some((p) => p.id === themeColor);
  const hexPickerValue = isPresetColor
    ? THEME_PRESETS.find((p) => p.id === themeColor)?.swatch ?? '#0F766E'
    : themeColor.startsWith('#') && themeColor.length === 7
      ? themeColor
      : '#0F766E';
  const hasWebhookUrl = webhookUrl.trim().length > 0;

  if (!canEditSettings) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-[#E5E3DC] bg-white p-8 text-center space-y-2">
        <ShieldAlert className="mx-auto h-7 w-7 text-stone-400" />
        <h2 className="text-base font-semibold text-[#181816]">{t('auth.noPermissionTitle')}</h2>
        <p className="text-sm text-stone-500">{t('auth.noPermissionHint')}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl pb-12">
      {/* Editorial Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E5E3DC] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#181816]">
            {t('admin.title')}
          </h1>
          <p className="mt-1 text-sm text-stone-500">{t('admin.subtitle')}</p>
        </div>

        <div className="flex items-center gap-2">
          {shouldShowSimulation && (
            <button
              type="button"
              onClick={onOpenSimulation}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:border-stone-400 transition"
            >
              <Play className="h-3.5 w-3.5 text-stone-500" />
              {t('sim.button')}
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 transition"
            data-testid="admin-save-btn"
          >
            <Save className="h-4 w-4" />
            {saving ? t('common.saving') : t('admin.saveBtn')}
          </button>
        </div>
      </div>

      {/* Two-column editorial settings rows separated by clean hairlines */}
      <div className="divide-y divide-[#E5E3DC]">
        {/* Identidade & Logo */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
          <div>
            <h2 className="text-sm font-semibold text-[#181816]">
              {t('admin.identityTitle')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {language === 'en'
                ? 'Displayed in the sidebar and browser tab title.'
                : 'Exibido na barra lateral e no título do navegador.'}
            </p>
          </div>
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-4">
              {logoDataUrl ? (
                <img
                  src={logoDataUrl}
                  alt="Logo"
                  className="h-14 w-14 rounded-lg object-contain bg-white border border-[#E5E3DC] p-1 shrink-0"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-[#161614] text-white shrink-0">
                  <Store className="h-6 w-6" />
                </div>
              )}
              <div className="flex items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DC] bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-stone-400">
                  <ImagePlus className="h-3.5 w-3.5" />
                  {t('common.upload')}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>
                {logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoDataUrl(null)}
                    className="rounded-md px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    {t('common.remove')}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
                  {t('admin.storeName')}
                </label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-medium focus:border-brand-600 focus:outline-none"
                  data-testid="admin-store-name-input"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
                  {t('admin.storeSubtitle')}
                </label>
                <input
                  type="text"
                  value={storeSubtitle}
                  onChange={(e) => setStoreSubtitle(e.target.value)}
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Idioma */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
          <div>
            <h2 className="text-sm font-semibold text-[#181816]">
              {t('admin.languageTitle')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {language === 'en'
                ? 'Switch all screens, modals, and default labels.'
                : 'Altera todas as telas, modais e rótulos padrão.'}
            </p>
          </div>
          <div className="lg:col-span-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedLang('pt')}
              className={`rounded-md border px-4 py-2 text-sm font-medium transition ${
                selectedLang === 'pt'
                  ? 'border-[#161614] bg-[#161614] text-white'
                  : 'border-[#E5E3DC] bg-white text-stone-700 hover:border-stone-400'
              }`}
              data-testid="admin-lang-pt"
            >
              Português (BR)
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang('en')}
              className={`rounded-md border px-4 py-2 text-sm font-medium transition ${
                selectedLang === 'en'
                  ? 'border-[#161614] bg-[#161614] text-white'
                  : 'border-[#E5E3DC] bg-white text-stone-700 hover:border-stone-400'
              }`}
              data-testid="admin-lang-en"
            >
              English (EN)
            </button>
          </div>
        </section>

        {/* Cores do Tema */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
          <div>
            <h2 className="text-sm font-semibold text-[#181816]">
              {t('admin.themeTitle')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {language === 'en'
                ? '10% accent color used for active nav bar and primary actions.'
                : 'Cor de destaque (10%) aplicada ao item ativo e ações principais.'}
            </p>
          </div>
          <div className="lg:col-span-2 flex flex-wrap items-center gap-2">
            {THEME_PRESETS.map((preset) => {
              const active = themeColor === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectTheme(preset.id)}
                  className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-[#161614] bg-[#161614] text-white'
                      : 'border-[#E5E3DC] bg-white text-stone-700 hover:border-stone-400'
                  }`}
                  data-testid={`theme-preset-${preset.id}`}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-sm border border-white/30 flex items-center justify-center"
                    style={{ backgroundColor: preset.swatch }}
                  >
                    {active && <Check className="h-2.5 w-2.5 text-white" />}
                  </span>
                  {language === 'en' ? preset.labelEn : preset.labelPt}
                </button>
              );
            })}

            <label className="inline-flex items-center gap-2 rounded-md border border-[#E5E3DC] bg-white px-2.5 py-1 text-xs font-mono text-stone-700 cursor-pointer hover:border-stone-400">
              <input
                type="color"
                value={hexPickerValue}
                onChange={(e) => handleSelectTheme(e.target.value)}
                className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                aria-label={t('admin.customColor')}
              />
              <span>{hexPickerValue}</span>
            </label>
          </div>
        </section>

        {/* Moeda & Símbolo */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
          <div>
            <h2 className="text-sm font-semibold text-[#181816]">
              {t('admin.currencyTitle')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {language === 'en'
                ? 'Choose a currency and override its displayed symbol.'
                : 'Escolha a moeda e personalize o símbolo exibido.'}
            </p>
            <div
              className="mt-3 inline-flex rounded-md border border-[#E5E3DC] bg-white px-3 py-1.5 font-mono text-sm font-bold text-brand-700 tabular-nums"
              data-testid="admin-currency-preview"
            >
              {t('admin.preview', { value: currencyPreview })}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {CURRENCY_PRESETS.map((c) => {
                const active = currencyCode.toUpperCase() === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      setCurrencyCode(c.code);
                      setCurrencyLocale(c.locale);
                      setCurrencySymbol(c.code === 'CAD' ? 'CA$' : '');
                    }}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-[#E5E3DC] bg-white text-stone-700 hover:border-stone-400'
                    }`}
                    data-testid={`currency-preset-${c.code}`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                  {t('admin.currencyCode')}
                </label>
                <input
                  type="text"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                  placeholder="CAD"
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono uppercase focus:border-brand-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                  {t('admin.currencyLocale')}
                </label>
                <input
                  type="text"
                  value={currencyLocale}
                  onChange={(e) => setCurrencyLocale(e.target.value)}
                  placeholder="en-CA"
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono focus:border-brand-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1">
                  {t('admin.currencySymbolTitle')}
                </label>
                <input
                  type="text"
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  placeholder={t('admin.currencySymbolPlaceholder')}
                  className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono font-semibold focus:border-brand-600 focus:outline-none"
                  data-testid="admin-currency-symbol-input"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrencySymbol('')}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                  currencySymbol.trim() === ''
                    ? 'border-[#161614] bg-[#161614] text-white'
                    : 'border-[#E5E3DC] bg-white text-stone-600 hover:border-stone-400'
                }`}
              >
                {t('admin.currencySymbolDefault')}
              </button>
              {suggestedSymbols.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setCurrencySymbol(sym)}
                  className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${
                    currencySymbol.trim() === sym
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-[#E5E3DC] bg-white text-stone-700 hover:border-stone-400'
                  }`}
                  data-testid={`symbol-chip-${sym}`}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Formas de Pagamento */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
          <div>
            <h2 className="text-sm font-semibold text-[#181816]">
              {t('admin.paymentsTitle')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {language === 'en'
                ? 'Enable, rename, or add custom methods. Physical drawer methods calculate change.'
                : 'Ative, renomeie ou adicione formas personalizadas. Métodos de caixa físico calculam troco.'}
            </p>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <div className="divide-y divide-[#E5E3DC] rounded-lg border border-[#E5E3DC] bg-white">
              {paymentMethods.map((m) => {
                const Icon = getPaymentIconComponent(m.icon);
                const isBuiltin = BUILTIN_IDS.has(m.id);
                return (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center gap-3 px-4 py-3"
                    data-testid={`admin-pm-${m.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={m.enabled}
                      onChange={(e) => updateMethod(m.id, { enabled: e.target.checked })}
                      className="h-4 w-4 rounded border-stone-300 text-brand-600"
                    />
                    <Icon className="h-4 w-4 text-stone-400 shrink-0" />
                    <input
                      type="text"
                      value={m.label}
                      onChange={(e) => updateMethod(m.id, { label: e.target.value })}
                      className="flex-1 min-w-[140px] rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 px-2.5 py-1.5 text-sm font-medium text-[#181816] focus:border-brand-600 focus:bg-white focus:outline-none"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={m.isCashDrawer}
                        onChange={(e) => updateMethod(m.id, { isCashDrawer: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-stone-300 text-brand-600"
                      />
                      {t('admin.cashDrawerToggle')}
                    </label>
                    {!isBuiltin && (
                      <button
                        type="button"
                        onClick={() => removeMethod(m.id)}
                        className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={newMethodLabel}
                onChange={(e) => setNewMethodLabel(e.target.value)}
                placeholder={t('admin.newPaymentPlaceholder')}
                className="flex-1 min-w-[180px] rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                data-testid="admin-new-pm-label"
              />
              <select
                value={newMethodIcon}
                onChange={(e) => setNewMethodIcon(e.target.value as PaymentMethodIcon)}
                className="rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
              >
                {ICON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 cursor-pointer whitespace-nowrap px-1">
                <input
                  type="checkbox"
                  checked={newMethodCashDrawer}
                  onChange={(e) => setNewMethodCashDrawer(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-stone-300 text-brand-600"
                />
                {t('admin.cashDrawerToggle')}
              </label>
              <button
                type="button"
                onClick={handleAddPaymentMethod}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#161614] px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800"
                data-testid="admin-add-pm-btn"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('admin.addBtn')}
              </button>
            </div>
          </div>
        </section>

        {/* Envio & Webhook */}
        <section
          className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
          data-testid="admin-dispatch-section"
        >
          <div>
            <div className="flex items-center gap-2">
              <Send className="h-4 w-4 text-stone-500 shrink-0" />
              <h2 className="text-sm font-semibold text-[#181816]">
                {t('admin.dispatchTitle')}
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-stone-500">
              {t('admin.dispatchSubtitle')}
            </p>
            <div className="mt-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  hasWebhookUrl
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-[#E5E3DC] bg-stone-100 text-stone-600'
                }`}
                data-testid="admin-dispatch-status-badge"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hasWebhookUrl ? 'bg-emerald-500' : 'bg-stone-400'
                  }`}
                />
                {hasWebhookUrl
                  ? t('admin.dispatchConfiguredBadge')
                  : t('admin.dispatchLocalOnlyBadge')}
              </span>
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
                  {t('admin.dispatchDefaultEmail')}
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="email"
                    value={defaultEmail}
                    onChange={(e) => setDefaultEmail(e.target.value)}
                    placeholder="ops@store.com"
                    className="w-full rounded-md border border-[#E5E3DC] bg-white pl-9 pr-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    data-testid="admin-dispatch-email-input"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
                  {t('admin.dispatchDefaultPhone')}
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="tel"
                    value={defaultPhone}
                    onChange={(e) => setDefaultPhone(e.target.value)}
                    placeholder="+55 11 99999-9999"
                    className="w-full rounded-md border border-[#E5E3DC] bg-white pl-9 pr-3 py-2 text-sm focus:border-brand-600 focus:outline-none"
                    data-testid="admin-dispatch-phone-input"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
                {t('admin.dispatchWebhookUrl')}
              </label>
              <div className="relative">
                <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hooks.example.com/mercadin"
                  className="w-full rounded-md border border-[#E5E3DC] bg-white pl-9 pr-3 py-2 text-sm font-mono focus:border-brand-600 focus:outline-none"
                  data-testid="admin-dispatch-webhook-url-input"
                />
              </div>
              <p className="mt-1 text-xs text-stone-500">{t('admin.dispatchWebhookUrlHint')}</p>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
                {t('admin.dispatchWebhookAuth')}
              </label>
              <div className="flex gap-2">
                <input
                  type={showWebhookSecret ? 'text' : 'password'}
                  value={webhookAuthHeader}
                  onChange={(e) => setWebhookAuthHeader(e.target.value)}
                  autoComplete="off"
                  placeholder="Bearer ••••••••"
                  className="flex-1 min-w-0 rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono focus:border-brand-600 focus:outline-none"
                  data-testid="admin-dispatch-webhook-auth-input"
                />
                <button
                  type="button"
                  onClick={() => setShowWebhookSecret((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:border-stone-400 transition shrink-0"
                  aria-label={
                    showWebhookSecret
                      ? t('admin.dispatchHideSecret')
                      : t('admin.dispatchShowSecret')
                  }
                  data-testid="admin-dispatch-toggle-secret-btn"
                >
                  {showWebhookSecret ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      {t('admin.dispatchHideSecret')}
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      {t('admin.dispatchShowSecret')}
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1 text-xs text-stone-500">{t('admin.dispatchWebhookAuthHint')}</p>
            </div>

            <label
              className={`flex items-start gap-3 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 transition ${
                hasWebhookUrl
                  ? 'cursor-pointer hover:border-stone-400'
                  : 'cursor-not-allowed opacity-60'
              }`}
            >
              <input
                type="checkbox"
                checked={autoSendOnValidate}
                disabled={!hasWebhookUrl}
                onChange={(e) => setAutoSendOnValidate(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600 disabled:cursor-not-allowed"
                data-testid="admin-dispatch-autosend-checkbox"
              />
              <div className="min-w-0">
                <span className="block text-sm font-medium text-[#181816]">
                  {t('admin.dispatchAutoSendOnValidate')}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-stone-500">
                  {t('admin.dispatchAutoSendHint')}
                </span>
              </div>
            </label>
          </div>
        </section>

        {/* Loyalty Card Program */}
        <LoyaltyAdminSection products={products} onNotify={onNotify} />

        {/* Opt-in Access Control discovery card (shown when auth is disabled) */}
        {!authEnabled && onOpenAccessControl && (
          <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3">
            <div>
              <h2 className="text-sm font-semibold text-[#181816]">
                {t('admin.accessControlTitle')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                {t('admin.accessControlDesc')}
              </p>
            </div>
            <div className="lg:col-span-2 flex items-center">
              <button
                type="button"
                onClick={onOpenAccessControl}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-2.5 text-sm font-semibold text-[#181816] hover:border-brand-600 hover:text-brand-700 transition"
                data-testid="admin-open-access-btn"
              >
                <ShieldCheck className="h-4 w-4 text-brand-600" />
                {t('admin.accessControlBtn')}
              </button>
            </div>
          </section>
        )}

        {/* Simulation card (completely hidden in production when authEnabled is true) */}
        {shouldShowSimulation && (
          <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3" data-testid="admin-simulation-section">
            <div>
              <h2 className="text-sm font-semibold text-[#181816]">
                {t('admin.simulationTitle')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">
                {t('admin.simulationDesc')}
              </p>
            </div>
            <div className="lg:col-span-2 flex items-center">
              <button
                type="button"
                onClick={onOpenSimulation}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E5E3DC] bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 hover:border-stone-400 transition"
                data-testid="admin-simulation-btn"
              >
                <Play className="h-4 w-4 text-stone-500" />
                {t('sim.button')}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
