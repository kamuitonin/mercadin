import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LOYALTY_CONFIG,
  formatQtyMilli,
  type LoyaltyConfig,
  type LoyaltyRewardProductConfig,
  type Product,
} from '@mercadin/core';
import { Gift, Plus, Save, Search, Trash2 } from 'lucide-react';
import {
  centsToInputValue,
  milliToInputValue,
  parseBRLToCents,
  parseQtyToMilli,
} from '../lib/money';
import {
  formatLoyaltyWhatsAppMessage,
  inferCountryCode,
  LOYALTY_MESSAGE_PLACEHOLDERS,
} from '../lib/loyaltyDispatch';
import { PHONE_COUNTRY_OPTIONS } from '../lib/phoneCountries';
import { useStoreSettings } from '../lib/settings';

interface LoyaltyAdminSectionProps {
  products: Product[];
  onNotify: (message: string, tone?: 'success' | 'warning' | 'error') => void;
}

export function LoyaltyAdminSection({ products, onNotify }: LoyaltyAdminSectionProps) {
  const { settings, updateSettings, t, currencySymbol, language, formatMoney } = useStoreSettings();
  const baseConfig: LoyaltyConfig = settings.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG;

  const [enabled, setEnabled] = useState(baseConfig.enabled);
  const [thresholdInput, setThresholdInput] = useState(
    centsToInputValue(baseConfig.spendThresholdCents),
  );
  const [expirationInput, setExpirationInput] = useState(
    baseConfig.expirationDays != null ? String(baseConfig.expirationDays) : '',
  );
  const [countryCodeInput, setCountryCodeInput] = useState(
    baseConfig.defaultPhoneCountryCode ?? '',
  );
  const [messageTemplate, setMessageTemplate] = useState(
    baseConfig.messageTemplate ?? '',
  );
  const [rewardProducts, setRewardProducts] = useState<LoyaltyRewardProductConfig[]>(
    baseConfig.rewardProducts ?? [],
  );
  const [qtyInputs, setQtyInputs] = useState<Record<string, string>>({});
  const [productSearch, setProductSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const cfg = settings.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG;
    setEnabled(cfg.enabled);
    setThresholdInput(centsToInputValue(cfg.spendThresholdCents));
    setExpirationInput(cfg.expirationDays != null ? String(cfg.expirationDays) : '');
    setCountryCodeInput(cfg.defaultPhoneCountryCode ?? '');
    setMessageTemplate(cfg.messageTemplate ?? '');
    setRewardProducts(cfg.rewardProducts ?? []);
    const nextQty: Record<string, string> = {};
    for (const item of cfg.rewardProducts ?? []) {
      nextQty[item.productId] = milliToInputValue(item.qtyMilli);
    }
    setQtyInputs(nextQty);
  }, [settings.loyaltyConfig]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  const addedProductIds = useMemo(
    () => new Set(rewardProducts.map((r) => r.productId)),
    [rewardProducts],
  );

  const searchMatches = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter((p) => {
        if (addedProductIds.has(p.id)) return false;
        const nameMatch = p.name.toLowerCase().includes(term);
        const skuMatch = p.sku?.toLowerCase().includes(term) ?? false;
        const eanMatch = p.ean?.toLowerCase().includes(term) ?? false;
        return nameMatch || skuMatch || eanMatch;
      })
      .slice(0, 8);
  }, [products, productSearch, addedProductIds]);

  const inferredCode = inferCountryCode(settings.currencyCode);
  const isPresetCountryCode =
    countryCodeInput.trim().length > 0 &&
    PHONE_COUNTRY_OPTIONS.some((opt) => opt.code === countryCodeInput.replace(/\D/g, ''));
  const selectValue =
    countryCodeInput.trim().length === 0
      ? '__auto__'
      : isPresetCountryCode
        ? countryCodeInput.replace(/\D/g, '')
        : '__custom__';
  const [customCountryMode, setCustomCountryMode] = useState(
    baseConfig.defaultPhoneCountryCode != null &&
      baseConfig.defaultPhoneCountryCode.trim().length > 0 &&
      !PHONE_COUNTRY_OPTIONS.some(
        (opt) => opt.code === baseConfig.defaultPhoneCountryCode?.replace(/\D/g, ''),
      ),
  );

  useEffect(() => {
    const clean = (settings.loyaltyConfig?.defaultPhoneCountryCode ?? '').replace(/\D/g, '');
    setCustomCountryMode(
      clean.length > 0 && !PHONE_COUNTRY_OPTIONS.some((opt) => opt.code === clean),
    );
  }, [settings.loyaltyConfig?.defaultPhoneCountryCode]);

  const handleAddReward = (product: Product) => {
    if (addedProductIds.has(product.id)) return;
    setRewardProducts((prev) => [...prev, { productId: product.id, qtyMilli: 1000 }]);
    setQtyInputs((prev) => ({ ...prev, [product.id]: '1' }));
    setProductSearch('');
  };

  const handleRemoveReward = (productId: string) => {
    setRewardProducts((prev) => prev.filter((r) => r.productId !== productId));
    setQtyInputs((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const handleQtyChange = (productId: string, raw: string) => {
    setQtyInputs((prev) => ({ ...prev, [productId]: raw }));
    const parsed = parseQtyToMilli(raw, false);
    if (parsed !== null && parsed > 0) {
      setRewardProducts((prev) =>
        prev.map((item) => (item.productId === productId ? { ...item, qtyMilli: parsed } : item)),
      );
    }
  };

  const handleSave = async () => {
    const thresholdCents = parseBRLToCents(thresholdInput, false);
    if (thresholdCents === null || thresholdCents <= 0) {
      onNotify(t('loyalty.admin.invalidThreshold'), 'error');
      return;
    }

    const expTrimmed = expirationInput.trim();
    let expirationDays: number | null = null;
    if (expTrimmed.length > 0) {
      const parsed = Number(expTrimmed);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        onNotify(t('loyalty.admin.invalidExpiration'), 'error');
        return;
      }
      expirationDays = parsed;
    }

    const cleanedCountryCode = countryCodeInput.replace(/\D/g, '');
    const normalizedRewards: LoyaltyRewardProductConfig[] = rewardProducts.map((item) => {
      const rawQty = qtyInputs[item.productId];
      const parsedQty = rawQty !== undefined ? parseQtyToMilli(rawQty, false) : item.qtyMilli;
      return {
        productId: item.productId,
        qtyMilli: parsedQty && parsedQty > 0 ? parsedQty : 1000,
      };
    });

    const nextConfig: LoyaltyConfig = {
      enabled,
      spendThresholdCents: thresholdCents,
      expirationDays,
      defaultPhoneCountryCode: cleanedCountryCode.length > 0 ? cleanedCountryCode : null,
      messageTemplate: messageTemplate.trim().length > 0 ? messageTemplate.trim() : null,
      rewardProducts: normalizedRewards,
    };

    setSaving(true);
    try {
      await updateSettings({ loyaltyConfig: nextConfig });
      onNotify(t('loyalty.admin.savedToast'), 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-3"
      data-testid="admin-loyalty-section"
    >
      <div>
        <div className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-stone-500 shrink-0" />
          <h2 className="text-sm font-semibold text-[#181816]">
            {t('loyalty.admin.title')}
          </h2>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-stone-500">
          {t('loyalty.admin.subtitle')}
        </p>
        <div className="mt-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              enabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-[#E5E3DC] bg-stone-100 text-stone-600'
            }`}
            data-testid="admin-loyalty-status-badge"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                enabled ? 'bg-emerald-500' : 'bg-stone-400'
              }`}
            />
            {enabled ? t('loyalty.admin.statusActive') : t('loyalty.admin.statusInactive')}
          </span>
        </div>
      </div>

      <div className="lg:col-span-2 space-y-4">
        {/* Enable/disable toggle */}
        <label className="flex items-start gap-3 rounded-lg border border-[#E5E3DC] bg-white px-4 py-3 cursor-pointer hover:border-stone-400 transition">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-600"
            data-testid="admin-loyalty-enabled-checkbox"
          />
          <div className="min-w-0">
            <span className="block text-sm font-medium text-[#181816]">
              {t('loyalty.admin.enabled')}
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-stone-500">
              {t('loyalty.admin.enabledHint')}
            </span>
          </div>
        </label>

        {/* Parameters */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
              {t('loyalty.admin.thresholdLabel', { symbol: currencySymbol })}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              placeholder="100,00"
              className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-brand-600 focus:outline-none"
              data-testid="admin-loyalty-threshold-input"
            />
            <p className="mt-1 text-xs text-stone-500">{t('loyalty.admin.thresholdHint')}</p>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
              {t('loyalty.admin.expirationLabel')}
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={expirationInput}
              onChange={(e) => setExpirationInput(e.target.value)}
              placeholder={t('loyalty.admin.expirationPlaceholder')}
              className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-brand-600 focus:outline-none"
              data-testid="admin-loyalty-expiration-input"
            />
            <p className="mt-1 text-xs text-stone-500">{t('loyalty.admin.expirationHint')}</p>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-stone-500 mb-1.5">
              {t('loyalty.admin.countryCodeLabel')}
            </label>
            <select
              value={customCountryMode ? '__custom__' : selectValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__auto__') {
                  setCustomCountryMode(false);
                  setCountryCodeInput('');
                } else if (val === '__custom__') {
                  setCustomCountryMode(true);
                  if (isPresetCountryCode) setCountryCodeInput('');
                } else {
                  setCustomCountryMode(false);
                  setCountryCodeInput(val);
                }
              }}
              className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] focus:border-brand-600 focus:outline-none"
              data-testid="admin-loyalty-country-code-select"
            >
              <option value="__auto__">
                {t('loyalty.admin.countryCodeAuto', { code: inferredCode || '55' })}
              </option>
              {PHONE_COUNTRY_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.iso} (+{opt.code}) — {language === 'en' ? opt.labelEn : opt.labelPt}
                </option>
              ))}
              <option value="__custom__">{t('loyalty.admin.countryCodeCustom')}</option>
            </select>
            {customCountryMode && (
              <input
                type="text"
                inputMode="numeric"
                value={countryCodeInput}
                onChange={(e) => setCountryCodeInput(e.target.value.replace(/[^\d+]/g, ''))}
                placeholder={t('loyalty.admin.countryCodePlaceholder', {
                  code: inferredCode || '55',
                })}
                className="mt-2 w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm font-mono tabular-nums focus:border-brand-600 focus:outline-none"
                data-testid="admin-loyalty-country-code-input"
              />
            )}
            <p className="mt-1 text-xs text-stone-500">{t('loyalty.admin.countryCodeHint')}</p>
          </div>
        </div>

        {/* Eligible reward products picker */}
        <div className="rounded-lg border border-[#E5E3DC] bg-white p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#181816]">
              {t('loyalty.admin.rewardsTitle')}
            </h3>
            <p className="mt-0.5 text-xs text-stone-500">
              {t('loyalty.admin.rewardsSubtitle')}
            </p>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder={t('loyalty.admin.searchProductsPlaceholder')}
              className="w-full rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/50 pl-9 pr-3 py-2 text-sm focus:border-brand-600 focus:bg-white focus:outline-none"
              data-testid="admin-loyalty-product-search"
            />
            {searchMatches.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 divide-y divide-[#E5E3DC] rounded-lg border border-[#E5E3DC] bg-white shadow-lg max-h-60 overflow-y-auto">
                {searchMatches.map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleAddReward(product)}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-stone-50 transition"
                    data-testid={`admin-loyalty-add-product-${product.id}`}
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-medium text-[#181816]">
                        {product.name}
                      </span>
                      <span className="block text-[11px] font-mono text-stone-500">
                        {product.unit}
                        {product.sku ? ` · ${product.sku}` : ''}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#161614] px-2.5 py-1 text-[11px] font-semibold text-white shrink-0">
                      <Plus className="h-3 w-3" />
                      {t('loyalty.admin.addRewardBtn')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {rewardProducts.length === 0 ? (
            <p className="rounded-md border border-dashed border-[#E5E3DC] px-3 py-4 text-center text-xs text-stone-500">
              {t('loyalty.admin.noRewardsSelected')}
            </p>
          ) : (
            <div className="divide-y divide-[#E5E3DC] rounded-md border border-[#E5E3DC]">
              {rewardProducts.map((reward) => {
                const product = productMap.get(reward.productId);
                const unit = product?.unit ?? 'un';
                const qtyVal = qtyInputs[reward.productId] ?? milliToInputValue(reward.qtyMilli);
                return (
                  <div
                    key={reward.productId}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                    data-testid={`admin-loyalty-reward-${reward.productId}`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-[#181816]">
                        {product ? product.name : t('loyalty.admin.productMissing')}
                      </span>
                      <span className="block text-[11px] font-mono text-stone-500">
                        {product
                          ? `${formatQtyMilli(reward.qtyMilli, unit)}${product.sku ? ` · ${product.sku}` : ''}`
                          : reward.productId}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs text-stone-600">
                        <span>{t('loyalty.admin.rewardQtyLabel', { unit })}</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={qtyVal}
                          onChange={(e) => handleQtyChange(reward.productId, e.target.value)}
                          className="w-20 rounded-md border border-[#E5E3DC] bg-white px-2 py-1 text-right text-xs font-mono tabular-nums focus:border-brand-600 focus:outline-none"
                          data-testid={`admin-loyalty-reward-qty-${reward.productId}`}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRemoveReward(reward.productId)}
                        className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 transition"
                        aria-label={t('common.remove')}
                        data-testid={`admin-loyalty-remove-reward-${reward.productId}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Custom balance message template */}
        <div className="rounded-lg border border-[#E5E3DC] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#181816]">
                {t('loyalty.admin.messageTemplateLabel')}
              </h3>
              <p className="mt-0.5 text-xs text-stone-500">
                {t('loyalty.admin.messageTemplateHint')}
              </p>
            </div>
            {messageTemplate.trim().length > 0 && (
              <button
                type="button"
                onClick={() => setMessageTemplate('')}
                className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1] px-2.5 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-100"
                data-testid="admin-loyalty-template-reset"
              >
                {t('loyalty.admin.messageTemplateReset')}
              </button>
            )}
          </div>

          <textarea
            rows={4}
            value={messageTemplate}
            onChange={(e) => setMessageTemplate(e.target.value)}
            placeholder={t('loyalty.admin.messageTemplatePlaceholder')}
            className="w-full rounded-md border border-[#E5E3DC] bg-white px-3 py-2 text-sm text-[#181816] placeholder:text-stone-400 focus:border-brand-600 focus:outline-none"
            data-testid="admin-loyalty-template-input"
          />

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-stone-500">
              {t('loyalty.admin.messageTemplateVarsLabel')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {LOYALTY_MESSAGE_PLACEHOLDERS.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() =>
                    setMessageTemplate((prev) =>
                      prev.length === 0 || /\s$/.test(prev) ? `${prev}${token}` : `${prev} ${token}`,
                    )
                  }
                  className="rounded border border-[#E5E3DC] bg-[#F6F5F1] px-2 py-0.5 font-mono text-[11px] font-semibold text-stone-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800 transition"
                  data-testid={`admin-loyalty-template-var-${token.slice(1, -1)}`}
                >
                  {token}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-[#E5E3DC] bg-[#F6F5F1]/60 p-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-stone-500">
              {t('loyalty.admin.messageTemplatePreview')}
            </p>
            <pre
              className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[#181816]"
              data-testid="admin-loyalty-template-preview"
            >
              {(() => {
                const parsedThreshold = parseBRLToCents(thresholdInput, false);
                const previewThreshold =
                  parsedThreshold && parsedThreshold > 0
                    ? parsedThreshold
                    : baseConfig.spendThresholdCents;
                const previewProgress = Math.round(previewThreshold * 0.65);
                return formatLoyaltyWhatsAppMessage({
                  storeName: settings.storeName,
                  customer: {
                    id: 'preview',
                    phone: '+1 416 555-0199',
                    phoneNormalized: '14165550199',
                    name: 'Maria',
                    email: null,
                    birthday: null,
                    notes: null,
                    whatsappOptIn: true,
                    whatsappOptInAt: null,
                    loyaltyProgressCents: previewProgress,
                    loyaltyRewardsAvailable: 1,
                    lastPurchaseAt: null,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    deletedAt: null,
                  },
                  loyaltyConfig: {
                    ...baseConfig,
                    spendThresholdCents: previewThreshold,
                    messageTemplate:
                      messageTemplate.trim().length > 0 ? messageTemplate.trim() : null,
                  },
                  formatMoney,
                  language,
                  unlockedNow: 1,
                  redeemedNow: 0,
                });
              })()}
            </pre>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#161614] px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 transition"
            data-testid="admin-loyalty-save-btn"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? t('common.saving') : t('loyalty.admin.saveBtn')}
          </button>
        </div>
      </div>
    </section>
  );
}
